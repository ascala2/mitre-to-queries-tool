"""
Machine Learning Models for NCAA Basketball Prediction.

Models built:
  1. SpreadModel      – regression for home margin (XGBoost / LightGBM / CatBoost)
  2. TotalModel       – regression for game total
  3. WinProbModel     – binary classification for home win
  4. CoverModel       – binary classification: home covers the spread
  5. OverModel        – binary classification: game goes over the total

Each model wraps an sklearn-compatible estimator and provides:
  - fit(X, y)
  - predict(X) / predict_proba(X)
  - feature_importances
  - save / load via joblib
"""

from __future__ import annotations

import os
import warnings
from pathlib import Path
from typing import Optional, Union

import numpy as np
import pandas as pd
import joblib
from sklearn.linear_model import Ridge, LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.metrics import log_loss, mean_absolute_error, roc_auc_score

try:
    import xgboost as xgb
    HAS_XGB = True
except ImportError:
    HAS_XGB = False

try:
    import lightgbm as lgb
    HAS_LGB = True
except ImportError:
    HAS_LGB = False

try:
    import catboost as cat
    HAS_CAT = True
except ImportError:
    HAS_CAT = False

from config.settings import XGB_PARAMS, LGB_PARAMS, CAT_PARAMS, MODELS_DIR
from src.utils.logging_config import get_logger

logger = get_logger(__name__)

warnings.filterwarnings("ignore", category=UserWarning)


# ─── Base wrapper ─────────────────────────────────────────────────────────────

class BaseMLModel:
    """Common interface for all ML models."""

    def __init__(self, name: str, task: str = "regression"):
        self.name = name
        self.task = task   # 'regression' | 'classification'
        self.model = None
        self.feature_cols_: Optional[list[str]] = None
        self.is_fitted = False

    def _get_feature_cols(self, X: pd.DataFrame) -> list[str]:
        """Return numeric feature columns, dropping metadata cols."""
        meta = {"game_id", "date", "home_team", "away_team", "season",
                "target_home_win", "target_home_margin", "target_total",
                "target_cover", "target_over"}
        return [c for c in X.columns if c not in meta and pd.api.types.is_numeric_dtype(X[c])]

    def _prepare_X(self, X: pd.DataFrame) -> pd.DataFrame:
        cols = self.feature_cols_ or self._get_feature_cols(X)
        # Only use cols that exist in X; fill any missing training cols with 0
        present = [c for c in cols if c in X.columns]
        Xp = X[present].copy()
        for missing_col in set(cols) - set(present):
            Xp[missing_col] = 0.0
        Xp = Xp[cols]  # reorder to training order
        # Fill NaNs with column medians (computed from training)
        if hasattr(self, "_medians") and self._medians is not None:
            for col in Xp.columns:
                if col in self._medians:
                    Xp[col] = Xp[col].fillna(self._medians[col])
        Xp = Xp.fillna(0.0)
        return Xp

    def fit(self, X: pd.DataFrame, y: pd.Series) -> "BaseMLModel":
        raise NotImplementedError

    def predict(self, X: pd.DataFrame) -> np.ndarray:
        raise NotImplementedError

    def save(self, path: Optional[Union[str, Path]] = None) -> str:
        if path is None:
            path = MODELS_DIR / f"{self.name}.joblib"
        joblib.dump(self, path)
        logger.info("Saved model %s → %s", self.name, path)
        return str(path)

    @classmethod
    def load(cls, path: Union[str, Path]) -> "BaseMLModel":
        return joblib.load(path)

    @property
    def feature_importance(self) -> Optional[pd.Series]:
        return None


# ─── Gradient Boosting wrapper ────────────────────────────────────────────────

class GradientBoostModel(BaseMLModel):
    """
    Wraps XGBoost / LightGBM / CatBoost.
    Falls back through the list until one is available.
    """

    def __init__(self, name: str, task: str = "regression", backend: str = "auto"):
        super().__init__(name, task)
        self.backend = self._resolve_backend(backend)
        self._medians: Optional[dict] = None
        logger.info("GradientBoostModel(%s): using %s backend", name, self.backend)

    @staticmethod
    def _resolve_backend(backend: str) -> str:
        if backend != "auto":
            return backend
        for b, avail in [("xgboost", HAS_XGB), ("lightgbm", HAS_LGB), ("catboost", HAS_CAT)]:
            if avail:
                return b
        return "ridge"   # ultimate fallback

    def _build_model(self):
        task = self.task
        if self.backend == "xgboost" and HAS_XGB:
            params = XGB_PARAMS.copy()
            if task == "classification":
                params["objective"] = "binary:logistic"
                params["eval_metric"] = "logloss"
                return xgb.XGBClassifier(**params)
            else:
                params["objective"] = "reg:squarederror"
                return xgb.XGBRegressor(**params)

        elif self.backend == "lightgbm" and HAS_LGB:
            params = LGB_PARAMS.copy()
            if task == "classification":
                params["objective"] = "binary"
                params["metric"] = "binary_logloss"
                return lgb.LGBMClassifier(**params)
            else:
                params["objective"] = "regression"
                return lgb.LGBMRegressor(**params)

        elif self.backend == "catboost" and HAS_CAT:
            params = CAT_PARAMS.copy()
            if task == "classification":
                params["loss_function"] = "Logloss"
                return cat.CatBoostClassifier(**params)
            else:
                params["loss_function"] = "RMSE"
                return cat.CatBoostRegressor(**params)

        else:
            # Ridge fallback
            if task == "classification":
                return Pipeline([("scaler", StandardScaler()), ("lr", LogisticRegression(C=1.0, max_iter=500))])
            else:
                return Pipeline([("scaler", StandardScaler()), ("ridge", Ridge(alpha=1.0))])

    def fit(self, X: pd.DataFrame, y: pd.Series) -> "GradientBoostModel":
        self.feature_cols_ = self._get_feature_cols(X)
        self._medians = X[self.feature_cols_].median().to_dict()
        Xp = self._prepare_X(X)
        y = y.astype(float).fillna(0)
        self.model = self._build_model()
        self.model.fit(Xp, y)
        self.is_fitted = True
        logger.info("Fitted %s on %d samples, %d features", self.name, len(Xp), Xp.shape[1])
        return self

    def predict(self, X: pd.DataFrame) -> np.ndarray:
        Xp = self._prepare_X(X)
        if self.task == "classification":
            return self.model.predict_proba(Xp)[:, 1]
        return self.model.predict(Xp)

    def predict_proba(self, X: pd.DataFrame) -> np.ndarray:
        """For classifiers return P(class=1)."""
        return self.predict(X)

    @property
    def feature_importance(self) -> Optional[pd.Series]:
        if not self.is_fitted or self.feature_cols_ is None:
            return None
        m = self.model
        # Unwrap pipeline if needed
        if hasattr(m, "named_steps"):
            m = m.named_steps.get("lr") or m.named_steps.get("ridge")
        if hasattr(m, "feature_importances_"):
            return pd.Series(m.feature_importances_, index=self.feature_cols_).sort_values(ascending=False)
        if hasattr(m, "coef_"):
            coef = m.coef_.flatten() if m.coef_.ndim > 1 else m.coef_
            return pd.Series(np.abs(coef), index=self.feature_cols_).sort_values(ascending=False)
        return None

    def evaluate(self, X: pd.DataFrame, y: pd.Series) -> dict:
        """Return evaluation metrics on a holdout set."""
        y = y.astype(float).fillna(0)
        preds = self.predict(X)
        metrics = {}
        if self.task == "regression":
            metrics["mae"]  = mean_absolute_error(y, preds)
            metrics["rmse"] = np.sqrt(np.mean((y - preds) ** 2))
        else:
            metrics["auc"]      = roc_auc_score(y, preds)
            metrics["log_loss"] = log_loss(y, preds)
            metrics["brier"]    = np.mean((y - preds) ** 2)
        return metrics


# ─── Model factories ─────────────────────────────────────────────────────────

def build_spread_model(backend: str = "auto") -> GradientBoostModel:
    return GradientBoostModel("spread_model", task="regression", backend=backend)

def build_total_model(backend: str = "auto") -> GradientBoostModel:
    return GradientBoostModel("total_model", task="regression", backend=backend)

def build_win_prob_model(backend: str = "auto") -> GradientBoostModel:
    return GradientBoostModel("win_prob_model", task="classification", backend=backend)

def build_cover_model(backend: str = "auto") -> GradientBoostModel:
    return GradientBoostModel("cover_model", task="classification", backend=backend)

def build_over_model(backend: str = "auto") -> GradientBoostModel:
    return GradientBoostModel("over_model", task="classification", backend=backend)


# ─── Model suite ─────────────────────────────────────────────────────────────

class ModelSuite:
    """
    Manages all five prediction models as a unit.

    Usage:
        suite = ModelSuite()
        suite.fit(feature_df)
        preds = suite.predict(feature_df)
    """

    def __init__(self, backend: str = "auto"):
        self.spread_model   = build_spread_model(backend)
        self.total_model    = build_total_model(backend)
        self.win_prob_model = build_win_prob_model(backend)
        self.cover_model    = build_cover_model(backend)
        self.over_model     = build_over_model(backend)
        self.backend        = backend

    @property
    def models(self) -> list[GradientBoostModel]:
        return [
            self.spread_model,
            self.total_model,
            self.win_prob_model,
            self.cover_model,
            self.over_model,
        ]

    def fit(self, feature_df: pd.DataFrame) -> "ModelSuite":
        """
        Fit all models.  feature_df must have columns:
          target_home_margin, target_total, target_home_win
          + all feature columns
        """
        valid_margin = feature_df.dropna(subset=["target_home_margin"])
        valid_total  = feature_df.dropna(subset=["target_total"])
        valid_win    = feature_df.dropna(subset=["target_home_win"])

        logger.info("Training spread model on %d rows...", len(valid_margin))
        self.spread_model.fit(valid_margin, valid_margin["target_home_margin"])

        logger.info("Training total model on %d rows...", len(valid_total))
        self.total_model.fit(valid_total, valid_total["target_total"])

        logger.info("Training win prob model on %d rows...", len(valid_win))
        self.win_prob_model.fit(valid_win, valid_win["target_home_win"])

        # Cover/over models need market lines - only train if available
        if "market_spread" in feature_df.columns and feature_df["market_spread"].notna().sum() > 50:
            cover_df = valid_margin.dropna(subset=["market_spread"]).copy()
            cover_df["target_cover"] = (
                cover_df["target_home_margin"] + cover_df["market_spread"] > 0
            ).astype(float)
            logger.info("Training cover model on %d rows...", len(cover_df))
            self.cover_model.fit(cover_df, cover_df["target_cover"])

        if "market_total" in feature_df.columns and feature_df["market_total"].notna().sum() > 50:
            over_df = valid_total.dropna(subset=["market_total"]).copy()
            over_df["target_over"] = (over_df["target_total"] > over_df["market_total"]).astype(float)
            logger.info("Training over model on %d rows...", len(over_df))
            self.over_model.fit(over_df, over_df["target_over"])

        return self

    def predict(self, feature_df: pd.DataFrame) -> pd.DataFrame:
        """
        Generate all predictions for the given feature DataFrame.
        Returns a DataFrame with one row per game with all model outputs.
        """
        out = pd.DataFrame()

        # Preserve metadata
        meta_cols = ["game_id", "date", "home_team", "away_team", "season"]
        for col in meta_cols:
            if col in feature_df.columns:
                out[col] = feature_df[col].values

        if self.spread_model.is_fitted:
            out["model_spread"] = self.spread_model.predict(feature_df)

        if self.total_model.is_fitted:
            out["model_total"] = self.total_model.predict(feature_df)

        if self.win_prob_model.is_fitted:
            out["model_win_prob"] = self.win_prob_model.predict(feature_df)

        if self.cover_model.is_fitted:
            out["model_cover_prob"] = self.cover_model.predict(feature_df)
        else:
            # Estimate from spread model
            if "model_spread" in out.columns and "market_spread" in feature_df.columns:
                diff = out["model_spread"] + feature_df["market_spread"].values
                out["model_cover_prob"] = 1 / (1 + np.exp(-diff / 7.0))
            else:
                out["model_cover_prob"] = np.nan

        if self.over_model.is_fitted:
            out["model_over_prob"] = self.over_model.predict(feature_df)
        else:
            if "model_total" in out.columns and "market_total" in feature_df.columns:
                diff = out["model_total"] - feature_df["market_total"].values
                out["model_over_prob"] = 1 / (1 + np.exp(-diff / 7.0))
            else:
                out["model_over_prob"] = np.nan

        return out

    def evaluate_all(self, feature_df: pd.DataFrame) -> dict:
        """Evaluate all models on the given holdout DataFrame."""
        results = {}
        if "target_home_margin" in feature_df.columns:
            results["spread"] = self.spread_model.evaluate(
                feature_df, feature_df["target_home_margin"].fillna(0)
            )
        if "target_total" in feature_df.columns:
            results["total"] = self.total_model.evaluate(
                feature_df, feature_df["target_total"].fillna(0)
            )
        if "target_home_win" in feature_df.columns:
            results["win_prob"] = self.win_prob_model.evaluate(
                feature_df, feature_df["target_home_win"].fillna(0)
            )
        return results

    def save(self) -> None:
        for m in self.models:
            m.save()

    def load(self) -> "ModelSuite":
        for m in self.models:
            path = MODELS_DIR / f"{m.name}.joblib"
            if path.exists():
                loaded = GradientBoostModel.load(path)
                setattr(self, m.name, loaded)
                logger.info("Loaded model %s", m.name)
        return self
