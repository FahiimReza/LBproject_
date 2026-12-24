"""
Offline real-world evaluation script for LABOR-HUB.

Computes:
  - Trade Macro-F1 overall and per language (bn, rom, en, mixed, non_job)
  - Guardrail precision, recall, and F1 on human-verified scam labels
  - ASR WER and CER on labeled reference/hypothesis transcripts
  - Zero-leakage check against training normalized-text SHA-256 hashes

Usage:
  python scripts/eval_real.py --input tests/fixtures/real_eval_fixture.jsonl --out eval_report.json
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from sklearn.metrics import f1_score, precision_score, recall_score

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.guardrail.rules import compute_fair_wage_band, compute_guardrail  # noqa: E402
from app.nlp.classifier import classify_trade  # noqa: E402
from app.nlp.normalize import extract_text_wage, normalize_banglish  # noqa: E402


def _levenshtein(seq_a: List[str] | str, seq_b: List[str] | str) -> int:
    n, m = len(seq_a), len(seq_b)
    if n == 0:
        return m
    if m == 0:
        return n
    prev = list(range(m + 1))
    for i in range(1, n + 1):
        cur = [i] + [0] * m
        ai = seq_a[i - 1]
        for j in range(1, m + 1):
            cost = 0 if ai == seq_b[j - 1] else 1
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
        prev = cur
    return prev[m]


def compute_wer(ref: str, hyp: str) -> float:
    ref_w = ref.strip().split()
    hyp_w = hyp.strip().split()
    if not ref_w:
        return 0.0 if not hyp_w else 1.0
    return _levenshtein(ref_w, hyp_w) / len(ref_w)


def compute_cer(ref: str, hyp: str) -> float:
    r = ref.strip()
    h = hyp.strip()
    if not r:
        return 0.0 if not h else 1.0
    return _levenshtein(r, h) / len(r)


def text_hash(raw_text: str) -> str:
    return hashlib.sha256(normalize_banglish(raw_text).encode("utf-8")).hexdigest()


def load_train_hashes(path: Optional[Path]) -> Set[str]:
    if path is None or not path.exists():
        return set()
    return {line.strip() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()}


def evaluate(records: List[Dict[str, Any]], train_hashes: Set[str]) -> Dict[str, Any]:
    y_true_trade: List[str] = []
    y_pred_trade: List[str] = []
    per_lang: Dict[str, tuple[List[str], List[str]]] = {}

    y_true_scam: List[int] = []
    y_pred_scam: List[int] = []

    wers: List[float] = []
    cers: List[float] = []
    leaked_hashes = 0

    for rec in records:
        raw = str(rec.get("raw_text", "")).strip()
        if not raw:
            continue
        if train_hashes and text_hash(raw) in train_hashes:
            leaked_hashes += 1

        lang = str(rec.get("lang", "unknown"))
        true_trade = rec.get("trade")
        pred_trade, _conf, _probs = classify_trade(raw)

        if true_trade is not None:
            t_str = str(true_trade)
            y_true_trade.append(t_str)
            y_pred_trade.append(pred_trade)
            per_lang.setdefault(lang, ([], []))
            per_lang[lang][0].append(t_str)
            per_lang[lang][1].append(pred_trade)

        if rec.get("is_scam_verified") is not None:
            wage = float(rec.get("offered_wage", 1300.0))
            low, high, _ = compute_fair_wage_band(pred_trade, wage_idx=1.0)
            g = compute_guardrail(
                raw_text=raw,
                predicted_trade=pred_trade,
                offered_wage=wage,
                parsed_text_wage=extract_text_wage(raw),
                lat=float(rec.get("lat", 23.79)),
                lon=float(rec.get("lon", 90.41)),
                low_band=low,
                high_band=high,
            )
            y_true_scam.append(int(bool(rec["is_scam_verified"])))
            y_pred_scam.append(int(bool(g["is_flagged_scam"])))

        if rec.get("asr_reference") is not None and rec.get("asr_hypothesis") is not None:
            wers.append(compute_wer(str(rec["asr_reference"]), str(rec["asr_hypothesis"])))
            cers.append(compute_cer(str(rec["asr_reference"]), str(rec["asr_hypothesis"])))

    per_lang_f1 = {
        lang: round(float(f1_score(yt, yp, average="macro", zero_division=0)), 4)
        for lang, (yt, yp) in sorted(per_lang.items())
        if yt
    }

    report: Dict[str, Any] = {
        "n_records": len(records),
        "leakage_check": {
            "train_hashes_loaded": len(train_hashes),
            "leaked_overlap_count": leaked_hashes,
            "zero_leakage": leaked_hashes == 0,
        },
        "trade_classification": {
            "n_labeled": len(y_true_trade),
            "macro_f1": round(float(f1_score(y_true_trade, y_pred_trade, average="macro", zero_division=0)), 4)
            if y_true_trade
            else None,
            "per_lang_macro_f1": per_lang_f1,
        },
        "guardrail": {
            "n_labeled": len(y_true_scam),
            "precision": round(float(precision_score(y_true_scam, y_pred_scam, zero_division=0)), 4)
            if y_true_scam
            else None,
            "recall": round(float(recall_score(y_true_scam, y_pred_scam, zero_division=0)), 4)
            if y_true_scam
            else None,
            "f1": round(float(f1_score(y_true_scam, y_pred_scam, zero_division=0)), 4)
            if y_true_scam
            else None,
        },
        "asr": {
            "n_clips": len(wers),
            "mean_wer": round(sum(wers) / len(wers), 4) if wers else None,
            "mean_cer": round(sum(cers) / len(cers), 4) if cers else None,
        },
    }
    return report


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True, help="Path to JSONL evaluation file")
    ap.add_argument("--train-hashes", default="", help="Optional path to newline-delimited SHA-256 training hashes")
    ap.add_argument("--out", default="", help="Optional path to write JSON report")
    args = ap.parse_args()

    in_path = Path(args.input)
    records = [
        json.loads(line)
        for line in in_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    hashes = load_train_hashes(Path(args.train_hashes) if args.train_hashes else None)
    report = evaluate(records, hashes)
    payload = json.dumps(report, indent=2, ensure_ascii=False)
    print(payload)
    if args.out:
        Path(args.out).write_text(payload, encoding="utf-8")


if __name__ == "__main__":
    main()
