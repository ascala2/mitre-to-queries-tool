"""
Feature Engineering Pipeline.

Takes the master team-game DataFrame and produces the model-ready
feature matrix for each upcoming (or historical) game matchup.

Key steps:
  1. Compute rolling / recency-weighted team stats (no future leakage)
  2. Build matchup-specific interaction features
  3. Add situational context
  4. Attach market features when available
  5. Return a flat feature vector per game side
"""

from __future__ import annotations

import math
from typing import Optional

import numpy as np
import pandas as pd

from config.settings import (
    RECENCY_HALFLIFE_GAMES,
    ROLLING_WINDOWS,
    MIN_GAMES_STABLE,
)
from src.utils.logging_config import get_logger

logger = get_logger(__name__)

# ─── Stat columns that get rolling / recency treatment ────────────────────────
EFFICIENCY_COLS = [
    "off_eff", "def_eff", "net_eff",
    "efg_pct", "opp_efg_pct",
    "tov_pct", "opp_tov_pct",
    "orb_pct", "drb_pct",
    "ftr",     "opp_ftr",
    "tempo",
]

OPTIONAL_COLS = [
    "fg3a_rate", "opp_fg3a_rate",
    "fg3_pct",   "opp_fg3_pct",
    "ft_pct",
    "margin",
]


class FeatureEngineer:
    """Build the full matchup feature matrix from team-game history."""

    def __init__(self, halflife: int = RECENCY_HALFLIFE_GAMES):
        self.halflife = halflife
        # Cache of team → recent stats so we can quickly look up at prediction time
        self._team_stats_cache: dict[str, pd.Series] = {}

    # ─── Public API ───────────────────────────────────────────────────────────

    def fit_transform(self, team_games: pd.DataFrame) -> pd.DataFrame:
        """
        Build rolling features for all historical team-game rows.
        This is called during training.  The output is leak-free:
        for each row the features use only games played BEFORE that game.
        """
        logger.info("Computing rolling team features...")
        team_games = team_games.sort_values(["team", "date"]).reset_index(drop=True)
        team_games = self._add_rolling_features(team_games)
        logger.info("Rolling features done.")
        return team_games

    def build_matchup_features(
        self,
        home_team: str,
        away_team: str,
        game_date,
        team_games: pd.DataFrame,
        odds_row: Optional[pd.Series] = None,
        n_games: int = 15,
    ) -> pd.Series:
        """
        Build the feature vector for a single upcoming matchup.

        home_team / away_team: canonical team names
        game_date:             date of the game
        team_games:            the full historical team-game DataFrame
                               (already processed, no future games included)
        odds_row:              optional Series with market line info
        n_games:               how many recent games to consider for team stats
        """
        home_stats = self._get_team_recent_stats(home_team, game_date, team_games, n_games)
        away_stats = self._get_team_recent_stats(away_team, game_date, team_games, n_games)

        feats: dict = {}

        # ── Core team stats ──────────────────────────────────────────────────
        for col in EFFICIENCY_COLS + OPTIONAL_COLS:
            feats[f"home_{col}"] = home_stats.get(f"recency_{col}", np.nan)
            feats[f"away_{col}"] = away_stats.get(f"recency_{col}", np.nan)

        # ── Rolling windows ──────────────────────────────────────────────────
        for w in ROLLING_WINDOWS:
            for col in ["off_eff", "def_eff", "net_eff", "margin"]:
                feats[f"home_{col}_roll{w}"] = home_stats.get(f"{col}_roll{w}", np.nan)
                feats[f"away_{col}_roll{w}"] = away_stats.get(f"{col}_roll{w}", np.nan)

        # ── Volatility / variance ────────────────────────────────────────────
        for col in ["margin", "team_pts", "opp_pts"]:
            feats[f"home_{col}_std"] = home_stats.get(f"{col}_std10", np.nan)
            feats[f"away_{col}_std"] = away_stats.get(f"{col}_std10", np.nan)

        # ── Matchup interaction features ─────────────────────────────────────
        feats["matchup_off_vs_def"]     = self._safe_sub(feats.get("home_off_eff"), feats.get("away_def_eff"))
        feats["matchup_def_vs_off"]     = self._safe_sub(feats.get("away_off_eff"), feats.get("home_def_eff"))
        feats["net_eff_diff"]           = self._safe_sub(feats.get("home_net_eff"), feats.get("away_net_eff"))
        feats["tempo_product"]          = self._safe_mul(feats.get("home_tempo"), feats.get("away_tempo"))
        feats["tempo_diff"]             = self._safe_sub(feats.get("home_tempo"), feats.get("away_tempo"))
        feats["efg_diff"]               = self._safe_sub(feats.get("home_efg_pct"), feats.get("away_opp_efg_pct"))
        feats["opp_efg_diff"]           = self._safe_sub(feats.get("away_efg_pct"), feats.get("home_opp_efg_pct"))
        feats["tov_matchup"]            = self._safe_sub(feats.get("home_tov_pct"), feats.get("away_opp_tov_pct"))
        feats["orb_matchup"]            = self._safe_sub(feats.get("home_orb_pct"), feats.get("away_drb_pct"))
        feats["ftr_matchup"]            = self._safe_sub(feats.get("home_ftr"), feats.get("away_opp_ftr"))

        # ── Situational features ─────────────────────────────────────────────
        feats["home_rest_days"]  = home_stats.get("last_rest_days", np.nan)
        feats["away_rest_days"]  = away_stats.get("last_rest_days", np.nan)
        feats["rest_advantage"]  = self._safe_sub(feats.get("home_rest_days"), feats.get("away_rest_days"))
        feats["home_b2b"]        = home_stats.get("last_b2b", 0)
        feats["away_b2b"]        = away_stats.get("last_b2b", 0)
        feats["home_games_played"] = home_stats.get("n_games", 0)
        feats["away_games_played"] = away_stats.get("n_games", 0)

        # ── Recent form (rolling margin diff) ────────────────────────────────
        feats["form_diff_5"]   = self._safe_sub(
            home_stats.get("margin_roll5"), away_stats.get("margin_roll5")
        )
        feats["form_diff_10"]  = self._safe_sub(
            home_stats.get("margin_roll10"), away_stats.get("margin_roll10")
        )

        # ── Market features ──────────────────────────────────────────────────
        if odds_row is not None and not odds_row.empty:
            feats["market_spread"]    = odds_row.get("home_spread", np.nan)
            feats["market_total"]     = odds_row.get("market_total", np.nan)
            feats["home_implied_prob"]= odds_row.get("home_implied_prob", np.nan)
        else:
            feats["market_spread"]    = np.nan
            feats["market_total"]     = np.nan
            feats["home_implied_prob"]= np.nan

        return pd.Series(feats)

    def build_matchup_matrix(
        self,
        games_df: pd.DataFrame,
        team_games: pd.DataFrame,
        odds_df: Optional[pd.DataFrame] = None,
    ) -> pd.DataFrame:
        """
        Build the feature matrix for a batch of games (used for training).

        games_df must have columns: game_id, date, home_team, away_team
        team_games: full team-game history (with rolling features already added)
        """
        rows = []
        for _, g in games_df.iterrows():
            odds_row = None
            if odds_df is not None and not odds_df.empty and "game_id" in odds_df.columns:
                mask = odds_df["game_id"] == g.get("game_id")
                if mask.any():
                    odds_row = odds_df[mask].iloc[0]

            feats = self.build_matchup_features(
                home_team=g["home_team"],
                away_team=g["away_team"],
                game_date=g["date"],
                team_games=team_games,
                odds_row=odds_row,
            )
            feats["game_id"]    = g.get("game_id")
            feats["date"]       = g.get("date")
            feats["home_team"]  = g["home_team"]
            feats["away_team"]  = g["away_team"]
            feats["season"]     = g.get("season")
            # Targets (for training only – may be NaN for future games)
            feats["target_home_win"]    = g.get("home_win")
            feats["target_home_margin"] = g.get("home_margin")
            feats["target_total"]       = g.get("total_pts")

            rows.append(feats)

        return pd.DataFrame(rows)

    # ─── Rolling / recency feature computation ────────────────────────────────

    def _add_rolling_features(self, df: pd.DataFrame) -> pd.DataFrame:
        """
        Add rolling stats to the team-game DataFrame.
        All calculations use only past games (shift by 1 to avoid leakage).
        """
        stat_cols = [c for c in EFFICIENCY_COLS + OPTIONAL_COLS if c in df.columns]
        stat_cols += ["team_pts", "opp_pts"]
        stat_cols = list(set(stat_cols))

        groups = df.groupby("team", sort=False)

        # Recency-weighted mean (exponential)
        decay = math.log(2) / self.halflife
        weights = lambda n: np.exp(-decay * np.arange(n - 1, -1, -1))

        recency_frames = []
        for col in stat_cols:
            if col not in df.columns:
                continue

            def _ewm_lag(series: pd.Series) -> pd.Series:
                result = series.shift(1).expanding().apply(
                    lambda x: np.average(x, weights=weights(len(x))),
                    raw=True,
                )
                return result

            col_recency = groups[col].transform(_ewm_lag)
            df[f"recency_{col}"] = col_recency

        # Rolling window means (past N games only, shift by 1)
        for w in ROLLING_WINDOWS:
            for col in ["off_eff", "def_eff", "net_eff", "margin", "team_pts", "opp_pts"]:
                if col not in df.columns:
                    continue
                df[f"{col}_roll{w}"] = groups[col].transform(
                    lambda s: s.shift(1).rolling(w, min_periods=1).mean()
                )

        # Standard deviation (volatility) over last 10
        for col in ["margin", "team_pts", "opp_pts"]:
            if col not in df.columns:
                continue
            df[f"{col}_std10"] = groups[col].transform(
                lambda s: s.shift(1).rolling(10, min_periods=3).std()
            )

        # Rest days and B2B (already computed in game processor)
        # Just carry them through as recency features
        if "rest_days" in df.columns:
            df["recency_rest_days"] = df["rest_days"]
        if "back_to_back" in df.columns:
            df["recency_b2b"] = df["back_to_back"]

        return df

    # ─── Team recent stats lookup ─────────────────────────────────────────────

    def _get_team_recent_stats(
        self,
        team: str,
        before_date,
        team_games: pd.DataFrame,
        n_games: int = 15,
    ) -> dict:
        """
        Return a dict of recent aggregated stats for a team up to (not including)
        a given date.  Uses precomputed recency columns when available.
        """
        mask = (team_games["team"] == team) & (team_games["date"] < before_date)
        sub = team_games[mask].tail(n_games)

        if sub.empty:
            return {"n_games": 0}

        stats: dict = {"n_games": len(sub)}

        # Use the most-recent row's recency-weighted stats
        latest = sub.iloc[-1]
        for col in EFFICIENCY_COLS + OPTIONAL_COLS:
            key = f"recency_{col}"
            if key in latest.index:
                stats[f"recency_{col}"] = latest[key]
            elif col in latest.index:
                # Fallback: simple mean of last n_games
                stats[f"recency_{col}"] = sub[col].mean()

        # Rolling window stats from latest row
        for w in ROLLING_WINDOWS:
            for col in ["off_eff", "def_eff", "net_eff", "margin"]:
                key = f"{col}_roll{w}"
                if key in latest.index:
                    stats[key] = latest[key]

        # Volatility
        for col in ["margin", "team_pts", "opp_pts"]:
            key = f"{col}_std10"
            if key in latest.index:
                stats[key] = latest[key]

        # Schedule context from most recent game
        stats["last_rest_days"] = latest.get("rest_days", np.nan)
        stats["last_b2b"]       = latest.get("back_to_back", 0)

        return stats

    # ─── Utility ─────────────────────────────────────────────────────────────

    @staticmethod
    def _safe_sub(a, b) -> float:
        if a is None or b is None:
            return np.nan
        try:
            fa, fb = float(a), float(b)
            return fa - fb if (not math.isnan(fa) and not math.isnan(fb)) else np.nan
        except (TypeError, ValueError):
            return np.nan

    @staticmethod
    def _safe_mul(a, b) -> float:
        if a is None or b is None:
            return np.nan
        try:
            fa, fb = float(a), float(b)
            return fa * fb if (not math.isnan(fa) and not math.isnan(fb)) else np.nan
        except (TypeError, ValueError):
            return np.nan
