import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

os.environ["LOG_TRADE_EDGE_CASES"] = "0"

from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _login_via_otp(client: TestClient, phone: str, role: str, user_id: str) -> str:
    r1 = client.post("/api/v1/auth/request-otp", json={"phone": phone, "role": role, "user_id": user_id})
    assert r1.status_code == 200, r1.text
    otp = r1.json()["dev_otp"]
    r2 = client.post("/api/v1/auth/verify-otp", json={"phone": phone, "otp": otp})
    assert r2.status_code == 200, r2.text
    return str(r2.json()["access_token"])


def test_full_job_lifecycle_and_double_accept_race(client: TestClient):
    # 1. Authenticate employer and two workers via phone OTP
    emp_tok = _login_via_otp(client, "+8801700000001", "employer", "emp_demo_1")
    w1_tok = _login_via_otp(client, "+8801700000002", "worker", "w_lc_1")
    w2_tok = _login_via_otp(client, "+8801700000003", "worker", "w_lc_2")

    # 2. Register workers in DB (no client-sent candidates on broadcast!)
    for wid, trade, lat, lon, rate in [
        ("w_lc_1", "plumbing", 23.793, 90.413, 0.95),
        ("w_lc_2", "plumbing", 23.794, 90.414, 0.92),
    ]:
        rw = client.post(
            "/api/v1/workers",
            json={
                "worker_id": wid,
                "name": wid,
                "primary_trade": trade,
                "lat": lat,
                "lon": lon,
                "completion_rate": rate,
                "completed_jobs": 20,
                "expected_daily_wage": 1300,
                "is_available": True,
            },
        )
        assert rw.status_code == 200

    # 3. Broadcast job using DB spatial lookup (candidates omitted)
    rb = client.post(
        "/api/v1/broadcast_job",
        json={
            "raw_text": "basay plumber lagbe, pipe leak repair",
            "lat": 23.792,
            "lon": 90.414,
            "offered_wage": 1300,
            "max_radius_km": 5.0,
            "top_k": 3,
        },
        headers={"Authorization": f"Bearer {emp_tok}"},
    )
    assert rb.status_code == 200, rb.text
    b = rb.json()
    job_id = b["job_id"]
    notified_ids = {w["worker_id"] for w in b["broadcasted_recipients"]}
    assert {"w_lc_1", "w_lc_2"}.issubset(notified_ids)

    # 4. Double-accept race condition check: only ONE worker may win
    def try_accept(wid: str, tok: str) -> int:
        return client.post(
            "/api/v1/accept_job",
            json={"job_id": job_id, "worker_id": wid},
            headers={"Authorization": f"Bearer {tok}"},
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(try_accept, "w_lc_1", w1_tok)
        f2 = pool.submit(try_accept, "w_lc_2", w2_tok)
        statuses = sorted([f1.result(), f2.result()])

    assert statuses == [200, 409], f"Expected [200, 409] in race, got {statuses}"

    st = client.get(f"/api/v1/jobs/{job_id}").json()
    assert st["status"] == "accepted"
    winner = st["assigned_worker_id"]
    winner_tok = w1_tok if winner == "w_lc_1" else w2_tok

    # 5. Start -> Complete -> Rate
    rs = client.post(f"/api/v1/jobs/{job_id}/start", headers={"Authorization": f"Bearer {winner_tok}"})
    assert rs.status_code == 200 and rs.json()["status"] == "started"

    rc = client.post(f"/api/v1/jobs/{job_id}/complete", headers={"Authorization": f"Bearer {winner_tok}"})
    assert rc.status_code == 200 and rc.json()["status"] == "completed"

    rr = client.post(
        f"/api/v1/jobs/{job_id}/rate",
        json={"rating": 5, "comment": "Fast and clean work"},
        headers={"Authorization": f"Bearer {emp_tok}"},
    )
    assert rr.status_code == 200 and rr.json()["status"] == "rated" and rr.json()["rating"] == 5

    final = client.get(f"/api/v1/jobs/{job_id}").json()
    assert final["status"] == "rated"
    assert final["rating"] == 5
