"""
Offline draft labeling and hard-negative paraphrase generator using local Qwen2.5-3B.
Strictly offline — never imported or called inside the FastAPI request path.

Usage:
  python scripts/offline_qwen_labeler.py --input unlabeled.jsonl --out draft_labels.jsonl
"""
import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from trade_taxonomy import TRADES  # noqa: E402


def _build_prompt(raw_text: str) -> str:
    return (
        "You are an offline annotation assistant for Dhaka informal labor job requests.\n"
        f"Allowed trades: {TRADES + ['non_job']}.\n"
        "Return ONLY valid JSON with keys:\n"
        "  trade (string), sub_skill (string), area (string or null),\n"
        "  wage_bdt (number or null), urgency ('low'|'normal'|'high'),\n"
        "  hard_negative_paraphrase (string).\n\n"
        f"Request: {raw_text}"
    )


def draft_label_with_qwen(raw_text: str, tokenizer: Any, model: Any) -> Dict[str, Any]:
    import re

    import torch

    messages = [
        {"role": "system", "content": "Output strict JSON only."},
        {"role": "user", "content": _build_prompt(raw_text)},
    ]
    prompt = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    inputs = tokenizer([prompt], return_tensors="pt").to(model.device)
    with torch.no_grad():
        outputs = model.generate(**inputs, max_new_tokens=220, do_sample=False)
    gen_ids = outputs[0][inputs["input_ids"].shape[-1]:]
    reply = tokenizer.decode(gen_ids, skip_special_tokens=True).strip()
    m = re.search(r"\{.*\}", reply, re.DOTALL)
    parsed = json.loads(m.group(0)) if m else {}
    return {
        "raw_text": raw_text,
        "draft": parsed,
        "review_status": "pending_human_review",
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True, help="JSONL file with {'raw_text': ...}")
    ap.add_argument("--out", required=True, help="Output JSONL file for human review")
    ap.add_argument("--model-dir", default=str(ROOT / "checkpoints" / "local_llm"))
    args = ap.parse_args()

    from local_llm_engine import load_local_llm

    tokenizer, model = load_local_llm()
    in_lines = Path(args.input).read_text(encoding="utf-8").splitlines()
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        for line in in_lines:
            line = line.strip()
            if not line:
                continue
            rec = json.loads(line)
            labeled = draft_label_with_qwen(str(rec["raw_text"]), tokenizer, model)
            f.write(json.dumps(labeled, ensure_ascii=False) + "\n")
    print(f"Wrote draft labels to {out_path} (pending human review).")


if __name__ == "__main__":
    main()
