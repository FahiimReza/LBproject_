from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class WorkerProfile(BaseModel):
    worker_id: str
    primary_trade: str
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    completion_rate: float = Field(ge=0.0, le=1.0)
    completed_jobs: int = Field(default=10, ge=0, le=100_000)
    expected_daily_wage: float = Field(gt=0)


class WorkerCreate(BaseModel):
    worker_id: str
    phone: Optional[str] = None
    name: str = ""
    primary_trade: str
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    completion_rate: float = Field(default=0.85, ge=0.0, le=1.0)
    completed_jobs: int = Field(default=10, ge=0, le=100_000)
    expected_daily_wage: float = Field(gt=0)
    is_available: bool = True


class JobRequest(BaseModel):
    job_id: Optional[str] = None
    raw_text: str
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    offered_wage: float = Field(gt=0)
    recent_daily_jobs: float = Field(default=85.0, ge=0)
    recent_wage_index: float = Field(default=1.05, gt=0)
    history: Optional[List[List[float]]] = None
    max_radius_km: float = Field(default=8.0, gt=0, le=20)
    top_k: int = Field(default=3, ge=1, le=20)
    # Optional legacy override; when omitted, workers are queried from DB via ST_DWithin / Haversine
    candidates: Optional[List[WorkerProfile]] = None


class JobAcceptance(BaseModel):
    job_id: str
    worker_id: str
    worker_token: Optional[str] = None


class JobRating(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str = ""


class OTPRequest(BaseModel):
    phone: str = Field(min_length=6, max_length=24)
    role: Literal["employer", "worker", "admin"] = "worker"
    user_id: Optional[str] = None


class OTPVerify(BaseModel):
    phone: str = Field(min_length=6, max_length=24)
    otp: str = Field(min_length=4, max_length=10)


class SMSWebhookPayload(BaseModel):
    sender_phone: str = Field(min_length=6, max_length=24)
    message: str = Field(min_length=1, max_length=320)


class PaymentWebhookPayload(BaseModel):
    idempotency_key: str = Field(min_length=4, max_length=128)
    job_id: str
    amount_bdt: float = Field(gt=0)
    action: Literal["hold", "release", "refund"] = "hold"
    external_ref: Optional[str] = None


class DisputeCreate(BaseModel):
    reason: str = Field(min_length=5, max_length=1000)


class DisputeResolve(BaseModel):
    resolution: Literal["resolved_refund", "resolved_release", "dismissed"]
    note: str = ""


class WorkerVerificationUpdate(BaseModel):
    nid_status: Literal["unverified", "pending", "verified", "rejected"]
    certificates: List[str] = Field(default_factory=list)


