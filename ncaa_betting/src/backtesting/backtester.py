"""
Rolling Backtester.

Performs time-series cross-validation with no leakage:
  - Trains on all data before a cutoff date
  - Predicts on the next window of games
  - Rolls forward

Key design decisions:
  - Rolling window (not expanding) to test recent-season performance
  - Expanding window option for final production model training
  - Bets are resolved against actual results
  - CLV tracking where closing lines are available

Outputs:
  - predictions_df:  all historical out-of-sample predictions
  - bets_df:         all recommended bets with results
  - metrics_df:      rolling performance metrics
"""

from __future__ import annotations

from copy import deepcopy
from datetime import date, timedelta
from typing import Optional, List

import pandas as pd
import numpy as np

from config.settings import (
    VAL_SPLIT_GAMES,
    SPREAD_EDGE_MIN_T2,
    TOTAL_EDGE_MIN_T2,
)
from src.data.processors.feature_engineer import FeatureEngineer
from src.models.power_ratings import PowerRatings
from src.models.elo_ratings import EloRatings
from src.models.ml_models import ModelSuite
from src.models.simulation import GameSimulator
from src.models.ensemble import EnsembleModel
from src.models.calibration import ProbabilityCalibrator
from src.betting.edge_calculator import EdgeCalculator
from src.betting.bet_selector import BetSelector
from src.backtesting.metrics import BacktestMetrics
from src.utils.logging_config import get_logger

logger = get_logger(__name__)


class Backtester:
    """
    Rolling time-series backtester for the full prediction pipeline.

    Usage:
        bt = Backtester()
        results = bt.run(
            team_games=team_games_df,
            games=games_df,
            odds=odds_df,
            window_days=30,
            step_days=7,
        )
    """

    def __init__(self, backend: str = "auto", n_simulations: int = 5000):
        self.backend        = backend
        self.n_simulations  = n_simulations
        self.feat_engineer  = FeatureEngineer()
        self.power_ratings  = PowerRatings()
        self.elo            = EloRatings()
        self.suite          = ModelSuite(backend)
        self.simulator      = GameSimulator(n_iterations=n_simulations)
        self.ensemble       = EnsembleModel()
        self.calibrator     = ProbabilityCalibrator()
        self.edge_calc      = EdgeCalculator()
        self.bet_selector   = BetSelector()
        self.metrics_engine = BacktestMetrics()

    def run(
        self,
        team_games: pd.DataFrame,
        games: pd.DataFrame,
        odds: Optional[pd.DataFrame] = None,
        window_days: int = 60,
        step_days: int = 7,
        min_train_games: int = 300,
    ) -> dict:
        """
        Run rolling backtesting.

        team_games: team-game-level DataFrame (from GameProcessor)
        games:      game-level DataFrame (one row per game, with results)
        odds:       optional market lines DataFrame
        window_days: training window in days
        step_days:   how far forward to step each fold
        min_train_games: minimum games in training window

        Returns dict with: predictions, bets, metrics, summary
        """
        games = games.copy().sort_values("date").reset_index(drop=True)
        games["date"] = pd.to_datetime(games["date"]).dt.date

        if games.empty or len(games) < min_train_games:
            logger.warning("Not enough games for backtesting (%d)", len(games))
            return {"predictions": pd.DataFrame(), "bets": pd.DataFrame(), "metrics": {}}

        all_dates = sorted(games["date"].unique())
        start_idx = min_train_games
        if start_idx >= len(all_dates):
            start_idx = len(all_dates) // 2

        cutoff_date = all_dates[start_idx]
        end_date    = all_dates[-1]

        all_predictions = []
        all_bets        = []

        fold = 0
        while cutoff_date < end_date:
            fold += 1
            window_start = cutoff_date - timedelta(days=window_days)
            window_end   = min(cutoff_date + timedelta(days=step_days - 1), end_date)

            logger.info("Fold %d: train → %s, predict %s → %s",
                        fold, cutoff_date, cutoff_date, window_end)

            # Training data
            train_games = team_games[team_games["date"] < cutoff_date].copy()
            train_game_rows = games[games["date"] < cutoff_date].copy()

            if len(train_games) < min_train_games:
                cutoff_date += timedelta(days=step_days)
                continue

            # Test games (the window we're predicting into)
            test_games = games[
                (games["date"] >= cutoff_date) & (games["date"] <= window_end)
            ].copy()

            if test_games.empty:
                cutoff_date += timedelta(days=step_days)
                continue

            # Train pipeline on training data
            try:
                preds_df = self._train_and_predict(
                    train_team_games=train_games,
                    train_game_rows=train_game_rows,
                    test_games=test_games,
                    odds=odds,
                )
            except Exception as e:  # noqa: BLE001
                logger.error("Fold %d training failed: %s", fold, e)
                cutoff_date += timedelta(days=step_days)
                continue

            if preds_df.empty:
                cutoff_date += timedelta(days=step_days)
                continue

            # Compute edges
            edges_df = self.edge_calc.compute_edges(preds_df, odds)

            # Resolve bets against actual results
            bets_df = self.bet_selector.select(edges_df)
            if not bets_df.empty:
                bets_df = self._resolve_bets(bets_df, test_games)
                all_bets.append(bets_df)

            all_predictions.append(preds_df)
            cutoff_date += timedelta(days=step_days)

        # Combine
        predictions_all = pd.concat(all_predictions, ignore_index=True) if all_predictions else pd.DataFrame()
        bets_all        = pd.concat(all_bets,        ignore_index=True) if all_bets        else pd.DataFrame()

        # Metrics
        metrics = self.metrics_engine.compute_all(bets_all, predictions_all)

        logger.info(
            "Backtest complete. %d predictions, %d bets.",
            len(predictions_all), len(bets_all),
        )

        return {
            "predictions": predictions_all,
            "bets":        bets_all,
            "metrics":     metrics,
            "summary":     self.metrics_engine.summary_table(metrics),
        }

    # ─── Single fold: train + predict ────────────────────────────────────────

    def _train_and_predict(
        self,
        train_team_games: pd.DataFrame,
        train_game_rows: pd.DataFrame,
        test_games: pd.DataFrame,
        odds: Optional[pd.DataFrame],
    ) -> pd.DataFrame:
        """Train all components on training data, then predict test games."""

        # 1. Feature engineering (no leakage – uses only train data)
        fe = FeatureEngineer()
        train_team_games_feat = fe.fit_transform(train_team_games)

        # Build training feature matrix
        train_features = fe.build_matchup_matrix(train_game_rows, train_team_games_feat)

        # 2. Power ratings and Elo
        pr = PowerRatings().fit(train_team_games)
        elo = EloRatings().fit(train_team_games)

        # 3. ML model suite
        suite = ModelSuite(self.backend)
        if len(train_features) >= 50:
            suite.fit(train_features)

        # 4. Build test features
        test_features = fe.build_matchup_matrix(test_games, train_team_games_feat, odds)

        if test_features.empty:
            return pd.DataFrame()

        # 5. ML predictions
        ml_preds = suite.predict(test_features) if suite.spread_model.is_fitted else pd.DataFrame()

        # 6. Power ratings predictions
        pr_rows = []
        for _, g in test_games.iterrows():
            pred = pr.predict_margin(
                g.get("home_team", ""), g.get("away_team", ""),
                site=g.get("site", "home"),
            )
            pr_rows.append({
                "game_id":      g.get("game_id"),
                "power_spread": pred["projected_margin"],
                "power_total":  pred["projected_total"],
                "power_win_prob": pred["home_win_prob"],
            })
        pr_df = pd.DataFrame(pr_rows)

        # 7. Elo predictions
        elo_rows = []
        for _, g in test_games.iterrows():
            wp = elo.win_probability(
                g.get("home_team", ""), g.get("away_team", ""),
                site=g.get("site", "home"),
            )
            elo_rows.append({"game_id": g.get("game_id"), "elo_win_prob": wp})
        elo_df = pd.DataFrame(elo_rows)

        # 8. Simulation predictions
        sim_rows = []
        for _, g in test_games.iterrows():
            home_r = pr.get_team_rating(g.get("home_team", ""))
            away_r = pr.get_team_rating(g.get("away_team", ""))
            if home_r is None or away_r is None:
                continue
            game_odds = None
            if odds is not None and "game_id" in odds.columns:
                mask = odds["game_id"] == g.get("game_id")
                if mask.any():
                    game_odds = odds[mask].iloc[0]

            sim_result = self.simulator.simulate(
                home_adj_off   = float(home_r.get("adj_off", 100)),
                home_adj_def   = float(home_r.get("adj_def", 100)),
                away_adj_off   = float(away_r.get("adj_off", 100)),
                away_adj_def   = float(away_r.get("adj_def", 100)),
                home_adj_tempo = float(home_r.get("adj_tempo", 68)),
                away_adj_tempo = float(away_r.get("adj_tempo", 68)),
                site           = g.get("site", "home"),
                market_spread  = float(game_odds["home_spread"]) if game_odds is not None and "home_spread" in game_odds else None,
                market_total   = float(game_odds["market_total"]) if game_odds is not None and "market_total" in game_odds else None,
                home_team      = g.get("home_team", ""),
                away_team      = g.get("away_team", ""),
            )
            sim_rows.append({
                "game_id":       g.get("game_id"),
                "sim_spread":    sim_result["sim_margin_mean"],
                "sim_total":     sim_result["sim_total_mean"],
                "sim_win_prob":  sim_result["sim_win_prob"],
                "sim_cover_prob":sim_result.get("sim_cover_prob"),
                "sim_over_prob": sim_result.get("sim_over_prob"),
            })
        sim_df = pd.DataFrame(sim_rows)

        # 9. Merge all predictions
        merged = test_features[["game_id", "date", "home_team", "away_team",
                                  "season", "target_home_win", "target_home_margin",
                                  "target_total"]].copy()

        for df, key in [(ml_preds, "ml"), (pr_df, "pr"), (elo_df, "elo"), (sim_df, "sim")]:
            if df is not None and not df.empty and "game_id" in df.columns:
                merged = merged.merge(df, on="game_id", how="left")

        # Rename ML outputs to component names for ensemble
        if "model_spread" in merged.columns:
            merged["ml_spread"]   = merged["model_spread"]
        if "model_total" in merged.columns:
            merged["ml_total"]    = merged["model_total"]
        if "model_win_prob" in merged.columns:
            merged["ml_win_prob"] = merged["model_win_prob"]

        # Add market lines if available
        if odds is not None and not odds.empty and "game_id" in odds.columns:
            odds_slim = odds[["game_id"] + [c for c in ["home_spread", "market_total", "home_implied_prob"] if c in odds.columns]]
            merged = merged.merge(odds_slim, on="game_id", how="left")
            if "home_spread" in merged.columns:
                merged["market_spread"] = merged["home_spread"]

        # 10. Ensemble blend
        ens = EnsembleModel()
        merged = ens.blend(merged)

        return merged

    # ─── Bet resolution ──────────────────────────────────────────────────────

    def _resolve_bets(self, bets_df: pd.DataFrame, games_df: pd.DataFrame) -> pd.DataFrame:
        """
        Join bets with actual game results to set actual_cover/over/win.
        """
        if games_df.empty or bets_df.empty:
            return bets_df

        results = games_df[["game_id", "home_margin", "total_pts", "home_win"]].copy()
        results.columns = ["game_id", "actual_margin", "actual_total", "actual_home_win"]
        bets_df = bets_df.merge(results, on="game_id", how="left")

        # Cover (home perspective): home covered if actual_margin > -home_spread
        # bet_side='home' means we bet home covers
        def resolve_cover(row):
            if pd.isna(row.get("actual_margin")):
                return np.nan
            if row.get("bet_type") != "spread":
                return np.nan
            mkt_line = row.get("market_line")
            if pd.isna(mkt_line):
                return np.nan
            # market_line is market spread from home's perspective (neg = home fav)
            if row.get("bet_side") == "home":
                return float(row["actual_margin"] > -mkt_line)
            else:  # away
                return float(row["actual_margin"] < -mkt_line)

        def resolve_over(row):
            if pd.isna(row.get("actual_total")):
                return np.nan
            if row.get("bet_type") != "total":
                return np.nan
            mkt_line = row.get("market_line")
            if pd.isna(mkt_line):
                return np.nan
            if row.get("bet_side") == "over":
                return float(row["actual_total"] > mkt_line)
            else:
                return float(row["actual_total"] < mkt_line)

        def resolve_ml(row):
            if pd.isna(row.get("actual_home_win")):
                return np.nan
            if row.get("bet_type") != "moneyline":
                return np.nan
            if row.get("bet_side") == "home":
                return float(row["actual_home_win"])
            else:
                return float(1 - row["actual_home_win"])

        bets_df["actual_cover"] = bets_df.apply(resolve_cover, axis=1)
        bets_df["actual_over"]  = bets_df.apply(resolve_over,  axis=1)
        bets_df["actual_win"]   = bets_df.apply(resolve_ml,    axis=1)

        return bets_df
