"""
Elo rating system for NCAA basketball.

Features:
  - Game-by-game Elo update after every result
  - Margin of victory (MOV) multiplier (capped)
  - Home court adjustment
  - Season-start regression to the mean
  - Win probability from Elo differential

Elo is used both as:
  1. A standalone predictor
  2. A feature in the ensemble ML model
"""

from __future__ import annotations

import math
from typing import Optional, Union
from datetime import date

import numpy as np
import pandas as pd

from config.settings import (
    ELO_INITIAL_RATING,
    ELO_K_FACTOR,
    ELO_HOME_ADVANTAGE,
    ELO_MOV_MULTIPLIER,
    ELO_MOV_CAP,
    ELO_SEASON_REGRESS,
    CURRENT_SEASON,
)
from src.utils.logging_config import get_logger

logger = get_logger(__name__)


class EloRatings:
    """
    Dynamic Elo rating system.

    Usage:
        elo = EloRatings()
        elo.fit(team_games_df)
        prob = elo.win_probability("Duke", "North Carolina", site="home")
        ratings = elo.get_ratings()
    """

    def __init__(
        self,
        initial_rating: float = ELO_INITIAL_RATING,
        k_factor: float = ELO_K_FACTOR,
        home_advantage: float = ELO_HOME_ADVANTAGE,
        use_mov: bool = ELO_MOV_MULTIPLIER,
        mov_cap: float = ELO_MOV_CAP,
        season_regress: float = ELO_SEASON_REGRESS,
    ):
        self.initial_rating  = initial_rating
        self.k_factor        = k_factor
        self.home_advantage  = home_advantage
        self.use_mov         = use_mov
        self.mov_cap         = mov_cap
        self.season_regress  = season_regress
        self._ratings: dict[str, float] = {}
        self._history: list[dict] = []

    # ─── Training ─────────────────────────────────────────────────────────────

    def fit(self, team_games: pd.DataFrame) -> "EloRatings":
        """
        Process game rows in chronological order to build Elo ratings.

        team_games must have columns:
          game_id, date, team, opponent, site, win, margin, season
        """
        required = {"team", "opponent", "date", "win"}
        missing = required - set(team_games.columns)
        if missing:
            logger.warning("EloRatings.fit: missing columns %s", missing)
            return self

        df = team_games.dropna(subset=["win"]).copy()
        df = df.sort_values("date").reset_index(drop=True)

        current_season: Optional[int] = None

        for _, row in df.iterrows():
            season = row.get("season")
            team   = row["team"]
            opp    = row["opponent"]
            site   = row.get("site", "neutral")
            win    = int(row["win"])
            margin = row.get("margin", 0) or 0

            # Season transition: regress toward mean
            if season and season != current_season:
                if current_season is not None:
                    self._regress_all()
                current_season = season

            # Ensure both teams have ratings
            if team not in self._ratings:
                self._ratings[team] = self.initial_rating
            if opp not in self._ratings:
                self._ratings[opp] = self.initial_rating

            # Home court adjustment
            hca = self.home_advantage if site == "home" else (
                -self.home_advantage if site == "away" else 0.0
            )

            # Expected win probability
            team_elo = self._ratings[team] + hca
            opp_elo  = self._ratings[opp]
            exp_win  = self._expected(team_elo, opp_elo)

            # K multiplier (MOV)
            k = self.k_factor
            if self.use_mov and margin:
                capped_mov = min(abs(margin), self.mov_cap)
                # FiveThirtyEight-style MOV multiplier
                k *= math.log(capped_mov + 1) * (2.2 / ((abs(team_elo - opp_elo) * 0.001) + 2.2))

            # Elo update
            delta = k * (win - exp_win)
            self._ratings[team] += delta
            self._ratings[opp]  -= delta   # zero-sum

            # Store history
            self._history.append({
                "date":           row["date"],
                "team":           team,
                "opponent":       opp,
                "elo_before":     self._ratings[team] - delta,
                "elo_after":      self._ratings[team],
                "exp_win":        round(exp_win, 4),
                "actual_win":     win,
                "elo_delta":      round(delta, 2),
            })

        logger.info("EloRatings fitted. %d teams.", len(self._ratings))
        return self

    # ─── Prediction ───────────────────────────────────────────────────────────

    def win_probability(
        self,
        team: str,
        opponent: str,
        site: str = "neutral",
    ) -> float:
        """Return expected win probability for team vs opponent."""
        t_elo = self._ratings.get(team, self.initial_rating)
        o_elo = self._ratings.get(opponent, self.initial_rating)

        hca = self.home_advantage if site == "home" else (
            -self.home_advantage if site == "away" else 0.0
        )
        return self._expected(t_elo + hca, o_elo)

    def predicted_spread(
        self,
        home_team: str,
        away_team: str,
        site: str = "home",
        points_per_elo: float = 0.04,
    ) -> float:
        """
        Convert Elo differential to a point spread estimate.
        Default calibration: ~1 Elo point ≈ 0.04 points in margin.
        (Tuned from historical data – adjust via points_per_elo.)
        """
        h_elo = self._ratings.get(home_team, self.initial_rating)
        a_elo = self._ratings.get(away_team, self.initial_rating)
        hca   = self.home_advantage if site == "home" else (
            -self.home_advantage if site == "away" else 0.0
        )
        diff  = (h_elo + hca) - a_elo
        return round(diff * points_per_elo, 2)

    # ─── Ratings access ───────────────────────────────────────────────────────

    def get_ratings(self) -> pd.DataFrame:
        """Return a sorted DataFrame of current team Elo ratings."""
        rows = [{"team": t, "elo": r} for t, r in self._ratings.items()]
        df = pd.DataFrame(rows).sort_values("elo", ascending=False).reset_index(drop=True)
        df["elo_rank"] = range(1, len(df) + 1)
        return df

    def get_team_elo(self, team: str) -> float:
        return self._ratings.get(team, self.initial_rating)

    def get_history(self) -> pd.DataFrame:
        return pd.DataFrame(self._history)

    # ─── Utilities ────────────────────────────────────────────────────────────

    @staticmethod
    def _expected(team_elo: float, opp_elo: float) -> float:
        """Standard Elo win expectancy."""
        return 1.0 / (1.0 + 10 ** ((opp_elo - team_elo) / 400.0))

    def _regress_all(self) -> None:
        """Pull all ratings toward the initial mean at season start."""
        for team in self._ratings:
            self._ratings[team] = (
                self._ratings[team] * (1 - self.season_regress)
                + self.initial_rating * self.season_regress
            )

    # ─── Snapshot for a specific date ────────────────────────────────────────

    def fit_as_of(self, team_games: pd.DataFrame, as_of_date) -> "EloRatings":
        """Fit Elo using only games before as_of_date."""
        filtered = team_games[team_games["date"] < as_of_date].copy()
        new_elo = EloRatings(
            initial_rating=self.initial_rating,
            k_factor=self.k_factor,
            home_advantage=self.home_advantage,
            use_mov=self.use_mov,
            mov_cap=self.mov_cap,
            season_regress=self.season_regress,
        )
        return new_elo.fit(filtered)

    def add_elo_features_to_games(
        self,
        games_df: pd.DataFrame,
        team_games: pd.DataFrame,
    ) -> pd.DataFrame:
        """
        For each game in games_df, compute pre-game Elo ratings for both teams
        by replaying history up to (but not including) that game.
        Adds columns: home_elo, away_elo, elo_diff, elo_win_prob.
        """
        games_df = games_df.sort_values("date").copy()
        elo = EloRatings(
            initial_rating=self.initial_rating,
            k_factor=self.k_factor,
            home_advantage=self.home_advantage,
            use_mov=self.use_mov,
        )

        home_elos, away_elos, elo_diffs, elo_probs = [], [], [], []

        for _, g in games_df.iterrows():
            game_date  = g["date"]
            home_team  = g["home_team"]
            away_team  = g["away_team"]
            site       = g.get("site", "home")

            # Update Elo with all games up to (not including) this game
            past = team_games[team_games["date"] < game_date]
            elo.fit(past)

            h_elo = elo.get_team_elo(home_team)
            a_elo = elo.get_team_elo(away_team)
            diff  = h_elo - a_elo + self.home_advantage
            prob  = self._expected(h_elo + self.home_advantage, a_elo)

            home_elos.append(h_elo)
            away_elos.append(a_elo)
            elo_diffs.append(diff)
            elo_probs.append(prob)

        games_df["home_elo"]       = home_elos
        games_df["away_elo"]       = away_elos
        games_df["elo_diff"]       = elo_diffs
        games_df["elo_win_prob"]   = elo_probs

        return games_df
