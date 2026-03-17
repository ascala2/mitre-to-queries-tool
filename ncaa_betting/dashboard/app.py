"""
Streamlit Dashboard — NCAA Basketball Betting Model

Run with:
    streamlit run dashboard/app.py

Pages:
  1. Today's Games        – live predictions, edges, and model lines
  2. Recommended Bets     – filtered bet recommendations by tier
  3. Power Rankings       – team efficiency and Elo ratings
  4. Backtest Performance – historical P&L, calibration, ROI charts
  5. Model Diagnostics    – feature importance, calibration curves
"""

import sys
from pathlib import Path
from datetime import date, datetime, timedelta
import glob

# Ensure project root is on path
APP_DIR      = Path(__file__).resolve().parent
PROJECT_ROOT = APP_DIR.parent
sys.path.insert(0, str(PROJECT_ROOT))

import streamlit as st
import pandas as pd
import numpy as np

# ─── Page config ─────────────────────────────────────────────────────────────
st.set_page_config(
    page_title="NCAA Basketball Model",
    page_icon="🏀",
    layout="wide",
    initial_sidebar_state="expanded",
)

from config.settings import (
    CURRENT_SEASON, PREDICTIONS_DIR, BACKTESTS_DIR,
    MODELS_DIR, RAW_DIR, VISUALIZATIONS_DIR
)


# ─── Helpers ─────────────────────────────────────────────────────────────────

@st.cache_data(ttl=300)
def load_predictions(game_date: date) -> pd.DataFrame:
    path = PREDICTIONS_DIR / f"predictions_{game_date.isoformat()}.csv"
    if path.exists():
        return pd.read_csv(path)
    return pd.DataFrame()


@st.cache_data(ttl=300)
def load_bets(game_date: date) -> pd.DataFrame:
    path = PREDICTIONS_DIR / f"bets_{game_date.isoformat()}.csv"
    if path.exists():
        return pd.read_csv(path)
    return pd.DataFrame()


@st.cache_data(ttl=600)
def load_power_ratings() -> pd.DataFrame:
    path = MODELS_DIR / "power_ratings.parquet"
    if path.exists():
        return pd.read_parquet(path)
    return pd.DataFrame()


@st.cache_data(ttl=600)
def load_elo_ratings() -> pd.DataFrame:
    path = MODELS_DIR / "elo_ratings.parquet"
    if path.exists():
        return pd.read_parquet(path)
    return pd.DataFrame()


@st.cache_data(ttl=600)
def load_backtest_bets(prefix: str = "backtest") -> pd.DataFrame:
    path = BACKTESTS_DIR / f"{prefix}_bets.parquet"
    if path.exists():
        return pd.read_parquet(path)
    return pd.DataFrame()


@st.cache_data(ttl=600)
def load_backtest_predictions(prefix: str = "backtest") -> pd.DataFrame:
    path = BACKTESTS_DIR / f"{prefix}_predictions.parquet"
    if path.exists():
        return pd.read_parquet(path)
    return pd.DataFrame()


def tier_badge(tier: str) -> str:
    colors = {"Tier 1": "🟢", "Tier 2": "🟡", "Pass": "⚪"}
    return colors.get(tier, "⚪")


def format_spread(val) -> str:
    if pd.isna(val):
        return "N/A"
    return f"+{val:.1f}" if val > 0 else f"{val:.1f}"


def format_pct(val) -> str:
    if pd.isna(val):
        return "N/A"
    return f"{val:.1%}"


# ─── Sidebar ─────────────────────────────────────────────────────────────────

st.sidebar.title("🏀 NCAA Model")
st.sidebar.markdown(f"**Season:** 2025–{str(CURRENT_SEASON)[2:]}")

page = st.sidebar.radio(
    "Navigate",
    ["Today's Games", "Recommended Bets", "Power Rankings", "Backtest", "Model Diagnostics"],
)

selected_date = st.sidebar.date_input(
    "Game Date",
    value=date.today(),
    min_value=date(2025, 11, 1),
    max_value=date(CURRENT_SEASON, 4, 15),
)

st.sidebar.markdown("---")
st.sidebar.markdown("**Quick Run**")
if st.sidebar.button("🔄 Refresh Today's Predictions"):
    st.cache_data.clear()
    st.sidebar.success("Cache cleared – reload page")


# ─── Page: Today's Games ─────────────────────────────────────────────────────

if page == "Today's Games":
    st.title(f"Today's Games — {selected_date.strftime('%A, %B %d, %Y')}")

    preds = load_predictions(selected_date)
    odds_path = RAW_DIR / f"odds_{selected_date.isoformat()}.parquet"

    if preds.empty:
        st.warning(
            f"No predictions for {selected_date}. "
            f"Run: `python scripts/predict_today.py --date {selected_date}`"
        )
    else:
        st.success(f"✓ {len(preds)} games loaded")

        col1, col2, col3, col4 = st.columns(4)
        col1.metric("Games", len(preds))

        if "final_spread" in preds.columns and "market_spread" in preds.columns:
            avg_edge = (preds["final_spread"] + preds["market_spread"].fillna(0)).abs().mean()
            col2.metric("Avg Spread Edge", f"{avg_edge:.1f} pts")

        if "ensemble_win_prob" in preds.columns:
            max_conf = preds["ensemble_win_prob"].apply(lambda x: max(x, 1 - x) if pd.notna(x) else 0.5).max()
            col3.metric("Highest Confidence", format_pct(max_conf))

        bets = load_bets(selected_date)
        t1_bets = len(bets[bets["tier"] == "Tier 1"]) if not bets.empty else 0
        col4.metric("Tier 1 Bets", t1_bets)

        st.markdown("---")

        # Display table
        display_cols = {
            "away_team":        "Away",
            "home_team":        "Home",
            "final_spread":     "Model Spread",
            "market_spread":    "Market Spread",
            "final_total":      "Model Total",
            "market_total":     "Market Total",
            "ensemble_win_prob_cal": "Home Win %",
            "ensemble_cover_prob":   "Cover %",
            "ensemble_over_prob":    "Over %",
        }
        avail_cols = {k: v for k, v in display_cols.items() if k in preds.columns}
        display_df = preds[list(avail_cols.keys())].rename(columns=avail_cols)

        # Format numeric columns
        for col in ["Model Spread", "Market Spread"]:
            if col in display_df.columns:
                display_df[col] = display_df[col].apply(format_spread)
        for col in ["Home Win %", "Cover %", "Over %"]:
            if col in display_df.columns:
                display_df[col] = display_df[col].apply(format_pct)

        st.dataframe(display_df, use_container_width=True, hide_index=True)


# ─── Page: Recommended Bets ──────────────────────────────────────────────────

elif page == "Recommended Bets":
    st.title(f"Recommended Bets — {selected_date.strftime('%B %d, %Y')}")
    bets = load_bets(selected_date)

    if bets.empty:
        st.warning(f"No bet recommendations for {selected_date}.")
    else:
        tier1 = bets[bets["tier"] == "Tier 1"]
        tier2 = bets[bets["tier"] == "Tier 2"]

        st.markdown(f"### 🟢 Tier 1 Bets ({len(tier1)})")
        st.caption("Strongest edge + highest confidence")
        if not tier1.empty:
            _show_bets(tier1)
        else:
            st.info("No Tier 1 bets today.")

        st.markdown(f"### 🟡 Tier 2 Bets ({len(tier2)})")
        st.caption("Playable but lower confidence")
        if not tier2.empty:
            _show_bets(tier2)
        else:
            st.info("No Tier 2 bets today.")


def _show_bets(df: pd.DataFrame):
    """Display bet cards."""
    for _, b in df.iterrows():
        with st.container():
            cols = st.columns([3, 2, 1.5, 1.5, 1.5, 1.5])
            away = b.get("away_team", "?")
            home = b.get("home_team", "?")
            cols[0].markdown(f"**{away} @ {home}**")
            cols[1].markdown(f"{b.get('bet_side','?').title()} **{b.get('bet_type','?').upper()}**")
            cols[2].metric("Edge", f"{b.get('edge', 0):+.1f}")
            cols[3].metric("Prob", format_pct(b.get("probability")))
            cols[4].metric("EV", f"{b.get('ev', 0):+.3f}")
            cols[5].metric("Kelly", f"{b.get('kelly_stake', 0):.1%}")
            st.markdown("---")


# ─── Page: Power Rankings ────────────────────────────────────────────────────

elif page == "Power Rankings":
    st.title("Team Power Rankings")

    pr = load_power_ratings()
    elo = load_elo_ratings()

    col1, col2 = st.columns(2)

    with col1:
        st.subheader("Efficiency Ratings")
        if pr.empty:
            st.warning("No power ratings. Run train_models.py.")
        else:
            display_cols = [c for c in ["rank", "team", "adj_off", "adj_def", "adj_net", "adj_tempo", "sos"] if c in pr.columns]
            pr_disp = pr[display_cols].head(50)
            pr_disp.columns = [c.replace("adj_", "").replace("_", " ").title() for c in display_cols]
            st.dataframe(pr_disp, use_container_width=True, hide_index=True)

    with col2:
        st.subheader("Elo Ratings")
        if elo.empty:
            st.warning("No Elo ratings. Run train_models.py.")
        else:
            display_cols = [c for c in ["elo_rank", "team", "elo"] if c in elo.columns]
            elo_disp = elo[display_cols].head(50)
            st.dataframe(elo_disp, use_container_width=True, hide_index=True)

    # Team search
    st.markdown("---")
    search = st.text_input("Search team")
    if search and not pr.empty:
        matches = pr[pr["team"].str.lower().str.contains(search.lower(), na=False)]
        if not matches.empty:
            st.dataframe(matches, use_container_width=True, hide_index=True)


# ─── Page: Backtest ──────────────────────────────────────────────────────────

elif page == "Backtest":
    st.title("Backtest Performance")

    bets_bt  = load_backtest_bets()
    preds_bt = load_backtest_predictions()

    if bets_bt.empty:
        st.warning("No backtest data found. Run: `python scripts/run_backtest.py`")
    else:
        # Summary metrics
        def unit_result(row):
            rc = {"spread": "actual_cover", "total": "actual_over", "moneyline": "actual_win"}.get(row.get("bet_type",""), None)
            if rc and rc in row.index and pd.notna(row[rc]):
                return (100 / 110) if row[rc] else -1.0
            return 0.0

        bets_bt_valid = bets_bt[bets_bt.apply(
            lambda r: pd.notna(r.get({"spread":"actual_cover","total":"actual_over","moneyline":"actual_win"}.get(r.get("bet_type",""),""),np.nan)),
            axis=1
        )]

        total_units = bets_bt_valid.apply(unit_result, axis=1).sum()
        n_bets      = len(bets_bt_valid)
        roi         = total_units / n_bets if n_bets > 0 else 0

        c1, c2, c3, c4 = st.columns(4)
        c1.metric("Total Bets",   n_bets)
        c2.metric("Units Won",    f"{total_units:+.1f}")
        c3.metric("ROI",          f"{roi:.1%}")

        if "tier" in bets_bt_valid.columns:
            t1 = bets_bt_valid[bets_bt_valid["tier"] == "Tier 1"]
            t1_units = t1.apply(unit_result, axis=1).sum()
            c4.metric("Tier 1 Units", f"{t1_units:+.1f}")

        st.markdown("---")

        # Equity curve
        if "date" in bets_bt_valid.columns:
            st.subheader("Cumulative Units")
            import matplotlib.pyplot as plt
            bets_sorted = bets_bt_valid.sort_values("date").copy()
            bets_sorted["unit_r"] = bets_sorted.apply(unit_result, axis=1)
            bets_sorted["cum_units"] = bets_sorted["unit_r"].cumsum()

            fig, ax = plt.subplots(figsize=(10, 4))
            ax.plot(pd.to_datetime(bets_sorted["date"]), bets_sorted["cum_units"],
                    color="steelblue", linewidth=1.5)
            ax.axhline(0, color="black", linewidth=0.8, linestyle="--")
            ax.set_ylabel("Cumulative Units")
            ax.grid(True, alpha=0.3)
            fig.tight_layout()
            st.pyplot(fig)
            plt.close()

        # By tier
        st.subheader("Performance by Tier")
        if "tier" in bets_bt_valid.columns:
            tier_rows = []
            for tier, grp in bets_bt_valid.groupby("tier"):
                u = grp.apply(unit_result, axis=1).sum()
                tier_rows.append({"Tier": tier, "Bets": len(grp), "Units": round(u, 2), "ROI": f"{u/len(grp):.1%}"})
            st.dataframe(pd.DataFrame(tier_rows), use_container_width=True, hide_index=True)

        # Calibration
        if not preds_bt.empty and "ensemble_win_prob" in preds_bt.columns and "target_home_win" in preds_bt.columns:
            st.subheader("Win Probability Calibration")
            sub = preds_bt.dropna(subset=["ensemble_win_prob", "target_home_win"])
            if len(sub) > 20:
                bins = np.linspace(0, 1, 11)
                pred_means, actual_rates, counts = [], [], []
                for i in range(len(bins) - 1):
                    m = (sub["ensemble_win_prob"] >= bins[i]) & (sub["ensemble_win_prob"] < bins[i + 1])
                    if m.sum() > 5:
                        pred_means.append(sub.loc[m, "ensemble_win_prob"].mean())
                        actual_rates.append(sub.loc[m, "target_home_win"].mean())
                        counts.append(int(m.sum()))
                if pred_means:
                    cal_df = pd.DataFrame({
                        "Predicted Prob": [f"{p:.0%}" for p in pred_means],
                        "Actual Win Rate": [f"{a:.0%}" for a in actual_rates],
                        "Sample Size": counts,
                    })
                    st.dataframe(cal_df, use_container_width=True, hide_index=True)


# ─── Page: Model Diagnostics ─────────────────────────────────────────────────

elif page == "Model Diagnostics":
    st.title("Model Diagnostics")

    # Feature importance
    st.subheader("Feature Importance (Spread Model)")
    import joblib
    spread_path = MODELS_DIR / "spread_model.joblib"
    if spread_path.exists():
        try:
            model = joblib.load(spread_path)
            fi = model.feature_importance
            if fi is not None:
                top20 = fi.head(20).reset_index()
                top20.columns = ["Feature", "Importance"]
                import matplotlib.pyplot as plt
                fig, ax = plt.subplots(figsize=(8, 6))
                ax.barh(top20["Feature"][::-1], top20["Importance"][::-1], color="steelblue")
                ax.set_xlabel("Importance")
                ax.set_title("Top 20 Features — Spread Model")
                ax.grid(True, alpha=0.3, axis="x")
                fig.tight_layout()
                st.pyplot(fig)
                plt.close()
            else:
                st.info("Feature importance not available for this model type.")
        except Exception as e:
            st.error(f"Could not load model: {e}")
    else:
        st.warning("Spread model not found. Run train_models.py.")

    # Backtest summary plot
    st.subheader("Backtest Summary Charts")
    plot_files = list(VISUALIZATIONS_DIR.glob("*_backtest.png"))
    if plot_files:
        from PIL import Image
        img = Image.open(sorted(plot_files)[-1])
        st.image(img, use_container_width=True)
    else:
        st.info("Run backtest with --plot to generate charts.")

    # Data summary
    st.subheader("Data Summary")
    for season in range(2022, CURRENT_SEASON + 1):
        tg_path = RAW_DIR / f"team_games_{season}.parquet"
        if tg_path.exists():
            df = pd.read_parquet(tg_path)
            st.markdown(f"- **Season {season-1}–{str(season)[2:]}**: {len(df):,} team-game rows")
