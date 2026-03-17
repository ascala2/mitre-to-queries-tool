"""
Efficiency-based power ratings.

Builds adjusted offensive/defensive efficiency and net rating for each team
using iterative regression (similar to KenPom's methodology):

  AdjO_i ≈ raw_off_eff_i × (national avg off eff / opponent avg def eff)
  AdjD_i ≈ raw_def_eff_i × (national avg def eff / opponent avg off eff)

We solve this via iteration until convergence, then apply recency weighting.

Rating components:
  - adj_off:   adjusted offensive efficiency (pts per 100 poss vs avg D)
  - adj_def:   adjusted defensive efficiency (pts allowed per 100 poss vs avg O)
  - adj_net:   adj_off - adj_def (net rating)
  - adj_tempo: adjusted tempo (possessions per game)
  - sos:       strength of schedule (average opponent adj_net)
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from typing import Optional

from config.settings import MIN_GAMES_STABLE, NATIONAL_AVG_OFF, NATIONAL_AVG_DEF, NATIONAL_TEMPO
from src.utils.logging_config import get_logger

logger = get_logger(__name__)


class PowerRatings:
    """
    Iterative efficiency-based team power ratings.

    Usage:
        pr = PowerRatings()
        pr.fit(team_games_df)       # train on historical games
        ratings = pr.get_ratings()  # returns DataFrame of team ratings
        pred = pr.predict_margin("Duke", "North Carolina", site="neutral")
    """

    def __init__(
        self,
        n_iterations: int = 10,
        recency_halflife: int = 20,
    ):
        self.n_iterations   = n_iterations
        self.recency_halflife = recency_halflife
        self.ratings_: Optional[pd.DataFrame] = None
        self._game_cache: Optional[pd.DataFrame] = None

    # ─── Training ─────────────────────────────────────────────────────────────

    def fit(self, team_games: pd.DataFrame) -> "PowerRatings":
        """
        Compute ratings from the game-level DataFrame.

        team_games must have:
          team, opponent, off_eff, def_eff, tempo, date
        """
        required = {"team", "opponent", "date"}
        missing = required - set(team_games.columns)
        if missing:
            logger.warning("PowerRatings.fit: missing columns %s", missing)
            return self

        self._game_cache = team_games.copy()

        # Use either pre-computed efficiency or compute simple raw version
        df = self._prepare_game_data(team_games)
        ratings = self._iterate_ratings(df)
        ratings = self._add_sos(ratings, df)
        ratings = self._compute_adjusted_tempo(ratings, df)
        self.ratings_ = ratings
        logger.info("PowerRatings fitted. %d teams rated.", len(ratings))
        return self

    def get_ratings(self) -> pd.DataFrame:
        if self.ratings_ is None:
            raise RuntimeError("Call fit() before get_ratings()")
        return self.ratings_.copy()

    def get_team_rating(self, team: str) -> Optional[pd.Series]:
        if self.ratings_ is None:
            return None
        mask = self.ratings_["team"] == team
        if not mask.any():
            return None
        return self.ratings_[mask].iloc[0]

    # ─── Prediction ───────────────────────────────────────────────────────────

    def predict_margin(
        self,
        home_team: str,
        away_team: str,
        site: str = "home",
        home_court_value: float = 3.5,
    ) -> dict:
        """
        Project the margin and total using rating differentials.

        Returns dict with:
          projected_margin, projected_total, projected_home_pts,
          projected_away_pts, home_win_prob
        """
        hr = self.get_team_rating(home_team)
        ar = self.get_team_rating(away_team)

        defaults = self.ratings_[["adj_off", "adj_def", "adj_tempo"]].mean() if self.ratings_ is not None else pd.Series({
            "adj_off": NATIONAL_AVG_OFF, "adj_def": NATIONAL_AVG_DEF, "adj_tempo": NATIONAL_TEMPO
        })

        h_off   = hr["adj_off"]   if hr is not None else defaults["adj_off"]
        h_def   = hr["adj_def"]   if hr is not None else defaults["adj_def"]
        h_tempo = hr["adj_tempo"] if hr is not None else defaults["adj_tempo"]

        a_off   = ar["adj_off"]   if ar is not None else defaults["adj_off"]
        a_def   = ar["adj_def"]   if ar is not None else defaults["adj_def"]
        a_tempo = ar["adj_tempo"] if ar is not None else defaults["adj_tempo"]

        # Expected possessions: average of two tempos
        exp_poss = (h_tempo + a_tempo) / 2.0

        # Points per possession scaled from per-100
        h_ppp = (h_off / 100) * (NATIONAL_AVG_DEF / (a_def + 1e-9)) * NATIONAL_AVG_DEF / 100
        a_ppp = (a_off / 100) * (NATIONAL_AVG_DEF / (h_def + 1e-9)) * NATIONAL_AVG_DEF / 100

        # Actual point estimates
        home_pts = exp_poss * h_ppp
        away_pts = exp_poss * a_ppp

        # Home court adjustment
        hca = home_court_value if site == "home" else (-home_court_value if site == "away" else 0.0)
        home_pts += hca / 2
        away_pts -= hca / 2

        margin = home_pts - away_pts
        total  = home_pts + away_pts

        # Win probability from margin using logistic approximation
        win_prob = 1 / (1 + np.exp(-margin / 10.0))

        return {
            "projected_home_pts": round(home_pts, 1),
            "projected_away_pts": round(away_pts, 1),
            "projected_margin":   round(margin, 2),
            "projected_total":    round(total, 1),
            "home_win_prob":      round(win_prob, 4),
        }

    # ─── Iterative rating engine ──────────────────────────────────────────────

    def _prepare_game_data(self, team_games: pd.DataFrame) -> pd.DataFrame:
        """Build a clean per-game efficiency table with recency weights."""
        df = team_games.copy()

        # If efficiency cols are missing, compute naive version
        if "off_eff" not in df.columns:
            # Use raw PPG if available
            if "team_pts" in df.columns and "opp_pts" in df.columns:
                df["off_eff"] = df["team_pts"]
                df["def_eff"] = df["opp_pts"]
            else:
                logger.warning("No efficiency data for PowerRatings – returning empty")
                return pd.DataFrame()

        if "tempo" not in df.columns:
            df["tempo"] = NATIONAL_TEMPO

        # Recency weights
        df = df.sort_values(["team", "date"]).reset_index(drop=True)
        decay = np.log(2) / self.recency_halflife
        df["game_age"] = df.groupby("team").cumcount(ascending=False)
        df["weight"]   = np.exp(-decay * df["game_age"])

        # Only use games with both teams having enough games
        team_counts = df.groupby("team").size()
        stable_teams = team_counts[team_counts >= MIN_GAMES_STABLE].index
        df = df[df["team"].isin(stable_teams) & df["opponent"].isin(stable_teams)].copy()

        return df

    def _iterate_ratings(self, df: pd.DataFrame) -> pd.DataFrame:
        """
        Iterative solution for adjusted efficiency.
        Start with raw efficiency, then adjust for opponent strength repeatedly.
        """
        if df.empty:
            return pd.DataFrame()

        # Initialize with weighted raw efficiency
        def weighted_mean(grp, col):
            w = grp["weight"]
            return np.average(grp[col], weights=w) if w.sum() > 0 else grp[col].mean()

        raw_off = df.groupby("team").apply(lambda g: weighted_mean(g, "off_eff")).rename("adj_off")
        raw_def = df.groupby("team").apply(lambda g: weighted_mean(g, "def_eff")).rename("adj_def")

        ratings = pd.DataFrame({"adj_off": raw_off, "adj_def": raw_def})
        natl_avg_off = ratings["adj_off"].mean()
        natl_avg_def = ratings["adj_def"].mean()

        # Iterate
        for iteration in range(self.n_iterations):
            new_adj_off = {}
            new_adj_def = {}

            for team in ratings.index:
                opp_games = df[df["team"] == team]
                if opp_games.empty:
                    new_adj_off[team] = natl_avg_off
                    new_adj_def[team] = natl_avg_def
                    continue

                opp_def = opp_games["opponent"].map(ratings["adj_def"]).fillna(natl_avg_def)
                opp_off = opp_games["opponent"].map(ratings["adj_off"]).fillna(natl_avg_off)
                w = opp_games["weight"].values

                # adj_off = raw_off × (natl_avg_def / opp_adj_def)
                adj_factors_off = natl_avg_def / opp_def.clip(50).values
                adj_factors_def = natl_avg_off / opp_off.clip(50).values

                new_adj_off[team] = np.average(
                    opp_games["off_eff"].values * adj_factors_off, weights=w
                )
                new_adj_def[team] = np.average(
                    opp_games["def_eff"].values * adj_factors_def, weights=w
                )

            ratings["adj_off"] = pd.Series(new_adj_off)
            ratings["adj_def"] = pd.Series(new_adj_def)

            # Re-center
            delta_off = natl_avg_off - ratings["adj_off"].mean()
            delta_def = natl_avg_def - ratings["adj_def"].mean()
            ratings["adj_off"] += delta_off
            ratings["adj_def"] += delta_def

        ratings["adj_net"] = ratings["adj_off"] - ratings["adj_def"]
        ratings = ratings.reset_index().rename(columns={"index": "team"})
        # Sort by net
        ratings = ratings.sort_values("adj_net", ascending=False).reset_index(drop=True)
        ratings["rank"] = range(1, len(ratings) + 1)
        return ratings

    def _add_sos(self, ratings: pd.DataFrame, df: pd.DataFrame) -> pd.DataFrame:
        """Strength of schedule: average opponent adj_net."""
        if ratings.empty or df.empty:
            ratings["sos"] = 0.0
            return ratings

        net_map = ratings.set_index("team")["adj_net"].to_dict()
        sos = df.groupby("team")["opponent"].apply(
            lambda opp_list: np.mean([net_map.get(o, 0) for o in opp_list])
        ).rename("sos")
        ratings = ratings.merge(sos, on="team", how="left")
        ratings["sos"] = ratings["sos"].fillna(0)
        return ratings

    def _compute_adjusted_tempo(self, ratings: pd.DataFrame, df: pd.DataFrame) -> pd.DataFrame:
        """Compute each team's adjusted tempo vs national average."""
        if df.empty or "tempo" not in df.columns:
            ratings["adj_tempo"] = NATIONAL_TEMPO
            return ratings

        raw_tempo = df.groupby("team").apply(
            lambda g: np.average(g["tempo"], weights=g["weight"]) if g["weight"].sum() > 0 else g["tempo"].mean()
        ).rename("adj_tempo")

        natl_tempo = raw_tempo.mean()

        ratings = ratings.merge(raw_tempo, on="team", how="left")
        ratings["adj_tempo"] = ratings["adj_tempo"].fillna(natl_tempo)
        return ratings

    # ─── Snapshot for a specific date ────────────────────────────────────────

    def fit_as_of(self, team_games: pd.DataFrame, as_of_date) -> "PowerRatings":
        """Fit ratings using only games played before as_of_date."""
        filtered = team_games[team_games["date"] < as_of_date].copy()
        return self.fit(filtered)
