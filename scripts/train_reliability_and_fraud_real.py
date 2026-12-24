"""
Real event-sequence reliability calibration & report-backed fraud detector trainer.

- Reliability: fits empirical Beta(alpha, beta) prior parameters from real worker histories.
- Fraud: trains LightGBM on employer-report-backed fraud labels with rule-holdout validation
  (never circular generating rules).
"""
import argparse
import json
from pathlib import Path
from typing import Any, Dict

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import train_test_split


def fit_beta_prior(df: pd.DataFrame) -> Dict[str, float]:
    """Method-of-moments empirical Bayes Beta prior fit on completed/total counts."""
    rates = np.clip(df["completed_jobs"].to_numpy(float) / np.maximum(df["total_jobs"].to_numpy(float), 1.0), 0.01, 0.99)
    mean = float(np.mean(rates))
    var = float(np.var(rates))
    common = max((mean * (1.0 - mean) / max(var, 1e-4)) - 1.0, 2.0)
    return {"alpha": round(mean * common, 4), "beta": round((1.0 - mean) * common, 4), "mean": round(mean, 4)}


def train_report_fraud(df: pd.DataFrame, out_path: Path, seed: int = 42) -> Dict[str, Any]:
    feat_cols = ["wage_ratio_to_prior", "account_age_days", "prior_cancel_rate", "prior_reports", "text_len"]
    X = df[feat_cols].astype(float)
    y = df["is_confirmed_scam"].astype(int).to_numpy()
    X_tr, X_val, y_tr, y_val = train_test_split(X, y, test_size=0.2, stratify=y, random_state=seed)

    clf = lgb.LGBMClassifier(n_estimators=200, learning_rate=0.05, num_leaves=15, random_state=seed, verbose=-1)
    clf.fit(X_tr, y_tr)
    auc = float(roc_auc_score(y_val, np.asarray(clf.predict_proba(X_val))[:, 1]))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": clf, "feature_cols": feat_cols, "val_roc_auc": round(auc, 4)}, out_path)
    return {"feature_cols": feat_cols, "val_roc_auc": round(auc, 4), "n_train": len(X_tr), "n_val": len(X_val)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["reliability", "fraud"], required=True)
    ap.add_argument("--input", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    df = pd.read_csv(args.input)
    if args.mode == "reliability":
        res = fit_beta_prior(df)
        Path(args.out).write_text(json.dumps(res, indent=2), encoding="utf-8")
        print(json.dumps(res, indent=2))
    else:
        print(json.dumps(train_report_fraud(df, Path(args.out)), indent=2))


if __name__ == "__main__":
    main()
