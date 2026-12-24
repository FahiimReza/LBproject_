"""
Learning-to-rank (LightGBM LambdaRank) training pipeline on real accept/complete/rating logs.
Compares LambdaRank directly against the explicit deterministic baseline formula (NDCG@3 / Hit@3).

Expected CSV/JSONL columns per (job_id, worker_id) impression:
  job_id, trade_match, distance_km, wage_ratio, reliability_score,
  legitimacy_score, label (0=ignored, 1=offered/viewed, 2=accepted, 3=completed, 4=rated>=4)
"""
import argparse
import json
from pathlib import Path
from typing import Any, Dict, List

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd

FEATURE_COLS = ["trade_match", "distance_km", "wage_ratio", "reliability_score", "legitimacy_score"]


def baseline_formula_score(df: pd.DataFrame) -> np.ndarray:
    dist_score = np.clip(1.0 - df["distance_km"].to_numpy(dtype=float) / 15.0, 0.0, 1.0)
    wage_score = np.clip(df["wage_ratio"].to_numpy(dtype=float) / 1.2, 0.0, 1.0)
    return (
        0.40 * df["trade_match"].to_numpy(dtype=float)
        + 0.25 * df["reliability_score"].to_numpy(dtype=float)
        + 0.20 * dist_score
        + 0.15 * wage_score
    )


def _hit_at_3(df: pd.DataFrame, scores: np.ndarray) -> float:
    tmp = df[["job_id", "label"]].copy()
    tmp["score"] = scores
    hits = 0
    total = 0
    for _jid, grp in tmp.groupby("job_id"):
        if (grp["label"] >= 2).any():
            total += 1
            top3 = grp.sort_values("score", ascending=False).head(3)
            if (top3["label"] >= 2).any():
                hits += 1
    return round(hits / total, 4) if total else 0.0


def train_lambdarank(df: pd.DataFrame, out_path: Path, seed: int = 42) -> Dict[str, Any]:
    job_ids = sorted(df["job_id"].unique())
    rng = np.random.default_rng(seed)
    rng.shuffle(job_ids)
    split = max(1, int(len(job_ids) * 0.8))
    train_ids = set(job_ids[:split])
    test_ids = set(job_ids[split:]) or train_ids

    tr_df = df[df["job_id"].isin(train_ids)].sort_values("job_id").reset_index(drop=True)
    te_df = df[df["job_id"].isin(test_ids)].sort_values("job_id").reset_index(drop=True)

    tr_groups: List[int] = tr_df.groupby("job_id", sort=False).size().to_list()
    te_groups: List[int] = te_df.groupby("job_id", sort=False).size().to_list()

    ranker = lgb.LGBMRanker(
        objective="lambdarank",
        n_estimators=100,
        learning_rate=0.05,
        num_leaves=15,
        random_state=seed,
        verbose=-1,
    )
    ranker.fit(
        tr_df[FEATURE_COLS],
        tr_df["label"].astype(int),
        group=tr_groups,
        eval_set=[(te_df[FEATURE_COLS], te_df["label"].astype(int))],
        eval_group=[te_groups],
        eval_at=[3],
    )

    base_scores = baseline_formula_score(te_df)
    lgb_scores = ranker.predict(te_df[FEATURE_COLS])

    summary = {
        "feature_cols": FEATURE_COLS,
        "n_train_jobs": len(train_ids),
        "n_test_jobs": len(test_ids),
        "baseline_hit_at_3": _hit_at_3(te_df, base_scores),
        "lambdarank_hit_at_3": _hit_at_3(te_df, np.asarray(lgb_scores, dtype=float)),
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": ranker, "feature_cols": FEATURE_COLS, "summary": summary}, out_path)
    return summary


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True, help="CSV or JSONL interaction log")
    ap.add_argument("--out", default="checkpoints/lambdarank_v2.joblib")
    args = ap.parse_args()

    p = Path(args.input)
    df = pd.read_csv(p) if p.suffix == ".csv" else pd.read_json(p, lines=True)
    print(json.dumps(train_lambdarank(df, Path(args.out)), indent=2))


if __name__ == "__main__":
    main()
