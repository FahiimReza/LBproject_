import hmac
import json
import secrets
import time
import uuid
from typing import Any, Dict, List, Optional

import numpy as np
from fastapi import APIRouter, Depends, File, Header, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, PlainTextResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import (
    DisputeCreate,
    DisputeResolve,
    JobAcceptance,
    JobRating,
    JobRequest,
    OTPRequest,
    OTPVerify,
    PaymentWebhookPayload,
    SMSWebhookPayload,
    WorkerCreate,
    WorkerVerificationUpdate,
)
from app.asr.whisper import is_whisper_loaded, transcribe_audio_sync, whisper_model_name
from app.auth.otp import issue_otp, verify_otp, verify_token
from app.cache.redis_store import state_store
from app.config import settings
from app.db.models import Dispute, EdgeCaseLog, Job, Offer, PaymentTransaction, Worker
from app.db.repository import (
    accept_job_atomic,
    create_job_with_offers,
    find_nearby_workers,
    hash_token,
    record_event,
)
from app.db.session import get_db
from app.guardrail.rules import FRAUD_ART, compute_fair_wage_band, compute_guardrail
from app.matching.ranker import RANK_ART, bayesian_beta_reliability, score_candidate
from app.matching.skill_gap import get_missing_skills
from app.matching.spatial import compute_candidate_geo
from app.nlp.classifier import (
    MNB_CLF,
    NB_TEMPERATURE,
    classify_trade,
    get_last_trace,
    is_banglishbert_loaded,
    reset_trace,
)
from app.nlp.cues import FALLBACK_KEYWORDS, find_cues
from app.nlp.normalize import extract_text_wage
from trade_taxonomy import WAGE_PRIORS, canonical_trade

router = APIRouter()


def _estimate_market_regime(job: JobRequest) -> Dict[str, Any]:
    hist_days = len(job.history) if job.history else 0
    jobs_norm = float(np.clip(job.recent_daily_jobs / 150.0, 0.0, 1.0))
    wage_norm = float(np.clip((job.recent_wage_index - 0.8) / 0.6, 0.0, 1.0))
    surge_prob = float(np.clip(0.55 * jobs_norm + 0.45 * wage_norm, 0.05, 0.95))

    if surge_prob >= 0.65:
        regime = "peak_surge"
        probs = {"low_demand": 0.10, "normal": 0.25, "peak_surge": 0.65}
    elif surge_prob <= 0.35:
        regime = "low_demand"
        probs = {"low_demand": 0.65, "normal": 0.25, "peak_surge": 0.10}
    else:
        regime = "normal"
        probs = {"low_demand": 0.20, "normal": 0.60, "peak_surge": 0.20}

    return {
        "market_regime": regime,
        "market_regime_method": "demand_index_heuristic",
        "regime_probabilities": probs,
        "market_surge_probability": round(surge_prob, 4),
        "market_wage_index": round(float(job.recent_wage_index), 3),
        "history_days_used": hist_days,
    }


def _extract_bearer(authorization: Optional[str]) -> Optional[str]:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return None


def _require_auth_claims(authorization: Optional[str], allowed_roles: Optional[set[str]] = None) -> Dict[str, Any]:
    tok = _extract_bearer(authorization)
    if not tok:
        raise HTTPException(status_code=401, detail="Authentication token required.")
    claims = verify_token(tok)
    if claims is None:
        raise HTTPException(status_code=401, detail="Invalid or expired token.")
    if allowed_roles and claims.get("role") not in allowed_roles:
        raise HTTPException(status_code=403, detail="Insufficient role permissions.")
    return claims


def run_match(job: JobRequest, db: Optional[Session] = None) -> Dict[str, Any]:
    t0 = time.perf_counter()
    if not job.raw_text.strip():
        raise HTTPException(status_code=400, detail="Job text cannot be empty.")

    reset_trace()
    t_cls0 = time.perf_counter()
    predicted_trade, confidence, trade_probs = classify_trade(job.raw_text)
    trace = get_last_trace()
    t_cls1 = time.perf_counter()

    regime_info = _estimate_market_regime(job)
    wage_idx = float(regime_info["market_wage_index"])
    parsed_text_wage = extract_text_wage(job.raw_text)

    # Fair-wage band anchored strictly to WAGE_PRIORS[predicted_trade]
    low_band, high_band, prior_median = compute_fair_wage_band(predicted_trade, wage_idx)

    # Run guardrail BEFORE ranking so real legitimacy feeds into the ranker
    t_grd0 = time.perf_counter()
    guardrail = compute_guardrail(
        raw_text=job.raw_text,
        predicted_trade=predicted_trade,
        offered_wage=job.offered_wage,
        parsed_text_wage=parsed_text_wage,
        lat=job.lat,
        lon=job.lon,
        low_band=low_band,
        high_band=high_band,
    )
    t_grd1 = time.perf_counter()

    t_geo0 = time.perf_counter()
    candidate_dicts: List[Dict[str, Any]]
    if job.candidates is not None:
        candidate_dicts = [
            {
                "worker_id": w.worker_id,
                "primary_trade": canonical_trade(w.primary_trade),
                "lat": w.lat,
                "lon": w.lon,
                "completion_rate": w.completion_rate,
                "completed_jobs": w.completed_jobs,
                "expected_daily_wage": w.expected_daily_wage,
            }
            for w in job.candidates
        ]
    elif db is not None and predicted_trade != "unclear":
        candidate_dicts = find_nearby_workers(db, lat=job.lat, lon=job.lon, radius_km=job.max_radius_km)
    else:
        candidate_dicts = []

    ranked: List[Dict[str, Any]] = []
    excluded: List[Dict[str, Any]] = []
    skill_gaps: List[Dict[str, Any]] = []

    if candidate_dicts:
        dists, commutes, w_per_km = compute_candidate_geo(candidate_dicts, job.lat, job.lon, job.offered_wage)
        inside_idx = np.where(dists <= job.max_radius_km)[0]
        outside_idx = np.where(dists > job.max_radius_km)[0]

        for i in outside_idx:
            excluded.append({"worker_id": candidate_dicts[i]["worker_id"], "distance_km": round(float(dists[i]), 2)})

        for orig_i in inside_idx:
            w = candidate_dicts[orig_i]
            d_km = float(dists[orig_i])
            w_trade = canonical_trade(w["primary_trade"])
            t_match = w_trade == predicted_trade
            t_prob = float(trade_probs.get(w_trade, 0.1))
            rel_score, rel_state = bayesian_beta_reliability(w["completion_rate"], w["completed_jobs"])

            f_score, a_prob, c_score = score_candidate(
                offered_wage=float(job.offered_wage),
                expected_daily_wage=float(w["expected_daily_wage"]),
                distance_km=d_km,
                commute_min=float(commutes[orig_i]),
                wage_per_km=float(w_per_km[orig_i]),
                confidence=float(confidence),
                trade_prob=t_prob,
                trade_match=t_match,
                legitimacy_score=float(guardrail["legitimacy_score"]),
                is_flagged_scam=bool(guardrail["is_flagged_scam"]),
                rel_score=rel_score,
            )

            missing_skills: List[str] = []
            boost = 0.0
            if not t_match:
                missing_skills, boost, rec_text = get_missing_skills(
                    job.raw_text, w_trade, predicted_trade, float(w["expected_daily_wage"]), float(confidence)
                )
                skill_gaps.append({
                    "worker_id": w["worker_id"],
                    "primary_trade": w_trade,
                    "cosine_similarity": 0.28,
                    "missing_skills": missing_skills,
                    "projected_score_boost": boost,
                    "recommendation": rec_text,
                })

            ranked.append({
                "worker_id": w["worker_id"],
                "primary_trade": w_trade,
                "distance_km": round(d_km, 2),
                "completion_rate": w["completion_rate"],
                "completed_jobs": w["completed_jobs"],
                "reliability_score": rel_score,
                "reliability_state": rel_state,
                "reliability_method": "bayesian_beta_wilson",
                "expected_daily_wage": w["expected_daily_wage"],
                "trade_match": t_match,
                "fit_score": f_score,
                "acceptance_probability": a_prob,
                "compatibility_score": c_score,
                "missing_skills": missing_skills,
                "projected_score_boost": boost,
            })

        ranked.sort(key=lambda r: (-r["compatibility_score"], r["distance_km"]))

    t_geo1 = time.perf_counter()

    for pos, item in enumerate(ranked):
        item["rank"] = pos + 1
        item["notified"] = pos < job.top_k

    top_notified = ranked[: job.top_k]
    compared_wage = float(guardrail["effective_wage_evaluated"])
    wage_verdict = (
        "below market" if compared_wage < low_band
        else "above market" if compared_wage > high_band
        else "fair"
    )

    source = str(trace.get("source", "unknown"))
    explain = {
        "source": source,
        "normalized_text": trace.get("normalized_text", ""),
        "cues": find_cues(
            job.raw_text,
            str(trace.get("normalized_text", "")),
            FALLBACK_KEYWORDS if source == "keyword_fallback" else None,
        ),
        "nb_trade": trace.get("nb_trade"),
        "nb_confidence": trace.get("nb_confidence"),
        "overridden": bool(trace.get("overridden")),
    }
    stage_timings_ms = {
        "classify": round((t_cls1 - t_cls0) * 1000, 2),
        "guardrail": round((t_grd1 - t_grd0) * 1000, 2),
        "geo_rank": round((t_geo1 - t_geo0) * 1000, 2),
    }

    return {
        "predicted_trade": predicted_trade,
        "trade_confidence": round(confidence, 4),
        "low_confidence": confidence < settings.low_conf_threshold,
        "unclear_request": bool(trace.get("needs_clarification", False)) or predicted_trade == "unclear",
        "needs_clarification": bool(trace.get("needs_clarification", False)) or predicted_trade == "unclear",
        "multi_trade": bool(trace.get("multi_trade", False)),
        "margin": trace.get("margin"),
        "normalized_entropy": trace.get("normalized_entropy"),
        "top_candidates": trace.get("top_candidates", []),
        "trade_probabilities": dict(
            sorted(((k, round(v, 4)) for k, v in trade_probs.items()), key=lambda kv: kv[1], reverse=True)
        ),
        "explain": explain,
        "stage_timings_ms": stage_timings_ms,
        **regime_info,
        "guardrail": guardrail,
        "wage_advice": {
            "fair_band": [low_band, high_band],
            "prior_median": round(prior_median, 2),
            "offered": job.offered_wage,
            "parsed_text_wage": parsed_text_wage,
            "wage_mismatch_ratio": guardrail["wage_mismatch_ratio"],
            "verdict": wage_verdict,
            "based_on": f"WAGE_PRIORS[{predicted_trade}]",
        },
        "in_radius_count": len(ranked),
        "excluded_workers": excluded,
        "notified_workers_count": len(top_notified),
        "broadcasted_recipients": top_notified,
        "ranked_workers": ranked,
        "skill_gap_recommendations": skill_gaps[:6],
        "latency_ms": round((time.perf_counter() - t0) * 1000, 2),
    }


@router.get("/", include_in_schema=False)
@router.get("/employer", include_in_schema=False)
def employer_gui() -> FileResponse:
    if not settings.employer_ui_path.exists():
        raise HTTPException(404, "Employer PWA not found")
    return FileResponse(settings.employer_ui_path)


@router.get("/worker", include_in_schema=False)
def worker_gui() -> FileResponse:
    if not settings.worker_ui_path.exists():
        raise HTTPException(404, "Worker PWA not found")
    return FileResponse(settings.worker_ui_path)


@router.get("/admin", include_in_schema=False)
def admin_gui() -> FileResponse:
    if not settings.index_path.exists():
        raise HTTPException(404, "index.html not found")
    return FileResponse(settings.index_path)


@router.get("/manifest.webmanifest", include_in_schema=False)
def web_manifest() -> FileResponse:
    if not settings.manifest_path.exists():
        raise HTTPException(404, "manifest.webmanifest not found")
    return FileResponse(settings.manifest_path, media_type="application/manifest+json")


@router.get("/sw.js", include_in_schema=False)
def service_worker() -> FileResponse:
    if not settings.sw_path.exists():
        raise HTTPException(404, "sw.js not found")
    return FileResponse(settings.sw_path, media_type="application/javascript")


@router.get("/api/v1/health")
def health() -> Dict[str, Any]:
    models_ok = any(x is not None for x in [MNB_CLF, FRAUD_ART, RANK_ART])
    return {
        "status": "ok",
        "models_loaded": models_ok,
        "metrics_available": settings.metrics_path.exists(),
        "state_backend": state_store.backend,
        "whisper_loaded": is_whisper_loaded(),
        "whisper_model": whisper_model_name(),
        "whisper_forced_language": settings.whisper_force_language or None,
        "banglishbert_loaded": is_banglishbert_loaded(),
        "guardrail_loaded": FRAUD_ART is not None,
        "dual_ranker_loaded": RANK_ART is not None,
        "reliability_method": "bayesian_beta_wilson",
        "nb_calibration_temperature": round(NB_TEMPERATURE, 4),
        "edge_logging_enabled": settings.log_trade_edge_cases,
        "version": settings.app_version,
    }


@router.get("/api/v1/metrics")
def metrics() -> Dict[str, Any]:
    if not settings.metrics_path.exists():
        raise HTTPException(
            status_code=503,
            detail="metrics.json not found. Run train_step03_classifiers.py to generate real evaluation metrics.",
        )
    try:
        return dict(json.loads(settings.metrics_path.read_text(encoding="utf-8")))
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Failed to read metrics.json: {exc}")


@router.post("/api/v1/auth/request-otp")
def auth_request_otp(payload: OTPRequest) -> Dict[str, Any]:
    return issue_otp(phone=payload.phone, role=payload.role, user_id=payload.user_id)


@router.post("/api/v1/auth/verify-otp")
def auth_verify_otp(payload: OTPVerify) -> Dict[str, Any]:
    res = verify_otp(phone=payload.phone, otp=payload.otp)
    if res is None:
        raise HTTPException(status_code=401, detail="Invalid or expired OTP.")
    return res


@router.post("/api/v1/workers")
def register_worker(payload: WorkerCreate, db: Session = Depends(get_db)) -> Dict[str, Any]:
    existing = db.get(Worker, payload.worker_id)
    if existing is not None:
        existing.primary_trade = canonical_trade(payload.primary_trade)
        existing.lat = payload.lat
        existing.lon = payload.lon
        existing.completion_rate = payload.completion_rate
        existing.completed_jobs = payload.completed_jobs
        existing.expected_daily_wage = payload.expected_daily_wage
        existing.is_available = payload.is_available
        if payload.name:
            existing.name = payload.name
        if payload.phone:
            existing.phone = payload.phone
        db.commit()
        return {"status": "updated", "worker_id": existing.id}

    worker = Worker(
        id=payload.worker_id,
        phone=payload.phone,
        name=payload.name,
        primary_trade=canonical_trade(payload.primary_trade),
        lat=payload.lat,
        lon=payload.lon,
        completion_rate=payload.completion_rate,
        completed_jobs=payload.completed_jobs,
        expected_daily_wage=payload.expected_daily_wage,
        is_available=payload.is_available,
    )
    db.add(worker)
    db.commit()
    return {"status": "created", "worker_id": worker.id}


@router.get("/api/v1/workers")
def list_workers(db: Session = Depends(get_db)) -> Dict[str, Any]:
    workers = db.scalars(select(Worker)).all()
    return {
        "count": len(workers),
        "workers": [
            {
                "worker_id": w.id,
                "name": w.name,
                "primary_trade": w.primary_trade,
                "lat": w.lat,
                "lon": w.lon,
                "completion_rate": w.completion_rate,
                "completed_jobs": w.completed_jobs,
                "expected_daily_wage": w.expected_daily_wage,
                "is_available": w.is_available,
            }
            for w in workers
        ],
    }


@router.post("/api/v1/transcribe-audio")
async def transcribe_audio(file: UploadFile = File(...)) -> Dict[str, Any]:
    if not file.filename or not file.filename.lower().endswith((".wav", ".mp3", ".m4a", ".flac", ".ogg", ".webm")):
        raise HTTPException(status_code=400, detail="Unsupported audio format.")
    raw_bytes = await file.read(settings.max_audio_upload_bytes + 1)
    if len(raw_bytes) > settings.max_audio_upload_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Audio file exceeds maximum size of {settings.max_audio_upload_bytes // (1024 * 1024)} MB.",
        )
    try:
        return await run_in_threadpool(transcribe_audio_sync, raw_bytes, file.filename)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"ASR failed: {exc}")


@router.post("/api/v1/match")
def match_workers(job: JobRequest, db: Session = Depends(get_db)) -> Dict[str, Any]:
    result = run_match(job, db=db)
    return {"status": "Match computed (no broadcast)", "job_id": job.job_id, **result}


@router.post("/api/v1/broadcast_job")
def broadcast_job(
    job: JobRequest,
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    result = run_match(job, db=db)
    job_id = job.job_id or f"job_{uuid.uuid4().hex[:8]}"
    employer_id: Optional[str] = None
    tok = _extract_bearer(authorization)
    if tok:
        claims = verify_token(tok)
        if claims:
            employer_id = str(claims.get("sub"))

    worker_tokens = {w["worker_id"]: secrets.token_urlsafe(24) for w in result["broadcasted_recipients"]}
    create_job_with_offers(
        db,
        job_id=job_id,
        employer_id=employer_id,
        raw_text=job.raw_text,
        predicted_trade=str(result["predicted_trade"]),
        lat=job.lat,
        lon=job.lon,
        offered_wage=job.offered_wage,
        legitimacy_score=float(result["guardrail"]["legitimacy_score"]),
        recipients=result["broadcasted_recipients"],
        worker_tokens=worker_tokens,
    )
    state_store.set_json(
        f"job:{job_id}",
        {
            "job_id": job_id,
            "status": "offered" if result["broadcasted_recipients"] else "posted",
            "assigned_worker_id": None,
        },
        ttl_seconds=3600,
    )
    return {
        "status": "Broadcast Successful",
        "job_id": job_id,
        "worker_tokens": worker_tokens,
        **result,
    }


@router.post("/api/v1/accept_job")
def accept_job(
    payload: JobAcceptance,
    authorization: Optional[str] = Header(default=None),
    x_worker_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    job = db.get(Job, payload.job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job broadcast not found.")

    # Auth: accept EITHER per-offer worker_token OR OTP Bearer JWT bound to the worker_id
    token = payload.worker_token or x_worker_token
    bearer = _extract_bearer(authorization)
    authorized = False

    if not token and not bearer:
        raise HTTPException(status_code=401, detail="Worker authentication token required.")

    offer = db.scalar(select(Offer).where(Offer.job_id == payload.job_id, Offer.worker_id == payload.worker_id))

    if bearer:
        claims = verify_token(bearer)
        if claims is not None:
            if claims.get("role") == "admin" or (
                claims.get("role") == "worker" and claims.get("sub") == payload.worker_id
            ):
                if offer is not None:
                    authorized = True
        elif offer is not None and offer.token_hash and hmac.compare_digest(hash_token(bearer), offer.token_hash):
            authorized = True

    if not authorized and token and offer is not None and offer.token_hash:
        if hmac.compare_digest(hash_token(token), offer.token_hash):
            authorized = True

    if not authorized:
        raise HTTPException(status_code=403, detail="Invalid worker token or worker was not notified for this job.")

    lock_key = f"lock:accept:{payload.job_id}"
    if not state_store.acquire_lock(lock_key, ttl_seconds=5):
        raise HTTPException(status_code=409, detail="Job acceptance already in progress.")

    try:
        won = accept_job_atomic(db, job_id=payload.job_id, worker_id=payload.worker_id)
        if not won:
            db.refresh(job)
            raise HTTPException(
                status_code=409,
                detail=f"Job already assigned to {job.assigned_worker_id}.",
            )
        state_store.set_json(
            f"job:{payload.job_id}",
            {"job_id": payload.job_id, "status": "accepted", "assigned_worker_id": payload.worker_id},
            ttl_seconds=3600,
        )
    finally:
        state_store.release_lock(lock_key)

    return {"status": "Success", "message": f"Job {payload.job_id} assigned to {payload.worker_id}."}


@router.post("/api/v1/jobs/{job_id}/start")
def start_job(
    job_id: str,
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    claims = _require_auth_claims(authorization, {"worker", "admin"})
    if claims["role"] == "worker" and claims["sub"] != job.assigned_worker_id:
        raise HTTPException(status_code=403, detail="Only the assigned worker can start this job.")
    if job.status != "accepted":
        raise HTTPException(status_code=409, detail=f"Cannot start job in status '{job.status}'.")
    job.status = "started"
    record_event(db, "job_started", job_id=job_id, worker_id=job.assigned_worker_id)
    db.commit()
    return {"job_id": job_id, "status": job.status}


@router.post("/api/v1/jobs/{job_id}/complete")
def complete_job(
    job_id: str,
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    claims = _require_auth_claims(authorization, {"worker", "employer", "admin"})
    if claims["role"] == "worker" and claims["sub"] != job.assigned_worker_id:
        raise HTTPException(status_code=403, detail="Only the assigned worker can complete this job.")
    if job.status != "started":
        raise HTTPException(status_code=409, detail=f"Cannot complete job in status '{job.status}'.")
    job.status = "completed"
    record_event(db, "job_completed", job_id=job_id, worker_id=job.assigned_worker_id)
    db.commit()
    return {"job_id": job_id, "status": job.status}


@router.post("/api/v1/jobs/{job_id}/rate")
def rate_job(
    job_id: str,
    payload: JobRating,
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    _require_auth_claims(authorization, {"employer", "admin"})
    if job.status != "completed":
        raise HTTPException(status_code=409, detail=f"Cannot rate job in status '{job.status}'.")
    job.status = "rated"
    job.rating = payload.rating
    job.rating_comment = payload.comment
    record_event(db, "job_rated", job_id=job_id, worker_id=job.assigned_worker_id, payload={"rating": payload.rating})
    db.commit()
    return {"job_id": job_id, "status": job.status, "rating": job.rating}


@router.get("/api/v1/workers/{worker_id}/offers")
def worker_offers(worker_id: str, db: Session = Depends(get_db)) -> Dict[str, Any]:
    worker = db.get(Worker, worker_id)
    if worker is None:
        raise HTTPException(status_code=404, detail="Worker not found.")

    offers = db.scalars(select(Offer).where(Offer.worker_id == worker_id).order_by(Offer.id.desc())).all()
    offer_items: List[Dict[str, Any]] = []
    skill_tips: List[Dict[str, Any]] = []
    earnings_total = 0.0
    completed_count = 0

    for o in offers:
        job = db.get(Job, o.job_id)
        if job is None:
            continue
        if job.assigned_worker_id == worker_id and job.status in {"completed", "rated"}:
            earnings_total += float(job.offered_wage)
            completed_count += 1
        if job.predicted_trade != worker.primary_trade and len(skill_tips) < 3:
            missing, boost, rec = get_missing_skills(
                job.raw_text, worker.primary_trade, job.predicted_trade, worker.expected_daily_wage, 0.8
            )
            skill_tips.append({
                "target_trade": job.predicted_trade,
                "missing_skills": missing,
                "projected_score_boost": boost,
                "tip": rec,
            })
        offer_items.append({
            "offer_id": o.id,
            "job_id": job.id,
            "offer_status": o.status,
            "job_status": job.status,
            "raw_text": job.raw_text,
            "predicted_trade": job.predicted_trade,
            "offered_wage": job.offered_wage,
            "lat": job.lat,
            "lon": job.lon,
            "assigned_to_me": job.assigned_worker_id == worker_id,
            "rating": job.rating,
        })

    return {
        "worker_id": worker.id,
        "name": worker.name,
        "primary_trade": worker.primary_trade,
        "earnings_summary": {
            "total_bdt": round(earnings_total, 2),
            "completed_jobs": completed_count,
            "expected_daily_wage": worker.expected_daily_wage,
        },
        "offers": offer_items,
        "skill_gap_tips": skill_tips,
    }


@router.post("/api/v1/workers/{worker_id}/offers/{job_id}/decline")
def decline_offer(
    worker_id: str,
    job_id: str,
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    claims = _require_auth_claims(authorization, {"worker", "admin"})
    if claims["role"] == "worker" and claims["sub"] != worker_id:
        raise HTTPException(status_code=403, detail="Cannot decline another worker's offer.")
    offer = db.scalar(select(Offer).where(Offer.job_id == job_id, Offer.worker_id == worker_id))
    if offer is None:
        raise HTTPException(status_code=404, detail="Offer not found.")
    if offer.status != "offered":
        raise HTTPException(status_code=409, detail=f"Offer is already '{offer.status}'.")
    offer.status = "declined"
    record_event(db, "offer_declined", job_id=job_id, worker_id=worker_id)
    db.commit()
    return {"status": "declined", "job_id": job_id, "worker_id": worker_id}


@router.post("/api/v1/webhooks/sms")
def sms_webhook(payload: SMSWebhookPayload, db: Session = Depends(get_db)) -> Dict[str, Any]:
    """SMS gateway adapter: supports 'ACCEPT <job_id>' and 'DECLINE <job_id>'."""
    phone = payload.sender_phone.strip()
    worker = db.scalar(select(Worker).where(Worker.phone == phone))
    if worker is None:
        raise HTTPException(status_code=404, detail="No worker registered with this phone number.")

    parts = payload.message.strip().split()
    if len(parts) < 2:
        return {"status": "ignored", "reply": "Send: ACCEPT <job_id> or DECLINE <job_id>"}

    cmd = parts[0].upper()
    job_id = parts[1].strip()
    offer = db.scalar(select(Offer).where(Offer.job_id == job_id, Offer.worker_id == worker.id))
    if offer is None:
        return {"status": "not_found", "reply": f"No offer found for job {job_id}."}

    if cmd in {"ACCEPT", "YES", "OK", "হ্যাঁ"}:
        won = accept_job_atomic(db, job_id=job_id, worker_id=worker.id)
        if not won:
            return {"status": "already_assigned", "reply": f"Sorry, job {job_id} is already taken."}
        state_store.set_json(
            f"job:{job_id}",
            {"job_id": job_id, "status": "accepted", "assigned_worker_id": worker.id},
            ttl_seconds=3600,
        )
        return {"status": "accepted", "job_id": job_id, "worker_id": worker.id, "reply": f"Confirmed! Job {job_id} assigned to you."}

    if cmd in {"DECLINE", "NO", "না"}:
        if offer.status == "offered":
            offer.status = "declined"
            record_event(db, "offer_declined_sms", job_id=job_id, worker_id=worker.id)
            db.commit()
        return {"status": "declined", "job_id": job_id, "worker_id": worker.id, "reply": f"Offer {job_id} declined."}

    return {"status": "ignored", "reply": "Send: ACCEPT <job_id> or DECLINE <job_id>"}


@router.get("/api/v1/admin/labeling-export", response_model=None)
def admin_labeling_export(
    format: str = Query(default="jsonl", pattern="^(jsonl|csv)$"),
    include_file_log: bool = Query(default=True),
    limit: int = Query(default=500, ge=1, le=5000),
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Any:
    """Export anonymized edge cases, low-confidence classifications, and flagged jobs for human labeling."""
    import csv
    import io
    import re

    _require_auth_claims(authorization, {"admin"})

    phone_re = re.compile(r"(?:\+?88)?01[3-9]\d{8}")
    email_re = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")

    def _anonymize(text: str) -> str:
        out = phone_re.sub("[PHONE]", text)
        return email_re.sub("[EMAIL]", out)

    rows: List[Dict[str, Any]] = []
    db_logs = db.scalars(select(EdgeCaseLog).order_by(EdgeCaseLog.id.desc()).limit(limit)).all()
    for log in db_logs:
        rows.append({
            "source_table": "edge_case_logs",
            "raw_text": _anonymize(log.raw_text),
            "normalized_text": _anonymize(log.normalized_text),
            "predicted_trade": log.final_trade,
            "nb_trade": log.nb_trade,
            "confidence": log.final_confidence,
            "low_confidence": log.low_confidence,
            "overridden": log.overridden,
            "route_source": log.source,
            "outcome": None,
            "human_trade_label": None,
            "human_is_scam": None,
            "human_lang": None,
        })

    # Include recent jobs with outcomes/low legitimacy
    jobs = db.scalars(select(Job).order_by(Job.created_at.desc()).limit(limit)).all()
    for j in jobs:
        if j.legitimacy_score < 0.75 or j.status in {"completed", "rated"}:
            rows.append({
                "source_table": "jobs",
                "raw_text": _anonymize(j.raw_text),
                "normalized_text": "",
                "predicted_trade": j.predicted_trade,
                "nb_trade": None,
                "confidence": j.legitimacy_score,
                "low_confidence": False,
                "overridden": False,
                "route_source": "job_outcome",
                "outcome": j.status,
                "human_trade_label": None,
                "human_is_scam": None,
                "human_lang": None,
            })

    # Optionally include legacy JSONL edge log file
    if include_file_log and settings.trade_edge_log_path.exists():
        for line in settings.trade_edge_log_path.read_text(encoding="utf-8").splitlines()[-limit:]:
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except Exception:
                continue
            rows.append({
                "source_table": "trade_edge_cases.jsonl",
                "raw_text": _anonymize(str(rec.get("raw_text", ""))),
                "normalized_text": _anonymize(str(rec.get("normalized_text", ""))),
                "predicted_trade": rec.get("final_trade"),
                "nb_trade": rec.get("nb_trade"),
                "confidence": rec.get("final_confidence"),
                "low_confidence": bool(rec.get("low_confidence", False)),
                "overridden": bool(rec.get("overridden", False)),
                "route_source": rec.get("source"),
                "outcome": None,
                "human_trade_label": None,
                "human_is_scam": None,
                "human_lang": None,
            })

    if format == "csv":
        fieldnames = [
            "source_table", "raw_text", "normalized_text", "predicted_trade",
            "nb_trade", "confidence", "low_confidence", "overridden",
            "route_source", "outcome", "human_trade_label", "human_is_scam", "human_lang",
        ]
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows[:limit])
        return PlainTextResponse(buf.getvalue(), media_type="text/csv")

    jsonl_body = "\n".join(json.dumps(r, ensure_ascii=False) for r in rows[:limit])
    return PlainTextResponse(jsonl_body, media_type="application/x-ndjson")


@router.post("/api/v1/webhooks/payments/{provider}")
def payment_escrow_webhook(
    provider: str,
    payload: PaymentWebhookPayload,
    x_signature: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """
    Signature-verified, idempotent escrow webhook adapter for bKash / Nagad.
    Verify HMAC-SHA256 hex digest of canonical body (`provider:idempotency_key:job_id:amount_bdt:action`).
    """
    import hashlib

    prov = provider.lower().strip()
    if prov not in {"bkash", "nagad"}:
        raise HTTPException(status_code=400, detail="Unsupported payment provider.")

    if not x_signature:
        raise HTTPException(status_code=401, detail="Missing X-Signature header.")

    canonical = f"{prov}:{payload.idempotency_key}:{payload.job_id}:{payload.amount_bdt:.2f}:{payload.action}"
    expected_sig = hmac.new(
        settings.payment_webhook_secret.encode("utf-8"),
        canonical.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(expected_sig, x_signature.strip().lower()):
        raise HTTPException(status_code=401, detail="Invalid webhook signature.")

    existing = db.scalar(
        select(PaymentTransaction).where(PaymentTransaction.idempotency_key == payload.idempotency_key)
    )
    if existing is not None:
        return {
            "status": existing.status,
            "idempotency_key": existing.idempotency_key,
            "transaction_id": existing.id,
            "idempotent_replay": True,
        }

    job = db.get(Job, payload.job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")

    status_map = {"hold": "held", "release": "released", "refund": "refunded"}
    txn_status = status_map[payload.action]
    txn = PaymentTransaction(
        idempotency_key=payload.idempotency_key,
        provider=prov,
        job_id=payload.job_id,
        amount_bdt=payload.amount_bdt,
        status=txn_status,
        external_ref=payload.external_ref,
    )
    db.add(txn)
    record_event(
        db,
        f"escrow_{txn_status}",
        job_id=payload.job_id,
        payload={"provider": prov, "amount_bdt": payload.amount_bdt, "idempotency_key": payload.idempotency_key},
    )
    db.commit()
    db.refresh(txn)
    return {
        "status": txn.status,
        "idempotency_key": txn.idempotency_key,
        "transaction_id": txn.id,
        "idempotent_replay": False,
    }


@router.post("/api/v1/jobs/{job_id}/dispute")
def open_dispute(
    job_id: str,
    payload: DisputeCreate,
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    claims = _require_auth_claims(authorization, {"employer", "worker", "admin"})
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    dispute = Dispute(
        job_id=job_id,
        opened_by=str(claims["sub"]),
        reason=payload.reason,
        status="open",
    )
    job.status = "disputed"
    db.add(dispute)
    record_event(db, "dispute_opened", job_id=job_id, payload={"opened_by": claims["sub"]})
    db.commit()
    db.refresh(dispute)
    return {"dispute_id": dispute.id, "job_id": job_id, "status": dispute.status}


@router.post("/api/v1/admin/disputes/{dispute_id}/resolve")
def resolve_dispute(
    dispute_id: int,
    payload: DisputeResolve,
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    from datetime import datetime, timezone

    claims = _require_auth_claims(authorization, {"admin"})
    dispute = db.get(Dispute, dispute_id)
    if dispute is None:
        raise HTTPException(status_code=404, detail="Dispute not found.")
    if dispute.status != "open":
        raise HTTPException(status_code=409, detail=f"Dispute is already '{dispute.status}'.")

    dispute.status = "resolved"
    dispute.resolution = payload.resolution
    dispute.resolution_note = payload.note
    dispute.resolved_by = str(claims["sub"])
    dispute.resolved_at = datetime.now(timezone.utc)

    job = db.get(Job, dispute.job_id)
    if job is not None:
        job.status = "completed" if payload.resolution == "resolved_release" else "dispute_resolved"

    record_event(db, "dispute_resolved", job_id=dispute.job_id, payload={"resolution": payload.resolution})
    db.commit()
    return {"dispute_id": dispute.id, "status": dispute.status, "resolution": dispute.resolution}


@router.patch("/api/v1/admin/workers/{worker_id}/verification")
def update_worker_verification(
    worker_id: str,
    payload: WorkerVerificationUpdate,
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    _require_auth_claims(authorization, {"admin"})
    worker = db.get(Worker, worker_id)
    if worker is None:
        raise HTTPException(status_code=404, detail="Worker not found.")
    worker.nid_status = payload.nid_status
    worker.nid_verified = payload.nid_status == "verified"
    # Store normalized BTEB/NSDA certificate tags
    clean_certs = sorted({c.strip() for c in payload.certificates if c.strip()})
    worker.certificates_json = json.dumps(clean_certs, ensure_ascii=False)
    record_event(
        db,
        "worker_verification_updated",
        worker_id=worker_id,
        payload={"nid_status": worker.nid_status, "certificates": clean_certs},
    )
    db.commit()
    return {
        "worker_id": worker_id,
        "nid_status": worker.nid_status,
        "nid_verified": worker.nid_verified,
        "certificates": clean_certs,
    }


@router.get("/api/v1/heatmap/demand-wage")
def demand_wage_heatmap(db: Session = Depends(get_db)) -> Dict[str, Any]:
    """Area-level demand & median wage transparency endpoint for Dhaka workers."""
    jobs = db.scalars(select(Job)).all()
    buckets: Dict[str, List[Job]] = {}
    for j in jobs:
        key = f"{round(j.lat, 2):.2f},{round(j.lon, 2):.2f}"
        buckets.setdefault(key, []).append(j)

    zones: List[Dict[str, Any]] = []
    for key, grp in sorted(buckets.items()):
        lat_s, lon_s = key.split(",")
        wages = [float(x.offered_wage) for x in grp]
        trade_counts: Dict[str, int] = {}
        for x in grp:
            trade_counts[x.predicted_trade] = trade_counts.get(x.predicted_trade, 0) + 1
        zones.append({
            "zone_id": key,
            "lat": float(lat_s),
            "lon": float(lon_s),
            "job_count": len(grp),
            "median_offered_wage": round(float(np.median(wages)), 2),
            "trade_counts": trade_counts,
        })

    return {
        "zone_count": len(zones),
        "zones": zones,
        "reference_wage_priors": WAGE_PRIORS,
    }


@router.get("/api/v1/jobs/{job_id}")
def job_status(job_id: str, db: Session = Depends(get_db)) -> Dict[str, Any]:
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job broadcast not found.")
    offers = db.scalars(select(Offer).where(Offer.job_id == job_id)).all()
    return {
        "job_id": job.id,
        "raw_text": job.raw_text,
        "predicted_trade": job.predicted_trade,
        "offered_wage": job.offered_wage,
        "legitimacy_score": job.legitimacy_score,
        "status": job.status,
        "assigned_worker_id": job.assigned_worker_id,
        "rating": job.rating,
        "notified_workers": [{"worker_id": o.worker_id, "status": o.status} for o in offers],
    }
