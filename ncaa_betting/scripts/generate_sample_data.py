#!/usr/bin/env python3
"""
Sample Data Generator.

Creates synthetic but realistic NCAA basketball data so the entire pipeline
can be demonstrated and tested without live data access.

This is NOT used in production. Run this once to validate the pipeline,
then replace with real data from ingest_data.py.

Usage:
    python scripts/generate_sample_data.py [--season 2026] [--n-teams 64] [--games-per-team 25]
"""

import argparse
import sys
from pathlib import Path
from datetime import date, timedelta
import random

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

import numpy as np
import pandas as pd

from config.settings import CURRENT_SEASON, RAW_DIR
from src.utils.logging_config import get_logger

logger = get_logger("generate_sample_data")

np.random.seed(42)
random.seed(42)


def parse_args():
    p = argparse.ArgumentParser(description="Generate synthetic NCAA data for testing")
    p.add_argument("--season", type=int, default=CURRENT_SEASON)
    p.add_argument("--n-teams", type=int, default=64)
    p.add_argument("--games-per-team", type=int, default=28)
    return p.parse_args()


# 64 real D1 team names for realism
SAMPLE_TEAMS = [
    "Duke", "North Carolina", "Kentucky", "Kansas", "Gonzaga",
    "Houston", "Alabama", "Auburn", "Michigan State", "Tennessee",
    "Wisconsin", "Marquette", "Iowa State", "Arizona", "Baylor",
    "Virginia", "Creighton", "San Diego State", "Connecticut", "Florida",
    "Texas", "Indiana", "Illinois", "Purdue", "Ohio State",
    "Michigan", "UCLA", "USC", "Oregon", "Washington",
    "Colorado", "Utah", "Florida State", "North Carolina State", "Louisville",
    "Pittsburgh", "Syracuse", "Notre Dame", "Clemson", "Stanford",
    "TCU", "Oklahoma", "Oklahoma State", "Texas Tech", "West Virginia",
    "Kansas State", "Iowa", "Minnesota", "Nebraska", "Northwestern",
    "Penn State", "Rutgers", "Maryland", "LSU", "Georgia",
    "Arkansas", "South Carolina", "Missouri", "Mississippi State", "Ole Miss",
    "Vanderbilt", "Texas A&M", "Colorado State", "UNLV", "Nevada",
]


def generate_team_strengths(teams: list[str]) -> pd.DataFrame:
    """Assign synthetic offensive/defensive efficiencies to teams."""
    rows = []
    for i, team in enumerate(teams):
        adj_off = np.random.normal(104, 8)
        adj_def = np.random.normal(104, 7)
        adj_tempo = float(np.clip(np.random.normal(68, 4), 58, 82))
        rows.append({
            "team": team,
            "adj_off":   round(adj_off, 1),
            "adj_def":   round(adj_def, 1),
            "adj_net":   round(adj_off - adj_def, 1),
            "adj_tempo": round(adj_tempo, 1),
            "sos":       round(np.random.normal(0, 3), 2),
            "rank":      i + 1,
        })
    return pd.DataFrame(rows).sort_values("adj_net", ascending=False).reset_index(drop=True)


def simulate_game(
    home: str, away: str,
    home_off: float, home_def: float, home_tempo: float,
    away_off: float, away_def: float, away_tempo: float,
    game_date: date, game_id: str, season: int,
) -> dict:
    """Simulate a single game and return the result row."""
    poss = float(np.clip(np.random.normal((home_tempo + away_tempo) / 2, 4), 50, 90))
    hca  = 3.5  # home court

    h_ppp = (home_off / 100) * (104 / max(away_def, 50)) + hca / poss / 2
    a_ppp = (away_off / 100) * (104 / max(home_def, 50)) - hca / poss / 2

    home_pts = int(float(np.clip(np.random.normal(poss * h_ppp, 5), 50, 120)))
    away_pts = int(float(np.clip(np.random.normal(poss * a_ppp, 5), 50, 120)))

    return {
        "game_id":    game_id,
        "date":       game_date.isoformat(),
        "home_team":  home,
        "away_team":  away,
        "home_pts":   home_pts,
        "away_pts":   away_pts,
        "home_margin":home_pts - away_pts,
        "total_pts":  home_pts + away_pts,
        "home_win":   int(home_pts > away_pts),
        "neutral":    False,
        "conf_game":  random.random() > 0.4,
        "is_final":   True,
        "season":     season,
    }


def generate_season(season: int, teams: list[str], games_per_team: int) -> pd.DataFrame:
    """Generate a full season of games."""
    strengths = generate_team_strengths(teams).set_index("team")

    season_start = date(season - 1, 11, 5)
    season_end   = date(season, 3, 15)
    all_dates    = [season_start + timedelta(days=i) for i in range((season_end - season_start).days)]
    game_dates   = [d for d in all_dates if d.weekday() in (0, 1, 2, 3, 4, 5, 6)]  # all days

    games = []
    team_game_count = {t: 0 for t in teams}

    for d in game_dates:
        n_games_today = random.randint(3, 8)
        eligible_home = [t for t in teams if team_game_count[t] < games_per_team]
        eligible_away = [t for t in teams if team_game_count[t] < games_per_team]

        if len(eligible_home) < n_games_today * 2:
            break

        random.shuffle(eligible_home)
        used_today: set = set()
        today_games = 0

        while today_games < n_games_today and len(eligible_home) >= 2:
            home = eligible_home.pop(0)
            if home in used_today:
                continue
            away_candidates = [t for t in eligible_away if t != home and t not in used_today]
            if not away_candidates:
                continue
            away = random.choice(away_candidates)
            used_today.update([home, away])
            today_games += 1

            h = strengths.loc[home]
            a = strengths.loc[away]
            gid = f"{d.isoformat()}_{home[:3]}_{away[:3]}_{random.randint(100,999)}"

            g = simulate_game(
                home, away,
                h["adj_off"], h["adj_def"], h["adj_tempo"],
                a["adj_off"], a["adj_def"], a["adj_tempo"],
                d, gid, season,
            )
            games.append(g)
            team_game_count[home] += 1
            team_game_count[away] += 1

    return pd.DataFrame(games)


def build_team_game_rows(games_df: pd.DataFrame) -> pd.DataFrame:
    """Expand game rows to team-game rows."""
    rows = []
    for _, g in games_df.iterrows():
        for side, opp_side in [("home", "away"), ("away", "home")]:
            rows.append({
                "game_id":   g["game_id"],
                "date":      g["date"],
                "team":      g[f"{side}_team"],
                "opponent":  g[f"{opp_side}_team"],
                "site":      side,
                "team_pts":  g[f"{side}_pts"],
                "opp_pts":   g[f"{opp_side}_pts"],
                "margin":    g[f"{side}_pts"] - g[f"{opp_side}_pts"],
                "win":       int(g[f"{side}_pts"] > g[f"{opp_side}_pts"]),
                "conf_game": g.get("conf_game", False),
                "season":    g.get("season"),
                # Synthetic efficiency stats
                "off_eff":   round(np.random.normal(g[f"{side}_pts"] / 0.68, 3), 1),
                "def_eff":   round(np.random.normal(g[f"{opp_side}_pts"] / 0.68, 3), 1),
                "tempo":     round(float(np.clip(np.random.normal(68, 4), 58, 82)), 1),
                "efg_pct":   round(np.random.beta(5, 5), 3),
                "tov_pct":   round(np.random.beta(2, 10), 3),
                "orb_pct":   round(np.random.beta(3, 7), 3),
                "ftr":       round(np.random.beta(3, 8), 3),
            })
    df = pd.DataFrame(rows)
    df["date"] = pd.to_datetime(df["date"]).dt.date

    # Rest days
    df = df.sort_values(["team", "date"]).reset_index(drop=True)
    df["prev_date"] = df.groupby("team")["date"].shift(1)
    df["rest_days"] = df.apply(
        lambda r: (r["date"] - r["prev_date"]).days if pd.notna(r["prev_date"]) else None,
        axis=1,
    )
    df["back_to_back"] = df["rest_days"].apply(lambda x: int(x == 1) if pd.notna(x) else 0)
    df.drop(columns=["prev_date"], inplace=True)
    return df


def generate_synthetic_odds(games_df: pd.DataFrame) -> pd.DataFrame:
    """Generate synthetic opening odds for games."""
    rows = []
    for _, g in games_df.iterrows():
        home_spread = round(np.random.normal(-3, 5) * 0.5, 0)  # home usually slight fav
        total = round(np.random.normal(143, 8), 0)
        implied_home = 1 / (1 + np.exp(home_spread / 10))
        rows.append({
            "game_id":          g["game_id"],
            "game_date":        g["date"],
            "home_team":        g["home_team"],
            "away_team":        g["away_team"],
            "home_spread":      -home_spread,  # negative = home favored
            "away_spread":       home_spread,
            "market_total":     total,
            "home_implied_prob": round(implied_home, 4),
            "away_implied_prob": round(1 - implied_home, 4),
            "home_ml":          int(-110 if abs(home_spread) < 3 else (120 if home_spread > 0 else -150)),
            "away_ml":          int(-110 if abs(home_spread) < 3 else (-120 if home_spread > 0 else 130)),
        })
    return pd.DataFrame(rows)


def main():
    args = parse_args()
    season = args.season
    teams  = SAMPLE_TEAMS[:args.n_teams]

    logger.info("Generating %d teams, %d games/team, season %d",
                args.n_teams, args.games_per_team, season)

    games = generate_season(season, teams, args.games_per_team)
    logger.info("Generated %d games", len(games))

    # Save ESPN-format games file
    espn_path = RAW_DIR / f"espn_games_{season}.parquet"
    games.to_parquet(espn_path, index=False)
    logger.info("Games → %s", espn_path)

    # Build team-game rows
    tg = build_team_game_rows(games)
    tg_path = RAW_DIR / f"team_games_{season}.parquet"
    tg.to_parquet(tg_path, index=False)
    logger.info("Team-game rows (%d) → %s", len(tg), tg_path)

    # Synthetic odds
    odds = generate_synthetic_odds(games)
    today_str = date.today().isoformat()
    odds_path = RAW_DIR / f"odds_{today_str}.parquet"
    odds.to_parquet(odds_path, index=False)
    logger.info("Odds → %s", odds_path)

    # Power ratings
    strengths = generate_team_strengths(teams)
    sr_path = RAW_DIR / f"sr_advanced_{season}.parquet"
    strengths.to_parquet(sr_path, index=False)
    logger.info("Power ratings → %s", sr_path)

    logger.info("Sample data generation complete.")
    logger.info("You can now run: python scripts/train_models.py")


if __name__ == "__main__":
    main()
