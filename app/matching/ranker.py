from typing import Any, Tuple

import joblib
import numpy as np
import pandas as pd

from app.config import settings

_RANK_PATH = settings.ckpt_dir / "gbdt_dual_objective_ranker.joblib"
def _safe_load_ranker() -> Any:
    if not _RANK_PATH.exists():
        return None
    try:
        return joblib.load(_RANK_PATH)
    except Exception:
        return None


RANK_ART: Any = _safe_load_ranker()


def bayesian_beta_reliability(completion_rate: float, completed_jobs: int) -> Tuple[float, str]:
    """
    Smoothed Beta posterior reliability score (replaces missing HMM checkpoint).
    Prior: Beta(alpha=4, beta=1) -> mean 0.80 with moderate weight of 5 pseudo-jobs.
    """
    alpha_prior, beta_prior = 4.0, 1.0
    n = max(int(completed_jobs), 0)
    successes = float(np.clip(completion_rate, 0.0, 1.0)) * n
    failures = max(0.0, n - successes)
    post_mean = (alpha_prior + successes) / (alpha_prior + beta_prior + n)
    var = (alpha_prior + successes) * (beta_prior + failures) / (
        ((alpha_prior + beta_prior + n) ** 2) * (alpha_prior + beta_prior + n + 1.0)
    )
    score = float(np.clip(post_mean - 0.5 * np.sqrt(var), 0.05, 0.99))
    state = (
        "high_reliability" if score >= 0.78
        else "moderate_reliability" if score >= 0.58
        else "at_risk"
    )
    return round(score, 4), state


def score_candidate(
    *,
    offered_wage: float,
    expected_daily_wage: float,
    distance_km: float,
    commute_min: float,
    wage_per_km: float,
    confidence: float,
    trade_prob: float,
    trade_match: bool,
    legitimacy_score: float,
    is_flagged_scam: bool,
    rel_score: float,
) -> Tuple[float, float, float]:
    w_ratio = float(np.clip(offered_wage / max(expected_daily_wage, 100.0), 0.2, 3.0))
    if RANK_ART is not None:
        feat_row = {
            "offered_wage": float(offered_wage),
            "wage_ratio_to_worker": w_ratio,
            "distance_km": distance_km,
            "est_commute_min": commute_min,
            "wage_per_km": wage_per_km,
            "nlp_max_conf": float(confidence),
            "nlp_worker_trade_prob": trade_prob,
            "nlp_trade_match": 1.0 if trade_match else 0.0,
            "legitimacy_score": float(legitimacy_score),
            "is_flagged_scam": 1.0 if is_flagged_scam else 0.0,
            "skill_overlap_ratio": 0.6 if trade_match else 0.2,
            "skill_wage_lift_norm": 0.2,
            "worker_reliability_score": rel_score,
        }
        X_one = pd.DataFrame([feat_row])[RANK_ART["feature_cols"]]
        f_score = float(np.clip(RANK_ART["fit_model"].predict(X_one)[0], 0.0, 1.0))
        a_prob = float(np.clip(RANK_ART["accept_model"].predict_proba(X_one)[0, 1], 0.0, 1.0))
    else:
        f_score = float(
            np.clip(
                0.45 * trade_prob + 0.30 * min(w_ratio, 1.2) / 1.2 + 0.25 * (1.0 - min(distance_km, 15.0) / 15.0),
                0.0,
                1.0,
            )
        )
        a_prob = float(
            np.clip(
                0.50 * rel_score + 0.30 * min(w_ratio, 1.2) / 1.2 + 0.20 * (1.0 - min(distance_km, 15.0) / 15.0),
                0.0,
                1.0,
            )
        )
    c_score = round(0.55 * f_score + 0.45 * a_prob, 4)
    return round(f_score, 4), round(a_prob, 4), c_score
