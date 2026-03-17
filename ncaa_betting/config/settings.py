"""
NCAA Basketball Betting Model - Configuration
All tunable parameters, paths, and source settings live here.
"""
import os
from pathlib import Path

# ─── Project Paths ────────────────────────────────────────────────────────────
ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
RAW_DIR = DATA_DIR / "raw"
PROCESSED_DIR = DATA_DIR / "processed"
MODELS_DIR = DATA_DIR / "models"
OUTPUTS_DIR = ROOT_DIR / "outputs"
PREDICTIONS_DIR = OUTPUTS_DIR / "predictions"
BACKTESTS_DIR = OUTPUTS_DIR / "backtests"
VISUALIZATIONS_DIR = OUTPUTS_DIR / "visualizations"

# Ensure directories exist
for _d in [RAW_DIR, PROCESSED_DIR, MODELS_DIR, PREDICTIONS_DIR, BACKTESTS_DIR, VISUALIZATIONS_DIR]:
    _d.mkdir(parents=True, exist_ok=True)

# ─── Season Settings ──────────────────────────────────────────────────────────
CURRENT_SEASON = 2026          # year the season ends (2025-26 → 2026)
TRAINING_SEASONS = [2022, 2023, 2024, 2025, 2026]   # seasons to use for training

# ─── Data Source Settings ─────────────────────────────────────────────────────
SPORTS_REFERENCE_BASE = "https://www.sports-reference.com/cbb"
ESPN_SCOREBOARD_BASE  = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball"
ODDS_API_BASE         = "https://api.the-odds-api.com/v4"
ODDS_API_KEY          = os.environ.get("ODDS_API_KEY", "")   # set in env

# Sports-Reference request throttle (seconds between requests)
SR_REQUEST_DELAY = 3.0
ESPN_REQUEST_DELAY = 1.0

# ─── Feature Engineering ─────────────────────────────────────────────────────
# Exponential decay half-life for recency weighting (in games)
RECENCY_HALFLIFE_GAMES = 8

# Rolling windows for form features
ROLLING_WINDOWS = [3, 5, 10]

# Minimum games before a team's rating is considered stable
MIN_GAMES_STABLE = 5

# Pace / possession estimate constants (Olney formula)
# possessions ≈ FGA - ORB + TOV + 0.44*FTA
POSSESSION_FTA_FACTOR = 0.44

# ─── Elo Settings ─────────────────────────────────────────────────────────────
ELO_INITIAL_RATING  = 1500
ELO_K_FACTOR        = 20        # base K-factor
ELO_HOME_ADVANTAGE  = 100       # home court elo bonus (points)
ELO_MOV_MULTIPLIER  = True      # scale K by margin of victory
ELO_MOV_CAP         = 30        # cap on MOV for scaling
ELO_SEASON_REGRESS  = 0.33      # regress to mean between seasons (fraction)

# ─── Bet Selection Thresholds ─────────────────────────────────────────────────
SPREAD_EDGE_MIN_T1  = 3.0       # Tier-1 spread edge (points)
SPREAD_EDGE_MIN_T2  = 1.5       # Tier-2 spread edge (points)
COVER_PROB_MIN_T1   = 0.56      # Tier-1 cover probability
COVER_PROB_MIN_T2   = 0.54      # Tier-2 cover probability

TOTAL_EDGE_MIN_T1   = 4.0       # Tier-1 total edge (points)
TOTAL_EDGE_MIN_T2   = 2.0       # Tier-2 total edge
OVER_PROB_MIN_T1    = 0.57
OVER_PROB_MIN_T2    = 0.54

ML_EDGE_MIN_T1      = 0.06      # Tier-1 moneyline EV (fraction)
ML_EDGE_MIN_T2      = 0.03

# Maximum ensemble disagreement allowed for Tier-1 bets
MAX_ENSEMBLE_DISAGREEMENT = 2.5  # points

# ─── Simulation Settings ──────────────────────────────────────────────────────
MC_ITERATIONS   = 20_000        # Monte Carlo iterations per game
MC_SEED         = 42

# ─── Model Training ───────────────────────────────────────────────────────────
# Validation split: use last N games of training data as holdout
VAL_SPLIT_GAMES = 200

# XGBoost / LightGBM base params (can be tuned)
XGB_PARAMS = {
    "n_estimators":     400,
    "max_depth":        4,
    "learning_rate":    0.04,
    "subsample":        0.8,
    "colsample_bytree": 0.8,
    "min_child_weight": 5,
    "reg_alpha":        0.1,
    "reg_lambda":       1.0,
    "random_state":     42,
}

LGB_PARAMS = {
    "n_estimators":     400,
    "max_depth":        4,
    "learning_rate":    0.04,
    "num_leaves":       31,
    "subsample":        0.8,
    "colsample_bytree": 0.8,
    "min_child_samples":20,
    "reg_alpha":        0.1,
    "reg_lambda":       1.0,
    "random_state":     42,
    "verbose":         -1,
}

CAT_PARAMS = {
    "iterations":       400,
    "depth":            4,
    "learning_rate":    0.04,
    "l2_leaf_reg":      3.0,
    "random_seed":      42,
    "verbose":          0,
}

# Ensemble weight optimization method: 'validation' | 'equal'
ENSEMBLE_WEIGHT_METHOD = "validation"

# ─── Calibration ─────────────────────────────────────────────────────────────
CALIBRATION_METHOD = "isotonic"   # 'isotonic' | 'sigmoid'
CALIBRATION_CV     = 5

# ─── Market Anchoring ────────────────────────────────────────────────────────
# Blend pure model line with market: market_weight ∈ [0, 1]
# Set to 0 for pure model, 1 for pure market
MARKET_BLEND_DEFAULT   = 0.35     # default when confidence is average
MARKET_BLEND_LOW_CONF  = 0.60     # when model is uncertain
MARKET_BLEND_HIGH_CONF = 0.15     # when model is very confident

# Kelly criterion fraction (fractional Kelly for safety)
KELLY_FRACTION = 0.25

# ─── National averages (for efficiency calculations) ─────────────────────────
NATIONAL_AVG_OFF = 104.0   # approx pts per 100 poss, 2025-26 season
NATIONAL_AVG_DEF = 104.0
NATIONAL_TEMPO   = 68.0    # possessions per game

# ─── Home Court ──────────────────────────────────────────────────────────────
HOME_COURT_DEFAULT = 3.5          # points advantage for home team
HOME_COURT_NEUTRAL = 0.0

# ─── Logging ─────────────────────────────────────────────────────────────────
LOG_LEVEL = "INFO"
LOG_FILE  = str(ROOT_DIR / "ncaa_betting.log")

# ─── HTTP Headers (polite scraping) ──────────────────────────────────────────
DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (compatible; NCAABettingResearch/1.0; "
        "+https://github.com/example/ncaa-betting)"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}
