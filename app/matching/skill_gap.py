from typing import Any, List, Tuple

import joblib

from app.config import settings
from step08_skill_gap_recommender import extract_subskills, recommend_skill_gaps

_SKILL_PATH = settings.ckpt_dir / "skill_gap_recommender.joblib"
def _safe_load_skill() -> Any:
    if not _SKILL_PATH.exists():
        return None
    try:
        return joblib.load(_SKILL_PATH)
    except Exception:
        return None


SKILL_ART: Any = _safe_load_skill()


def get_missing_skills(
    raw_text: str,
    worker_trade: str,
    predicted_trade: str,
    expected_daily_wage: float,
    confidence: float,
) -> Tuple[List[str], float, str]:
    missing_skills = [f"{predicted_trade}_basics"]
    boost = round(min(0.25, 0.08 + 0.15 * confidence), 3)
    if SKILL_ART is not None:
        sg = recommend_skill_gaps(
            SKILL_ART,
            trade=worker_trade,
            current_skills=extract_subskills(raw_text, worker_trade),
            current_avg_wage=expected_daily_wage,
            profile_text=raw_text,
            target_trade=predicted_trade,
        )
        top_sk = sg.get("recommended_skills") or []
        if top_sk:
            missing_skills = [str(x["skill"]) for x in top_sk[:2]]
    rec_text = f"Add {', '.join(missing_skills)} to qualify for {predicted_trade} shifts."
    return missing_skills, boost, rec_text
