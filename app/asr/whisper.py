import io
from pathlib import Path
from typing import Any, Dict, Tuple

from app.config import settings

WHISPER_CKPT_DIR = settings.ckpt_dir / "whisper-banspeech-dhaka-slang-final"
_WHISPER_CACHE: Dict[str, Any] = {}


def is_whisper_loaded() -> bool:
    return bool(_WHISPER_CACHE)


def whisper_model_name() -> str:
    src = _WHISPER_CACHE.get("model_source")
    if src is None and WHISPER_CKPT_DIR.exists() and (WHISPER_CKPT_DIR / "config.json").exists():
        src = str(WHISPER_CKPT_DIR)
    return Path(src).name if src else settings.whisper_fallback_model


def _get_whisper_asr() -> Tuple[Any, Any, str, str]:
    if "model" in _WHISPER_CACHE and "processor" in _WHISPER_CACHE:
        return (
            _WHISPER_CACHE["processor"],
            _WHISPER_CACHE["model"],
            str(_WHISPER_CACHE["device"]),
            str(_WHISPER_CACHE["model_source"]),
        )

    import torch
    from transformers import WhisperForConditionalGeneration, WhisperProcessor

    device = "cuda" if torch.cuda.is_available() else "cpu"
    if WHISPER_CKPT_DIR.exists() and (WHISPER_CKPT_DIR / "config.json").exists():
        model_source = str(WHISPER_CKPT_DIR)
    else:
        model_source = settings.whisper_fallback_model

    processor = WhisperProcessor.from_pretrained(model_source)
    model = WhisperForConditionalGeneration.from_pretrained(model_source).to(device)
    model.eval()

    _WHISPER_CACHE["processor"] = processor
    _WHISPER_CACHE["model"] = model
    _WHISPER_CACHE["device"] = device
    _WHISPER_CACHE["model_source"] = model_source
    return processor, model, device, model_source


def transcribe_audio_sync(raw_bytes: bytes, filename: str) -> Dict[str, Any]:
    """Blocking librosa + Whisper inference intended to run inside a FastAPI threadpool."""
    import librosa
    import torch

    processor, model, device, model_source = _get_whisper_asr()
    speech, _ = librosa.load(io.BytesIO(raw_bytes), sr=16000, mono=True)
    input_features = processor(speech, sampling_rate=16000, return_tensors="pt").input_features.to(device)

    gen_kwargs: Dict[str, Any] = {"num_beams": 3}
    if settings.whisper_force_language:
        gen_kwargs["language"] = settings.whisper_force_language
        gen_kwargs["task"] = "transcribe"

    with torch.no_grad():
        try:
            pred_ids = model.generate(input_features, **gen_kwargs)
        except TypeError:
            gen_kwargs.pop("language", None)
            gen_kwargs.pop("task", None)
            if settings.whisper_force_language and hasattr(processor, "get_decoder_prompt_ids"):
                gen_kwargs["forced_decoder_ids"] = processor.get_decoder_prompt_ids(
                    language=settings.whisper_force_language,
                    task="transcribe",
                )
            pred_ids = model.generate(input_features, **gen_kwargs)

    transcript = processor.batch_decode(pred_ids, skip_special_tokens=True)[0].strip()
    return {
        "status": "success",
        "filename": filename,
        "transcript": transcript,
        "asr_model": Path(model_source).name,
        "forced_language": settings.whisper_force_language or None,
    }
