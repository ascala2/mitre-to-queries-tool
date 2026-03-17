#!/usr/bin/env python3
"""
Data Ingestion Script.

Fetches current-season NCAA D1 Men's Basketball data from all available sources.
Sources are tried in priority order; failures are logged and skipped.

Usage:
    python scripts/ingest_data.py [--season 2026] [--source all|espn|sr|odds]
                                  [--start-date 2025-11-01] [--end-date 2026-04-10]

Outputs (written to data/raw/):
    espn_games_{season}.parquet          - ESPN game results
    sr_advanced_{season}.parquet         - Sports-Reference advanced stats
    sr_season_summary_{season}.parquet   - SR season summary
    odds_{date}.parquet                  - Today's odds snapshot
"""

import argparse
import sys
from pathlib import Path
from datetime import date, datetime

# Ensure project root is on path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

import pandas as pd

from config.settings import CURRENT_SEASON, RAW_DIR, TRAINING_SEASONS
from src.data.collectors.espn import ESPNCollector
from src.data.collectors.sports_reference import SportsReferenceCollector, DataSourceUnavailableError
from src.data.collectors.odds_api import OddsAPICollector
from src.data.processors.game_processor import GameProcessor
from src.utils.logging_config import get_logger

logger = get_logger("ingest_data")


def parse_args():
    p = argparse.ArgumentParser(description="Ingest NCAA basketball data")
    p.add_argument("--season", type=int, default=CURRENT_SEASON,
                   help="Season end-year (e.g. 2026 for 2025-26)")
    p.add_argument("--source", default="all",
                   choices=["all", "espn", "sr", "odds"],
                   help="Which source(s) to ingest")
    p.add_argument("--start-date", default=None,
                   help="Override start date (YYYY-MM-DD)")
    p.add_argument("--end-date", default=None,
                   help="Override end date (YYYY-MM-DD)")
    p.add_argument("--historical", action="store_true",
                   help="Also ingest prior training seasons")
    return p.parse_args()


# ─── ESPN ingestion ───────────────────────────────────────────────────────────

def ingest_espn(season: int, start_date=None, end_date=None) -> pd.DataFrame:
    logger.info("=== ESPN ingestion: season %d ===", season)
    collector = ESPNCollector()

    if start_date and end_date:
        games = collector.collect(
            start_date=date.fromisoformat(start_date),
            end_date=date.fromisoformat(end_date),
        )
    else:
        games = collector.collect_season_games(season)

    if games.empty:
        logger.warning("ESPN: no games returned for season %d", season)
        return pd.DataFrame()

    processor = GameProcessor()
    games = processor.process(games, source="espn")

    out_path = RAW_DIR / f"espn_games_{season}.parquet"
    games.to_parquet(out_path, index=False)
    logger.info("ESPN: saved %d games → %s", len(games), out_path)
    return games


def ingest_espn_incremental(season: int) -> pd.DataFrame:
    """
    Fetch only games since the last saved date (for daily updates).
    """
    out_path = RAW_DIR / f"espn_games_{season}.parquet"
    if out_path.exists():
        existing = pd.read_parquet(out_path)
        last_date = pd.to_datetime(existing["date"]).max().date()
        start = last_date + pd.Timedelta(days=1)
    else:
        start = date(season - 1, 11, 1)
        existing = pd.DataFrame()

    end = date.today()
    if start > end:
        logger.info("ESPN: already up to date (last date %s)", start)
        return existing

    logger.info("ESPN incremental: fetching %s → %s", start, end)
    collector = ESPNCollector()
    new_games = collector.collect(start_date=start, end_date=end)

    if not new_games.empty:
        processor = GameProcessor()
        new_games = processor.process(new_games, source="espn")
        combined  = pd.concat([existing, new_games], ignore_index=True).drop_duplicates(subset=["game_id"])
        combined.to_parquet(out_path, index=False)
        logger.info("ESPN: updated → %d total games", len(combined))
        return combined

    return existing


# ─── Sports-Reference ingestion ──────────────────────────────────────────────

def ingest_sports_reference(season: int) -> tuple[pd.DataFrame, pd.DataFrame]:
    logger.info("=== Sports-Reference ingestion: season %d ===", season)
    collector = SportsReferenceCollector()

    # Advanced stats
    adv = pd.DataFrame()
    opp_adv = pd.DataFrame()
    try:
        adv = collector.collect_advanced_stats(season)
        if not adv.empty:
            adv_path = RAW_DIR / f"sr_advanced_{season}.parquet"
            adv.to_parquet(adv_path, index=False)
            logger.info("SR advanced stats: %d teams → %s", len(adv), adv_path)
    except DataSourceUnavailableError as e:
        logger.warning("SR advanced stats unavailable: %s", e)

    # Opponent advanced stats (defensive metrics)
    try:
        opp_adv = collector.collect_opponent_advanced_stats(season)
        if not opp_adv.empty:
            opp_path = RAW_DIR / f"sr_opp_advanced_{season}.parquet"
            opp_adv.to_parquet(opp_path, index=False)
            logger.info("SR opp advanced stats: %d teams → %s", len(opp_adv), opp_path)
    except DataSourceUnavailableError as e:
        logger.warning("SR opp advanced stats unavailable: %s", e)

    # Season summary
    summary = pd.DataFrame()
    try:
        summary = collector.collect_season_summary(season)
        if not summary.empty:
            sum_path = RAW_DIR / f"sr_season_summary_{season}.parquet"
            summary.to_parquet(sum_path, index=False)
            logger.info("SR season summary: %d teams → %s", len(summary), sum_path)
    except DataSourceUnavailableError as e:
        logger.warning("SR season summary unavailable: %s", e)

    return adv, summary


# ─── Odds API ingestion ───────────────────────────────────────────────────────

def ingest_odds() -> pd.DataFrame:
    logger.info("=== Odds API ingestion ===")
    collector = OddsAPICollector()

    if not collector.available:
        logger.warning("Odds API key not set – skipping odds ingestion.")
        return pd.DataFrame()

    odds = collector.collect_current_odds()
    if odds.empty:
        logger.warning("Odds API: no odds returned")
        return pd.DataFrame()

    today = date.today().isoformat()
    out_path = RAW_DIR / f"odds_{today}.parquet"
    odds.to_parquet(out_path, index=False)
    logger.info("Odds API: %d games → %s", len(odds), out_path)
    return odds


# ─── Build team-game dataset from raw ────────────────────────────────────────

def build_team_games(season: int) -> pd.DataFrame:
    """
    Convert raw ESPN game file into the team-game-level dataset
    used by the modeling pipeline.
    """
    espn_path = RAW_DIR / f"espn_games_{season}.parquet"
    if not espn_path.exists():
        logger.warning("ESPN games file not found: %s", espn_path)
        return pd.DataFrame()

    games = pd.read_parquet(espn_path)
    processor = GameProcessor()
    team_games = processor.build_team_game_rows(games)
    team_games["season"] = season

    out_path = RAW_DIR / f"team_games_{season}.parquet"
    team_games.to_parquet(out_path, index=False)
    logger.info("Team-game rows: %d → %s", len(team_games), out_path)
    return team_games


# ─── Main ────────────────────────────────────────────────────────────────────

def main():
    args = parse_args()
    season = args.season
    seasons = TRAINING_SEASONS if args.historical else [season]

    for s in seasons:
        if args.source in ("all", "espn"):
            if s == season:
                ingest_espn_incremental(s)
            else:
                espn_path = RAW_DIR / f"espn_games_{s}.parquet"
                if not espn_path.exists():
                    ingest_espn(s)
            build_team_games(s)

        if args.source in ("all", "sr"):
            ingest_sports_reference(s)

    if args.source in ("all", "odds"):
        ingest_odds()

    logger.info("Ingestion complete for seasons: %s", seasons)


if __name__ == "__main__":
    main()
