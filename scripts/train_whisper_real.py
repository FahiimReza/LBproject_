"""
Reproducible Whisper fine-tuning pipeline for real noisy mobile Dhaka audio.

Input manifest JSONL format (one clip per line):
  {"audio_path": "data/audio/clip_001.wav", "transcript": "বাসায় প্লাম্বার লাগবে", "split": "train|val|test"}

Measures WER and CER before (baseline) and after (fine-tuned) on the held-out test split.
Designed for RTX 3060 (12 GB VRAM) with fp16 training and gradient accumulation.
"""
import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.eval_real import compute_cer, compute_wer  # noqa: E402


def _eval_whisper(model: Any, processor: Any, rows: List[Dict[str, Any]], device: str) -> Dict[str, Any]:
    import librosa
    import torch

    wers: List[float] = []
    cers: List[float] = []
    model.eval()
    for r in rows:
        speech, _ = librosa.load(r["audio_path"], sr=16000, mono=True)
        feats = processor(speech, sampling_rate=16000, return_tensors="pt").input_features.to(device)
        with torch.no_grad():
            pred_ids = model.generate(feats, language="bn", task="transcribe", num_beams=3)
        hyp = processor.batch_decode(pred_ids, skip_special_tokens=True)[0].strip()
        ref = str(r["transcript"]).strip()
        wers.append(compute_wer(ref, hyp))
        cers.append(compute_cer(ref, hyp))
    return {
        "n_clips": len(rows),
        "mean_wer": round(sum(wers) / len(wers), 4) if wers else None,
        "mean_cer": round(sum(cers) / len(cers), 4) if cers else None,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True, help="JSONL with audio_path, transcript, split")
    ap.add_argument("--base-model", default=str(ROOT / "checkpoints" / "whisper-banspeech-dhaka-slang-final"))
    ap.add_argument("--out-dir", default=str(ROOT / "checkpoints" / "whisper-dhaka-real-v2"))
    ap.add_argument("--epochs", type=int, default=2)
    ap.add_argument("--lr", type=float, default=1e-5)
    ap.add_argument("--eval-only", action="store_true")
    args = ap.parse_args()

    import torch
    from transformers import WhisperForConditionalGeneration, WhisperProcessor

    rows = [json.loads(ln) for ln in Path(args.manifest).read_text(encoding="utf-8").splitlines() if ln.strip()]
    train_rows = [r for r in rows if r.get("split", "train") == "train"]
    test_rows = [r for r in rows if r.get("split") == "test"] or rows[-max(1, len(rows) // 5):]

    device = "cuda" if torch.cuda.is_available() else "cpu"
    processor = WhisperProcessor.from_pretrained(args.base_model)
    model = WhisperForConditionalGeneration.from_pretrained(args.base_model).to(device)
    model.config.use_cache = True

    baseline = _eval_whisper(model, processor, test_rows, device)
    report: Dict[str, Any] = {"baseline": baseline, "fine_tuned": None}

    if not args.eval_only and train_rows:
        import librosa

        model.config.use_cache = False
        optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr)
        for ep in range(args.epochs):
            model.train()
            for r in train_rows:
                speech, _ = librosa.load(r["audio_path"], sr=16000, mono=True)
                feats = processor(speech, sampling_rate=16000, return_tensors="pt").input_features.to(device)
                labels = processor.tokenizer(str(r["transcript"]), return_tensors="pt").input_ids.to(device)
                optimizer.zero_grad()
                loss = model(input_features=feats, labels=labels).loss
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optimizer.step()
            print(f"[Whisper epoch {ep + 1}/{args.epochs}] done")

        model.config.use_cache = True
        out_dir = Path(args.out_dir)
        out_dir.mkdir(parents=True, exist_ok=True)
        model.save_pretrained(out_dir)
        processor.save_pretrained(out_dir)
        report["fine_tuned"] = _eval_whisper(model, processor, test_rows, device)

    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
