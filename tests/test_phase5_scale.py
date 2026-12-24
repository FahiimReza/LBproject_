import hashlib
import hmac
import os
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

os.environ["LOG_TRADE_EDGE_CASES"] = "0"

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _login(client: TestClient, phone: str, role: str, user_id: str) -> str:
    r1 = client.post("/api/v1/auth/request-otp", json={"phone": phone, "role": role, "user_id": user_id})
    assert r1.status_code == 200
    r2 = client.post("/api/v1/auth/verify-otp", json={"phone": phone, "otp": r1.json()["dev_otp"]})
    assert r2.status_code == 200
    return str(r2.json()["access_token"])


def _sign_webhook(provider: str, idempotency_key: str, job_id: str, amount: float, action: str) -> str:
    canonical = f"{provider}:{idempotency_key}:{job_id}:{amount:.2f}:{action}"
    return hmac.new(
        settings.payment_webhook_secret.encode("utf-8"),
        canonical.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def test_payment_webhook_signature_and_idempotency(client: TestClient):
    # Create a job to escrow against
    rb = client.post(
        "/api/v1/broadcast_job",
        json={
            "raw_text": "basay plumber lagbe, pipe leak",
            "lat": 23.792,
            "lon": 90.414,
            "offered_wage": 1300,
        },
    )
    assert rb.status_code == 200
    job_id = rb.json()["job_id"]

    payload = {
        "idempotency_key": f"bkash_idem_{job_id}",
        "job_id": job_id,
        "amount_bdt": 1300.0,
        "action": "hold",
        "external_ref": "TRX12345",
    }

    # Missing signature -> 401
    assert client.post("/api/v1/webhooks/payments/bkash", json=payload).status_code == 401

    # Invalid signature -> 401
    assert (
        client.post(
            "/api/v1/webhooks/payments/bkash",
            json=payload,
            headers={"X-Signature": "bad-sig"},
        ).status_code
        == 401
    )

    # Valid signature -> 200 (first delivery)
    sig = _sign_webhook("bkash", payload["idempotency_key"], job_id, 1300.0, "hold")
    r1 = client.post("/api/v1/webhooks/payments/bkash", json=payload, headers={"X-Signature": sig})
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["status"] == "held"
    assert d1["idempotent_replay"] is False

    # Replay same idempotency_key -> 200 with idempotent_replay=True and same transaction_id
    r2 = client.post("/api/v1/webhooks/payments/bkash", json=payload, headers={"X-Signature": sig})
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["idempotent_replay"] is True
    assert d2["transaction_id"] == d1["transaction_id"]


def test_dispute_and_nid_verification_rbac(client: TestClient):
    emp_tok = _login(client, "+8801600000001", "employer", "emp_p5")
    wrk_tok = _login(client, "+8801600000002", "worker", "w_p5")
    adm_tok = _login(client, "+8801600000003", "admin", "adm_p5")

    client.post(
        "/api/v1/workers",
        json={
            "worker_id": "w_p5",
            "primary_trade": "electrical",
            "lat": 23.792,
            "lon": 90.414,
            "expected_daily_wage": 1450,
        },
    )
    rb = client.post(
        "/api/v1/broadcast_job",
        json={
            "raw_text": "switchboard repair lagbe",
            "lat": 23.792,
            "lon": 90.414,
            "offered_wage": 1450,
        },
        headers={"Authorization": f"Bearer {emp_tok}"},
    )
    job_id = rb.json()["job_id"]

    # Employer opens dispute
    rd = client.post(
        f"/api/v1/jobs/{job_id}/dispute",
        json={"reason": "Work incomplete and breaker still trips"},
        headers={"Authorization": f"Bearer {emp_tok}"},
    )
    assert rd.status_code == 200
    dispute_id = rd.json()["dispute_id"]

    # RBAC: unauthenticated -> 401, worker/employer -> 403
    assert client.post(f"/api/v1/admin/disputes/{dispute_id}/resolve", json={"resolution": "dismissed"}).status_code == 401
    assert (
        client.post(
            f"/api/v1/admin/disputes/{dispute_id}/resolve",
            json={"resolution": "dismissed"},
            headers={"Authorization": f"Bearer {wrk_tok}"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/admin/disputes/{dispute_id}/resolve",
            json={"resolution": "dismissed"},
            headers={"Authorization": f"Bearer {emp_tok}"},
        ).status_code
        == 403
    )

    # Admin resolves dispute -> 200
    rr = client.post(
        f"/api/v1/admin/disputes/{dispute_id}/resolve",
        json={"resolution": "resolved_refund", "note": "Verified photos"},
        headers={"Authorization": f"Bearer {adm_tok}"},
    )
    assert rr.status_code == 200 and rr.json()["resolution"] == "resolved_refund"

    # NID & BTEB/NSDA certificate tagging RBAC
    assert (
        client.patch(
            "/api/v1/admin/workers/w_p5/verification",
            json={"nid_status": "verified", "certificates": ["BTEB-ELEC-L2"]},
            headers={"Authorization": f"Bearer {wrk_tok}"},
        ).status_code
        == 403
    )
    rv = client.patch(
        "/api/v1/admin/workers/w_p5/verification",
        json={"nid_status": "verified", "certificates": ["BTEB-ELEC-L2", "NSDA-SAFETY-1"]},
        headers={"Authorization": f"Bearer {adm_tok}"},
    )
    assert rv.status_code == 200
    assert rv.json()["nid_verified"] is True
    assert rv.json()["certificates"] == ["BTEB-ELEC-L2", "NSDA-SAFETY-1"]


def test_demand_wage_heatmap_and_match_load(client: TestClient):
    rh = client.get("/api/v1/heatmap/demand-wage")
    assert rh.status_code == 200
    data = rh.json()
    assert data["zone_count"] >= 1
    assert "plumbing" in data["reference_wage_priors"]

    # Concurrent load test: 25 requests to /api/v1/match
    def _hit(_i: int) -> tuple[int, float]:
        t0 = time.perf_counter()
        r = client.post(
            "/api/v1/match",
            json={
                "raw_text": "basay plumber lagbe, pipe leak repair",
                "lat": 23.792,
                "lon": 90.414,
                "offered_wage": 1300,
                "max_radius_km": 8.0,
            },
        )
        return r.status_code, (time.perf_counter() - t0) * 1000.0

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(_hit, range(25)))

    codes = [c for c, _ in results]
    lats = sorted(ms for _, ms in results)
    assert all(c == 200 for c in codes), f"Non-200 responses: {set(codes)}"
    p50 = statistics.median(lats)
    p95 = lats[int(0.95 * len(lats)) - 1]
    assert p95 < 5000.0, f"p95 too slow: {p95:.1f}ms (p50={p50:.1f}ms)"
