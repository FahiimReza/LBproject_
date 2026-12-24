import json
import math
import threading
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np

from app.config import settings
from app.nlp.calibration import apply_temperature_scaling
from app.nlp.cues import (
    CUE_GROUPS,
    FALLBACK_KEYWORDS,
    detect_matched_trades,
    find_matching_rule,
    has_meaningful_text,
    match_any_cue,
    strip_negated_clauses,
)
from app.nlp.normalize import normalize_banglish
from trade_taxonomy import TRADES, canonical_trade

_EDGE_LOG_LOCK = threading.Lock()
_TRACE = threading.local()
_BANGLISHBERT_CACHE: Dict[str, Any] = {}

ALL_LABELS: List[str] = list(TRADES) + ["unclear"]


def _load_nlp_bundle() -> Tuple[Any, Any, Dict[str, str], float]:
    nb_dir = settings.ckpt_dir / "tfidf_nb_trade"
    vec_p = nb_dir / "tfidf_vectorizer.joblib"
    clf_p = nb_dir / "multinomial_nb.joblib"
    labels_p = nb_dir / "labels.json"

    label_map: Dict[str, str] = {}
    temperature = 1.0
    if labels_p.exists():
        try:
            raw_labels = json.loads(labels_p.read_text(encoding="utf-8"))
            if isinstance(raw_labels, dict):
                temperature = float(raw_labels.get("calibration_temperature", 1.0) or 1.0)
                if "id2label" in raw_labels and isinstance(raw_labels["id2label"], dict):
                    label_map = {str(k): str(v) for k, v in raw_labels["id2label"].items()}
                else:
                    vals = list(raw_labels.values())
                    if vals and all(isinstance(v, str) for v in vals):
                        label_map = {str(k): str(v) for k, v in raw_labels.items()}
                    elif vals and all(isinstance(v, int) for v in vals):
                        label_map = {str(v): str(k) for k, v in raw_labels.items()}
            elif isinstance(raw_labels, list):
                label_map = {str(i): str(v) for i, v in enumerate(raw_labels)}
        except Exception:
            label_map = {}
            temperature = 1.0

    if vec_p.exists() and clf_p.exists():
        return joblib.load(vec_p), joblib.load(clf_p), label_map, max(temperature, 1e-6)
    return None, None, label_map, 1.0


TFIDF_VEC, MNB_CLF, NB_LABEL_MAP, NB_TEMPERATURE = _load_nlp_bundle()


def _canonical_or_unclear(raw_label: Any, label_map: Optional[Dict[str, str]] = None) -> str:
    key = str(raw_label).strip()
    if label_map and key in label_map:
        key = str(label_map[key]).strip()
    if key.lower() in {"unclear", "non_job", "ood", "unknown"}:
        return "unclear"
    return canonical_trade(key)


def get_last_trace() -> Dict[str, Any]:
    return dict(getattr(_TRACE, "last", None) or {})


def reset_trace() -> None:
    _TRACE.last = {}


def is_banglishbert_loaded() -> bool:
    return "model" in _BANGLISHBERT_CACHE


def _get_banglishbert() -> Tuple[Any, Any]:
    if "unavailable" in _BANGLISHBERT_CACHE:
        return None, None
    if "model" in _BANGLISHBERT_CACHE and "tokenizer" in _BANGLISHBERT_CACHE:
        return _BANGLISHBERT_CACHE["tokenizer"], _BANGLISHBERT_CACHE["model"]

    bert_dir = settings.ckpt_dir / "banglishbert_trade"
    if not bert_dir.exists() or not (bert_dir / "config.json").exists():
        _BANGLISHBERT_CACHE["unavailable"] = True
        return None, None

    try:
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        device = "cuda" if torch.cuda.is_available() else "cpu"
        tokenizer = AutoTokenizer.from_pretrained(bert_dir)
        model = AutoModelForSequenceClassification.from_pretrained(bert_dir).to(device)
        model.eval()
        _BANGLISHBERT_CACHE["tokenizer"] = tokenizer
        _BANGLISHBERT_CACHE["model"] = model
        _BANGLISHBERT_CACHE["device"] = device
        return tokenizer, model
    except Exception:
        _BANGLISHBERT_CACHE["unavailable"] = True
        return None, None


def _predict_banglishbert(raw_text: str) -> Optional[Tuple[str, float, Dict[str, float]]]:
    tokenizer, model = _get_banglishbert()
    if tokenizer is None or model is None:
        return None

    try:
        import torch

        device = _BANGLISHBERT_CACHE.get("device", "cpu")
        enc = tokenizer(
            [raw_text],
            padding=True,
            truncation=True,
            max_length=128,
            return_tensors="pt",
        ).to(device)
        with torch.no_grad():
            probs = torch.softmax(model(**enc).logits, dim=-1)[0].detach().cpu().numpy()

        id2label = getattr(model.config, "id2label", {}) or {}
        prob_map: Dict[str, float] = {t: 0.0 for t in TRADES}
        for idx, p in enumerate(probs):
            raw_lbl = id2label.get(idx, id2label.get(str(idx), idx))
            t_name = _canonical_or_unclear(raw_lbl)
            prob_map[t_name] = float(prob_map.get(t_name, 0.0) + float(p))

        total = sum(prob_map.values())
        prob_map = {k: float(v / total) for k, v in prob_map.items()} if total > 0 else {t: 1.0 / len(TRADES) for t in TRADES}
        best_t = max(prob_map, key=lambda k: prob_map[k])
        return best_t, float(prob_map[best_t]), prob_map
    except Exception:
        return None


def _route_trade_probs(
    target_trade: str,
    base_probs: Optional[Dict[str, float]] = None,
    min_mass: float = 0.85,
) -> Tuple[str, float, Dict[str, float]]:
    keys = list(TRADES) + (["unclear"] if base_probs and "unclear" in base_probs else [])
    if base_probs:
        mass = max(min_mass, float(base_probs.get(target_trade, 0.0)))
        remaining = max(0.0, 1.0 - mass)
        others = [t for t in keys if t != target_trade]
        other_sum = sum(max(0.0, float(base_probs.get(t, 0.0))) for t in others)
        prob_map = {target_trade: mass}
        if other_sum > 0:
            for t in others:
                prob_map[t] = remaining * (max(0.0, float(base_probs.get(t, 0.0))) / other_sum)
        else:
            share = remaining / max(len(others), 1)
            for t in others:
                prob_map[t] = share
    else:
        share = (1.0 - min_mass) / max(len(keys) - 1, 1)
        prob_map = {t: share for t in keys if t != target_trade}
        prob_map[target_trade] = min_mass

    total = sum(prob_map.values())
    prob_map = {k: float(v / total) for k, v in prob_map.items()}
    return target_trade, float(prob_map[target_trade]), prob_map


def _blend_trade_probs(
    nb_probs: Dict[str, float],
    bert_probs: Dict[str, float],
    nb_weight: Optional[float] = None,
) -> Tuple[str, float, Dict[str, float]]:
    w_nb = float(np.clip(settings.nb_blend_weight if nb_weight is None else nb_weight, 0.0, 1.0))
    w_bert = 1.0 - w_nb
    keys = sorted(set(nb_probs.keys()) | set(bert_probs.keys()))
    blended = {t: float(w_nb * nb_probs.get(t, 0.0) + w_bert * bert_probs.get(t, 0.0)) for t in keys}
    total = sum(blended.values())
    blended = {k: float(v / total) for k, v in blended.items()} if total > 0 else {t: 1.0 / len(TRADES) for t in TRADES}
    best_t = max(blended, key=lambda k: blended[k])
    return best_t, float(blended[best_t]), blended


def _top2_stats(prob_map: Dict[str, float]) -> Tuple[float, float, float, float]:
    """Return (top1_prob, top2_prob, margin, normalized_shannon_entropy)."""
    vals = sorted(prob_map.values(), reverse=True)
    top1 = float(vals[0]) if vals else 0.0
    top2 = float(vals[1]) if len(vals) >= 2 else 0.0
    margin = top1 - top2
    k = max(len(vals), 2)
    ent = -sum(p * math.log(max(p, 1e-12)) for p in vals if p > 0)
    norm_ent = float(np.clip(ent / math.log(k), 0.0, 1.0))
    return top1, top2, margin, norm_ent


def _top2_margin(prob_map: Dict[str, float]) -> float:
    return _top2_stats(prob_map)[2]


def _set_trace(
    raw_text: str,
    normalized_text: str,
    nb_trade: Optional[str],
    nb_confidence: Optional[float],
    final_trade: str,
    final_confidence: float,
    source: str,
    low_confidence: bool,
    overridden: bool,
    prob_map: Dict[str, float],
    matched_trades: Dict[str, List[str]],
    needs_clarification: bool,
    multi_trade: bool,
) -> None:
    top1, top2, margin, norm_ent = _top2_stats(prob_map)
    top_candidates = [
        {"trade": k, "prob": round(float(v), 4)}
        for k, v in sorted(prob_map.items(), key=lambda kv: kv[1], reverse=True)[:3]
    ]
    _TRACE.last = {
        "source": source,
        "normalized_text": normalized_text,
        "nb_trade": nb_trade,
        "nb_confidence": round(float(nb_confidence), 4) if nb_confidence is not None else None,
        "final_trade": final_trade,
        "overridden": bool(overridden),
        "margin": round(margin, 4),
        "normalized_entropy": round(norm_ent, 4),
        "needs_clarification": bool(needs_clarification),
        "multi_trade": bool(multi_trade),
        "matched_trades": sorted(matched_trades.keys()),
        "top_candidates": top_candidates,
    }
    if not settings.log_trade_edge_cases or not (low_confidence or overridden or needs_clarification):
        return

    record = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "raw_text": raw_text,
        "normalized_text": normalized_text,
        "nb_trade": nb_trade,
        "nb_confidence": round(float(nb_confidence), 4) if nb_confidence is not None else None,
        "final_trade": final_trade,
        "final_confidence": round(float(final_confidence), 4),
        "source": source,
        "low_confidence": bool(low_confidence),
        "overridden": bool(overridden),
        "needs_clarification": bool(needs_clarification),
        "multi_trade": bool(multi_trade),
    }
    try:
        with _EDGE_LOG_LOCK:
            settings.trade_edge_log_path.parent.mkdir(parents=True, exist_ok=True)
            with settings.trade_edge_log_path.open("a", encoding="utf-8") as f:
                f.write(json.dumps(record, ensure_ascii=False) + "\n")
    except Exception:
        pass


def nb_predict_calibrated(norm_text: str) -> Tuple[str, float, Dict[str, float]]:
    X = TFIDF_VEC.transform([norm_text])
    log_probs = MNB_CLF.predict_log_proba(X)[0]
    probs = apply_temperature_scaling(log_probs, NB_TEMPERATURE)

    prob_map: Dict[str, float] = {t: 0.0 for t in TRADES}
    for c, p in zip(MNB_CLF.classes_, probs):
        t_name = _canonical_or_unclear(c, NB_LABEL_MAP)
        prob_map[t_name] = float(prob_map.get(t_name, 0.0) + float(p))

    total = sum(prob_map.values())
    prob_map = {k: float(v / total) for k, v in prob_map.items()} if total > 0 else {t: 1.0 / len(TRADES) for t in TRADES}
    best_t = max(prob_map, key=lambda k: prob_map[k])
    return best_t, float(prob_map[best_t]), prob_map


def classify_trade(raw_text: str) -> Tuple[str, float, Dict[str, float]]:
    norm_text = normalize_banglish(raw_text)
    if not has_meaningful_text(raw_text):
        uniform = {t: 1.0 / (len(TRADES) + 1) for t in ALL_LABELS}
        _set_trace(
            raw_text, norm_text, None, None, "unclear", uniform["unclear"],
            source="empty_or_punctuation", low_confidence=True, overridden=False,
            prob_map=uniform, matched_trades={}, needs_clarification=True, multi_trade=False,
        )
        return "unclear", float(uniform["unclear"]), uniform

    matched_rule = find_matching_rule(raw_text, norm_text)
    model_text = strip_negated_clauses(norm_text)
    matched_trades = detect_matched_trades(raw_text, model_text)
    is_multi = len([t for t in matched_trades.keys() if t in TRADES]) >= 2

    if TFIDF_VEC is not None and MNB_CLF is not None:
        nb_trade, nb_conf, prob_map = nb_predict_calibrated(model_text)
        _t1, t2, nb_margin, nb_ent = _top2_stats(prob_map)
        low_conf = nb_conf < settings.low_conf_threshold

        # Principled OOD / unclear gate:
        # 1) Calibrated model explicitly chooses "unclear" AND there is no strong trade cue
        # 2) Zero lexical trade cues AND high entropy / low confidence
        if (nb_trade == "unclear" and not matched_trades) or (
            not matched_trades and (nb_conf < settings.unclear_threshold or nb_ent > 0.72)
        ):
            final_t = "unclear"
            final_p = float(prob_map.get("unclear", 1.0 - nb_conf))
            _set_trace(
                raw_text, norm_text, nb_trade, nb_conf, final_t, final_p,
                source="ood_entropy_gate", low_confidence=True, overridden=(nb_trade != "unclear"),
                prob_map=prob_map, matched_trades=matched_trades, needs_clarification=True, multi_trade=False,
            )
            return final_t, final_p, prob_map

        nb_has_own_cue = False
        if matched_rule is not None and matched_rule["trade"] != nb_trade:
            nb_cues = CUE_GROUPS.get(nb_trade, [])
            nb_has_own_cue = bool(nb_cues) and match_any_cue(f"{raw_text.lower()} {model_text}", nb_cues, check_negation=True)

        model_uncertain = (nb_conf < settings.rule_override_conf_max) or (nb_margin < settings.rule_override_margin_max)
        unsupported_conflict = matched_rule is not None and matched_rule["trade"] != nb_trade and not nb_has_own_cue
        if matched_rule is not None and (model_uncertain or unsupported_conflict or matched_rule["trade"] == nb_trade):
            final_t, final_p, final_map = _route_trade_probs(
                str(matched_rule["trade"]), prob_map, min_mass=float(matched_rule["min_mass"])
            )
            _t1_f, t2_f, margin_f, _ent_f = _top2_stats(final_map)
            multi_final = is_multi or (t2_f >= 0.22 and margin_f < 0.25)
            _set_trace(
                raw_text, norm_text, nb_trade, nb_conf, final_t, final_p,
                source=str(matched_rule["source"]), low_confidence=low_conf, overridden=(final_t != nb_trade),
                prob_map=final_map, matched_trades=matched_trades, needs_clarification=False, multi_trade=multi_final,
            )
            return final_t, final_p, final_map

        if nb_conf < settings.bert_blend_threshold:
            bert_out = _predict_banglishbert(model_text)
            if bert_out is not None:
                _, _, bert_map = bert_out
                final_t, final_p, final_map = _blend_trade_probs(prob_map, bert_map)
                _t1_b, t2_b, final_margin, final_ent = _top2_stats(final_map)
                if not matched_trades and (final_t == "unclear" or final_p < settings.unclear_threshold or final_ent > 0.72):
                    _set_trace(
                        raw_text, norm_text, nb_trade, nb_conf, "unclear", final_p,
                        source="ood_entropy_gate", low_confidence=True, overridden=True,
                        prob_map=final_map, matched_trades=matched_trades, needs_clarification=True, multi_trade=False,
                    )
                    return "unclear", final_p, final_map
                if matched_rule is not None and (
                    final_p < settings.rule_override_conf_max or final_margin < settings.rule_override_margin_max
                ):
                    final_t, final_p, final_map = _route_trade_probs(
                        str(matched_rule["trade"]), final_map, min_mass=float(matched_rule["min_mass"])
                    )
                    _set_trace(
                        raw_text, norm_text, nb_trade, nb_conf, final_t, final_p,
                        source=str(matched_rule["source"]), low_confidence=low_conf, overridden=(final_t != nb_trade),
                        prob_map=final_map, matched_trades=matched_trades,
                        needs_clarification=False, multi_trade=is_multi,
                    )
                    return final_t, final_p, final_map
                multi_final = is_multi or (t2_b >= 0.22 and final_margin < 0.25)
                _set_trace(
                    raw_text, norm_text, nb_trade, nb_conf, final_t, final_p,
                    source="banglishbert_blend", low_confidence=low_conf, overridden=(final_t != nb_trade),
                    prob_map=final_map, matched_trades=matched_trades,
                    needs_clarification=(final_t == "unclear"), multi_trade=multi_final,
                )
                return final_t, final_p, final_map

        # If model still outputs unclear without any trade signal, ask for clarification
        needs_clar = (nb_trade == "unclear") or (not matched_trades and nb_conf < settings.low_conf_threshold)
        multi_final = is_multi or (t2 >= 0.22 and nb_margin < 0.25)
        final_t = "unclear" if needs_clar else nb_trade
        _set_trace(
            raw_text, norm_text, nb_trade, nb_conf, final_t, nb_conf,
            source="tfidf_nb_calibrated", low_confidence=low_conf, overridden=False,
            prob_map=prob_map, matched_trades=matched_trades,
            needs_clarification=needs_clar, multi_trade=multi_final,
        )
        return final_t, nb_conf, prob_map

    # Fallback when NB bundle is missing
    if matched_rule is not None:
        final_t, final_p, final_map = _route_trade_probs(
            str(matched_rule["trade"]), None, min_mass=float(matched_rule["min_mass"])
        )
        _set_trace(
            raw_text, norm_text, None, None, final_t, final_p,
            source=str(matched_rule["source"]), low_confidence=False, overridden=False,
            prob_map=final_map, matched_trades=matched_trades, needs_clarification=False, multi_trade=is_multi,
        )
        return final_t, final_p, final_map

    scores: Dict[str, float] = {t: 0.05 for t in TRADES}
    for t, kws in FALLBACK_KEYWORDS.items():
        if match_any_cue(model_text, kws, check_negation=True):
            scores[t] += 0.75
    total = sum(scores.values())
    norm = {k: v / total for k, v in scores.items()}
    best_t = max(norm, key=lambda k: norm[k])
    best_p = float(norm[best_t])
    needs_clar = not matched_trades
    if needs_clar:
        best_t = "unclear"
    _set_trace(
        raw_text, norm_text, None, None, best_t, best_p,
        source="keyword_fallback", low_confidence=needs_clar, overridden=False,
        prob_map=norm, matched_trades=matched_trades, needs_clarification=needs_clar, multi_trade=is_multi,
    )
    return best_t, best_p, norm
