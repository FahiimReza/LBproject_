"""
Model promotion gate: a new checkpoint is promoted ONLY if it beats the baseline
on the held-out real evaluation set by at least `min_delta`.
"""
from typing import Any, Dict


def check_promotion_gate(
    *,
    metric_name: str,
    candidate_score: float,
    baseline_score: float,
    higher_is_better: bool = True,
    min_delta: float = 0.0,
) -> Dict[str, Any]:
    diff = (candidate_score - baseline_score) if higher_is_better else (baseline_score - candidate_score)
    promoted = diff >= min_delta and diff > 0.0
    return {
        "metric": metric_name,
        "candidate_score": round(float(candidate_score), 4),
        "baseline_score": round(float(baseline_score), 4),
        "delta": round(float(candidate_score - baseline_score), 4),
        "higher_is_better": higher_is_better,
        "min_delta": min_delta,
        "promoted": promoted,
        "reason": "beat_baseline" if promoted else "failed_to_beat_baseline",
    }
