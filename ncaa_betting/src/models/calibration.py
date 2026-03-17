"""
Probability Calibration.

Calibrates raw model probabilities so that predicted P=0.55
actually corresponds to ~55% win rate in reality.

Methods:
  - Isotonic regression (non-parametric, robust, recommended)
  - Platt scaling (logistic sigmoid)

Also generates:
  - Calibration curves
  - Expected calibration error (ECE)
  - Reliability tables
"""

from __future__ import annotations

from typing import Optional

import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV, calibration_curve
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
import joblib

from config.settings import CALIBRATION_METHOD, MODELS_DIR
from src.utils.logging_config import get_logger

logger = get_logger(__name__)


class ProbabilityCalibrator:
    """
    Wraps isotonic regression or Platt scaling for probability calibration.

    Usage:
        cal = ProbabilityCalibrator(method='isotonic')
        cal.fit(raw_probs, actuals)
        calibrated = cal.transform(raw_probs)
        report = cal.calibration_report(raw_probs, actuals)
    """

    def __init__(self, method: str = CALIBRATION_METHOD, n_bins: int = 10):
        self.method = method
        self.n_bins = n_bins
        self._calibrator = None
        self.is_fitted = False

    def fit(self, raw_probs: np.ndarray, actuals: np.ndarray) -> "ProbabilityCalibrator":
        """Fit the calibration function on holdout predictions."""
        raw_probs = np.clip(raw_probs, 1e-6, 1 - 1e-6)
        actuals   = actuals.astype(float)

        if self.method == "isotonic":
            iso = IsotonicRegression(out_of_bounds="clip", increasing=True)
            iso.fit(raw_probs, actuals)
            self._calibrator = iso

        elif self.method == "sigmoid":
            # Platt scaling via logistic regression on log-odds
            log_odds = np.log(raw_probs / (1 - raw_probs)).reshape(-1, 1)
            lr = LogisticRegression(C=1e5, solver="lbfgs")
            lr.fit(log_odds, actuals)
            self._calibrator = lr

        else:
            raise ValueError(f"Unknown calibration method: {self.method}")

        self.is_fitted = True
        logger.info("Calibrator fitted with method=%s on %d samples", self.method, len(actuals))
        return self

    def transform(self, raw_probs: np.ndarray) -> np.ndarray:
        """Return calibrated probabilities."""
        if not self.is_fitted:
            logger.warning("Calibrator not fitted – returning raw probs")
            return raw_probs

        raw_probs = np.clip(raw_probs, 1e-6, 1 - 1e-6)

        if self.method == "isotonic":
            return np.clip(self._calibrator.predict(raw_probs), 0, 1)

        elif self.method == "sigmoid":
            log_odds = np.log(raw_probs / (1 - raw_probs)).reshape(-1, 1)
            return self._calibrator.predict_proba(log_odds)[:, 1]

        return raw_probs

    def calibration_report(
        self,
        raw_probs: np.ndarray,
        actuals: np.ndarray,
        calibrated_probs: Optional[np.ndarray] = None,
    ) -> dict:
        """
        Generate calibration diagnostics.

        Returns:
          - reliability_table: predicted bucket → actual win rate
          - ece: expected calibration error
          - mce: maximum calibration error
          - brier_raw / brier_cal: Brier scores before and after
        """
        raw_probs = np.clip(raw_probs, 1e-6, 1 - 1e-6)
        actuals   = actuals.astype(float)

        if calibrated_probs is None and self.is_fitted:
            calibrated_probs = self.transform(raw_probs)

        # Build reliability table
        reliability = self._reliability_table(raw_probs, actuals, self.n_bins)

        ece = self._expected_calibration_error(raw_probs, actuals, self.n_bins)
        mce = self._max_calibration_error(raw_probs, actuals, self.n_bins)
        brier_raw = float(np.mean((actuals - raw_probs) ** 2))

        report = {
            "reliability_table": reliability,
            "ece_raw":           round(ece, 5),
            "mce_raw":           round(mce, 5),
            "brier_raw":         round(brier_raw, 5),
        }

        if calibrated_probs is not None:
            brier_cal = float(np.mean((actuals - calibrated_probs) ** 2))
            ece_cal   = self._expected_calibration_error(calibrated_probs, actuals, self.n_bins)
            report["brier_calibrated"] = round(brier_cal, 5)
            report["ece_calibrated"]   = round(ece_cal, 5)

        return report

    # ─── Static helpers ───────────────────────────────────────────────────────

    @staticmethod
    def _reliability_table(probs: np.ndarray, actuals: np.ndarray, n_bins: int) -> pd.DataFrame:
        bins = np.linspace(0, 1, n_bins + 1)
        rows = []
        for i in range(n_bins):
            lo, hi = bins[i], bins[i + 1]
            mask   = (probs >= lo) & (probs < hi)
            if mask.sum() == 0:
                continue
            rows.append({
                "pred_lo":     round(lo, 2),
                "pred_hi":     round(hi, 2),
                "pred_mean":   round(float(probs[mask].mean()), 4),
                "actual_rate": round(float(actuals[mask].mean()), 4),
                "n":           int(mask.sum()),
            })
        return pd.DataFrame(rows)

    @staticmethod
    def _expected_calibration_error(probs: np.ndarray, actuals: np.ndarray, n_bins: int) -> float:
        bins = np.linspace(0, 1, n_bins + 1)
        ece  = 0.0
        n    = len(probs)
        for i in range(n_bins):
            lo, hi = bins[i], bins[i + 1]
            mask   = (probs >= lo) & (probs < hi)
            if mask.sum() == 0:
                continue
            bin_acc = float(actuals[mask].mean())
            bin_conf = float(probs[mask].mean())
            ece += (mask.sum() / n) * abs(bin_acc - bin_conf)
        return ece

    @staticmethod
    def _max_calibration_error(probs: np.ndarray, actuals: np.ndarray, n_bins: int) -> float:
        bins = np.linspace(0, 1, n_bins + 1)
        mce  = 0.0
        for i in range(n_bins):
            lo, hi = bins[i], bins[i + 1]
            mask   = (probs >= lo) & (probs < hi)
            if mask.sum() == 0:
                continue
            bin_acc  = float(actuals[mask].mean())
            bin_conf = float(probs[mask].mean())
            mce = max(mce, abs(bin_acc - bin_conf))
        return mce

    def save(self, name: str = "calibrator") -> str:
        path = str(MODELS_DIR / f"{name}.joblib")
        joblib.dump(self, path)
        return path

    @classmethod
    def load(cls, name: str = "calibrator") -> "ProbabilityCalibrator":
        path = MODELS_DIR / f"{name}.joblib"
        return joblib.load(path)
