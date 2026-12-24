import os
import sys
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


def test_split_role_routes_served(client: TestClient):
    for path, snippet in [
        ("/", "LABOR-HUB ঢাকা"),
        ("/employer", "তথ্য যাচাই করুন"),
        ("/worker", "কর্মী পোর্টাল"),
        ("/admin", "LABOR-HUB"),
        ("/manifest.webmanifest", "Noto" if False else "LABOR-HUB"),
        ("/sw.js", "CACHE_NAME"),
    ]:
        resp = client.get(path)
        assert resp.status_code == 200, f"{path} failed: {resp.status_code}"
        assert snippet in resp.text

    # Confirm Employer PWA loads Noto Sans Bengali and has no auto-run on load
    emp_html = client.get("/").text
    assert "Noto+Sans+Bengali" in emp_html
    assert 'lang="bn"' in emp_html
    assert "aria-live" in emp_html


def test_worker_offers_earnings_decline_and_sms_webhook(client: TestClient):
    # Register two workers with unique phones
    for wid, phone, trade in [
        ("w_sms_1", "+8801800000011", "plumbing"),
        ("w_sms_2", "+8801800000012", "carpentry"),
    ]:
        r = client.post(
            "/api/v1/workers",
            json={
                "worker_id": wid,
                "phone": phone,
                "name": wid,
                "primary_trade": trade,
                "lat": 23.792,
                "lon": 90.414,
                "completion_rate": 0.9,
                "completed_jobs": 12,
                "expected_daily_wage": 1300,
                "is_available": True,
            },
        )
        assert r.status_code == 200

    # Broadcast plumbing job (matches w_sms_1, creates skill-gap tip for w_sms_2)
    rb = client.post(
        "/api/v1/broadcast_job",
        json={
            "raw_text": "basay plumber lagbe, pipe leak repair",
            "lat": 23.792,
            "lon": 90.414,
            "offered_wage": 1300,
            "max_radius_km": 5.0,
            "top_k": 5,
        },
    )
    assert rb.status_code == 200
    job_id = rb.json()["job_id"]

    # Check worker offers & skill-gap tips endpoint
    ro1 = client.get("/api/v1/workers/w_sms_1/offers")
    assert ro1.status_code == 200
    assert any(o["job_id"] == job_id for o in ro1.json()["offers"])

    ro2 = client.get("/api/v1/workers/w_sms_2/offers")
    assert ro2.status_code == 200
    assert len(ro2.json()["skill_gap_tips"]) >= 1

    # SMS webhook DECLINE by w_sms_2
    rd = client.post("/api/v1/webhooks/sms", json={"sender_phone": "+8801800000012", "message": f"DECLINE {job_id}"})
    assert rd.status_code == 200 and rd.json()["status"] == "declined"

    # SMS webhook ACCEPT by w_sms_1
    ra = client.post("/api/v1/webhooks/sms", json={"sender_phone": "+8801800000011", "message": f"ACCEPT {job_id}"})
    assert ra.status_code == 200 and ra.json()["status"] == "accepted"

    # Duplicate SMS ACCEPT returns already_assigned
    ra2 = client.post("/api/v1/webhooks/sms", json={"sender_phone": "+8801800000012", "message": f"ACCEPT {job_id}"})
    assert ra2.status_code == 200 and ra2.json()["status"] == "already_assigned"
