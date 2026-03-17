"""
Backtesting Metrics.

Computes all performance metrics for both predictive accuracy and betting P&L.

Predictive metrics:
  - AUC, log loss, Brier score
  - MAE / RMSE for spread and total
  - Calibration error

Betting metrics:
  - ATS win rate
  - O/U win rate
  - ROI
  - Units won (assuming flat unit betting)
  - Max drawdown
  - Sharpe ratio (units)
  - Longest losing streak
  - Closing line value (CLV)

Segmented performance:
  - By edge bucket (0-2, 2-4, 4+)
  - By confidence tier
  - By home/away/neutral
  - By conference/non-conference
  - By month / season phase
"""

from __future__ import annotations

from typing import Optional

import numpy as np
import pandas as pd
from sklearn.metrics import (
    roc_auc_score,
    log_loss,
    mean_absolute_error,
)

from src.utils.logging_config import get_logger

logger = get_logger(__name__)

# Payoff for -110 side bet (win 100 per 110 risked = ~0.909 units per unit win)
BET_PAYOUT  = 100 / 110    # ~0.9091
BET_COST    = 1.0          # 1 unit risked


class BacktestMetrics:
    """Compute comprehensive backtesting performance metrics."""

    def compute_all(
        self,
        bets_df: pd.DataFrame,
        predictions_df: Optional[pd.DataFrame] = None,
    ) -> dict:
        """
        Compute all metrics.

        bets_df must have columns:
          bet_type, bet_side, tier, edge, probability, ev,
          actual_cover (1/0), actual_over (1/0), actual_win (1/0),
          market_line, model_line, date

        predictions_df (optional): raw model predictions with actual targets
          for predictive metrics.
        """
        metrics = {}

        if not bets_df.empty:
            metrics["betting"] = self._betting_metrics(bets_df)
            metrics["by_edge"] = self._segment_by_edge(bets_df)
            metrics["by_tier"] = self._segment_by_tier(bets_df)
            metrics["by_side"] = self._segment_by_side(bets_df)
            metrics["by_month"] = self._segment_by_month(bets_df)

        if predictions_df is not None and not predictions_df.empty:
            metrics["predictive"] = self._predictive_metrics(predictions_df)

        return metrics

    # ─── Betting P&L ─────────────────────────────────────────────────────────

    def _betting_metrics(self, df: pd.DataFrame) -> dict:
        """Overall betting performance."""
        spread_bets = df[df["bet_type"] == "spread"].copy()
        total_bets  = df[df["bet_type"] == "total"].copy()
        ml_bets     = df[df["bet_type"] == "moneyline"].copy()
        all_bets    = df.copy()

        result = {
            "total_bets":       int(len(all_bets)),
            "spread_bets":      int(len(spread_bets)),
            "total_bets_count": int(len(total_bets)),
            "ml_bets":          int(len(ml_bets)),
        }

        # ATS
        if not spread_bets.empty and "actual_cover" in spread_bets.columns:
            result.update(self._ats_metrics(spread_bets, "actual_cover", label="ats"))

        # O/U
        if not total_bets.empty and "actual_over" in total_bets.columns:
            over_bets  = total_bets[total_bets["bet_side"] == "over"]
            under_bets = total_bets[total_bets["bet_side"] == "under"]
            if not over_bets.empty:
                result.update(self._ats_metrics(over_bets,  "actual_over",  label="over"))
            if not under_bets.empty:
                result.update(self._ats_metrics(under_bets, "actual_under", label="under"))

        # Overall ROI (flat unit)
        won_units  = sum(self._unit_result(r) for _, r in all_bets.iterrows() if self._has_result(r))
        total_wags = sum(BET_COST for _, r in all_bets.iterrows() if self._has_result(r))
        roi = won_units / total_wags if total_wags > 0 else 0
        result["units_won"]    = round(float(won_units), 3)
        result["total_wagered"]= round(float(total_wags), 2)
        result["roi"]          = round(float(roi), 4)

        # Drawdown / Sharpe
        equity_curve = self._equity_curve(all_bets)
        if len(equity_curve) > 1:
            result["max_drawdown"]      = round(float(self._max_drawdown(equity_curve)), 3)
            result["sharpe_ratio"]      = round(float(self._sharpe(equity_curve)), 4)
            result["longest_loss_streak"] = int(self._longest_streak(equity_curve, losing=True))
            result["longest_win_streak"]  = int(self._longest_streak(equity_curve, losing=False))

        # Average edge
        if "edge" in all_bets.columns:
            result["avg_edge"] = round(float(all_bets["edge"].mean()), 3)

        # CLV proxy (if closing line available)
        if "market_line" in all_bets.columns and "closing_line" in all_bets.columns:
            clv = (all_bets["closing_line"] - all_bets["market_line"]).mean()
            result["avg_clv"] = round(float(clv), 3)

        return result

    @staticmethod
    def _ats_metrics(df: pd.DataFrame, result_col: str, label: str) -> dict:
        if result_col not in df.columns:
            return {}
        valid = df[df[result_col].notna()]
        if valid.empty:
            return {}
        wins = int(valid[result_col].sum())
        total = len(valid)
        rate = wins / total
        units = wins * BET_PAYOUT - (total - wins)
        roi = units / total
        return {
            f"{label}_wins":   wins,
            f"{label}_total":  total,
            f"{label}_rate":   round(rate, 4),
            f"{label}_units":  round(float(units), 3),
            f"{label}_roi":    round(float(roi), 4),
        }

    @staticmethod
    def _unit_result(row: pd.Series) -> float:
        """Return units gained/lost for one bet."""
        result_col = {"spread": "actual_cover", "total": "actual_over", "moneyline": "actual_win"}.get(
            row.get("bet_type", ""), None
        )
        if result_col is None:
            return 0.0
        result = row.get(result_col)
        if pd.isna(result):
            return 0.0
        return BET_PAYOUT if result else -BET_COST

    @staticmethod
    def _has_result(row: pd.Series) -> bool:
        result_col = {"spread": "actual_cover", "total": "actual_over", "moneyline": "actual_win"}.get(
            row.get("bet_type", ""), None
        )
        if result_col is None:
            return False
        return pd.notna(row.get(result_col))

    def _equity_curve(self, bets_df: pd.DataFrame) -> np.ndarray:
        """Build cumulative units equity curve."""
        results = []
        for _, row in bets_df.sort_values("date").iterrows():
            if self._has_result(row):
                results.append(self._unit_result(row))
        return np.cumsum(results)

    @staticmethod
    def _max_drawdown(equity: np.ndarray) -> float:
        """Maximum peak-to-trough drawdown in units."""
        if len(equity) == 0:
            return 0.0
        peak = equity[0]
        max_dd = 0.0
        for val in equity:
            if val > peak:
                peak = val
            dd = peak - val
            if dd > max_dd:
                max_dd = dd
        return max_dd

    @staticmethod
    def _sharpe(equity: np.ndarray, risk_free: float = 0.0) -> float:
        """Sharpe ratio using bet-level returns."""
        if len(equity) < 2:
            return 0.0
        returns = np.diff(equity)
        mean_r  = returns.mean() - risk_free
        std_r   = returns.std()
        if std_r == 0:
            return 0.0
        return mean_r / std_r

    @staticmethod
    def _longest_streak(equity: np.ndarray, losing: bool = True) -> int:
        """Find the longest win or losing streak."""
        if len(equity) == 0:
            return 0
        changes = np.diff(equity)
        target  = changes < 0 if losing else changes > 0
        max_streak = curr = 0
        for t in target:
            if t:
                curr += 1
                max_streak = max(max_streak, curr)
            else:
                curr = 0
        return max_streak

    # ─── Segmented metrics ────────────────────────────────────────────────────

    def _segment_by_edge(self, df: pd.DataFrame) -> pd.DataFrame:
        """ROI segmented by edge bucket."""
        if "edge" not in df.columns:
            return pd.DataFrame()
        df = df.copy()
        df["edge_bucket"] = pd.cut(df["edge"], bins=[0, 1.5, 3.0, 5.0, 999], labels=["0-1.5", "1.5-3", "3-5", "5+"])
        return self._roi_by_group(df, "edge_bucket")

    def _segment_by_tier(self, df: pd.DataFrame) -> pd.DataFrame:
        if "tier" not in df.columns:
            return pd.DataFrame()
        return self._roi_by_group(df, "tier")

    def _segment_by_side(self, df: pd.DataFrame) -> pd.DataFrame:
        """ROI by home/away/neutral/spread/total."""
        if "bet_type" not in df.columns:
            return pd.DataFrame()
        return self._roi_by_group(df, "bet_type")

    def _segment_by_month(self, df: pd.DataFrame) -> pd.DataFrame:
        if "date" not in df.columns:
            return pd.DataFrame()
        df = df.copy()
        df["month"] = pd.to_datetime(df["date"]).dt.strftime("%Y-%m")
        return self._roi_by_group(df, "month")

    def _roi_by_group(self, df: pd.DataFrame, group_col: str) -> pd.DataFrame:
        rows = []
        for group, sub in df.groupby(group_col, observed=True):
            valid = sub[sub.apply(self._has_result, axis=1)]
            if valid.empty:
                continue
            units = sum(self._unit_result(r) for _, r in valid.iterrows())
            roi   = units / len(valid)
            rows.append({
                group_col:  group,
                "n_bets":   int(len(valid)),
                "units_won": round(float(units), 3),
                "roi":       round(float(roi), 4),
            })
        return pd.DataFrame(rows)

    # ─── Predictive metrics ───────────────────────────────────────────────────

    def _predictive_metrics(self, df: pd.DataFrame) -> dict:
        """Compute accuracy metrics on raw model predictions."""
        result = {}

        # Win probability
        if all(c in df.columns for c in ["ensemble_win_prob", "target_home_win"]):
            sub = df.dropna(subset=["ensemble_win_prob", "target_home_win"])
            if len(sub) > 10:
                try:
                    result["win_auc"]      = round(roc_auc_score(sub["target_home_win"], sub["ensemble_win_prob"]), 4)
                    result["win_log_loss"] = round(log_loss(sub["target_home_win"],      sub["ensemble_win_prob"]), 4)
                    result["win_brier"]    = round(float(np.mean((sub["target_home_win"] - sub["ensemble_win_prob"])**2)), 4)
                except Exception:
                    pass

        # Spread / margin
        if all(c in df.columns for c in ["final_spread", "target_home_margin"]):
            sub = df.dropna(subset=["final_spread", "target_home_margin"])
            if len(sub) > 10:
                result["spread_mae"]  = round(mean_absolute_error(sub["target_home_margin"], sub["final_spread"]), 3)
                result["spread_rmse"] = round(float(np.sqrt(np.mean((sub["target_home_margin"] - sub["final_spread"])**2))), 3)

        # Total
        if all(c in df.columns for c in ["final_total", "target_total"]):
            sub = df.dropna(subset=["final_total", "target_total"])
            if len(sub) > 10:
                result["total_mae"]  = round(mean_absolute_error(sub["target_total"], sub["final_total"]), 3)
                result["total_rmse"] = round(float(np.sqrt(np.mean((sub["target_total"] - sub["final_total"])**2))), 3)

        return result

    def summary_table(self, metrics: dict) -> str:
        """Return a printable summary of betting metrics."""
        lines = ["=" * 60, "BACKTESTING SUMMARY", "=" * 60]
        betting = metrics.get("betting", {})
        for k, v in betting.items():
            lines.append(f"  {k:<30}: {v}")
        lines.append("=" * 60)
        return "\n".join(lines)
