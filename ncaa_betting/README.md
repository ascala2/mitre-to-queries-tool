# NCAA Division I Men's Basketball Betting Model

A production-quality, end-to-end quantitative betting system for the 2025–26 NCAA D1 Men's Basketball season.

---

## Architecture Overview

```
ncaa_betting/
├── config/
│   └── settings.py              # All tunable parameters (thresholds, paths, API keys)
├── data/
│   ├── raw/                     # Raw scraped / fetched data (parquet)
│   ├── processed/               # Feature-engineered data
│   └── models/                  # Saved model artifacts (joblib, parquet)
├── src/
│   ├── data/
│   │   ├── collectors/
│   │   │   ├── base_collector.py
│   │   │   ├── espn.py          # ESPN public JSON API
│   │   │   ├── sports_reference.py  # SR scraper (polite, with fallback)
│   │   │   └── odds_api.py      # the-odds-api.com (requires API key)
│   │   └── processors/
│   │       ├── game_processor.py    # Standardize, possession estimation
│   │       └── feature_engineer.py  # Rolling/recency features, matchup features
│   ├── models/
│   │   ├── power_ratings.py     # Iterative adjusted efficiency ratings
│   │   ├── elo_ratings.py       # Dynamic Elo with MOV scaling
│   │   ├── ml_models.py         # XGBoost/LightGBM/CatBoost wrapper
│   │   ├── simulation.py        # Monte Carlo game simulator (20k iterations)
│   │   ├── ensemble.py          # Weighted blend of all components
│   │   └── calibration.py       # Isotonic / Platt probability calibration
│   ├── betting/
│   │   ├── edge_calculator.py   # EV, Kelly, devig, CLV
│   │   └── bet_selector.py      # Tier 1 / Tier 2 filtering rules
│   ├── backtesting/
│   │   ├── backtester.py        # Rolling time-series CV backtester
│   │   └── metrics.py           # ATS/OU ROI, Sharpe, drawdown, calibration
│   └── utils/
│       ├── team_mapping.py      # 300+ team name aliases → canonical
│       └── logging_config.py
├── scripts/
│   ├── ingest_data.py           # Fetch ESPN + SR + odds data
│   ├── train_models.py          # Train all ML models
│   ├── run_backtest.py          # Rolling backtest with full reports
│   ├── predict_today.py         # Daily predictions + bet recommendations
│   └── update_pipeline.py       # Full daily pipeline (cron-ready)
├── dashboard/
│   └── app.py                   # Streamlit dashboard
└── outputs/
    ├── predictions/             # Daily prediction CSVs
    ├── backtests/               # Backtest reports and data
    └── visualizations/          # Plots
```

---

## Modeling Layers

### Layer 1 — Efficiency Power Ratings
Iterative adjusted offensive/defensive efficiency (KenPom-style):
- Accounts for strength of schedule via iteration
- Recency-weighted (exponential decay, half-life = 20 games)
- Produces: `adj_off`, `adj_def`, `adj_net`, `adj_tempo`, `sos`

### Layer 2 — Elo Ratings
Dynamic game-by-game rating system:
- Margin of victory multiplier (FiveThirtyEight-style, capped at 30 pts)
- Home court adjustment (+100 Elo points)
- Season-start regression to mean (33%)
- Produces: `elo_win_prob`

### Layer 3 — Feature Engineering + Gradient Boosting
Rich matchup feature matrix including:
- Team efficiency stats (rolling + recency-weighted)
- Four Factors (eFG%, TOV%, ORB%, FTR) for both teams
- Matchup interactions (off vs def, tempo product, pace clash)
- Situational features (rest days, B2B, home/away/neutral)
- Market features (opening/closing spread, total, implied probs)

Models: XGBoost / LightGBM / CatBoost (auto-selects available)
Targets: spread (regression), total (regression), win prob (classification)

### Layer 4 — Monte Carlo Simulation
20,000-iteration game simulator:
- Draws possessions from normal distribution (CV = 4%)
- Draws PPP per team around expected value (CV = 7%)
- Outputs full distribution: median, percentiles, SD
- Derives cover/over probabilities directly from simulation

### Layer 5 — Ensemble + Market Anchoring
Blends all four components using validation-learned weights:
- Spread: 40% power, 45% ML, 15% sim
- Total: 35% power, 45% ML, 20% sim
- Win prob: 25% Elo, 50% ML, 25% sim

Market anchoring: blends model line with market line based on model confidence:
- High confidence: 15% market weight
- Default: 35% market weight
- Low confidence: 60% market weight

---

## Bet Selection Framework

Bets are graded into tiers:

| Tier   | Spread Edge | Cover Prob | Total Edge | Over Prob |
|--------|-------------|------------|------------|-----------|
| Tier 1 | ≥ 3.0 pts   | ≥ 56%      | ≥ 4.0 pts  | ≥ 57%     |
| Tier 2 | ≥ 1.5 pts   | ≥ 54%      | ≥ 2.0 pts  | ≥ 54%     |
| Pass   | < 1.5 pts   | < 54%      | < 2.0 pts  | < 54%     |

Additional filters:
- Ensemble component disagreement must be ≤ 2.5 pts for Tier 1
- Bets are also suppressed when simulation uncertainty is "high"

Kelly criterion stake = full Kelly × 0.25 (fractional Kelly)

---

## Setup

### 1. Install Dependencies

```bash
cd ncaa_betting
pip install -r requirements.txt
```

### 2. Set API Keys (optional but recommended)

```bash
export ODDS_API_KEY="your_key_from_the-odds-api.com"
```

The model runs without an odds API key but market features will be unavailable.

### 3. Ingest Historical Data (first run only)

```bash
# Current season only
python scripts/ingest_data.py --season 2026

# All training seasons (2022–2026) - takes ~30-60 min due to rate limiting
python scripts/ingest_data.py --historical
```

**Note on data sources:**
- **ESPN**: Public JSON API, no key required, works reliably
- **Sports-Reference**: HTML scraping, rate-limited (3s delay), may occasionally block
- **The-Odds-API**: Requires free/paid API key for live odds

### 4. Train Models

```bash
python scripts/train_models.py --eval
```

### 5. Today's Predictions

```bash
python scripts/predict_today.py
```

### 6. Run Backtest

```bash
python scripts/run_backtest.py --plot
```

### 7. Launch Dashboard

```bash
streamlit run dashboard/app.py
```

---

## Daily Update (Cron)

```bash
# Daily at 9 AM
0 9 * * * cd /path/to/ncaa_betting && python scripts/update_pipeline.py
```

Or manually:
```bash
python scripts/update_pipeline.py --date 2026-03-17
```

---

## Output Files

### Daily Predictions (`outputs/predictions/`)
- `predictions_{date}.csv` — model lines, edges, probabilities for all games
- `bets_{date}.csv` — filtered bet recommendations with tier and Kelly stake

### Backtest Reports (`outputs/backtests/`)
- `backtest_predictions.parquet` — all OOS predictions
- `backtest_bets.parquet` — all simulated bets with results
- `backtest_metrics.json` — full metrics dict (betting + predictive)
- `backtest_report.txt` — human-readable report

### Visualizations (`outputs/visualizations/`)
- `backtest_backtest.png` — 4-panel chart: equity curve, ROI by edge, monthly ROI, calibration

---

## Key Design Decisions

1. **No future leakage**: Rolling features use only games before the prediction date
2. **Market respect**: Model blends with market line based on confidence
3. **Conservative bet selection**: Prefer 2 strong bets over 15 weak ones
4. **Calibrated probabilities**: Isotonic regression applied to win/cover probabilities
5. **Ensemble over single model**: Weights learned from held-out validation data

---

## Optional Extensions (stub stubs included)

- **Player injury layer**: `src/models/ml_models.py` has placeholders for player features
- **Conference-specific HCA**: `config/settings.py` can be extended with per-conference values
- **Tournament mode**: Separate model weights for postseason (stub)
- **Live betting**: Simulation engine can be called mid-game with updated possession counts

---

## Data Source Fallback Strategy

| Source | Primary Use | Fallback |
|--------|-------------|----------|
| ESPN JSON API | Game results, scores, schedule | Previous day's cached data |
| Sports-Reference | Advanced stats, four factors | ESPN-derived efficiency estimates |
| The-Odds-API | Market lines | Market features set to NaN (model still runs) |

If all market data is unavailable, the system runs in "pure model" mode without market anchoring.

---

## Configuration

All parameters are in `config/settings.py`:

```python
# Bet thresholds
SPREAD_EDGE_MIN_T1 = 3.0   # Tier-1 minimum spread edge
COVER_PROB_MIN_T1  = 0.56  # Tier-1 minimum cover probability

# Market anchoring
MARKET_BLEND_DEFAULT   = 0.35  # Default market weight
MARKET_BLEND_HIGH_CONF = 0.15  # When model is confident

# Kelly fraction (reduce for less variance)
KELLY_FRACTION = 0.25
```
