"""
Bet Selector.

Applies disciplined filtering rules to the full edge DataFrame to produce
only the highest-confidence recommended bets.

Philosophy:
  - Fewer, higher-quality bets
  - Respect market efficiency
  - Grade into Tier 1 / Tier 2 / Pass
  - Suppress bets when ensemble components disagree strongly
  - Suppress bets when model uncertainty is high
"""

from __future__ import annotations

from typing import Optional

import numpy as np
import pandas as pd

from config.settings import (
    SPREAD_EDGE_MIN_T1, SPREAD_EDGE_MIN_T2,
    COVER_PROB_MIN_T1,  COVER_PROB_MIN_T2,
    TOTAL_EDGE_MIN_T1,  TOTAL_EDGE_MIN_T2,
    OVER_PROB_MIN_T1,   OVER_PROB_MIN_T2,
    ML_EDGE_MIN_T1,     ML_EDGE_MIN_T2,
    MAX_ENSEMBLE_DISAGREEMENT,
)
from src.utils.logging_config import get_logger

logger = get_logger(__name__)


class BetSelector:
    """
    Converts the full edge DataFrame into a ranked list of bet recommendations.

    Usage:
        selector = BetSelector()
        bets_df = selector.select(edges_df)
    """

    def select(self, edges_df: pd.DataFrame) -> pd.DataFrame:
        """
        Apply all filters and return a sorted DataFrame of recommended bets.

        Each row in the output represents one bet recommendation with columns:
          game_id, date, home_team, away_team,
          bet_type, bet_side, tier,
          model_line, market_line, edge,
          probability, ev, kelly_stake,
          confidence_tier, rationale
        """
        rows = []
        for _, g in edges_df.iterrows():
            bets = self._evaluate_game(g)
            rows.extend(bets)

        if not rows:
            return pd.DataFrame()

        df = pd.DataFrame(rows)
        df = df.sort_values(["tier_rank", "ev"], ascending=[True, False]).reset_index(drop=True)
        return df

    def _evaluate_game(self, g: pd.Series) -> list[dict]:
        """Generate all potential bets for one game and apply filters."""
        bets = []
        game_meta = {
            "game_id":   g.get("game_id"),
            "date":      g.get("date"),
            "home_team": g.get("home_team"),
            "away_team": g.get("away_team"),
        }
        disagreement = g.get("model_spread_std", 0) or 0

        # ── Spread / ATS bets ────────────────────────────────────────────────
        spread_edge  = g.get("spread_edge", np.nan)
        cover_prob   = g.get("ensemble_cover_prob", np.nan)
        cover_ev     = g.get("cover_ev", np.nan)
        market_spread = g.get("home_spread") or g.get("market_spread")
        model_spread  = g.get("final_spread", np.nan)

        if pd.notna(spread_edge) and pd.notna(cover_prob):
            abs_edge = abs(spread_edge)
            if spread_edge > 0:  # bet home
                side = "home"
                prob = cover_prob
                ev   = cover_ev if pd.notna(cover_ev) else np.nan
            else:                # bet away
                side  = "away"
                prob  = 1 - cover_prob
                ev    = g.get("fade_cover_ev", np.nan)
                abs_edge = abs(spread_edge)

            if (
                abs_edge >= SPREAD_EDGE_MIN_T2
                and prob >= COVER_PROB_MIN_T2
                and disagreement <= MAX_ENSEMBLE_DISAGREEMENT * 1.5
            ):
                tier = self._assign_tier(
                    abs_edge, prob,
                    edge_t1=SPREAD_EDGE_MIN_T1, prob_t1=COVER_PROB_MIN_T1,
                    edge_t2=SPREAD_EDGE_MIN_T2, prob_t2=COVER_PROB_MIN_T2,
                )
                kelly = g.get("kelly_cover", 0) if side == "home" else 0
                bets.append({
                    **game_meta,
                    "bet_type":        "spread",
                    "bet_side":        side,
                    "tier":            tier,
                    "tier_rank":       1 if tier == "Tier 1" else 2,
                    "model_line":      round(float(model_spread), 2) if pd.notna(model_spread) else None,
                    "market_line":     float(market_spread) if pd.notna(market_spread) else None,
                    "edge":            round(float(abs_edge), 2),
                    "probability":     round(float(prob), 4),
                    "ev":              round(float(ev), 4) if pd.notna(ev) else None,
                    "kelly_stake":     round(float(kelly), 4),
                    "disagreement":    round(float(disagreement), 2),
                    "rationale":       f"{side.title()} covers: model {model_spread:+.1f} vs mkt {market_spread:+.1f}" if pd.notna(model_spread) and pd.notna(market_spread) else "",
                })

        # ── Total bets ────────────────────────────────────────────────────────
        total_edge  = g.get("total_edge", np.nan)
        over_prob   = g.get("ensemble_over_prob", np.nan)
        over_ev     = g.get("over_ev", np.nan)
        under_ev    = g.get("under_ev", np.nan)
        market_total = g.get("market_total", np.nan)
        model_total  = g.get("final_total", np.nan)

        if pd.notna(total_edge) and pd.notna(over_prob):
            if total_edge > 0:   # over
                side   = "over"
                prob   = over_prob
                ev     = over_ev
            else:                # under
                side   = "under"
                prob   = 1 - over_prob
                total_edge = abs(total_edge)
                ev     = under_ev

            if (
                abs(total_edge) >= TOTAL_EDGE_MIN_T2
                and prob >= OVER_PROB_MIN_T2
                and disagreement <= MAX_ENSEMBLE_DISAGREEMENT * 1.5
            ):
                tier = self._assign_tier(
                    abs(total_edge), prob,
                    edge_t1=TOTAL_EDGE_MIN_T1, prob_t1=OVER_PROB_MIN_T1,
                    edge_t2=TOTAL_EDGE_MIN_T2, prob_t2=OVER_PROB_MIN_T2,
                )
                kelly = g.get("kelly_over", 0) if side == "over" else 0
                bets.append({
                    **game_meta,
                    "bet_type":        "total",
                    "bet_side":        side,
                    "tier":            tier,
                    "tier_rank":       1 if tier == "Tier 1" else 2,
                    "model_line":      round(float(model_total), 1) if pd.notna(model_total) else None,
                    "market_line":     float(market_total) if pd.notna(market_total) else None,
                    "edge":            round(float(abs(total_edge)), 2),
                    "probability":     round(float(prob), 4),
                    "ev":              round(float(ev), 4) if pd.notna(ev) else None,
                    "kelly_stake":     round(float(kelly), 4),
                    "disagreement":    round(float(disagreement), 2),
                    "rationale":       f"{side.title()}: model {model_total:.1f} vs mkt {market_total:.1f}" if pd.notna(model_total) and pd.notna(market_total) else "",
                })

        # ── Moneyline bets ────────────────────────────────────────────────────
        home_ml_ev  = g.get("home_ml_ev", np.nan)
        away_ml_ev  = g.get("away_ml_ev", np.nan)
        win_prob    = g.get("ensemble_win_prob", np.nan)
        home_ml     = g.get("home_ml", np.nan)
        away_ml     = g.get("away_ml", np.nan)

        for ml_side, ml_ev, ml_prob, ml_line in [
            ("home", home_ml_ev, win_prob,        home_ml),
            ("away", away_ml_ev, 1 - win_prob if pd.notna(win_prob) else np.nan, away_ml),
        ]:
            if pd.notna(ml_ev) and pd.notna(ml_prob) and pd.notna(ml_line):
                if ml_ev >= ML_EDGE_MIN_T2 and ml_prob > 0.5:
                    tier = "Tier 1" if ml_ev >= ML_EDGE_MIN_T1 else "Tier 2"
                    bets.append({
                        **game_meta,
                        "bet_type":        "moneyline",
                        "bet_side":        ml_side,
                        "tier":            tier,
                        "tier_rank":       1 if tier == "Tier 1" else 2,
                        "model_line":      round(float(ml_prob), 4),
                        "market_line":     float(ml_line),
                        "edge":            round(float(ml_ev), 4),
                        "probability":     round(float(ml_prob), 4),
                        "ev":              round(float(ml_ev), 4),
                        "kelly_stake":     0.0,  # ML Kelly needs separate calc
                        "disagreement":    round(float(disagreement), 2),
                        "rationale":       f"ML {ml_side.title()} EV={ml_ev:+.3f}",
                    })

        return bets

    @staticmethod
    def _assign_tier(
        edge: float, prob: float,
        edge_t1: float, prob_t1: float,
        edge_t2: float, prob_t2: float,
    ) -> str:
        if edge >= edge_t1 and prob >= prob_t1:
            return "Tier 1"
        elif edge >= edge_t2 and prob >= prob_t2:
            return "Tier 2"
        return "Pass"

    def daily_summary(self, bets_df: pd.DataFrame) -> pd.DataFrame:
        """Return only actionable Tier 1 + Tier 2 bets, sorted by EV desc."""
        if bets_df.empty:
            return pd.DataFrame()
        playable = bets_df[bets_df["tier"].isin(["Tier 1", "Tier 2"])].copy()
        return playable.sort_values(["tier_rank", "ev"], ascending=[True, False])

    def top_plays(self, bets_df: pd.DataFrame, n: int = 5) -> pd.DataFrame:
        """Return top N plays sorted by tier and EV."""
        summary = self.daily_summary(bets_df)
        return summary.head(n)
