"""
Runs an ablation table comparing:
  - rules only
  - calibrated TF-IDF + MultinomialNB
  - BanglishBERT
  - hybrid blend (rules + NB + BanglishBERT)

Updates `metrics.json` with the ablation results and promotion-gate verdict.

Usage:
  python scripts/run_ablation.py --input tests/fixtures/real_eval_fixture.jsonl --metrics metrics.json
"""
import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List

from sklearn.metrics import f1_score

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.nlp.classifier import (  # noqa: E402
    _predict_banglishbert,
    classify_trade,
    nb_predict_calibrated,
)
from app.nlp.cues import find_matching_rule  # noqa: E402
from app.nlp.normalize import normalize_banglish  # noqa: E402
from scripts.promotion_gate import check_promotion_gate  # noqa: E402


def run_ablation(records: List[Dict[str, Any]]) -> Dict[str, Any]:
    y_true: List[str] = []
    preds_rules: List[str] = []
    preds_nb: List[str] = []
    preds_bert: List[str] = []
    preds_blend: List[str] = []

    for rec in records:
        true_lbl = rec.get("trade")
        raw = str(rec.get("raw_text", "")).strip()
        if not raw or true_lbl is None:
            continue
        y_true.append(str(true_lbl))
        norm = normalize_banglish(raw)

        rule = find_matching_rule(raw, norm)
        preds_rules.append(str(rule["trade"]) if rule else "general_labor")

        nb_t, _, _ = nb_predict_calibrated(norm)
        preds_nb.append(nb_t)

        bert_out = _predict_banglishbert(norm)
        preds_bert.append(bert_out[0] if bert_out else nb_t)

        blend_t, _, _ = classify_trade(raw)
        preds_blend.append(blend_t)

    def _f1(preds: List[str]) -> float:
        return round(float(f1_score(y_true, preds, average="macro", zero_division=0)), 4)

    table = {
        "rules_only_macro_f1": _f1(preds_rules),
        "nb_calibrated_macro_f1": _f1(preds_nb),
        "banglishbert_macro_f1": _f1(preds_bert),
        "hybrid_blend_macro_f1": _f1(preds_blend),
    }
    gate = check_promotion_gate(
        metric_name="macro_f1",
        candidate_score=table["hybrid_blend_macro_f1"],
        baseline_score=table["rules_only_macro_f1"],
        higher_is_better=True,
    )
    return {
        "n_records": len(y_true),
        "trade_ablation": table,
        "promotion_gate_blend_vs_rules": gate,
        "whisper_ablation": {
            "status": "pending_real_audio_manifest",
            "baseline_wer": None,
            "fine_tuned_wer": None,
        },
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--metrics", default=str(ROOT / "metrics.json"))
    args = ap.parse_args()

    records = [json.loads(ln) for ln in Path(args.input).read_text(encoding="utf-8").splitlines() if ln.strip()]
    ablation = run_ablation(records)

    metrics_path = Path(args.metrics)
    metrics_data = json.loads(metrics_path.read_text(encoding="utf-8")) if metrics_path.exists() else {}
    metrics_data["ablation"] = ablation
    metrics_path.write_text(json.dumps(metrics_data, indent=2, ensure_ascii=False), encoding="utf-8")

    print(json.dumps(ablation, indent=2, ensure_ascii=False))
    print(f"Updated {metrics_path} with ablation results.")


if __name__ == "__main__":
    main()
