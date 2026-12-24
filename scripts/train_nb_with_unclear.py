"""
Retrains TF-IDF + MultinomialNB WITH a real `unclear` / non-job OOD class.

Features:
  - Preserves strict 3-way StratifiedGroupKFold (zero template leakage across train/val/test).
  - Augments the 10 labor trades with diverse OOD / unclear / greeting / vague templates
    across Bangla, Banglish, and English (each in its own template_group).
  - Fits scalar temperature calibration on VAL only.
  - Reports Brier score & ECE BEFORE vs AFTER calibration on the held-out TEST set.
  - Writes updated checkpoints/tfidf_nb_trade/* and metrics.json.
"""
import json
import random
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
from scipy.optimize import minimize_scalar
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import FeatureUnion

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.nlp.normalize import normalize_banglish  # noqa: E402
from dataset_loader import compute_file_sha256, load_2m_full  # noqa: E402
from trade_taxonomy import TRADES  # noqa: E402

NB_DIR = ROOT / "checkpoints" / "tfidf_nb_trade"
METRICS_PATH = ROOT / "metrics.json"
SEED = 42

ALL_CLASSES: List[str] = list(TRADES) + ["unclear"]
CLASS_TO_ID: Dict[str, int] = {c: i for i, c in enumerate(ALL_CLASSES)}
ID_TO_CLASS: Dict[int, str] = {i: c for i, c in enumerate(ALL_CLASSES)}

# Diverse OOD / greeting / vague / off-topic base templates (each gets a unique group ID)
UNCLEAR_TEMPLATES: List[Tuple[str, str]] = [
    # Greetings (Banglish)
    ("rom", "assalamu alaikum bhai kemon achen"),
    ("rom", "salam vaiya valo achen naki"),
    ("rom", "hello vaiya kothay achen"),
    ("rom", "hi bhai ektu kotha chilo"),
    ("rom", "good morning sir ki obostha"),
    ("rom", "kemon cholche sob kichu"),
    ("rom", "bhai aajke ki free achen"),
    ("rom", "kal shokale kotha bolte pari"),
    ("rom", "apnar phone number ta diben"),
    ("rom", "apni ki ekhon busy achen"),
    # Greetings (Bangla)
    ("bn", "আসসালামু আলাইকুম ভাই কেমন আছেন"),
    ("bn", "হ্যালো ভাইয়া ভালো আছেন"),
    ("bn", "নমস্কার দাদা কী অবস্থা"),
    ("bn", "ভাই একটু কথা বলতে চাই"),
    ("bn", "আপনি কি আজকে ফ্রি আছেন"),
    ("bn", "কাল সকালে দেখা হবে"),
    ("bn", "আপনার নাম্বারটা দেওয়া যাবে"),
    ("bn", "ধন্যবাদ ভাই পরে ফোন দিব"),
    ("bn", "ভালো থাকবেন আল্লাহ হাফেজ"),
    ("bn", "এখন ব্যস্ত আছেন নাকি"),
    # Vague / ambiguous home problems (no trade specified)
    ("rom", "basay ektu somossa hoise lok lagbe"),
    ("rom", "amar bari te ekta kaj ache"),
    ("rom", "ektu problem hoise dekhte hobe"),
    ("rom", "kisu ekta nosto hoye gese"),
    ("rom", "bhai ekjon lok pathan emergency"),
    ("rom", "basa er ekta jinish venge gese"),
    ("rom", "kaj ta khub joruri ajkei lagbe"),
    ("rom", "dam koto porbe janaben"),
    ("rom", "budget kom ache kora jabe"),
    ("rom", "rate koto niben bhai"),
    ("rom", "kaj sesh korte koto somoy lagbe"),
    ("rom", "ekjon expert lok dorkar"),
    ("rom", "amake ektu help koren pls"),
    ("rom", "ashen ektu dekhe jan"),
    ("rom", "somossa ta bujhte parchi na"),
    # Vague (Bangla)
    ("bn", "বাসায় একটু সমস্যা হয়েছে লোক লাগবে"),
    ("bn", "জরুরি কাজ আছে এখনই লাগবে"),
    ("bn", "একটা জিনিস নষ্ট হয়ে গেছে"),
    ("bn", "কত টাকা নিবেন জানাবেন"),
    ("bn", "ভাই একটু সাহায্য করেন"),
    ("bn", "এখানে এসে দেখে যান"),
    ("bn", "সমস্যাটা বুঝতে পারছি না"),
    ("bn", "কাজটা কবে শেষ হবে"),
    # Vague / off-topic (English)
    ("en", "need someone urgently today"),
    ("en", "something is broken at home"),
    ("en", "how much do you charge"),
    ("en", "are you available tomorrow morning"),
    ("en", "can you come take a look"),
    ("en", "hello is anyone there"),
    ("en", "please call me back soon"),
    ("en", "thanks for the update"),
    ("en", "just checking the app"),
    ("en", "test message ignore this"),
    ("en", "random chat nothing serious"),
    ("en", "what is the weather today"),
    ("en", "looking for general advice"),
    ("en", "tell me more details please"),
    ("en", "i am confused what to pick"),
    ("en", "need help right now please"),
    # Fillers / punctuation / short noise
    ("en", "ok"),
    ("en", "okay thanks"),
    ("en", "hmm"),
    ("en", "???"),
    ("en", "..."),
    ("rom", "hmm bujhte parchi"),
    ("rom", "acha thik ache"),
    ("rom", "pore janabo"),
    ("rom", "thik ache bhai"),
    ("bn", "হুম ঠিক আছে"),
    ("bn", "পরে জানাবো"),
    ("bn", "ধন্যবাদ"),
]

_PREFIXES = ["", "bhai ", "hello ", "urgent ", "pls ", "vai ", "sunun "]
_SUFFIXES = ["", "!", "?", " pls", " bhai", " vaiya", " today", " dhaka", " mirror"]
_AREAS = ["", " mirpur", " gulshan", " banani", " uttara", " dhanmondi", " mohammadpur"]


def _build_unclear_df(per_group: int = 80, seed: int = SEED) -> pd.DataFrame:
    rng = random.Random(seed)
    rows: List[Dict[str, object]] = []
    for idx, (lang, tpl) in enumerate(UNCLEAR_TEMPLATES):
        gid = f"unclear_{idx:03d}"
        seen = set()
        attempts = 0
        while len(seen) < per_group and attempts < per_group * 4:
            attempts += 1
            p = rng.choice(_PREFIXES)
            s = rng.choice(_SUFFIXES)
            a = rng.choice(_AREAS) if lang != "bn" and rng.random() < 0.4 else ""
            raw = f"{p}{tpl}{a}{s}".strip()
            norm = normalize_banglish(raw)
            if not norm or norm in seen:
                continue
            seen.add(norm)
            rows.append({
                "raw_text": raw,
                "norm_text": norm,
                "trade": "unclear",
                "label_id": CLASS_TO_ID["unclear"],
                "template_group": gid,
                "lang": lang,
                "is_hard_negative": 0,
            })
    return pd.DataFrame(rows)


def _get_git_sha() -> str:
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    except Exception:
        return "unknown"


def _fit_temperature(log_probs: np.ndarray, y_true: np.ndarray) -> float:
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


def _brier_score(probs: np.ndarray, y_true: np.ndarray) -> float:
    y_onehot = np.zeros_like(probs)
    y_onehot[np.arange(len(y_true)), y_true] = 1.0
    return float(np.mean(np.sum((probs - y_onehot) ** 2, axis=1)))


def _ece_score(probs: np.ndarray, y_true: np.ndarray, n_bins: int = 10) -> float:
    conf = probs.max(axis=1)
    preds = probs.argmax(axis=1)
    correct = (preds == y_true).astype(float)
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    for i in range(n_bins):
        lo, hi = bins[i], bins[i + 1]
        mask = (conf > lo) & (conf <= hi) if i > 0 else (conf >= lo) & (conf <= hi)
        if mask.any():
            ece += (mask.sum() / len(y_true)) * abs(float(correct[mask].mean() - conf[mask].mean()))
    return float(ece)


def main() -> None:
    csv_path = ROOT / "dhaka_trade_dataset_2m_full.csv"
    sha = compute_file_sha256(csv_path) if csv_path.exists() else "missing"

    base_df = load_2m_full()
    # Balanced sample per template group across the 10 trades
    work_trades = (
        base_df.assign(_rand=np.random.default_rng(SEED).random(len(base_df)))
        .sort_values("_rand")
        .groupby("template_group", sort=False)
        .head(200)
        .drop(columns=["_rand"])
        .reset_index(drop=True)
    )
    work_trades["norm_text"] = work_trades["raw_text"].map(normalize_banglish)
    work_trades["label_id"] = work_trades["trade"].map(CLASS_TO_ID)
    work_trades = work_trades[["raw_text", "norm_text", "trade", "label_id", "template_group", "lang", "is_hard_negative"]]

    unclear_df = _build_unclear_df(per_group=80, seed=SEED)
    full_df = pd.concat([work_trades, unclear_df], ignore_index=True)

    print(
        f"Training on {len(full_df):,} rows across {len(ALL_CLASSES)} classes "
        f"(10 trades + unclear: {len(unclear_df):,} rows, {unclear_df['template_group'].nunique()} unclear groups)."
    )

    # Strict 3-way StratifiedGroupKFold (fold 0 = test, fold 1 = val, folds 2..9 = train)
    sgkf = StratifiedGroupKFold(n_splits=10, shuffle=True, random_state=SEED)
    folds = list(sgkf.split(full_df, full_df["label_id"], groups=full_df["template_group"]))
    test_idx = folds[0][1]
    val_idx = folds[1][1]
    train_idx = sorted(set(range(len(full_df))) - set(test_idx) - set(val_idx))

    train_df = full_df.iloc[train_idx].reset_index(drop=True)
    val_df = full_df.iloc[val_idx].reset_index(drop=True)
    test_df = full_df.iloc[test_idx].reset_index(drop=True)

    assert set(train_df["template_group"]).isdisjoint(val_df["template_group"])
    assert set(train_df["template_group"]).isdisjoint(test_df["template_group"])
    assert set(val_df["template_group"]).isdisjoint(test_df["template_group"])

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

    best_alpha, best_val_f1, best_clf = 0.5, -1.0, None
    val_alpha_scores = {}
    for alpha in [0.1, 0.3, 0.5, 1.0]:
        clf = MultinomialNB(alpha=alpha)
        clf.fit(X_train, y_train)
        vf1 = float(f1_score(y_val, clf.predict(X_val), average="macro", zero_division=0))
        val_alpha_scores[str(alpha)] = round(vf1, 4)
        print(f"[NB+unclear alpha={alpha}] VAL Macro-F1: {vf1:.4f}")
        if vf1 > best_val_f1:
            best_alpha, best_val_f1, best_clf = alpha, vf1, clf

    # Temperature calibration fit on VAL only
    val_log_p = best_clf.predict_log_proba(X_val)
    temp = _fit_temperature(val_log_p, y_val)

    # Single TEST evaluation: before vs after calibration
    test_log_p = best_clf.predict_log_proba(X_test)
    probs_raw = _apply_temperature(test_log_p, 1.0)
    probs_cal = _apply_temperature(test_log_p, temp)

    brier_before = _brier_score(probs_raw, y_test)
    brier_after = _brier_score(probs_cal, y_test)
    ece_before = _ece_score(probs_raw, y_test)
    ece_after = _ece_score(probs_cal, y_test)

    test_preds = np.argmax(probs_cal, axis=1)
    test_macro_f1 = float(f1_score(y_test, test_preds, average="macro", zero_division=0))
    report = classification_report(y_test, test_preds, target_names=ALL_CLASSES, output_dict=True, zero_division=0)
    print(f"\nHeld-out TEST Macro-F1 (11 classes incl. unclear): {test_macro_f1:.4f}")
    print(f"Temperature T={temp:.4f} | Brier: {brier_before:.4f} -> {brier_after:.4f} | ECE: {ece_before:.4f} -> {ece_after:.4f}")
    print(classification_report(y_test, test_preds, target_names=ALL_CLASSES, digits=4, zero_division=0))

    per_lang_f1 = {}
    for lang_code in sorted(test_df["lang"].dropna().unique()):
        m = (test_df["lang"] == lang_code).to_numpy()
        if m.sum() > 0:
            per_lang_f1[str(lang_code)] = round(float(f1_score(y_test[m], test_preds[m], average="macro", zero_division=0)), 4)

    hn_mask = (test_df["is_hard_negative"].astype(int) == 1).to_numpy()
    hn_acc = round(float(accuracy_score(y_test[hn_mask], test_preds[hn_mask])), 4) if hn_mask.any() else None

    NB_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(vectorizer, NB_DIR / "tfidf_vectorizer.joblib")
    joblib.dump(best_clf, NB_DIR / "multinomial_nb.joblib")
    (NB_DIR / "labels.json").write_text(
        json.dumps(
            {
                "id2label": {str(k): v for k, v in ID_TO_CLASS.items()},
                "label2id": CLASS_TO_ID,
                "calibration_temperature": round(temp, 6),
                "best_alpha": best_alpha,
                "includes_unclear": True,
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    existing_metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8")) if METRICS_PATH.exists() else {}
    existing_metrics.update({
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "git_sha": _get_git_sha(),
        "dataset_sha256": sha,
        "seed": SEED,
        "split_strategy": "StratifiedGroupKFold(n_splits=10, fold0=test, fold1=val, folds2..9=train)",
        "group_leakage_checked": True,
        "classifier": {
            "model": "tfidf_word12_char35_multinomial_nb_11class",
            "classes": ALL_CLASSES,
            "best_alpha": best_alpha,
            "val_alpha_macro_f1": val_alpha_scores,
            "val_macro_f1": round(best_val_f1, 4),
            "test_macro_f1": round(test_macro_f1, 4),
            "calibration_temperature": round(temp, 6),
            "calibration": {
                "brier_before": round(brier_before, 4),
                "brier_after": round(brier_after, 4),
                "ece_before": round(ece_before, 4),
                "ece_after": round(ece_after, 4),
            },
            "per_lang_macro_f1": per_lang_f1,
            "hard_negative_accuracy": hn_acc,
            "hard_negative_test_count": int(hn_mask.sum()),
            "per_class_f1": {c: round(float(report[c]["f1-score"]), 4) for c in ALL_CLASSES if c in report},
            "n_train": len(train_df),
            "n_val": len(val_df),
            "n_test": len(test_df),
            "note": "Includes real OOD/unclear class. Synthetic + OOD template-grouped holdout.",
        },
    })
    METRICS_PATH.write_text(json.dumps(existing_metrics, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Saved 11-class calibrated NB + metrics -> {NB_DIR}, {METRICS_PATH}")


if __name__ == "__main__":
    main()
