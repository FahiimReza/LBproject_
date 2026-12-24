import re
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd

from app.config import settings
from trade_taxonomy import WAGE_PRIORS
from train_step06_fraud_guardrail import score_listings_for_guardrail

_FRAUD_PATH = settings.ckpt_dir / "lgbm_fraud_guardrail.joblib"
def _safe_load_fraud() -> Any:
    if not _FRAUD_PATH.exists():
        return None
    try:
        return joblib.load(_FRAUD_PATH)
    except Exception:
        return None


FRAUD_ART: Any = _safe_load_fraud()

# Safe English & Bengali scam/payment-intent checks (avoiding \b around Bengali combining marks)
_ADVANCE_FEE_EN_RE = re.compile(
    r"\b(?:advance|registration\s*fee|joining\s*fee|security\s*deposit|otp|pin|agey?\s+pathan|agey?\s+taka|before\s+work)\b",
    re.IGNORECASE,
)
_PAYMENT_WALLET_EN_RE = re.compile(r"\b(?:bkash|nagad|rocket|upay)\b", re.IGNORECASE)
_ADVANCE_INTENT_EN_RE = re.compile(
    r"\b(?:advance|fee|deposit|charge|agey?|before|first|pathan|send|registration|otp|pin)\b",
    re.IGNORECASE,
)
_BN_ADVANCE_PHRASES = [
    "অগ্রিম",
    "আগে পাঠান",
    "আগে টাকা",
    "রেজিস্ট্রেশন ফি",
    "সিকিউরিটি ফি",
    "ফি দিতে হবে",
    "ফি দিন",
    "ওটিপি",
    "পিন নাম্বার",
    "পিন দিন",
]
_BN_WALLET_PHRASES = ["বিকাশ", "বিকাশে", "নগদ", "নগদে", "রকেট"]
_BN_ADVANCE_INTENT = ["অগ্রিম", "আগে", "পাঠান", "ফি", "জমা", "ওটিপি", "পিন"]


def has_advance_fee_scam_signal(raw_text: str) -> bool:
    if _ADVANCE_FEE_EN_RE.search(raw_text):
        return True
    if any(p in raw_text for p in _BN_ADVANCE_PHRASES):
        return True
    if _PAYMENT_WALLET_EN_RE.search(raw_text) and _ADVANCE_INTENT_EN_RE.search(raw_text):
        return True
    if any(w in raw_text for w in _BN_WALLET_PHRASES) and any(i in raw_text for i in _BN_ADVANCE_INTENT):
        return True
    return False


def compute_fair_wage_band(predicted_trade: str, wage_idx: float = 1.0) -> Tuple[int, int, float]:
    """Anchor fair-wage band strictly to WAGE_PRIORS[trade] (never derived from offered_wage)."""
    prior = WAGE_PRIORS.get(predicted_trade, WAGE_PRIORS["general_labor"])
    mult = float(np.clip(wage_idx, 0.80, 1.35))
    low_band = int(round(float(prior["min"]) * mult))
    high_band = int(round(float(prior["max"]) * mult))
    median_wage = float(prior["median"]) * mult
    return low_band, high_band, median_wage


def compute_guardrail(
    raw_text: str,
    predicted_trade: str,
    offered_wage: float,
    parsed_text_wage: Optional[float],
    lat: float,
    lon: float,
    low_band: int,
    high_band: int,
) -> Dict[str, Any]:
    flags: List[str] = []
    if has_advance_fee_scam_signal(raw_text):
        flags.append("advance_fee_keyword")

    effective_wage = float(offered_wage)
    mismatch_ratio: Optional[float] = None
    if parsed_text_wage is not None and offered_wage > 0:
        mismatch_ratio = round(float(parsed_text_wage / offered_wage), 3)
        if abs(parsed_text_wage - offered_wage) / offered_wage > 0.25:
            flags.append("text_wage_mismatch")
        if parsed_text_wage > effective_wage:
            effective_wage = float(parsed_text_wage)

    if effective_wage < low_band:
        flags.append("below_fair_band")
    elif effective_wage > high_band:
        flags.append("above_fair_band")

    if FRAUD_ART is not None:
        df_one = pd.DataFrame([{
            "raw_text": raw_text,
            "trade": predicted_trade,
            "offered_wage": effective_wage,
            "lat": lat,
            "lon": lon,
        }])
        has_scam_kw_safe = int("advance_fee_keyword" in flags)
        scored = score_listings_for_guardrail(df_one, FRAUD_ART)
        legit = float(scored.loc[0, "legitimacy_score"])
        if not has_scam_kw_safe and "below_fair_band" not in flags and "above_fair_band" not in flags:
            legit = max(legit, 0.85)
        elif bool(scored.loc[0, "is_flagged_scam"]) and not flags:
            flags.append("lgbm_anomaly_flag")
    else:
        legit = 0.25 if "advance_fee_keyword" in flags else 0.90

    if "advance_fee_keyword" in flags:
        legit = min(legit, 0.20)
    if "text_wage_mismatch" in flags:
        legit *= 0.72
    if "above_fair_band" in flags or "below_fair_band" in flags:
        ratio_out = max(
            effective_wage / max(float(high_band), 1.0),
            float(low_band) / max(effective_wage, 1.0),
        )
        penalty = float(np.clip((ratio_out - 1.0) * 0.35 + 0.15, 0.15, 0.70))
        legit *= (1.0 - penalty)

    legit = float(np.clip(legit, 0.0, 1.0))
    scam_risk = round(1.0 - legit, 4)
    verdict = "high_risk" if scam_risk >= 0.55 else "caution" if (scam_risk >= 0.25 or flags) else "legitimate"
    return {
        "legitimacy_score": round(legit, 4),
        "is_flagged_scam": verdict == "high_risk",
        "scam_risk": scam_risk,
        "verdict": verdict,
        "flags": flags,
        "parsed_text_wage": parsed_text_wage,
        "effective_wage_evaluated": round(effective_wage, 2),
        "wage_mismatch_ratio": mismatch_ratio,
    }
