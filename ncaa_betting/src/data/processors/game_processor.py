"""
Game-level data processor.

Responsibilities:
  1. Standardize raw game DataFrames from multiple sources
  2. Estimate possessions when not directly available
  3. Compute per-game efficiency metrics
  4. Add schedule context (rest days, back-to-backs, home/away)
  5. Build the master game-level dataset used for feature engineering
"""

from __future__ import annotations

import math
from datetime import date, timedelta
from typing import Optional

import numpy as np
import pandas as pd

from config.settings import POSSESSION_FTA_FACTOR, HOME_COURT_DEFAULT
from src.utils.team_mapping import normalize
from src.utils.logging_config import get_logger

logger = get_logger(__name__)


class GameProcessor:
    """Cleans and enriches raw game data."""

    # Expected column aliases coming from ESPN / Sports-Reference scrapers
    _COL_MAP = {
        # ESPN columns
        "home_team":    "home_team",
        "away_team":    "away_team",
        "home_score":   "home_pts",
        "away_score":   "away_pts",
        "game_date":    "date",
        "conf_game":    "conf_game",
        "neutral_site": "neutral",
        # Sports-Reference columns (game logs)
        "Tm":           "team_pts",
        "Opp":          "opp_pts_col",
        "School":       "team",
        "Opponent":     "opponent",
        "Date":         "date",
        "Pts":          "team_pts",
        "Pts.1":        "opp_pts",
    }

    def process(self, raw: pd.DataFrame, source: str = "espn") -> pd.DataFrame:
        """
        Main entry point.  raw is the scraped DataFrame; source tells
        us which column names to expect.
        """
        if raw.empty:
            return pd.DataFrame()

        df = raw.copy()
        df = self._normalize_columns(df, source)
        df = self._normalize_team_names(df)
        df = self._parse_dates(df)
        df = self._infer_results(df)
        return df

    def build_team_game_rows(self, games_df: pd.DataFrame) -> pd.DataFrame:
        """
        Explode a game-level DataFrame (one row per game) into
        a team-game-level DataFrame (one row per team per game).
        This is the primary format used throughout the model.
        """
        if games_df.empty:
            return pd.DataFrame()

        rows = []
        for _, g in games_df.iterrows():
            home_row = self._make_team_row(g, side="home")
            away_row = self._make_team_row(g, side="away")
            if home_row and away_row:
                rows.extend([home_row, away_row])

        if not rows:
            return pd.DataFrame()

        df = pd.DataFrame(rows)
        df = df.sort_values("date").reset_index(drop=True)
        df = self._add_schedule_context(df)
        return df

    # ─── Private helpers ──────────────────────────────────────────────────────

    def _normalize_columns(self, df: pd.DataFrame, source: str) -> pd.DataFrame:
        """Rename source-specific columns to internal names."""
        rename = {}
        for old, new in self._COL_MAP.items():
            if old in df.columns:
                rename[old] = new
        return df.rename(columns=rename)

    def _normalize_team_names(self, df: pd.DataFrame) -> pd.DataFrame:
        """Apply canonical team name normalization."""
        for col in ["home_team", "away_team", "team", "opponent"]:
            if col in df.columns:
                df[col] = df[col].apply(lambda x: normalize(str(x)) if pd.notna(x) else x)
        return df

    def _parse_dates(self, df: pd.DataFrame) -> pd.DataFrame:
        """Ensure the date column is a proper date type."""
        if "date" in df.columns:
            df["date"] = pd.to_datetime(df["date"], errors="coerce").dt.date
        return df

    def _infer_results(self, df: pd.DataFrame) -> pd.DataFrame:
        """Add win/loss/margin columns if not present."""
        if "home_pts" in df.columns and "away_pts" in df.columns:
            df["home_margin"] = df["home_pts"] - df["away_pts"]
            df["total_pts"]   = df["home_pts"] + df["away_pts"]
            df["home_win"]    = (df["home_margin"] > 0).astype(float)
            df["ot_flag"]     = 0  # placeholder; ESPN doesn't directly flag OT here
        return df

    def _make_team_row(self, g: pd.Series, side: str) -> Optional[dict]:
        """Create a team-game row from one side of a game."""
        opp_side = "away" if side == "home" else "home"

        team    = g.get(f"{side}_team")
        opp     = g.get(f"{opp_side}_team")
        pts     = g.get(f"{side}_pts")
        opp_pts = g.get(f"{opp_side}_pts")

        if pd.isna(team) or pd.isna(opp):
            return None

        is_neutral = bool(g.get("neutral", False))
        if is_neutral:
            site = "neutral"
        elif side == "home":
            site = "home"
        else:
            site = "away"

        margin = None
        if pd.notna(pts) and pd.notna(opp_pts):
            margin = float(pts) - float(opp_pts)

        return {
            "game_id":   g.get("game_id"),
            "date":      g.get("date"),
            "team":      team,
            "opponent":  opp,
            "site":      site,
            "team_pts":  float(pts) if pd.notna(pts) else None,
            "opp_pts":   float(opp_pts) if pd.notna(opp_pts) else None,
            "margin":    margin,
            "win":       int(margin > 0) if margin is not None else None,
            "conf_game": bool(g.get("conf_game", False)),
            "season":    g.get("season"),
        }

    # ─── Schedule context ─────────────────────────────────────────────────────

    def _add_schedule_context(self, df: pd.DataFrame) -> pd.DataFrame:
        """
        Add rest days, back-to-back flags, and consecutive game counts
        for each team-game row.
        """
        df = df.sort_values(["team", "date"]).reset_index(drop=True)

        # Rest days since last game
        df["prev_date"] = df.groupby("team")["date"].shift(1)
        df["rest_days"] = df.apply(
            lambda r: (r["date"] - r["prev_date"]).days
            if pd.notna(r["prev_date"]) else None,
            axis=1,
        )
        df["back_to_back"] = df["rest_days"].apply(lambda x: int(x == 1) if pd.notna(x) else 0)
        df["short_rest"]   = df["rest_days"].apply(lambda x: int(x <= 2) if pd.notna(x) else 0)

        # Home court advantage value (configurable)
        df["home_court_value"] = df["site"].map({
            "home":    HOME_COURT_DEFAULT,
            "away":   -HOME_COURT_DEFAULT,
            "neutral": 0.0,
        }).fillna(0.0)

        df.drop(columns=["prev_date"], inplace=True)
        return df

    # ─── Possession estimation ────────────────────────────────────────────────

    @staticmethod
    def estimate_possessions(
        fga: float, orb: float, tov: float, fta: float,
        opp_fga: float, opp_orb: float, opp_tov: float, opp_fta: float,
    ) -> float:
        """
        Oliver possession formula (both-team average):
          poss ≈ 0.5 * ((FGA - ORB + TOV + 0.44*FTA)
                       + (OppFGA - OppORB + OppTOV + 0.44*OppFTA))
        """
        t = fga - orb + tov + POSSESSION_FTA_FACTOR * fta
        o = opp_fga - opp_orb + opp_tov + POSSESSION_FTA_FACTOR * opp_fta
        return 0.5 * (t + o)

    @staticmethod
    def compute_efficiency(pts: float, possessions: float) -> float:
        """Points per 100 possessions."""
        if possessions <= 0:
            return 0.0
        return (pts / possessions) * 100

    @staticmethod
    def compute_efg(fg: float, fg3: float, fga: float) -> float:
        """Effective field goal %: (FG + 0.5*3P) / FGA"""
        if fga <= 0:
            return 0.0
        return (fg + 0.5 * fg3) / fga

    @staticmethod
    def compute_tov_pct(tov: float, fga: float, fta: float) -> float:
        """TOV%: TOV / (FGA + 0.44*FTA + TOV)"""
        denom = fga + POSSESSION_FTA_FACTOR * fta + tov
        if denom <= 0:
            return 0.0
        return tov / denom

    @staticmethod
    def compute_orb_pct(orb: float, opp_drb: float) -> float:
        """ORB%: ORB / (ORB + OppDRB)"""
        denom = orb + opp_drb
        if denom <= 0:
            return 0.0
        return orb / denom

    @staticmethod
    def compute_ftr(fta: float, fga: float) -> float:
        """Free throw rate: FTA / FGA"""
        if fga <= 0:
            return 0.0
        return fta / fga

    def enrich_box_stats(self, df: pd.DataFrame) -> pd.DataFrame:
        """
        Given a DataFrame with raw box-score columns, compute all
        per-possession efficiency stats in place.
        """
        required = ["fga", "orb", "tov", "fta", "opp_fga", "opp_orb", "opp_tov", "opp_fta"]
        if not all(c in df.columns for c in required):
            logger.warning("Box-score columns missing; skipping efficiency enrichment")
            return df

        df["possessions"] = df.apply(
            lambda r: self.estimate_possessions(
                r["fga"], r["orb"], r["tov"], r["fta"],
                r["opp_fga"], r["opp_orb"], r["opp_tov"], r["opp_fta"],
            ),
            axis=1,
        )

        if "team_pts" in df.columns:
            df["off_eff"]  = df.apply(lambda r: self.compute_efficiency(r["team_pts"], r["possessions"]), axis=1)
        if "opp_pts" in df.columns:
            df["def_eff"]  = df.apply(lambda r: self.compute_efficiency(r["opp_pts"], r["possessions"]), axis=1)
            df["net_eff"]  = df.get("off_eff", 0) - df.get("def_eff", 0)

        if all(c in df.columns for c in ["fg", "fg3", "fga"]):
            df["efg_pct"]  = df.apply(lambda r: self.compute_efg(r["fg"], r["fg3"], r["fga"]), axis=1)
        if all(c in df.columns for c in ["opp_fg", "opp_fg3", "opp_fga"]):
            df["opp_efg_pct"] = df.apply(lambda r: self.compute_efg(r["opp_fg"], r["opp_fg3"], r["opp_fga"]), axis=1)

        if all(c in df.columns for c in ["tov", "fga", "fta"]):
            df["tov_pct"]   = df.apply(lambda r: self.compute_tov_pct(r["tov"], r["fga"], r["fta"]), axis=1)
        if all(c in df.columns for c in ["opp_tov", "opp_fga", "opp_fta"]):
            df["opp_tov_pct"] = df.apply(lambda r: self.compute_tov_pct(r["opp_tov"], r["opp_fga"], r["opp_fta"]), axis=1)

        if all(c in df.columns for c in ["orb", "opp_drb"]):
            df["orb_pct"]   = df.apply(lambda r: self.compute_orb_pct(r["orb"], r["opp_drb"]), axis=1)
        if all(c in df.columns for c in ["drb", "opp_orb"]):
            df["drb_pct"]   = df.apply(lambda r: self.compute_orb_pct(r["drb"], r["opp_orb"]), axis=1)

        if all(c in df.columns for c in ["fta", "fga"]):
            df["ftr"]         = df.apply(lambda r: self.compute_ftr(r["fta"], r["fga"]), axis=1)
        if all(c in df.columns for c in ["opp_fta", "opp_fga"]):
            df["opp_ftr"]     = df.apply(lambda r: self.compute_ftr(r["opp_fta"], r["opp_fga"]), axis=1)

        if "possessions" in df.columns:
            df["tempo"] = df["possessions"]   # possessions per game ≈ tempo

        return df
