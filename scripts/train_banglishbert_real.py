"""
Reproducible BanglishBERT fine-tuning pipeline using the EXACT serving normalizer
(`app.nlp.normalize.normalize_banglish`) in both train and serve.

Designed for Windows 11 + RTX 3060 (12 GB VRAM) with fp16 AMP, grad clipping,
group-aware 3-way split, checkpoint selection on VAL only, and single TEST eval.

Usage:
  python scripts/train_banglishbert_real.py --input data/real_labeled.jsonl --out-dir checkpoints/banglishbert_trade_v2
"""
import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
from sklearn.metrics import f1_score
from sklearn.model_selection import StratifiedGroupKFold

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.nlp.normalize import normalize_banglish  # noqa: E402
from trade_taxonomy import TRADES  # noqa: E402


def load_labeled_jsonl(path: Path) -> List[Dict[str, Any]]:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        rec = json.loads(line)
        rec["norm_text"] = normalize_banglish(str(rec["raw_text"]))
        rec["group"] = str(rec.get("template_group_id", rec["norm_text"][:40]))
        rows.append(rec)
    return rows


def train(
    *,
    input_path: Path,
    base_model: str = "csebuetnlp/banglishbert",
    out_dir: Path = ROOT / "checkpoints" / "banglishbert_trade_v2",
    epochs: int = 3,
    batch_size: int = 32,
    lr: float = 2e-5,
    max_len: int = 96,
    seed: int = 42,
) -> Dict[str, Any]:
    import torch
    from torch.utils.data import DataLoader, Dataset
    from transformers import AutoModelForSequenceClassification, AutoTokenizer, get_cosine_schedule_with_warmup

    torch.manual_seed(seed)
    np.random.seed(seed)

    labels_list = list(TRADES) + ["non_job"]
    label2id = {lbl: i for i, lbl in enumerate(labels_list)}
    id2label = {i: lbl for i, lbl in enumerate(labels_list)}

    rows = [r for r in load_labeled_jsonl(input_path) if r.get("trade") in label2id]
    if len(rows) < 30:
        raise ValueError(f"Need at least 30 labeled rows to train BanglishBERT (got {len(rows)}).")

    y_all = np.array([label2id[r["trade"]] for r in rows])
    groups = np.array([r["group"] for r in rows])
    texts = [r["norm_text"] for r in rows]

    sgkf = StratifiedGroupKFold(n_splits=10, shuffle=True, random_state=seed)
    folds = list(sgkf.split(texts, y_all, groups=groups))
    test_idx = folds[0][1]
    val_idx = folds[1][1]
    train_idx = sorted(set(range(len(rows))) - set(test_idx) - set(val_idx))

    tokenizer = AutoTokenizer.from_pretrained(base_model)

    class OnTheFlyDataset(Dataset):
        def __init__(self, indices: List[int]):
            self.indices = indices

        def __len__(self) -> int:
            return len(self.indices)

        def __getitem__(self, idx: int) -> Dict[str, Any]:
            i = self.indices[idx]
            enc = tokenizer(
                texts[i],
                padding="max_length",
                truncation=True,
                max_length=max_len,
                return_tensors="pt",
            )
            item = {k: v.squeeze(0) for k, v in enc.items()}
            item["labels"] = torch.tensor(y_all[i], dtype=torch.long)
            return item

    device = "cuda" if torch.cuda.is_available() else "cpu"
    use_amp = device == "cuda"
    model = AutoModelForSequenceClassification.from_pretrained(
        base_model,
        num_labels=len(labels_list),
        id2label=id2label,
        label2id=label2id,
    ).to(device)

    train_loader = DataLoader(OnTheFlyDataset(train_idx), batch_size=batch_size, shuffle=True)
    val_loader = DataLoader(OnTheFlyDataset(val_idx), batch_size=batch_size * 2)
    test_loader = DataLoader(OnTheFlyDataset(test_idx), batch_size=batch_size * 2)

    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=0.01)
    total_steps = max(len(train_loader) * epochs, 1)
    scheduler = get_cosine_schedule_with_warmup(optimizer, int(0.1 * total_steps), total_steps)
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)

    def _eval(loader: DataLoader) -> float:
        model.eval()
        preds_all: List[int] = []
        true_all: List[int] = []
        with torch.no_grad():
            for batch in loader:
                y_b = batch.pop("labels").numpy()
                batch = {k: v.to(device) for k, v in batch.items()}
                logits = model(**batch).logits
                preds_all.extend(torch.argmax(logits, dim=-1).cpu().numpy().tolist())
                true_all.extend(y_b.tolist())
        return float(f1_score(true_all, preds_all, average="macro", zero_division=0))

    best_val_f1 = -1.0
    out_dir.mkdir(parents=True, exist_ok=True)
    for ep in range(epochs):
        model.train()
        for batch in train_loader:
            optimizer.zero_grad()
            batch = {k: v.to(device) for k, v in batch.items()}
            with torch.amp.autocast("cuda", enabled=use_amp):
                loss = model(**batch).loss
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(optimizer)
            scaler.update()
            scheduler.step()

        val_f1 = _eval(val_loader)
        print(f"[Epoch {ep + 1}/{epochs}] VAL Macro-F1: {val_f1:.4f}")
        if val_f1 >= best_val_f1:
            best_val_f1 = val_f1
            model.save_pretrained(out_dir)
            tokenizer.save_pretrained(out_dir)

    # Single held-out TEST eval using best checkpoint
    best_model = AutoModelForSequenceClassification.from_pretrained(out_dir).to(device)
    model = best_model
    test_f1 = _eval(test_loader)
    summary = {
        "model": base_model,
        "out_dir": str(out_dir),
        "val_macro_f1": round(best_val_f1, 4),
        "test_macro_f1": round(test_f1, 4),
        "n_train": len(train_idx),
        "n_val": len(val_idx),
        "n_test": len(test_idx),
        "seed": seed,
    }
    (out_dir / "eval_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--base-model", default="csebuetnlp/banglishbert")
    ap.add_argument("--out-dir", default=str(ROOT / "checkpoints" / "banglishbert_trade_v2"))
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--batch-size", type=int, default=32)
    ap.add_argument("--lr", type=float, default=2e-5)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()
    print(json.dumps(train(
        input_path=Path(args.input),
        base_model=args.base_model,
        out_dir=Path(args.out_dir),
        epochs=args.epochs,
        batch_size=args.batch_size,
        lr=args.lr,
        seed=args.seed,
    ), indent=2))


if __name__ == "__main__":
    main()
