"""
Ensemble Model.

Combines outputs from:
  1. PowerRatings (efficiency-based spread / total)
  2. EloRatings   (win probability)
  3. GradientBoostModel (spread / total / win prob from feature matrix)
  4. GameSimulator (simulation-based probabilities)

Blending strategy:
  - Validation-based weights (if enough holdout data is available)
  - Equal weights as fallback
  - Market-anchored final line: blend ensemble output with market line
    based on model confidence vs market

Outputs per game:
  - ensemble_spread:      blended point-spread projection
  - ensemble_total:       blended total projection
  - ensemble_win_prob:    blended win probability (calibrated)
  - ensemble_cover_prob:  blended cover probability
  - ensemble_over_prob:   blended over/under probability
  - model_agreement:      std across component predictions (uncertainty signal)
"""

from __future__ import annotations

from typing import Optional

import numpy as np
import pandas as pd

from config.settings import (
    MARKET_BLEND_DEFAULT,
    MARKET_BLEND_LOW_CONF,
    MARKET_BLEND_HIGH_CONF,
    ENSEMBLE_WEIGHT_METHOD,
)
from src.utils.logging_config import get_logger

logger = get_logger(__name__)


class EnsembleModel:
    """
    Blends multiple model outputs into final betting-ready predictions.

    Usage:
        ens = EnsembleModel()
        ens.fit_weights(validation_predictions_df)
        final = ens.blend(predictions_df)
    """

    # Default component weights (tuned on validation; override via fit_weights)
    _DEFAULT_SPREAD_WEIGHTS = {
        "power_spread":   0.40,
        "ml_spread":      0.45,
        "sim_spread":     0.15,
    }
    _DEFAULT_WIN_WEIGHTS = {
        "elo_win_prob":   0.25,
        "ml_win_prob":    0.50,
        "sim_win_prob":   0.25,
    }
    _DEFAULT_TOTAL_WEIGHTS = {
        "power_total":   0.35,
        "ml_total":      0.45,
        "sim_total":     0.20,
    }

    def __init__(self):
        self._spread_weights = self._DEFAULT_SPREAD_WEIGHTS.copy()
        self._win_weights    = self._DEFAULT_WIN_WEIGHTS.copy()
        self._total_weights  = self._DEFAULT_TOTAL_WEIGHTS.copy()

    # ─── Weight fitting ───────────────────────────────────────────────────────

    def fit_weights(self, val_df: pd.DataFrame) -> "EnsembleModel":
        """
        Learn optimal blending weights from a validation set.

        val_df must contain columns for each component prediction
        AND the actual target (target_home_margin, target_total, target_home_win).
        """
        if ENSEMBLE_WEIGHT_METHOD != "validation" or val_df.empty:
            logger.info("Using default ensemble weights.")
            return self

        # Spread weights
        spread_cols  = [c for c in self._DEFAULT_SPREAD_WEIGHTS if c in val_df.columns]
        if spread_cols and "target_home_margin" in val_df.columns:
            w = self._fit_weights_ols(
                val_df[spread_cols].values,
                val_df["target_home_margin"].values,
            )
            if w is not None:
                self._spread_weights = dict(zip(spread_cols, w))

        # Total weights
        total_cols = [c for c in self._DEFAULT_TOTAL_WEIGHTS if c in val_df.columns]
        if total_cols and "target_total" in val_df.columns:
            w = self._fit_weights_ols(
                val_df[total_cols].values,
                val_df["target_total"].values,
            )
            if w is not None:
                self._total_weights = dict(zip(total_cols, w))

        logger.info("Fitted ensemble weights: spread=%s", self._spread_weights)
        return self

    @staticmethod
    def _fit_weights_ols(X: np.ndarray, y: np.ndarray) -> Optional[np.ndarray]:
        """Constrained OLS: weights >= 0, sum = 1."""
        try:
            from scipy.optimize import minimize

            def objective(w):
                pred = X @ w
                return np.mean((y - pred) ** 2)

            n = X.shape[1]
            init = np.ones(n) / n
            constraints = {"type": "eq", "fun": lambda w: w.sum() - 1}
            bounds = [(0, 1)] * n
            result = minimize(objective, init, bounds=bounds, constraints=constraints, method="SLSQP")
            if result.success:
                return result.x
        except Exception as e:  # noqa: BLE001
            logger.warning("Weight optimization failed: %s", e)
        return None

    # ─── Blending ─────────────────────────────────────────────────────────────

    def blend(self, predictions_df: pd.DataFrame) -> pd.DataFrame:
        """
        Produce ensemble predictions from a DataFrame containing
        component model outputs.

        Expected input columns (some may be missing / NaN):
          power_spread, ml_spread, sim_spread (margin from home's perspective)
          power_total, ml_total, sim_total
          elo_win_prob, ml_win_prob, sim_win_prob
          ml_cover_prob, sim_cover_prob
          ml_over_prob, sim_over_prob
          market_spread, market_total, home_implied_prob
        """
        out = predictions_df.copy()

        # ── Spread ───────────────────────────────────────────────────────────
        spread_components = []
        for col, w in self._spread_weights.items():
            if col in out.columns:
                spread_components.append((out[col].values, w))

        if spread_components:
            out["ensemble_spread"] = self._weighted_blend(spread_components)
        elif "ml_spread" in out.columns:
            out["ensemble_spread"] = out["ml_spread"]
        else:
            out["ensemble_spread"] = np.nan

        # ── Total ─────────────────────────────────────────────────────────────
        total_components = []
        for col, w in self._total_weights.items():
            if col in out.columns:
                total_components.append((out[col].values, w))

        if total_components:
            out["ensemble_total"] = self._weighted_blend(total_components)
        elif "ml_total" in out.columns:
            out["ensemble_total"] = out["ml_total"]
        else:
            out["ensemble_total"] = np.nan

        # ── Win probability ───────────────────────────────────────────────────
        win_components = []
        for col, w in self._win_weights.items():
            if col in out.columns:
                win_components.append((out[col].values, w))

        if win_components:
            out["ensemble_win_prob"] = np.clip(self._weighted_blend(win_components), 0.01, 0.99)
        else:
            out["ensemble_win_prob"] = np.nan

        # ── Cover probability ─────────────────────────────────────────────────
        cover_cols = [c for c in ["ml_cover_prob", "sim_cover_prob"] if c in out.columns]
        if cover_cols:
            out["ensemble_cover_prob"] = np.clip(out[cover_cols].mean(axis=1), 0.01, 0.99)
        elif "ensemble_spread" in out.columns and "market_spread" in out.columns:
            diff = out["ensemble_spread"] + out["market_spread"].fillna(0)
            out["ensemble_cover_prob"] = np.clip(1 / (1 + np.exp(-diff / 7.0)), 0.01, 0.99)
        else:
            out["ensemble_cover_prob"] = np.nan

        # ── Over probability ──────────────────────────────────────────────────
        over_cols = [c for c in ["ml_over_prob", "sim_over_prob"] if c in out.columns]
        if over_cols:
            out["ensemble_over_prob"] = np.clip(out[over_cols].mean(axis=1), 0.01, 0.99)
        elif "ensemble_total" in out.columns and "market_total" in out.columns:
            diff = out["ensemble_total"] - out["market_total"].fillna(0)
            out["ensemble_over_prob"] = np.clip(1 / (1 + np.exp(-diff / 7.0)), 0.01, 0.99)
        else:
            out["ensemble_over_prob"] = np.nan

        # ── Model agreement (uncertainty) ─────────────────────────────────────
        spread_values = out[[c for c in ["power_spread", "ml_spread", "sim_spread"] if c in out.columns]]
        if spread_values.shape[1] > 1:
            out["model_spread_std"] = spread_values.std(axis=1)
        else:
            out["model_spread_std"] = np.nan

        # ── Market anchoring ──────────────────────────────────────────────────
        out = self._apply_market_anchor(out)

        return out

    def _apply_market_anchor(self, df: pd.DataFrame) -> pd.DataFrame:
        """
        Blend ensemble spread/total with market line.
        Confidence determines how much to trust the model vs market.
        """
        if "market_spread" not in df.columns:
            df["final_spread"] = df.get("ensemble_spread", np.nan)
            df["final_total"]  = df.get("ensemble_total", np.nan)
            return df

        # Use model_spread_std as inverse confidence signal
        std  = df.get("model_spread_std", pd.Series([None] * len(df))).fillna(12.0)
        med_std = std.median() if std.notna().any() else 12.0

        market_weight = pd.Series(MARKET_BLEND_DEFAULT, index=df.index, dtype=float)
        high_conf_mask = std < med_std * 0.7
        low_conf_mask  = std > med_std * 1.3

        market_weight[high_conf_mask] = MARKET_BLEND_HIGH_CONF
        market_weight[low_conf_mask]  = MARKET_BLEND_LOW_CONF

        ens_spread = df.get("ensemble_spread", pd.Series(np.nan, index=df.index))
        mkt_spread = df.get("market_spread",   pd.Series(np.nan, index=df.index))
        ens_total  = df.get("ensemble_total",  pd.Series(np.nan, index=df.index))
        mkt_total  = df.get("market_total",    pd.Series(np.nan, index=df.index))

        df["final_spread"] = (1 - market_weight) * ens_spread + market_weight * mkt_spread.fillna(ens_spread)
        df["final_total"]  = (1 - market_weight) * ens_total  + market_weight * mkt_total.fillna(ens_total)
        df["market_weight_used"] = market_weight.round(3)

        return df

    @staticmethod
    def _weighted_blend(components: list[tuple]) -> np.ndarray:
        """Compute weighted average of component arrays, ignoring NaN."""
        total_weight = 0.0
        result = None
        for arr, w in components:
            arr = np.asarray(arr, dtype=float)
            valid = ~np.isnan(arr)
            if result is None:
                result = np.zeros(len(arr))
                weight_arr = np.zeros(len(arr))
            result = np.where(valid, result + arr * w, result)
            weight_arr = np.where(valid, weight_arr + w, weight_arr)
            total_weight += w

        if result is None:
            return np.full(1, np.nan)

        # Normalize by actual weights used (handles NaN components)
        with np.errstate(invalid="ignore"):
            blended = np.where(weight_arr > 0, result / weight_arr, np.nan)
        return blended
