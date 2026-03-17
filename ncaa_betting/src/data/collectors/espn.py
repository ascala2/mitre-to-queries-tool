"""
ESPN API collector.

ESPN exposes public JSON endpoints (no API key required) for:
  - Scoreboard (today's games and recent results)
  - Game summaries (box scores, play-by-play)
  - Team rosters / schedules

These endpoints are not officially documented but are widely used.
If ESPN changes their schema this module needs updating.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from typing import Optional

import pandas as pd

from config.settings import ESPN_SCOREBOARD_BASE, ESPN_REQUEST_DELAY
from src.data.collectors.base_collector import BaseCollector
from src.utils.team_mapping import normalize


class ESPNCollector(BaseCollector):
    """Collector for ESPN's public JSON APIs."""

    SCOREBOARD_URL = f"{ESPN_SCOREBOARD_BASE}/scoreboard"
    SUMMARY_URL    = f"{ESPN_SCOREBOARD_BASE}/summary"
    TEAMS_URL      = f"{ESPN_SCOREBOARD_BASE}/teams"

    def __init__(self):
        super().__init__(ESPN_SCOREBOARD_BASE, request_delay=ESPN_REQUEST_DELAY)

    def collect(self, start_date: date, end_date: Optional[date] = None) -> pd.DataFrame:
        """
        Collect all games between start_date and end_date.

        Returns a DataFrame with game-level information (teams, scores, site).
        """
        if end_date is None:
            end_date = start_date

        frames = []
        current = start_date
        while current <= end_date:
            day_games = self.collect_scoreboard(current)
            if not day_games.empty:
                frames.append(day_games)
            current += timedelta(days=1)

        return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()

    # ─── Scoreboard ───────────────────────────────────────────────────────────

    def collect_scoreboard(self, game_date: date) -> pd.DataFrame:
        """Return game summaries for a single date."""
        date_str = game_date.strftime("%Y%m%d")
        self.logger.info("Fetching ESPN scoreboard for %s", date_str)

        resp = self.get(self.SCOREBOARD_URL, params={"dates": date_str, "groups": "50", "limit": "500"})
        if resp is None:
            self.logger.warning("ESPN scoreboard unavailable for %s", date_str)
            return pd.DataFrame()

        try:
            data = resp.json()
        except json.JSONDecodeError:
            self.logger.warning("ESPN scoreboard JSON parse error for %s", date_str)
            return pd.DataFrame()

        events = data.get("events", [])
        if not events:
            return pd.DataFrame()

        rows = []
        for event in events:
            row = self._parse_event(event)
            if row:
                rows.append(row)

        return pd.DataFrame(rows)

    def _parse_event(self, event: dict) -> Optional[dict]:
        """Parse a single ESPN event dict into a flat row."""
        try:
            eid = event["id"]
            game_date = event.get("date", "")[:10]  # ISO date
            status = event.get("status", {}).get("type", {}).get("name", "")
            is_final = (status == "STATUS_FINAL")

            competitions = event.get("competitions", [])
            if not competitions:
                return None
            comp = competitions[0]

            competitors = comp.get("competitors", [])
            if len(competitors) < 2:
                return None

            # Identify home and away
            home = next((c for c in competitors if c.get("homeAway") == "home"), competitors[0])
            away = next((c for c in competitors if c.get("homeAway") == "away"), competitors[1])

            home_team = normalize(home.get("team", {}).get("displayName", ""))
            away_team = normalize(away.get("team", {}).get("displayName", ""))
            home_score = int(home.get("score", 0)) if is_final else None
            away_score = int(away.get("score", 0)) if is_final else None

            # Neutral site
            neutral = comp.get("neutralSite", False)
            venue = comp.get("venue", {}).get("fullName", "")

            # Conference game flag
            conf_comp = comp.get("conferenceCompetition", False)

            return {
                "game_id":      eid,
                "game_date":    game_date,
                "home_team":    home_team,
                "away_team":    away_team,
                "home_score":   home_score,
                "away_score":   away_score,
                "neutral_site": neutral,
                "venue":        venue,
                "conf_game":    conf_comp,
                "is_final":     is_final,
                "status":       status,
            }
        except (KeyError, TypeError, ValueError) as e:
            self.logger.debug("Event parse error: %s", e)
            return None

    # ─── Box Score ────────────────────────────────────────────────────────────

    def collect_box_score(self, game_id: str) -> dict:
        """
        Fetch the full box score JSON for a completed game.
        Returns a dict with keys: 'home', 'away', each containing stat dicts.
        """
        resp = self.get(self.SUMMARY_URL, params={"event": game_id})
        if resp is None:
            return {}

        try:
            data = resp.json()
        except json.JSONDecodeError:
            return {}

        boxes = data.get("boxscore", {}).get("players", [])
        result = {}
        for side in boxes:
            team_name = normalize(side.get("team", {}).get("displayName", ""))
            home_away = side.get("homeAway", "")
            stats = self._flatten_box_stats(side.get("statistics", []))
            result[home_away] = {"team": team_name, "stats": stats}

        return result

    @staticmethod
    def _flatten_box_stats(statistics: list) -> dict:
        """Flatten ESPN statistics list into a flat dict."""
        flat = {}
        for stat_block in statistics:
            labels = stat_block.get("labels", [])
            totals = stat_block.get("totals", [])
            for label, val in zip(labels, totals):
                flat[label] = val
        return flat

    # ─── Teams list ───────────────────────────────────────────────────────────

    def collect_teams(self, limit: int = 500) -> pd.DataFrame:
        """Fetch the list of D1 teams from ESPN."""
        resp = self.get(self.TEAMS_URL, params={"groups": "50", "limit": str(limit)})
        if resp is None:
            return pd.DataFrame()

        try:
            data = resp.json()
        except json.JSONDecodeError:
            return pd.DataFrame()

        sports = data.get("sports", [])
        rows = []
        for sport in sports:
            for league in sport.get("leagues", []):
                for team in league.get("teams", []):
                    t = team.get("team", {})
                    rows.append({
                        "espn_id":       t.get("id"),
                        "abbrev":        t.get("abbreviation"),
                        "display_name":  t.get("displayName"),
                        "location":      t.get("location"),
                        "canonical":     normalize(t.get("displayName", "")),
                    })
        return pd.DataFrame(rows)

    # ─── Season schedule ──────────────────────────────────────────────────────

    def collect_season_games(self, season: int) -> pd.DataFrame:
        """
        Collect all games for a full season by iterating through weeks.

        Uses approximate date ranges for the D1 season:
          Nov 1 → Apr 10
        """
        season_start = date(season - 1, 11, 1)
        season_end   = date(season, 4, 10)
        self.logger.info(
            "Collecting ESPN season %d (%s → %s)",
            season, season_start, season_end,
        )
        return self.collect(season_start, season_end)
