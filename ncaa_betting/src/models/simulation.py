"""
Monte Carlo Simulation Engine.

Simulates each game possession-by-possession (at the aggregate level)
to produce full outcome distributions:

  - Final score distribution for each team
  - Margin distribution
  - Total distribution
  - Win / cover / over probabilities
  - Percentile outcomes (10th, 25th, 50th, 75th, 90th)
  - Upset / blowout probabilities

The simulation draws from:
  1. Expected possessions (with variance)
  2. Points per possession for each team (with variance)
  3. Optional: shooting-level variance, foul/FT variance

At least 10,000 iterations per game.
"""

from __future__ import annotations

import math
from typing import Optional

import numpy as np
import pandas as pd

from config.settings import MC_ITERATIONS, MC_SEED, NATIONAL_AVG_OFF, NATIONAL_TEMPO, NATIONAL_AVG_DEF
from src.utils.logging_config import get_logger

logger = get_logger(__name__)


class GameSimulator:
    """
    Monte Carlo game simulator.

    Usage:
        sim = GameSimulator()
        result = sim.simulate(
            home_adj_off=110.2, home_adj_def=98.5,
            away_adj_off=105.0, away_adj_def=102.3,
            home_adj_tempo=71.0, away_adj_tempo=67.5,
            site="home", market_spread=-4.5, market_total=145.5
        )
    """

    # Empirical standard deviations from historical data
    # (calibrate these with your actual dataset)
    POSS_STD_SCALE   = 0.04    # CV of possessions per game
    PPP_STD_SCALE    = 0.07    # CV of points per possession
    HOME_COURT_PTS   = 3.5     # home court pts advantage
    HOME_COURT_STD   = 1.0     # uncertainty in HCA

    def __init__(self, n_iterations: int = MC_ITERATIONS, seed: int = MC_SEED):
        self.n_iterations = n_iterations
        self.rng = np.random.default_rng(seed)

    def simulate(
        self,
        home_adj_off: float,
        home_adj_def: float,
        away_adj_off: float,
        away_adj_def: float,
        home_adj_tempo: float = NATIONAL_TEMPO,
        away_adj_tempo: float = NATIONAL_TEMPO,
        site: str = "home",
        market_spread: Optional[float] = None,
        market_total: Optional[float] = None,
        home_team: str = "Home",
        away_team: str = "Away",
    ) -> dict:
        """
        Run Monte Carlo simulation for a game.

        Returns a comprehensive result dict.
        """
        n = self.n_iterations
        nat_off = NATIONAL_AVG_OFF

        # ── Expected possessions ─────────────────────────────────────────────
        # Each team's tempo adjusted to national average
        h_tempo_adj = home_adj_tempo  # already adjusted
        a_tempo_adj = away_adj_tempo
        exp_poss = (h_tempo_adj + a_tempo_adj) / 2.0

        poss_std = exp_poss * self.POSS_STD_SCALE
        simulated_poss = self.rng.normal(exp_poss, poss_std, n).clip(45, 100)

        # ── Expected PPP ─────────────────────────────────────────────────────
        # PPP = (adj_off / 100) * (nat_def_avg / opp_adj_def)
        h_ppp = (home_adj_off / 100.0) * (nat_off / max(away_adj_def, 50))
        a_ppp = (away_adj_off / 100.0) * (nat_off / max(home_adj_def, 50))

        # Home court adjustment
        hca_pts = self.HOME_COURT_PTS if site == "home" else (
            -self.HOME_COURT_PTS if site == "away" else 0.0
        )
        hca_per_poss = hca_pts / exp_poss if exp_poss > 0 else 0

        h_ppp_adj = h_ppp + hca_per_poss / 2
        a_ppp_adj = a_ppp - hca_per_poss / 2

        # Draw PPP from distributions
        h_ppp_std = h_ppp_adj * self.PPP_STD_SCALE
        a_ppp_std = a_ppp_adj * self.PPP_STD_SCALE

        sim_h_ppp = self.rng.normal(h_ppp_adj, h_ppp_std, n).clip(0.5, 2.0)
        sim_a_ppp = self.rng.normal(a_ppp_adj, a_ppp_std, n).clip(0.5, 2.0)

        # ── Simulate scores ──────────────────────────────────────────────────
        home_scores = simulated_poss * sim_h_ppp
        away_scores = simulated_poss * sim_a_ppp
        margins     = home_scores - away_scores
        totals      = home_scores + away_scores

        # ── Win / cover / over probabilities ────────────────────────────────
        win_prob   = float(np.mean(margins > 0))
        over_prob  = float(np.mean(totals > market_total)) if market_total else None
        cover_prob = float(np.mean(margins > -market_spread)) if market_spread is not None else None
        # (convention: market_spread is from home's perspective, negative = home favored)
        # home covers if: margin > -spread, e.g. spread=-4 means home needs to win by >4

        # ── Percentiles ──────────────────────────────────────────────────────
        pcts = [5, 10, 25, 50, 75, 90, 95]
        margin_pcts = {f"margin_p{p}": float(np.percentile(margins, p)) for p in pcts}
        total_pcts  = {f"total_p{p}":  float(np.percentile(totals, p))  for p in pcts}

        # ── Summary stats ────────────────────────────────────────────────────
        result = {
            "home_team":          home_team,
            "away_team":          away_team,
            # Expected values
            "sim_home_pts_mean":  round(float(np.mean(home_scores)), 1),
            "sim_away_pts_mean":  round(float(np.mean(away_scores)), 1),
            "sim_margin_mean":    round(float(np.mean(margins)), 2),
            "sim_total_mean":     round(float(np.mean(totals)), 1),
            # Medians
            "sim_home_pts_med":   round(float(np.median(home_scores)), 1),
            "sim_away_pts_med":   round(float(np.median(away_scores)), 1),
            "sim_margin_med":     round(float(np.median(margins)), 2),
            "sim_total_med":      round(float(np.median(totals)), 1),
            # Standard deviations
            "sim_margin_std":     round(float(np.std(margins)), 2),
            "sim_total_std":      round(float(np.std(totals)), 2),
            # Probabilities
            "sim_win_prob":       round(win_prob, 4),
            "sim_cover_prob":     round(cover_prob, 4) if cover_prob is not None else None,
            "sim_over_prob":      round(over_prob, 4) if over_prob is not None else None,
            # Extreme outcomes
            "blowout_prob_20":    round(float(np.mean(np.abs(margins) > 20)), 4),
            "blowout_prob_30":    round(float(np.mean(np.abs(margins) > 30)), 4),
            "close_game_prob_5":  round(float(np.mean(np.abs(margins) <= 5)), 4),
            "upset_if_fav":       None,  # computed below if spread known
            "n_simulations":      n,
        }
        result.update(margin_pcts)
        result.update(total_pcts)

        # Upset probability (if there's a clear favorite)
        if market_spread is not None:
            if market_spread < 0:   # home is favored
                result["upset_if_fav"] = round(float(np.mean(margins < 0)), 4)
            else:                    # away is favored
                result["upset_if_fav"] = round(float(np.mean(margins > 0)), 4)

        return result

    def simulate_batch(self, games: list[dict]) -> pd.DataFrame:
        """
        Simulate a list of games.  Each dict must have the keys
        expected by simulate().
        """
        rows = []
        for g in games:
            try:
                r = self.simulate(**g)
                rows.append(r)
            except Exception as e:  # noqa: BLE001
                logger.warning("Simulation failed for %s vs %s: %s",
                               g.get("home_team"), g.get("away_team"), e)
        return pd.DataFrame(rows)

    # ─── Uncertainty scoring ─────────────────────────────────────────────────

    @staticmethod
    def uncertainty_score(margin_std: float) -> str:
        """
        Classify model uncertainty based on margin standard deviation.

        Historical game margin std ≈ 11–13 points.
        """
        if margin_std < 11:
            return "low"
        elif margin_std < 15:
            return "medium"
        else:
            return "high"

    @staticmethod
    def fragility_score(
        sim_cover_prob: Optional[float],
        model_spread: float,
        market_spread: float,
    ) -> float:
        """
        Score between 0 and 1 indicating how sensitive the edge is to
        assumption changes.  Higher = more fragile.
        """
        if sim_cover_prob is None:
            return 0.5
        edge = abs(model_spread - market_spread)
        prob_edge = abs(sim_cover_prob - 0.5)
        # Fragile if edge is small relative to uncertainty
        fragility = max(0, 1 - (prob_edge * 10))
        return round(fragility, 3)
