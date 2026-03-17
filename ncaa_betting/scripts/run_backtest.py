#!/usr/bin/env python3
"""
Backtesting Script.

Runs rolling time-series backtesting and produces full performance reports.

Usage:
    python scripts/run_backtest.py [--seasons 2024 2025 2026]
                                   [--window-days 60] [--step-days 7]
                                   [--output-prefix backtest_v1]

Outputs:
    outputs/backtests/{prefix}_predictions.parquet
    outputs/backtests/{prefix}_bets.parquet
    outputs/backtests/{prefix}_metrics.json
    outputs/backtests/{prefix}_report.txt
    outputs/visualizations/{prefix}_*.png
"""

import argparse
import json
import sys
from pathlib import Path
from datetime import date

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

import pandas as pd
import numpy as np

from config.settings import TRAINING_SEASONS, RAW_DIR, BACKTESTS_DIR, VISUALIZATIONS_DIR
from src.backtesting.backtester import Backtester
from src.backtesting.metrics import BacktestMetrics
from src.utils.logging_config import get_logger

logger = get_logger("run_backtest")


def parse_args():
    p = argparse.ArgumentParser(description="Run NCAA betting model backtest")
    p.add_argument("--seasons", nargs="+", type=int, default=TRAINING_SEASONS[-2:])
    p.add_argument("--window-days", type=int, default=60)
    p.add_argument("--step-days",   type=int, default=7)
    p.add_argument("--backend",     default="auto",
                   choices=["auto", "xgboost", "lightgbm", "catboost", "ridge"])
    p.add_argument("--output-prefix", default="backtest")
    p.add_argument("--plot", action="store_true", help="Generate visualization plots")
    return p.parse_args()


def load_data(seasons: list[int]) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Load team-games, game-rows, and odds."""
    team_games_list, game_rows_list, odds_list = [], [], []

    for s in seasons:
        tg_path = RAW_DIR / f"team_games_{s}.parquet"
        gr_path = RAW_DIR / f"espn_games_{s}.parquet"

        if tg_path.exists():
            df = pd.read_parquet(tg_path)
            df["season"] = s
            team_games_list.append(df)
        else:
            logger.warning("Missing: %s (run ingest_data.py)", tg_path)

        if gr_path.exists():
            df = pd.read_parquet(gr_path)
            df["season"] = s
            game_rows_list.append(df)

    # Odds
    import glob
    for f in sorted(Path(RAW_DIR).glob("odds_*.parquet")):
        odds_list.append(pd.read_parquet(f))

    team_games = pd.concat(team_games_list, ignore_index=True) if team_games_list else pd.DataFrame()
    game_rows  = pd.concat(game_rows_list,  ignore_index=True) if game_rows_list  else pd.DataFrame()
    odds       = pd.concat(odds_list,       ignore_index=True) if odds_list       else pd.DataFrame()

    if not game_rows.empty:
        game_rows["date"] = pd.to_datetime(game_rows["date"]).dt.date

    return team_games, game_rows, odds


def generate_plots(results: dict, prefix: str):
    """Generate standard backtesting visualizations."""
    try:
        import matplotlib.pyplot as plt
        import matplotlib.ticker as mtick
    except ImportError:
        logger.warning("matplotlib not available – skipping plots")
        return

    bets_df = results.get("bets", pd.DataFrame())
    if bets_df.empty:
        logger.info("No bets data for plotting")
        return

    fig, axes = plt.subplots(2, 2, figsize=(14, 10))
    fig.suptitle("NCAA Betting Model Backtest Results", fontsize=14, fontweight="bold")

    # ── 1. Cumulative units over time ─────────────────────────────────────────
    ax = axes[0, 0]
    if "date" in bets_df.columns:
        bets_sorted = bets_df.sort_values("date").copy()

        def unit_result(row):
            result_col = {"spread": "actual_cover", "total": "actual_over", "moneyline": "actual_win"}.get(
                row.get("bet_type", ""), None
            )
            if result_col is None or result_col not in row.index:
                return 0.0
            r = row.get(result_col)
            if pd.isna(r):
                return 0.0
            return (100 / 110) if r else -1.0

        bets_sorted["unit_result"] = bets_sorted.apply(unit_result, axis=1)
        bets_sorted["cumulative_units"] = bets_sorted["unit_result"].cumsum()
        ax.plot(pd.to_datetime(bets_sorted["date"]), bets_sorted["cumulative_units"],
                color="steelblue", linewidth=1.5)
        ax.axhline(0, color="black", linewidth=0.8, linestyle="--")
        ax.set_title("Cumulative Units Won")
        ax.set_ylabel("Units")
        ax.grid(True, alpha=0.3)

    # ── 2. ROI by edge bucket ─────────────────────────────────────────────────
    ax = axes[0, 1]
    seg = results.get("metrics", {}).get("by_edge", pd.DataFrame())
    if not seg.empty and "edge_bucket" in seg.columns:
        ax.bar(seg["edge_bucket"].astype(str), seg["roi"] * 100, color="coral", alpha=0.8)
        ax.axhline(0, color="black", linewidth=0.8, linestyle="--")
        ax.set_title("ROI by Edge Bucket")
        ax.set_ylabel("ROI (%)")
        ax.yaxis.set_major_formatter(mtick.PercentFormatter())
        ax.grid(True, alpha=0.3, axis="y")

    # ── 3. Monthly ROI ────────────────────────────────────────────────────────
    ax = axes[1, 0]
    monthly = results.get("metrics", {}).get("by_month", pd.DataFrame())
    if not monthly.empty:
        ax.bar(monthly["month"].astype(str), monthly["roi"] * 100, color="mediumseagreen", alpha=0.8)
        ax.axhline(0, color="black", linewidth=0.8, linestyle="--")
        ax.set_title("Monthly ROI")
        ax.set_ylabel("ROI (%)")
        ax.yaxis.set_major_formatter(mtick.PercentFormatter())
        ax.tick_params(axis="x", rotation=45)
        ax.grid(True, alpha=0.3, axis="y")

    # ── 4. Calibration curve (win prob) ──────────────────────────────────────
    ax = axes[1, 1]
    preds_df = results.get("predictions", pd.DataFrame())
    if not preds_df.empty and "ensemble_win_prob" in preds_df.columns and "target_home_win" in preds_df.columns:
        sub = preds_df.dropna(subset=["ensemble_win_prob", "target_home_win"])
        if len(sub) > 10:
            bins = np.linspace(0, 1, 11)
            pred_means, actual_rates = [], []
            for i in range(len(bins) - 1):
                mask = (sub["ensemble_win_prob"] >= bins[i]) & (sub["ensemble_win_prob"] < bins[i + 1])
                if mask.sum() > 5:
                    pred_means.append(sub.loc[mask, "ensemble_win_prob"].mean())
                    actual_rates.append(sub.loc[mask, "target_home_win"].mean())
            if pred_means:
                ax.scatter(pred_means, actual_rates, color="purple", zorder=3)
                ax.plot(pred_means, actual_rates, color="purple", alpha=0.6)
                ax.plot([0, 1], [0, 1], "k--", linewidth=0.8, label="Perfect cal.")
                ax.set_title("Win Probability Calibration")
                ax.set_xlabel("Predicted Probability")
                ax.set_ylabel("Actual Win Rate")
                ax.legend()
                ax.grid(True, alpha=0.3)

    plt.tight_layout()
    plot_path = VISUALIZATIONS_DIR / f"{prefix}_backtest.png"
    plt.savefig(plot_path, dpi=150, bbox_inches="tight")
    plt.close()
    logger.info("Plots saved → %s", plot_path)


def write_report(results: dict, prefix: str):
    """Write a human-readable text report."""
    report_path = BACKTESTS_DIR / f"{prefix}_report.txt"
    metrics = results.get("metrics", {})
    betting = metrics.get("betting", {})
    predictive = metrics.get("predictive", {})

    lines = [
        "=" * 70,
        f"NCAA BASKETBALL BETTING MODEL — BACKTEST REPORT",
        "=" * 70,
        "",
        "OVERALL BETTING PERFORMANCE",
        "-" * 40,
    ]
    for k, v in betting.items():
        lines.append(f"  {k:<30} {v}")

    lines += ["", "PREDICTIVE ACCURACY", "-" * 40]
    for k, v in predictive.items():
        lines.append(f"  {k:<30} {v}")

    # Segmented
    for seg_name, seg_key in [("BY EDGE BUCKET", "by_edge"), ("BY TIER", "by_tier"), ("BY MONTH", "by_month")]:
        seg = metrics.get(seg_key, pd.DataFrame())
        if not isinstance(seg, pd.DataFrame) or seg.empty:
            continue
        lines += ["", seg_name, "-" * 40]
        lines.append(seg.to_string(index=False))

    report_text = "\n".join(lines)
    report_path.write_text(report_text)
    logger.info("Report → %s", report_path)
    print(report_text)


def main():
    args = parse_args()
    logger.info("Backtest: seasons=%s, window=%dd, step=%dd", args.seasons, args.window_days, args.step_days)

    # ── Load data ─────────────────────────────────────────────────────────────
    team_games, game_rows, odds = load_data(args.seasons)
    logger.info("Data: %d team-game rows, %d game rows", len(team_games), len(game_rows))

    if game_rows.empty:
        logger.error("No game data found for backtesting. Run ingest_data.py first.")
        return

    # ── Run backtest ──────────────────────────────────────────────────────────
    backtester = Backtester(backend=args.backend)
    results = backtester.run(
        team_games=team_games,
        games=game_rows,
        odds=odds if not odds.empty else None,
        window_days=args.window_days,
        step_days=args.step_days,
    )

    # ── Save outputs ──────────────────────────────────────────────────────────
    prefix = args.output_prefix

    preds_path = BACKTESTS_DIR / f"{prefix}_predictions.parquet"
    bets_path  = BACKTESTS_DIR / f"{prefix}_bets.parquet"

    if not results["predictions"].empty:
        results["predictions"].to_parquet(preds_path, index=False)
        logger.info("Predictions → %s (%d rows)", preds_path, len(results["predictions"]))

    if not results["bets"].empty:
        results["bets"].to_parquet(bets_path, index=False)
        logger.info("Bets → %s (%d rows)", bets_path, len(results["bets"]))

    # Metrics JSON
    def _serialize(obj):
        if isinstance(obj, pd.DataFrame):
            return obj.to_dict(orient="records")
        if isinstance(obj, (np.integer,)):
            return int(obj)
        if isinstance(obj, (np.floating,)):
            return float(obj)
        return str(obj)

    metrics_path = BACKTESTS_DIR / f"{prefix}_metrics.json"
    with open(metrics_path, "w") as f:
        json.dump(results["metrics"], f, indent=2, default=_serialize)
    logger.info("Metrics → %s", metrics_path)

    # ── Write report ──────────────────────────────────────────────────────────
    write_report(results, prefix)

    # ── Plots ─────────────────────────────────────────────────────────────────
    if args.plot:
        generate_plots(results, prefix)

    logger.info("Backtest complete.")


if __name__ == "__main__":
    main()
