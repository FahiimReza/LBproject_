# train_step03_classifiers.py
import hashlib
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
from scipy.optimize import minimize_scalar
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import FeatureUnion

from dataset_loader import compute_file_sha256, load_2m_full
from trade_taxonomy import ID_TO_TRADE, TRADES, TRADE_TO_ID

BASE_DIR = Path(__file__).resolve().parent
CKPT_DIR = BASE_DIR / "checkpoints"
NB_DIR = CKPT_DIR / "tfidf_nb_trade"
BERT_DIR = CKPT_DIR / "banglishbert_trade"
METRICS_PATH = BASE_DIR / "metrics.json"
SEED = 42


def _get_git_sha() -> str:
    try:
        out = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=BASE_DIR, text=True).strip()
        return out
    except Exception:
        return "unknown"


def _fit_temperature(log_probs: np.ndarray, y_true: np.ndarray) -> float:
    """Fit scalar temperature T > 0 on validation log-probabilities by minimizing NLL."""
    def nll(temp: float) -> float:
        scaled = log_probs / temp
        scaled = scaled - scaled.max(axis=1, keepdims=True)
        probs = np.exp(scaled)
        probs /= probs.sum(axis=1, keepdims=True)
        eps = 1e-12
        return float(-np.mean(np.log(np.clip(probs[np.arange(len(y_true)), y_true], eps, 1.0))))

    res = minimize_scalar(nll, bounds=(0.2, 20.0), method="bounded")
    return float(res.x)


def _apply_temperature(log_probs: np.ndarray, temp: float) -> np.ndarray:
    scaled = log_probs / max(float(temp), 1e-6)
    scaled = scaled - scaled.max(axis=1, keepdims=True)
    probs = np.exp(scaled)
    return probs / probs.sum(axis=1, keepdims=True)


def _sample_by_group(df, per_group: int, seed: int):
    return (
        df.assign(_rand=np.random.default_rng(seed).random(len(df)))
        .sort_values("_rand")
        .groupby("template_group", sort=False)
        .head(per_group)
        .drop(columns=["_rand"])
        .reset_index(drop=True)
    )


def train_tfidf_nb(df, dataset_sha256: str, sample_per_group: int = 300) -> dict:
    NB_DIR.mkdir(parents=True, exist_ok=True)

    # Sample evenly across every template group to keep TF-IDF fast & within 16 GB RAM
    work_df = _sample_by_group(df, per_group=sample_per_group, seed=SEED)
    assert work_df["template_group"].notna().all(), "Null template_group found."
    print(
        f"Training NB on {len(work_df):,} rows across "
        f"{work_df['template_group'].nunique()} unique template groups "
        f"(sampled up to {sample_per_group}/group)."
    )

    # 3-way StratifiedGroupKFold: fold 0 = test (10%), fold 1 = val (10%), folds 2..9 = train (80%)
    sgkf = StratifiedGroupKFold(n_splits=10, shuffle=True, random_state=SEED)
    folds = list(sgkf.split(work_df, work_df["label_id"], groups=work_df["template_group"]))
    test_idx = folds[0][1]
    val_idx = folds[1][1]
    train_idx = sorted(set(range(len(work_df))) - set(test_idx) - set(val_idx))

    train_df = work_df.iloc[train_idx].reset_index(drop=True)
    val_df = work_df.iloc[val_idx].reset_index(drop=True)
    test_df = work_df.iloc[test_idx].reset_index(drop=True)

    # Sanity check: zero template group overlap across splits
    g_tr = set(train_df["template_group"])
    g_va = set(val_df["template_group"])
    g_te = set(test_df["template_group"])
    assert g_tr.isdisjoint(g_va), "Group leakage between train and val!"
    assert g_tr.isdisjoint(g_te), "Group leakage between train and test!"
    assert g_va.isdisjoint(g_te), "Group leakage between val and test!"

    vectorizer = FeatureUnion([
        ("word", TfidfVectorizer(ngram_range=(1, 2), min_df=2, max_features=120_000, sublinear_tf=True)),
        ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=3, max_features=150_000, sublinear_tf=True)),
    ])

    X_train = vectorizer.fit_transform(train_df["norm_text"])
    X_val = vectorizer.transform(val_df["norm_text"])
    X_test = vectorizer.transform(test_df["norm_text"])
    y_train = train_df["label_id"].to_numpy()
    y_val = val_df["label_id"].to_numpy()
    y_test = test_df["label_id"].to_numpy()

    # Tune alpha on VAL only
    best_alpha = 0.5
    best_val_f1 = -1.0
    best_clf = None
    alpha_scores = {}
    for alpha in [0.1, 0.3, 0.5, 1.0]:
        clf = MultinomialNB(alpha=alpha)
        clf.fit(X_train, y_train)
        val_preds = clf.predict(X_val)
        macro_f1 = float(f1_score(y_val, val_preds, average="macro"))
        alpha_scores[str(alpha)] = round(macro_f1, 4)
        print(f"[NB alpha={alpha}] Grouped VAL Macro-F1: {macro_f1:.4f}")
        if macro_f1 > best_val_f1:
            best_val_f1 = macro_f1
            best_alpha = alpha
            best_clf = clf

    # Temperature calibration fit on VAL only
    val_log_probs = best_clf.predict_log_proba(X_val)
    temp = _fit_temperature(val_log_probs, y_val)
    print(f"Fitted validation temperature T={temp:.4f} (best alpha={best_alpha})")

    # Evaluate ONCE on held-out TEST set
    test_log_probs = best_clf.predict_log_proba(X_test)
    test_probs = _apply_temperature(test_log_probs, temp)
    test_preds = np.argmax(test_probs, axis=1)
    test_macro_f1 = float(f1_score(y_test, test_preds, average="macro"))

    print(f"\nHeld-out TEST Macro-F1 (calibrated): {test_macro_f1:.4f}")
    report = classification_report(y_test, test_preds, target_names=TRADES, output_dict=True, zero_division=0)
    print(classification_report(y_test, test_preds, target_names=TRADES, digits=4, zero_division=0))

    # Per-language macro F1
    per_lang_f1 = {}
    if "lang" in test_df.columns:
        for lang_code in sorted(test_df["lang"].dropna().unique()):
            mask = (test_df["lang"] == lang_code).to_numpy()
            if mask.sum() > 0:
                per_lang_f1[str(lang_code)] = round(
                    float(f1_score(y_test[mask], test_preds[mask], average="macro", zero_division=0)),
                    4,
                )

    # Hard-negative accuracy
    hn_acc = None
    hn_count = 0
    if "is_hard_negative" in test_df.columns:
        hn_mask = (test_df["is_hard_negative"].astype(int) == 1).to_numpy()
        hn_count = int(hn_mask.sum())
        if hn_count > 0:
            hn_acc = round(float(accuracy_score(y_test[hn_mask], test_preds[hn_mask])), 4)

    # Save artifacts
    joblib.dump(vectorizer, NB_DIR / "tfidf_vectorizer.joblib")
    joblib.dump(best_clf, NB_DIR / "multinomial_nb.joblib")
    (NB_DIR / "labels.json").write_text(
        json.dumps(
            {
                "id2label": {str(k): v for k, v in ID_TO_TRADE.items()},
                "label2id": TRADE_TO_ID,
                "calibration_temperature": round(temp, 6),
                "best_alpha": best_alpha,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"Saved TF-IDF + MultinomialNB + calibration T={temp:.4f} -> {NB_DIR}")

    per_trade_f1 = {t: round(float(report[t]["f1-score"]), 4) for t in TRADES if t in report}
    metrics = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "git_sha": _get_git_sha(),
        "dataset_sha256": dataset_sha256,
        "seed": SEED,
        "split_strategy": "StratifiedGroupKFold(n_splits=10, fold0=test, fold1=val, folds2..9=train)",
        "group_leakage_checked": True,
        "classifier": {
            "model": "tfidf_word12_char35_multinomial_nb",
            "best_alpha": best_alpha,
            "val_alpha_macro_f1": alpha_scores,
            "val_macro_f1": round(best_val_f1, 4),
            "test_macro_f1": round(test_macro_f1, 4),
            "calibration_temperature": round(temp, 6),
            "per_lang_macro_f1": per_lang_f1,
            "hard_negative_accuracy": hn_acc,
            "hard_negative_test_count": hn_count,
            "per_trade_f1": per_trade_f1,
            "n_train": len(train_df),
            "n_val": len(val_df),
            "n_test": len(test_df),
            "n_unique_groups_train": len(g_tr),
            "n_unique_groups_val": len(g_va),
            "n_unique_groups_test": len(g_te),
            "note": "Synthetic template-grouped holdout. Real-world hand-labeled evaluation pending.",
        },
        "guardrail": {
            "status": "rule_plus_synthetic_lgbm_pending_phase4",
            "note": "Previous AUC 1.0 was circular against synthetic rules; withheld until real scam eval exists.",
        },
        "ranker": {
            "status": "formula_proxy_pending_phase4",
            "note": "Current GBDT trained on synthetic formula; real accept/complete logs pending.",
        },
        "reliability": {
            "method": "bayesian_beta_wilson",
            "note": "HMM checkpoint absent; using smoothed Beta posterior reliability score.",
        },
    }
    METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"Wrote honest metrics -> {METRICS_PATH}")
    return metrics


if __name__ == "__main__":
    csv_path = BASE_DIR / "dhaka_trade_dataset_2m_full.csv"
    sha = compute_file_sha256(csv_path) if csv_path.exists() else "missing"
    data = load_2m_full()
    print(f"Loaded {len(data):,} unique rows across {data['trade'].nunique()} trades and {data['template_group'].nunique()} template groups.")
    train_tfidf_nb(data, dataset_sha256=sha)
