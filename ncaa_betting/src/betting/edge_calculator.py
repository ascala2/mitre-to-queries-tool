"""
Edge Calculator.

Computes betting edge for spread, total, and moneyline markets
from ensemble model predictions vs market lines.

Also computes:
  - Implied market probability from American moneyline
  - Expected value (EV) per bet
  - Kelly criterion stake size
  - Closing line value estimate
"""

from __future__ import annotations

import math
from typing import Optional

import numpy as np
import pandas as pd

from config.settings import KELLY_FRACTION, HOME_COURT_DEFAULT
from src.utils.logging_config import get_logger

logger = get_logger(__name__)

# Standard juice assumption (-110) for sides/totals
STANDARD_JUICE = -110
STD_VIG        = abs(STANDARD_JUICE) / (abs(STANDARD_JUICE) + 100)   # ≈ 0.524


class EdgeCalculator:
    """
    Compute betting edges and EV from model vs market.

    Usage:
        ec = EdgeCalculator()
        edges_df = ec.compute_edges(predictions_df, odds_df)
    """

    def compute_edges(
        self,
        predictions: pd.DataFrame,
        odds: Optional[pd.DataFrame] = None,
    ) -> pd.DataFrame:
        """
        Merge model predictions with odds data and compute all edges.

        predictions must have:
          game_id, date, home_team, away_team,
          final_spread, final_total, ensemble_win_prob,
          ensemble_cover_prob, ensemble_over_prob

        odds (optional) may have:
          game_id, home_spread, market_total, home_ml, away_ml,
          home_implied_prob
        """
        df = predictions.copy()

        if odds is not None and not odds.empty:
            odds_slim = odds[["game_id"] + [c for c in [
                "home_spread", "away_spread", "market_total",
                "home_ml", "away_ml", "home_implied_prob", "away_implied_prob"
            ] if c in odds.columns]].copy()
            df = df.merge(odds_slim, on="game_id", how="left", suffixes=("", "_odds"))

        # ── Spread edge ──────────────────────────────────────────────────────
        if "final_spread" in df.columns and "home_spread" in df.columns:
            # Positive edge → model thinks home is better than market says
            # home_spread is from home's perspective (negative = home favored)
            df["spread_edge"] = df["final_spread"] - (-df["home_spread"].fillna(0))
            # Alternative: absolute edge from market spread perspective
            df["spread_edge_abs"] = df["final_spread"].abs() - df["home_spread"].abs()
        elif "final_spread" in df.columns and "market_spread" in df.columns:
            df["spread_edge"]     = df["final_spread"] - (-df["market_spread"].fillna(0))
            df["spread_edge_abs"] = np.nan
        else:
            df["spread_edge"]     = np.nan
            df["spread_edge_abs"] = np.nan

        # ── Total edge ────────────────────────────────────────────────────────
        if "final_total" in df.columns and "market_total" in df.columns:
            df["total_edge"] = df["final_total"] - df["market_total"].fillna(df["final_total"])
        else:
            df["total_edge"] = np.nan

        # ── Moneyline EV ─────────────────────────────────────────────────────
        if "ensemble_win_prob" in df.columns:
            home_prob = df["ensemble_win_prob"]
            away_prob = 1 - home_prob

            if "home_implied_prob" in df.columns:
                mkt_home_prob = df["home_implied_prob"].fillna(0.5)
                mkt_away_prob = df["away_implied_prob"].fillna(0.5) if "away_implied_prob" in df.columns else 1 - mkt_home_prob
            else:
                mkt_home_prob = pd.Series(0.5, index=df.index)
                mkt_away_prob = pd.Series(0.5, index=df.index)

            # Devig using additive method
            total = mkt_home_prob + mkt_away_prob
            mkt_home_prob_devig = mkt_home_prob / total
            mkt_away_prob_devig = mkt_away_prob / total

            # EV = (model_prob × payout) - (1 - model_prob)
            # Payout for side bet at -110: win 100/110 per unit
            payout_std = 100 / abs(STANDARD_JUICE)

            df["home_spread_ev"] = home_prob * payout_std - (1 - home_prob)
            df["away_spread_ev"] = away_prob * payout_std - (1 - away_prob)

            # Moneyline EV (uses actual lines if available)
            if "home_ml" in df.columns:
                home_payout = df["home_ml"].apply(self._ml_payout)
                away_payout = df["away_ml"].apply(self._ml_payout) if "away_ml" in df.columns else pd.Series(payout_std, index=df.index)
                df["home_ml_ev"] = home_prob * home_payout - (1 - home_prob)
                df["away_ml_ev"] = away_prob * away_payout - (1 - away_prob)
            else:
                df["home_ml_ev"] = df["home_spread_ev"]
                df["away_ml_ev"] = df["away_spread_ev"]

            # Win probability edge over market
            df["win_prob_edge"] = home_prob - mkt_home_prob_devig

        # ── Cover / over EV ──────────────────────────────────────────────────
        payout_std = 100 / abs(STANDARD_JUICE)
        if "ensemble_cover_prob" in df.columns:
            cp = df["ensemble_cover_prob"].fillna(0.5)
            df["cover_ev"]      = cp * payout_std - (1 - cp)
            df["fade_cover_ev"] = (1 - cp) * payout_std - cp

        if "ensemble_over_prob" in df.columns:
            op = df["ensemble_over_prob"].fillna(0.5)
            df["over_ev"]  = op * payout_std - (1 - op)
            df["under_ev"] = (1 - op) * payout_std - op

        # ── Kelly criterion stake ─────────────────────────────────────────────
        if "ensemble_cover_prob" in df.columns:
            df["kelly_cover"] = df["ensemble_cover_prob"].apply(
                lambda p: self._kelly(p, payout_std) * KELLY_FRACTION
            )
        if "ensemble_over_prob" in df.columns:
            df["kelly_over"] = df["ensemble_over_prob"].apply(
                lambda p: self._kelly(p, payout_std) * KELLY_FRACTION
            )

        return df

    # ─── Utility ─────────────────────────────────────────────────────────────

    @staticmethod
    def _ml_payout(ml: float) -> float:
        """Convert American moneyline to win payout per unit risked."""
        if pd.isna(ml) or ml == 0:
            return 100 / abs(STANDARD_JUICE)
        if ml > 0:
            return ml / 100
        else:
            return 100 / abs(ml)

    @staticmethod
    def _kelly(prob: float, payout: float) -> float:
        """Full Kelly fraction: (prob × payout - (1-prob)) / payout"""
        if payout <= 0 or prob <= 0 or prob >= 1:
            return 0.0
        k = (prob * payout - (1 - prob)) / payout
        return max(0.0, k)

    @staticmethod
    def implied_prob_from_ml(ml: float) -> float:
        """Convert American moneyline to implied probability."""
        if ml > 0:
            return 100 / (ml + 100)
        else:
            return abs(ml) / (abs(ml) + 100)

    @staticmethod
    def devig_pair(home_ml: float, away_ml: float) -> tuple[float, float]:
        """Return (home_true_prob, away_true_prob) after removing vig."""
        hi = EdgeCalculator.implied_prob_from_ml(home_ml)
        ai = EdgeCalculator.implied_prob_from_ml(away_ml)
        total = hi + ai
        return hi / total, ai / total
