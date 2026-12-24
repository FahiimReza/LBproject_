import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Any, Dict, Literal, Optional

from app.cache.redis_store import state_store
from app.config import settings

Role = Literal["employer", "worker", "admin"]


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def issue_otp(phone: str, role: Role, user_id: Optional[str] = None) -> Dict[str, Any]:
    """Generate and cache a 6-digit OTP bound to phone + role."""
    clean_phone = phone.strip()
    otp = f"{secrets.randbelow(1_000_000):06d}"
    uid = user_id or f"{role}_{hashlib.sha256(clean_phone.encode()).hexdigest()[:10]}"
    state_store.set_json(
        f"otp:{clean_phone}",
        {"otp": otp, "role": role, "user_id": uid, "phone": clean_phone},
        ttl_seconds=settings.otp_ttl_seconds,
    )
    resp: Dict[str, Any] = {
        "status": "otp_sent",
        "phone": clean_phone,
        "role": role,
        "user_id": uid,
        "expires_in": settings.otp_ttl_seconds,
    }
    if settings.dev_expose_otp:
        resp["dev_otp"] = otp
    return resp


def sign_token(user_id: str, phone: str, role: Role) -> str:
    payload = {
        "sub": user_id,
        "phone": phone,
        "role": role,
        "exp": int(time.time()) + settings.token_ttl_seconds,
    }
    body = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(settings.secret_key.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64url_encode(sig)}"


def verify_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        body, sig_b64 = token.split(".", 1)
        expected = hmac.new(settings.secret_key.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
        if not hmac.compare_digest(_b64url_encode(expected), sig_b64):
            return None
        payload = json.loads(_b64url_decode(body).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return dict(payload)
    except Exception:
        return None


def verify_otp(phone: str, otp: str) -> Optional[Dict[str, Any]]:
    clean_phone = phone.strip()
    record = state_store.get_json(f"otp:{clean_phone}")
    if not record:
        return None
    if not hmac.compare_digest(str(record.get("otp", "")), otp.strip()):
        return None
    state_store.delete(f"otp:{clean_phone}")
    user_id = str(record["user_id"])
    role: Role = record["role"]
    token = sign_token(user_id=user_id, phone=clean_phone, role=role)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user_id": user_id,
        "phone": clean_phone,
        "role": role,
    }
