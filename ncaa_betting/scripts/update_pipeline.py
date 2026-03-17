#!/usr/bin/env python3
"""
Daily Update Pipeline.

Runs the full pipeline in sequence:
  1. Ingest new game data (incremental)
  2. Fetch today's odds
  3. Re-train models if new data is available
  4. Generate today's predictions and bet recommendations
  5. Save outputs

Designed to be run as a daily cron job.

Usage:
    python scripts/update_pipeline.py [--date 2026-03-17] [--skip-train]
                                       [--no-plot]

Cron example (daily at 8 AM):
    0 8 * * * cd /path/to/ncaa_betting && python scripts/update_pipeline.py
"""

import argparse
import subprocess
import sys
from pathlib import Path
from datetime import date, timedelta

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

from config.settings import CURRENT_SEASON, MODELS_DIR, RAW_DIR
from src.utils.logging_config import get_logger

logger = get_logger("update_pipeline")


def parse_args():
    p = argparse.ArgumentParser(description="Run daily NCAA betting pipeline")
    p.add_argument("--date", default=date.today().isoformat())
    p.add_argument("--skip-train", action="store_true",
                   help="Skip re-training (use existing models)")
    p.add_argument("--no-plot", action="store_true",
                   help="Skip generating plots")
    p.add_argument("--backend", default="auto")
    return p.parse_args()


def run_step(name: str, cmd: list[str]) -> bool:
    """Run a pipeline step and return True on success."""
    logger.info("─── %s ───", name)
    result = subprocess.run(cmd, capture_output=False)
    if result.returncode != 0:
        logger.error("FAILED: %s (exit code %d)", name, result.returncode)
        return False
    logger.info("✓ %s complete", name)
    return True


def models_exist() -> bool:
    """Check if trained models exist on disk."""
    model_files = ["spread_model.joblib", "total_model.joblib", "win_prob_model.joblib"]
    return all((MODELS_DIR / f).exists() for f in model_files)


def main():
    args = parse_args()
    game_date = args.date
    python = sys.executable
    scripts = PROJECT_ROOT / "scripts"

    logger.info("=" * 60)
    logger.info("NCAA BETTING DAILY UPDATE — %s", game_date)
    logger.info("=" * 60)

    # ── Step 1: Ingest data ───────────────────────────────────────────────────
    success = run_step(
        "Ingest Data",
        [python, str(scripts / "ingest_data.py"),
         "--season", str(CURRENT_SEASON),
         "--source", "all"],
    )
    if not success:
        logger.warning("Data ingestion failed – continuing with existing data")

    # ── Step 2: (Re-)train models ─────────────────────────────────────────────
    if not args.skip_train:
        if not models_exist():
            logger.info("No trained models found – running full training")
            run_step(
                "Train Models (full)",
                [python, str(scripts / "train_models.py"),
                 "--backend", args.backend,
                 "--historical"],   # would need ingest --historical first
            )
        else:
            # Incremental re-train: retrain only if today's data was new
            espn_path = RAW_DIR / f"espn_games_{CURRENT_SEASON}.parquet"
            if espn_path.exists():
                import pandas as pd
                games = pd.read_parquet(espn_path)
                if not games.empty:
                    last_date = pd.to_datetime(games["date"]).max().date()
                    if last_date >= (date.today() - timedelta(days=2)):
                        run_step(
                            "Train Models (incremental)",
                            [python, str(scripts / "train_models.py"),
                             "--backend", args.backend,
                             "--val-fraction", "0.15"],
                        )
    else:
        logger.info("Skipping model training (--skip-train)")

    # ── Step 3: Generate predictions ─────────────────────────────────────────
    run_step(
        "Generate Predictions",
        [python, str(scripts / "predict_today.py"),
         "--date", game_date],
    )

    logger.info("=" * 60)
    logger.info("Pipeline complete for %s", game_date)
    logger.info("=" * 60)


if __name__ == "__main__":
    main()
