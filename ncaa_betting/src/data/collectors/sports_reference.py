"""
Sports-Reference (sports-reference.com/cbb) collector.

Pulls:
  - Season schedule / results per team
  - Box-score advanced stats per game
  - Team season summary (efficiency, four factors, etc.)

NOTE: Sports-Reference blocks automated scrapers aggressively.
      This collector implements polite scraping with long delays.
      If blocked (HTTP 429 / 403), it raises DataSourceUnavailableError
      so the pipeline can fall back gracefully.
"""

from __future__ import annotations

import time
import re
from datetime import date
from typing import Optional, Iterator

import pandas as pd
from bs4 import BeautifulSoup

from config.settings import SPORTS_REFERENCE_BASE, SR_REQUEST_DELAY
from src.data.collectors.base_collector import BaseCollector
from src.utils.team_mapping import normalize


class DataSourceUnavailableError(RuntimeError):
    """Raised when a data source is blocked or unavailable."""


class SportsReferenceCollector(BaseCollector):
    """Scraper for sports-reference.com/cbb."""

    def __init__(self):
        super().__init__(SPORTS_REFERENCE_BASE, request_delay=SR_REQUEST_DELAY)

    # ─── Public interface ─────────────────────────────────────────────────────

    def collect(
        self,
        season: int,
        team_slug: Optional[str] = None,
    ) -> pd.DataFrame:
        """
        Collect game-level data for a season.

        Args:
            season: End-year of the season (e.g. 2026 for 2025-26).
            team_slug: If given, collect only that team (slug as on SR).
                       If None, collect all teams (very slow).

        Returns:
            DataFrame with one row per team-game.
        """
        if team_slug:
            return self._collect_team_season(team_slug, season)
        return self._collect_all_teams_season(season)

    def collect_season_summary(self, season: int) -> pd.DataFrame:
        """
        Pull the season summary table (team-level averages & efficiencies).
        URL: /cbb/seasons/men/{season}-school-stats.html
        """
        url = f"{self.base_url}/seasons/men/{season}-school-stats.html"
        self.logger.info("Fetching season summary: %s", url)
        resp = self.get(url)
        if resp is None:
            raise DataSourceUnavailableError(f"Cannot reach {url}")

        soup = BeautifulSoup(resp.text, "lxml")
        table = soup.find("table", id="basic_school_stats")
        if table is None:
            self.logger.warning("Season summary table not found for %d", season)
            return pd.DataFrame()

        df = self._parse_html_table(table)
        df["season"] = season
        df["team"] = df["School"].apply(normalize)
        return df

    def collect_advanced_stats(self, season: int) -> pd.DataFrame:
        """
        Pull the advanced stats table (four factors, efficiency, etc.).
        URL: /cbb/seasons/men/{season}-advanced-school-stats.html
        """
        url = f"{self.base_url}/seasons/men/{season}-advanced-school-stats.html"
        self.logger.info("Fetching advanced stats: %s", url)
        resp = self.get(url)
        if resp is None:
            raise DataSourceUnavailableError(f"Cannot reach {url}")

        soup = BeautifulSoup(resp.text, "lxml")
        table = soup.find("table", id="adv_school_stats")
        if table is None:
            self.logger.warning("Advanced stats table not found for %d", season)
            return pd.DataFrame()

        df = self._parse_html_table(table)
        df["season"] = season
        df["team"] = df["School"].apply(normalize)
        return df

    def collect_opponent_advanced_stats(self, season: int) -> pd.DataFrame:
        """Pull opponent-side four factors (defensive perspective)."""
        url = f"{self.base_url}/seasons/men/{season}-advanced-opponent-stats.html"
        self.logger.info("Fetching opp advanced stats: %s", url)
        resp = self.get(url)
        if resp is None:
            raise DataSourceUnavailableError(f"Cannot reach {url}")
        soup = BeautifulSoup(resp.text, "lxml")
        table = soup.find("table", id="adv_opp_stats")
        if table is None:
            return pd.DataFrame()
        df = self._parse_html_table(table)
        df["season"] = season
        df["team"] = df["School"].apply(normalize)
        return df

    # ─── Team game log ────────────────────────────────────────────────────────

    def _collect_team_season(self, slug: str, season: int) -> pd.DataFrame:
        """Fetch per-game schedule/results for one team."""
        url = f"{self.base_url}/schools/{slug}/{season}-gamelogs.html"
        self.logger.info("Fetching game log: %s", url)
        resp = self.get(url)
        if resp is None:
            return pd.DataFrame()

        soup = BeautifulSoup(resp.text, "lxml")
        table = soup.find("table", id="sgl-basic_NCAAM")
        if table is None:
            # Try alternate id
            table = soup.find("table", {"class": "row_summable sortable stats_table"})
        if table is None:
            self.logger.warning("Game log table not found for %s %d", slug, season)
            return pd.DataFrame()

        df = self._parse_html_table(table)
        df["team_slug"] = slug
        df["season"] = season
        return df

    def _collect_all_teams_season(self, season: int) -> pd.DataFrame:
        """Collect game logs for all D1 teams (very slow - use with caution)."""
        slugs = self._get_d1_team_slugs(season)
        frames = []
        for i, slug in enumerate(slugs):
            self.logger.info("[%d/%d] Collecting %s", i + 1, len(slugs), slug)
            df = self._collect_team_season(slug, season)
            if not df.empty:
                frames.append(df)
        return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()

    def _get_d1_team_slugs(self, season: int) -> list[str]:
        """Scrape the list of D1 team slugs from the season page."""
        url = f"{self.base_url}/seasons/men/{season}-school-stats.html"
        resp = self.get(url)
        if resp is None:
            return []
        soup = BeautifulSoup(resp.text, "lxml")
        links = soup.select("table#basic_school_stats td[data-stat='school_name'] a")
        slugs = []
        for a in links:
            href = a.get("href", "")
            m = re.search(r"/schools/([^/]+)/", href)
            if m:
                slugs.append(m.group(1))
        return slugs

    # ─── HTML table parser ────────────────────────────────────────────────────

    @staticmethod
    def _parse_html_table(table) -> pd.DataFrame:
        """Convert a BeautifulSoup table tag to a DataFrame."""
        rows = []
        headers: list[str] = []

        # Headers from <thead>
        thead = table.find("thead")
        if thead:
            ths = thead.find_all("th")
            headers = [th.get("data-stat", th.get_text(strip=True)) for th in ths]

        # Rows from <tbody>
        tbody = table.find("tbody")
        if not tbody:
            return pd.DataFrame()

        for tr in tbody.find_all("tr"):
            # Skip divider / header rows
            if tr.get("class") and "thead" in tr.get("class", []):
                continue
            cells = tr.find_all(["td", "th"])
            if not cells:
                continue
            row = {}
            for i, cell in enumerate(cells):
                key = cell.get("data-stat", str(i))
                row[key] = cell.get_text(strip=True)
            rows.append(row)

        if not rows:
            return pd.DataFrame()

        df = pd.DataFrame(rows)
        # Drop completely empty rows
        df = df.replace("", pd.NA).dropna(how="all")
        return df
