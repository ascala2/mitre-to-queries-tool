"""
The-Odds-API collector (https://the-odds-api.com).

Pulls:
  - Current live odds (spreads, totals, moneylines)
  - Historical odds snapshots if the plan supports it

Requires: ODDS_API_KEY environment variable.
If the key is missing, the collector logs a warning and returns empty frames.
The rest of the pipeline continues with market features set to NaN.

API docs: https://the-odds-api.com/lob/sports-odds-api/overview/
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Optional

import pandas as pd

from config.settings import ODDS_API_BASE, ODDS_API_KEY
from src.data.collectors.base_collector import BaseCollector
from src.utils.team_mapping import normalize


# NCAA basketball sport key on the-odds-api
NCAA_SPORT_KEY = "basketball_ncaab"


class OddsAPICollector(BaseCollector):
    """Collector for the-odds-api.com."""

    ODDS_URL       = f"{ODDS_API_BASE}/sports/{NCAA_SPORT_KEY}/odds"
    SCORES_URL     = f"{ODDS_API_BASE}/sports/{NCAA_SPORT_KEY}/scores"
    HISTORICAL_URL = f"{ODDS_API_BASE}/historical/sports/{NCAA_SPORT_KEY}/odds"

    MARKETS = ["spreads", "totals", "h2h"]  # spread, total, moneyline

    def __init__(self):
        super().__init__(ODDS_API_BASE, request_delay=1.0)
        self._key = ODDS_API_KEY
        if not self._key:
            self.logger.warning(
                "ODDS_API_KEY not set – market features will be unavailable. "
                "Set the environment variable to enable live odds."
            )

    def _key_params(self) -> dict:
        return {"apiKey": self._key}

    @property
    def available(self) -> bool:
        return bool(self._key)

    # ─── Live odds ────────────────────────────────────────────────────────────

    def collect(self, **kwargs) -> pd.DataFrame:
        """Fetch current odds for all upcoming NCAA games."""
        return self.collect_current_odds()

    def collect_current_odds(self) -> pd.DataFrame:
        """Return a DataFrame of current odds for upcoming games."""
        if not self.available:
            return pd.DataFrame()

        params = {
            **self._key_params(),
            "regions":      "us",
            "markets":      ",".join(self.MARKETS),
            "oddsFormat":   "american",
            "dateFormat":   "iso",
        }
        resp = self.get(self.ODDS_URL, params=params)
        if resp is None:
            self.logger.warning("Odds API unavailable")
            return pd.DataFrame()

        try:
            data = resp.json()
        except json.JSONDecodeError:
            return pd.DataFrame()

        if isinstance(data, dict) and "message" in data:
            self.logger.warning("Odds API error: %s", data["message"])
            return pd.DataFrame()

        return self._parse_odds_list(data)

    # ─── Historical odds ──────────────────────────────────────────────────────

    def collect_historical_odds(self, snapshot_time: datetime) -> pd.DataFrame:
        """
        Fetch historical odds snapshot (requires paid plan).
        snapshot_time: UTC datetime.
        """
        if not self.available:
            return pd.DataFrame()

        params = {
            **self._key_params(),
            "regions":    "us",
            "markets":    ",".join(self.MARKETS),
            "oddsFormat": "american",
            "dateFormat": "iso",
            "date":       snapshot_time.strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        resp = self.get(self.HISTORICAL_URL, params=params)
        if resp is None:
            return pd.DataFrame()

        try:
            data = resp.json()
        except json.JSONDecodeError:
            return pd.DataFrame()

        events = data.get("data", [])
        return self._parse_odds_list(events)

    # ─── Scores (recent results with odds context) ────────────────────────────

    def collect_recent_scores(self, days_from: int = 3) -> pd.DataFrame:
        """Fetch recently completed game scores (useful for line reconciliation)."""
        if not self.available:
            return pd.DataFrame()

        params = {
            **self._key_params(),
            "daysFrom":   str(days_from),
            "dateFormat": "iso",
        }
        resp = self.get(self.SCORES_URL, params=params)
        if resp is None:
            return pd.DataFrame()

        try:
            data = resp.json()
        except json.JSONDecodeError:
            return pd.DataFrame()

        rows = []
        for event in data:
            row = {
                "game_id":    event.get("id"),
                "game_date":  event.get("commence_time", "")[:10],
                "home_team":  normalize(event.get("home_team", "")),
                "away_team":  normalize(event.get("away_team", "")),
                "completed":  event.get("completed", False),
            }
            scores = event.get("scores") or []
            for s in scores:
                if s.get("name") == event.get("home_team"):
                    row["home_score"] = s.get("score")
                else:
                    row["away_score"] = s.get("score")
            rows.append(row)

        return pd.DataFrame(rows)

    # ─── Parser ───────────────────────────────────────────────────────────────

    def _parse_odds_list(self, events: list) -> pd.DataFrame:
        """Parse a list of event dicts into a flat DataFrame."""
        rows = []
        for event in events:
            row = self._parse_single_event(event)
            if row:
                rows.append(row)
        return pd.DataFrame(rows) if rows else pd.DataFrame()

    def _parse_single_event(self, event: dict) -> Optional[dict]:
        """Extract best available market for each game."""
        try:
            row = {
                "game_id":   event.get("id"),
                "game_date": event.get("commence_time", "")[:10],
                "home_team": normalize(event.get("home_team", "")),
                "away_team": normalize(event.get("away_team", "")),
            }
            # Collect prices from all bookmakers and take consensus / best
            spreads, totals, h2h = [], [], []
            for bm in event.get("bookmakers", []):
                for market in bm.get("markets", []):
                    key = market.get("key")
                    outcomes = market.get("outcomes", [])
                    if key == "spreads":
                        spreads.append(outcomes)
                    elif key == "totals":
                        totals.append(outcomes)
                    elif key == "h2h":
                        h2h.append(outcomes)

            row.update(self._best_spread(event.get("home_team", ""), spreads))
            row.update(self._best_total(totals))
            row.update(self._best_moneyline(event.get("home_team", ""), h2h))

            return row
        except Exception as e:  # noqa: BLE001
            self.logger.debug("Odds parse error: %s", e)
            return None

    @staticmethod
    def _best_spread(home_name: str, spread_lists: list) -> dict:
        """Average spread across available books."""
        home_pts, away_pts = [], []
        for outcomes in spread_lists:
            for o in outcomes:
                if o.get("name") == home_name:
                    home_pts.append(float(o.get("point", 0)))
                else:
                    away_pts.append(float(o.get("point", 0)))
        if not home_pts:
            return {"home_spread": None, "away_spread": None}
        return {
            "home_spread": round(sum(home_pts) / len(home_pts), 1),
            "away_spread": round(sum(away_pts) / len(away_pts), 1),
        }

    @staticmethod
    def _best_total(total_lists: list) -> dict:
        """Average total across available books."""
        overs = []
        for outcomes in total_lists:
            for o in outcomes:
                if o.get("name") == "Over":
                    overs.append(float(o.get("point", 0)))
        if not overs:
            return {"market_total": None}
        return {"market_total": round(sum(overs) / len(overs), 1)}

    @staticmethod
    def _best_moneyline(home_name: str, ml_lists: list) -> dict:
        """Average American moneyline across books, convert to implied prob."""
        home_mls, away_mls = [], []
        for outcomes in ml_lists:
            for o in outcomes:
                price = o.get("price", 0)
                if o.get("name") == home_name:
                    home_mls.append(int(price))
                else:
                    away_mls.append(int(price))

        def implied(ml: float) -> float:
            if ml < 0:
                return (-ml) / (-ml + 100)
            return 100 / (ml + 100)

        home_imp = (sum(implied(m) for m in home_mls) / len(home_mls)) if home_mls else None
        away_imp = (sum(implied(m) for m in away_mls) / len(away_mls)) if away_mls else None

        avg_home_ml = (sum(home_mls) / len(home_mls)) if home_mls else None
        avg_away_ml = (sum(away_mls) / len(away_mls)) if away_mls else None

        return {
            "home_ml":          round(avg_home_ml) if avg_home_ml else None,
            "away_ml":          round(avg_away_ml) if avg_away_ml else None,
            "home_implied_prob": round(home_imp, 4) if home_imp else None,
            "away_implied_prob": round(away_imp, 4) if away_imp else None,
        }
