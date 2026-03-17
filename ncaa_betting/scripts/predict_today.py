#!/usr/bin/env python3
"""
Daily Prediction Script.

Generates projections and bet recommendations for today's games.

Usage:
    python scripts/predict_today.py [--date 2026-03-17] [--output predictions/today.csv]
                                    [--min-edge 1.5]

Outputs:
    outputs/predictions/predictions_{date}.csv
    outputs/predictions/bets_{date}.csv
    Console summary
"""

import argparse
import sys
from pathlib import Path
from datetime import date, timedelta

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

import joblib
import numpy as np
import pandas as pd

from config.settings import (
    CURRENT_SEASON, RAW_DIR, PROCESSED_DIR, MODELS_DIR, PREDICTIONS_DIR
)
from src.data.collectors.espn import ESPNCollector
from src.data.collectors.odds_api import OddsAPICollector
from src.data.processors.game_processor import GameProcessor
from src.data.processors.feature_engineer import FeatureEngineer
from src.models.power_ratings import PowerRatings
from src.models.elo_ratings import EloRatings
from src.models.ml_models import ModelSuite
from src.models.simulation import GameSimulator
from src.models.ensemble import EnsembleModel
from src.models.calibration import ProbabilityCalibrator
from src.betting.edge_calculator import EdgeCalculator
from src.betting.bet_selector import BetSelector
from src.utils.logging_config import get_logger

logger = get_logger("predict_today")


def parse_args():
    p = argparse.ArgumentParser(description="Generate today's predictions")
    p.add_argument("--date", default=date.today().isoformat(),
                   help="Game date (YYYY-MM-DD, default: today)")
    p.add_argument("--output", default=None,
                   help="Override output CSV path")
    p.add_argument("--min-edge", type=float, default=1.5,
                   help="Minimum edge threshold for bet recommendations")
    return p.parse_args()


def load_historical_team_games(season: int) -> pd.DataFrame:
    """Load all historical team-game rows for the current season."""
    path = PROCESSED_DIR / "team_games_with_features.parquet"
    if path.exists():
        return pd.read_parquet(path)

    # Fallback: load raw and re-process
    raw_path = RAW_DIR / f"team_games_{season}.parquet"
    if raw_path.exists():
        return pd.read_parquet(raw_path)

    logger.warning("No historical team-game data found. Run train_models.py first.")
    return pd.DataFrame()


def load_models() -> dict:
    """Load all saved models from disk."""
    models = {}

    suite = ModelSuite()
    suite_loaded = False
    for model_name in ["spread_model", "total_model", "win_prob_model", "cover_model", "over_model"]:
        model_path = MODELS_DIR / f"{model_name}.joblib"
        if model_path.exists():
            try:
                m = joblib.load(model_path)
                setattr(suite, model_name, m)
                suite_loaded = True
                logger.info("Loaded model: %s", model_name)
            except Exception as e:
                logger.warning("Could not load %s: %s", model_name, e)

    if suite_loaded:
        models["suite"] = suite

    # Calibrator
    cal_path = MODELS_DIR / "win_prob_calibrator.joblib"
    if cal_path.exists():
        models["calibrator"] = joblib.load(cal_path)

    # Ensemble
    ens_path = MODELS_DIR / "ensemble_weights.joblib"
    if ens_path.exists():
        models["ensemble"] = joblib.load(ens_path)
    else:
        models["ensemble"] = EnsembleModel()

    # Power ratings
    pr_path = MODELS_DIR / "power_ratings.parquet"
    if pr_path.exists():
        models["power_ratings_df"] = pd.read_parquet(pr_path)

    # Elo ratings
    elo_path = MODELS_DIR / "elo_ratings.parquet"
    if elo_path.exists():
        models["elo_ratings_df"] = pd.read_parquet(elo_path)

    return models


def fetch_today_games(game_date: date) -> pd.DataFrame:
    """Fetch today's game schedule from ESPN."""
    logger.info("Fetching today's games from ESPN: %s", game_date)
    collector = ESPNCollector()
    games = collector.collect_scoreboard(game_date)

    if games.empty:
        logger.warning("No games found for %s", game_date)
        return pd.DataFrame()

    logger.info("Found %d games for %s", len(games), game_date)
    return games


def fetch_today_odds() -> pd.DataFrame:
    """Fetch current odds from the-odds-api."""
    collector = OddsAPICollector()
    odds = collector.collect_current_odds()
    if not odds.empty:
        logger.info("Fetched odds for %d games", len(odds))
    return odds


def build_predictions(
    today_games: pd.DataFrame,
    historical_team_games: pd.DataFrame,
    odds: pd.DataFrame,
    models: dict,
    game_date: date,
) -> pd.DataFrame:
    """Build the full prediction DataFrame for today's games."""
    if today_games.empty:
        return pd.DataFrame()

    # Process today's games (they may not be final yet)
    processor = GameProcessor()
    today_processed = processor.process(today_games, source="espn")

    # Ensure we have home/away structure
    if "home_team" not in today_processed.columns:
        today_processed = processor.build_team_game_rows(today_processed)

    # Deduplicate to one row per game
    game_rows = today_processed.drop_duplicates(subset=["game_id"]).copy() if "game_id" in today_processed.columns else today_processed.copy()
    game_rows["date"] = game_date

    if game_rows.empty:
        return pd.DataFrame()

    # Feature engineering
    fe = FeatureEngineer()
    if not historical_team_games.empty:
        # Add rolling features to historical data (needed for lookup)
        hist_feat = fe.fit_transform(historical_team_games)
    else:
        hist_feat = pd.DataFrame()

    feature_df = fe.build_matchup_matrix(
        games_df=game_rows,
        team_games=hist_feat,
        odds_df=odds if not odds.empty else None,
    )

    if feature_df.empty:
        # If feature engineering returns nothing (e.g. new teams), create stub
        feature_df = game_rows[["game_id", "home_team", "away_team"]].copy()
        feature_df["date"] = game_date

    preds = pd.DataFrame()
    preds["game_id"]   = feature_df.get("game_id", game_rows.get("game_id"))
    preds["date"]      = game_date
    preds["home_team"] = feature_df.get("home_team", game_rows.get("home_team"))
    preds["away_team"] = feature_df.get("away_team", game_rows.get("away_team"))

    # ── Power ratings predictions ─────────────────────────────────────────────
    pr_df_lookup = models.get("power_ratings_df")
    if pr_df_lookup is not None and not pr_df_lookup.empty:
        pr_map = pr_df_lookup.set_index("team")[["adj_off", "adj_def", "adj_tempo", "adj_net"]].to_dict("index")
    else:
        pr_map = {}

    def get_rating(team):
        return pr_map.get(team, {"adj_off": 104, "adj_def": 104, "adj_tempo": 68, "adj_net": 0})

    preds["power_spread"] = preds.apply(
        lambda r: get_rating(r["home_team"])["adj_net"] - get_rating(r["away_team"])["adj_net"] + 3.5,
        axis=1,
    )
    preds["power_total"] = preds.apply(
        lambda r: (
            (get_rating(r["home_team"])["adj_off"] + get_rating(r["away_team"])["adj_def"]) / 2 * 0.68
            + (get_rating(r["away_team"])["adj_off"] + get_rating(r["home_team"])["adj_def"]) / 2 * 0.68
        ),
        axis=1,
    )

    # ── Elo win probability ────────────────────────────────────────────────────
    elo_df_lookup = models.get("elo_ratings_df")
    if elo_df_lookup is not None and not elo_df_lookup.empty:
        elo_map = elo_df_lookup.set_index("team")["elo"].to_dict()
    else:
        elo_map = {}

    def elo_win_prob(home, away, hca=100):
        h_elo = elo_map.get(home, 1500) + hca
        a_elo = elo_map.get(away, 1500)
        return 1 / (1 + 10 ** ((a_elo - h_elo) / 400))

    preds["elo_win_prob"] = preds.apply(
        lambda r: elo_win_prob(r["home_team"], r["away_team"]),
        axis=1,
    )

    # ── ML model predictions ──────────────────────────────────────────────────
    suite = models.get("suite")
    if suite is not None and not feature_df.empty:
        ml_preds = suite.predict(feature_df)
        if not ml_preds.empty:
            for col in ["model_spread", "model_total", "model_win_prob", "model_cover_prob", "model_over_prob"]:
                if col in ml_preds.columns:
                    key = col.replace("model_", "ml_")
                    preds[key] = ml_preds[col].values

    # ── Simulation ────────────────────────────────────────────────────────────
    sim = GameSimulator(n_iterations=10000)
    sim_rows = []
    for _, g in preds.iterrows():
        home_r = get_rating(g["home_team"])
        away_r = get_rating(g["away_team"])
        game_odds_row = None
        if not odds.empty and "home_team" in odds.columns:
            mask = (odds["home_team"] == g["home_team"]) & (odds["away_team"] == g["away_team"])
            if mask.any():
                game_odds_row = odds[mask].iloc[0]

        sim_result = sim.simulate(
            home_adj_off   = home_r["adj_off"],
            home_adj_def   = home_r["adj_def"],
            away_adj_off   = away_r["adj_off"],
            away_adj_def   = away_r["adj_def"],
            home_adj_tempo = home_r.get("adj_tempo", 68),
            away_adj_tempo = away_r.get("adj_tempo", 68),
            site           = "home",
            market_spread  = float(game_odds_row["home_spread"]) if game_odds_row is not None and "home_spread" in game_odds_row else None,
            market_total   = float(game_odds_row["market_total"]) if game_odds_row is not None and "market_total" in game_odds_row else None,
            home_team      = str(g["home_team"]),
            away_team      = str(g["away_team"]),
        )
        sim_rows.append({
            "game_id":        g.get("game_id"),
            "sim_spread":     sim_result["sim_margin_mean"],
            "sim_total":      sim_result["sim_total_mean"],
            "sim_win_prob":   sim_result["sim_win_prob"],
            "sim_cover_prob": sim_result.get("sim_cover_prob"),
            "sim_over_prob":  sim_result.get("sim_over_prob"),
            "sim_margin_std": sim_result["sim_margin_std"],
            "blowout_prob":   sim_result.get("blowout_prob_20"),
            "close_game_prob":sim_result.get("close_game_prob_5"),
        })

    sim_df = pd.DataFrame(sim_rows)
    if not sim_df.empty and "game_id" in preds.columns:
        preds = preds.merge(sim_df, on="game_id", how="left")

    # ── Add market lines ──────────────────────────────────────────────────────
    if not odds.empty:
        odds_slim = odds.copy()
        if "home_team" in odds_slim.columns:
            preds = preds.merge(
                odds_slim[["home_team", "away_team"] + [c for c in ["home_spread", "market_total", "home_implied_prob", "home_ml", "away_ml"] if c in odds_slim.columns]],
                on=["home_team", "away_team"], how="left",
            )
            if "home_spread" in preds.columns:
                preds["market_spread"] = preds["home_spread"]

    # ── Ensemble blend ────────────────────────────────────────────────────────
    ens = models.get("ensemble", EnsembleModel())
    preds = ens.blend(preds)

    # ── Calibrate win probability ─────────────────────────────────────────────
    cal = models.get("calibrator")
    if cal is not None and "ensemble_win_prob" in preds.columns:
        probs = preds["ensemble_win_prob"].fillna(0.5).values
        preds["ensemble_win_prob_cal"] = cal.transform(probs)
    else:
        preds["ensemble_win_prob_cal"] = preds.get("ensemble_win_prob", 0.5)

    return preds


def print_daily_summary(preds: pd.DataFrame, bets: pd.DataFrame, game_date: date):
    """Print a clean console summary."""
    print(f"\n{'=' * 70}")
    print(f"  NCAA BASKETBALL MODEL — {game_date.strftime('%A, %B %d, %Y')}")
    print(f"{'=' * 70}")
    print(f"\n  Games today: {len(preds)}")

    if not preds.empty:
        print(f"\n  {'GAME':<40} {'MODEL':<10} {'MKT':<8} {'EDGE':<8} {'WIN%':<8}")
        print(f"  {'-' * 68}")
        for _, r in preds.iterrows():
            game_str = f"{r.get('away_team','?')} @ {r.get('home_team','?')}"[:38]
            model_spread = r.get("final_spread", r.get("ensemble_spread", np.nan))
            mkt_spread   = r.get("market_spread", r.get("home_spread", np.nan))
            edge = (model_spread - (-mkt_spread)) if pd.notna(model_spread) and pd.notna(mkt_spread) else np.nan
            win_pct = r.get("ensemble_win_prob_cal", r.get("ensemble_win_prob", np.nan))
            print(
                f"  {game_str:<40} "
                f"{model_spread:+.1f}{'':5}" if pd.notna(model_spread) else f"  {game_str:<40} {'N/A':<10}",
                end="",
            )
            print(
                f"{mkt_spread:+.1f}{'':3}" if pd.notna(mkt_spread) else f"{'N/A':<8}",
                end="",
            )
            print(
                f"{edge:+.1f}{'':3}" if pd.notna(edge) else f"{'N/A':<8}",
                end="",
            )
            print(f"  {win_pct:.1%}" if pd.notna(win_pct) else "  N/A")

    if not bets.empty:
        tier1 = bets[bets["tier"] == "Tier 1"]
        tier2 = bets[bets["tier"] == "Tier 2"]
        print(f"\n  {'=' * 70}")
        print(f"  RECOMMENDED BETS")
        print(f"  {'=' * 70}")
        print(f"  Tier 1: {len(tier1)} | Tier 2: {len(tier2)}")

        for _, b in bets.head(10).iterrows():
            side_str = f"{b.get('bet_side','?').title()} {b.get('bet_type','?')}"
            home = b.get("home_team", "?")
            away = b.get("away_team", "?")
            game_str = f"{away} @ {home}"[:30]
            print(
                f"\n  [{b.get('tier','?')}] {game_str:<32} {side_str:<18}"
                f"  Edge: {b.get('edge', 0):+.1f}  "
                f"Prob: {b.get('probability', 0):.1%}  "
                f"EV: {b.get('ev', 0):+.3f}"
            )
    else:
        print("\n  No bets meet thresholds today.")

    print(f"\n{'=' * 70}\n")


def main():
    args = parse_args()
    game_date = date.fromisoformat(args.date)

    # ── Load historical data ──────────────────────────────────────────────────
    hist_games = load_historical_team_games(CURRENT_SEASON)

    # ── Fetch today's games ───────────────────────────────────────────────────
    today_games = fetch_today_games(game_date)
    odds        = fetch_today_odds()

    if today_games.empty:
        logger.info("No games scheduled for %s", game_date)
        return

    # ── Load models ───────────────────────────────────────────────────────────
    models = load_models()
    if not models:
        logger.warning("No trained models found. Run train_models.py first.")

    # ── Build predictions ─────────────────────────────────────────────────────
    predictions = build_predictions(today_games, hist_games, odds, models, game_date)

    if predictions.empty:
        logger.warning("No predictions generated.")
        return

    # ── Edge calculation ──────────────────────────────────────────────────────
    ec = EdgeCalculator()
    edges = ec.compute_edges(predictions, odds if not odds.empty else None)

    # ── Bet selection ─────────────────────────────────────────────────────────
    selector = BetSelector()
    bets     = selector.select(edges)

    # ── Output ───────────────────────────────────────────────────────────────
    date_str = game_date.isoformat()
    pred_path = args.output or str(PREDICTIONS_DIR / f"predictions_{date_str}.csv")
    bets_path = str(PREDICTIONS_DIR / f"bets_{date_str}.csv")

    predictions.to_csv(pred_path, index=False)
    logger.info("Predictions → %s", pred_path)

    if not bets.empty:
        bets.to_csv(bets_path, index=False)
        logger.info("Bets → %s", bets_path)

    # ── Console summary ───────────────────────────────────────────────────────
    print_daily_summary(predictions, bets, game_date)


if __name__ == "__main__":
    main()
