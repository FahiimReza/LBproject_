import hashlib
import json
from typing import Any, Dict, List, Optional

from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from app.db.models import Event, Job, Offer, Worker
from app.matching.spatial import haversine_distance_km


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def find_nearby_workers(
    db: Session,
    *,
    lat: float,
    lon: float,
    radius_km: float,
    only_available: bool = True,
) -> List[Dict[str, Any]]:
    """
    Use PostGIS ST_DWithin when connected to PostgreSQL; fall back to Haversine
    filtering on SQLite (for local dev and unit tests).
    """
    dialect = db.bind.dialect.name if db.bind is not None else "sqlite"
    if dialect == "postgresql":
        sql = text(
            """
            SELECT id, primary_trade, lat, lon, completion_rate, completed_jobs, expected_daily_wage
            FROM workers
            WHERE (:only_avail = FALSE OR is_available = TRUE)
              AND ST_DWithin(
                  geom,
                  ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                  :radius_m
              )
            """
        )
        rows = db.execute(
            sql,
            {
                "lon": float(lon),
                "lat": float(lat),
                "radius_m": float(radius_km) * 1000.0,
                "only_avail": bool(only_available),
            },
        ).mappings()
        return [
            {
                "worker_id": str(r["id"]),
                "primary_trade": str(r["primary_trade"]),
                "lat": float(r["lat"]),
                "lon": float(r["lon"]),
                "completion_rate": float(r["completion_rate"]),
                "completed_jobs": int(r["completed_jobs"]),
                "expected_daily_wage": float(r["expected_daily_wage"]),
            }
            for r in rows
        ]

    # SQLite fallback using exact Haversine distance
    stmt = select(Worker)
    if only_available:
        stmt = stmt.where(Worker.is_available.is_(True))
    workers = db.scalars(stmt).all()
    results: List[Dict[str, Any]] = []
    for w in workers:
        if haversine_distance_km(lat, lon, w.lat, w.lon) <= radius_km:
            results.append(
                {
                    "worker_id": w.id,
                    "primary_trade": w.primary_trade,
                    "lat": w.lat,
                    "lon": w.lon,
                    "completion_rate": w.completion_rate,
                    "completed_jobs": w.completed_jobs,
                    "expected_daily_wage": w.expected_daily_wage,
                }
            )
    return results


def record_event(
    db: Session,
    event_type: str,
    job_id: Optional[str] = None,
    worker_id: Optional[str] = None,
    payload: Optional[Dict[str, Any]] = None,
) -> None:
    db.add(
        Event(
            job_id=job_id,
            worker_id=worker_id,
            event_type=event_type,
            payload_json=json.dumps(payload or {}, ensure_ascii=False),
        )
    )


def create_job_with_offers(
    db: Session,
    *,
    job_id: str,
    employer_id: Optional[str],
    raw_text: str,
    predicted_trade: str,
    lat: float,
    lon: float,
    offered_wage: float,
    legitimacy_score: float,
    recipients: List[Dict[str, Any]],
    worker_tokens: Dict[str, str],
) -> Job:
    status = "offered" if recipients else "posted"
    job = Job(
        id=job_id,
        employer_id=employer_id,
        raw_text=raw_text,
        predicted_trade=predicted_trade,
        lat=lat,
        lon=lon,
        offered_wage=offered_wage,
        legitimacy_score=legitimacy_score,
        status=status,
    )
    db.add(job)
    record_event(db, "job_posted", job_id=job_id, payload={"trade": predicted_trade})

    for rec in recipients:
        wid = str(rec["worker_id"])
        # Ensure worker FK row exists when broadcasting with ad-hoc test candidates
        if db.get(Worker, wid) is None:
            db.add(
                Worker(
                    id=wid,
                    primary_trade=str(rec.get("primary_trade", predicted_trade)),
                    lat=float(lat),
                    lon=float(lon),
                    completion_rate=float(rec.get("completion_rate", 0.85)),
                    completed_jobs=int(rec.get("completed_jobs", 10)),
                    expected_daily_wage=float(rec.get("expected_daily_wage", offered_wage)),
                )
            )
            db.flush()
        tok = worker_tokens.get(wid)
        db.add(
            Offer(
                job_id=job_id,
                worker_id=wid,
                status="offered",
                token_hash=hash_token(tok) if tok else None,
            )
        )
        record_event(db, "job_offered", job_id=job_id, worker_id=wid)

    db.commit()
    db.refresh(job)
    return job


def accept_job_atomic(db: Session, *, job_id: str, worker_id: str) -> bool:
    """
    Atomically transition a job from 'offered'/'posted' -> 'accepted'.
    Returns True if THIS worker won the accept race; False otherwise.
    """
    result = db.execute(
        update(Job)
        .where(Job.id == job_id, Job.status.in_(["posted", "offered"]))
        .values(status="accepted", assigned_worker_id=worker_id)
    )
    if (result.rowcount or 0) == 0:  # type: ignore[attr-defined]
        db.rollback()
        return False

    db.execute(
        update(Offer)
        .where(Offer.job_id == job_id, Offer.worker_id == worker_id)
        .values(status="accepted")
    )
    db.execute(
        update(Offer)
        .where(Offer.job_id == job_id, Offer.worker_id != worker_id, Offer.status == "offered")
        .values(status="expired")
    )
    record_event(db, "job_accepted", job_id=job_id, worker_id=worker_id)
    db.commit()
    return True
