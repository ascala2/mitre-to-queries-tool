#!/usr/bin/env python3
"""
Model Training Script.

Trains all model components on historical data and saves models to disk.

Steps:
  1. Load team-game data for all training seasons
  2. Feature engineering
  3. Train power ratings + Elo (no-save, refit at prediction time)
  4. Train ML model suite (saved as joblib files)
  5. Calibrate win probability model
  6. Fit ensemble weights on validation split

Usage:
    python scripts/train_models.py [--seasons 2022 2023 2024 2025 2026]
                                   [--backend auto|xgboost|lightgbm|catboost]
                                   [--eval]

Outputs:
    data/models/spread_model.joblib
    data/models/total_model.joblib
    data/models/win_prob_model.joblib
    data/models/cover_model.joblib
    data/models/over_model.joblib
    data/models/win_prob_calibrator.joblib
"""

import argparse
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

import pandas as pd
import numpy as np

from config.settings import (
    CURRENT_SEASON, TRAINING_SEASONS, RAW_DIR, MODELS_DIR, PROCESSED_DIR
)
from src.data.processors.feature_engineer import FeatureEngineer
from src.models.power_ratings import PowerRatings
from src.models.elo_ratings import EloRatings
from src.models.ml_models import ModelSuite
from src.models.ensemble import EnsembleModel
from src.models.calibration import ProbabilityCalibrator
from src.utils.logging_config import get_logger

logger = get_logger("train_models")


def parse_args():
    p = argparse.ArgumentParser(description="Train NCAA betting models")
    p.add_argument("--seasons", nargs="+", type=int, default=TRAINING_SEASONS)
    p.add_argument("--backend", default="auto",
                   choices=["auto", "xgboost", "lightgbm", "catboost", "ridge"])
    p.add_argument("--eval", action="store_true", help="Print evaluation metrics")
    p.add_argument("--val-fraction", type=float, default=0.15,
                   help="Fraction of data for validation (from the end)")
    return p.parse_args()


def load_team_games(seasons: list[int]) -> pd.DataFrame:
    """Load and concatenate team-game DataFrames for all seasons."""
    frames = []
    for s in seasons:
        path = RAW_DIR / f"team_games_{s}.parquet"
        if path.exists():
            df = pd.read_parquet(path)
            df["season"] = s
            frames.append(df)
            logger.info("Loaded %d team-game rows for season %d", len(df), s)
        else:
            logger.warning("team_games_%d.parquet not found – run ingest_data.py first", s)
    if not frames:
        raise FileNotFoundError("No team-game data found. Run: python scripts/ingest_data.py --historical")
    return pd.concat(frames, ignore_index=True)


def load_game_rows(seasons: list[int]) -> pd.DataFrame:
    """Load game-level data (one row per game with results)."""
    frames = []
    for s in seasons:
        path = RAW_DIR / f"espn_games_{s}.parquet"
        if path.exists():
            frames.append(pd.read_parquet(path))
    if not frames:
        return pd.DataFrame()
    df = pd.concat(frames, ignore_index=True)
    df["date"] = pd.to_datetime(df["date"]).dt.date
    return df.sort_values("date").reset_index(drop=True)


def load_odds(seasons: list[int]) -> pd.DataFrame:
    """Load all available odds files for the training seasons."""
    import glob
    frames = []
    for f in sorted(Path(RAW_DIR).glob("odds_*.parquet")):
        frames.append(pd.read_parquet(f))
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


def main():
    args = parse_args()
    logger.info("Training seasons: %s | backend: %s", args.seasons, args.backend)

    # ── Load data ─────────────────────────────────────────────────────────────
    team_games = load_team_games(args.seasons)
    game_rows  = load_game_rows(args.seasons)
    odds       = load_odds(args.seasons)

    logger.info("Total team-game rows: %d", len(team_games))
    logger.info("Total game rows: %d", len(game_rows))

    # ── Feature engineering ───────────────────────────────────────────────────
    logger.info("Running feature engineering...")
    fe = FeatureEngineer()
    team_games_feat = fe.fit_transform(team_games)

    # Save enriched team-games
    feat_path = PROCESSED_DIR / "team_games_with_features.parquet"
    team_games_feat.to_parquet(feat_path, index=False)
    logger.info("Feature-enriched team-game data → %s", feat_path)

    # Build matchup feature matrix
    logger.info("Building matchup feature matrix...")
    feature_df = fe.build_matchup_matrix(
        games_df=game_rows,
        team_games=team_games_feat,
        odds_df=odds if not odds.empty else None,
    )

    # Save feature matrix
    feat_matrix_path = PROCESSED_DIR / "feature_matrix.parquet"
    feature_df.to_parquet(feat_matrix_path, index=False)
    logger.info("Feature matrix (%d × %d) → %s", *feature_df.shape, feat_matrix_path)

    # ── Train/val split (time-based) ─────────────────────────────────────────
    feature_df = feature_df.sort_values("date").reset_index(drop=True)
    n_val   = max(50, int(len(feature_df) * args.val_fraction))
    train_df = feature_df.iloc[:-n_val].copy()
    val_df   = feature_df.iloc[-n_val:].copy()

    logger.info("Train: %d rows | Val: %d rows", len(train_df), len(val_df))

    # ── Power ratings ─────────────────────────────────────────────────────────
    logger.info("Fitting power ratings...")
    pr = PowerRatings()
    pr_team_games = team_games[["team", "opponent", "date", "off_eff", "def_eff", "tempo", "season"]].dropna(
        subset=["off_eff", "def_eff"]
    ) if "off_eff" in team_games.columns else pd.DataFrame()

    if not pr_team_games.empty:
        pr.fit(pr_team_games)
        ratings = pr.get_ratings()
        ratings_path = MODELS_DIR / "power_ratings.parquet"
        ratings.to_parquet(ratings_path, index=False)
        logger.info("Power ratings: %d teams → %s", len(ratings), ratings_path)

    # ── Elo ratings ───────────────────────────────────────────────────────────
    logger.info("Fitting Elo ratings...")
    elo = EloRatings()
    elo_games = team_games[["team", "opponent", "date", "win", "margin", "site", "season"]].dropna(subset=["win"]) if "win" in team_games.columns else pd.DataFrame()
    if not elo_games.empty:
        elo.fit(elo_games)
        elo_df = elo.get_ratings()
        elo_path = MODELS_DIR / "elo_ratings.parquet"
        elo_df.to_parquet(elo_path, index=False)
        logger.info("Elo ratings: %d teams → %s", len(elo_df), elo_path)

    # ── ML model suite ────────────────────────────────────────────────────────
    logger.info("Training ML models (backend=%s)...", args.backend)
    suite = ModelSuite(backend=args.backend)
    suite.fit(train_df)
    suite.save()
    logger.info("ML models saved to %s", MODELS_DIR)

    # ── Calibration ───────────────────────────────────────────────────────────
    if suite.win_prob_model.is_fitted and "target_home_win" in val_df.columns:
        logger.info("Calibrating win probability model...")
        val_probs   = suite.win_prob_model.predict(val_df)
        val_actuals = val_df["target_home_win"].values
        valid_mask  = ~np.isnan(val_actuals)

        calibrator = ProbabilityCalibrator()
        calibrator.fit(val_probs[valid_mask], val_actuals[valid_mask])
        calibrator.save("win_prob_calibrator")
        logger.info("Win prob calibrator saved.")

        # Calibration report
        cal_report = calibrator.calibration_report(val_probs[valid_mask], val_actuals[valid_mask])
        logger.info("Calibration ECE: %.4f → %.4f",
                    cal_report.get("ece_raw", 0), cal_report.get("ece_calibrated", 0))

    # ── Ensemble weights ─────────────────────────────────────────────────────
    logger.info("Fitting ensemble weights on validation set...")
    val_preds = suite.predict(val_df)
    if not val_preds.empty:
        # Add power rating predictions to val set for ensemble fitting
        ens = EnsembleModel()
        ens.fit_weights(val_preds)
        # Save ensemble weights
        import joblib
        joblib.dump(ens, str(MODELS_DIR / "ensemble_weights.joblib"))
        logger.info("Ensemble weights saved.")

    # ── Evaluation ────────────────────────────────────────────────────────────
    if args.eval and suite.spread_model.is_fitted:
        logger.info("=== Validation Metrics ===")
        val_metrics = suite.evaluate_all(val_df)
        for model_name, m in val_metrics.items():
            logger.info("%s: %s", model_name, m)

    logger.info("Training complete.")


if __name__ == "__main__":
    main()
