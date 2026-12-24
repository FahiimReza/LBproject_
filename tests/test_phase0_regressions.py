import json
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

os.environ["LOG_TRADE_EDGE_CASES"] = "0"

import main  # noqa: E402

SAMPLE_CANDIDATES = [
    {"worker_id": "w_plumb", "primary_trade": "plumbing", "lat": 23.795, "lon": 90.412, "completion_rate": 0.94, "completed_jobs": 25, "expected_daily_wage": 1300},
    {"worker_id": "w_elec", "primary_trade": "electrical", "lat": 23.790, "lon": 90.415, "completion_rate": 0.91, "completed_jobs": 18, "expected_daily_wage": 1450},
    {"worker_id": "w_clean", "primary_trade": "cleaning_sanitation", "lat": 23.792, "lon": 90.409, "completion_rate": 0.40, "completed_jobs": 5, "expected_daily_wage": 1150},
]


@pytest.fixture(scope="module")
def client():
    with TestClient(main.app) as c:
        yield c


def _match(client: TestClient, raw_text: str, offered_wage: float = 1200.0):
    resp = client.post(
        "/api/v1/match",
        json={
            "raw_text": raw_text,
            "lat": 23.792,
            "lon": 90.414,
            "offered_wage": offered_wage,
            "candidates": SAMPLE_CANDIDATES,
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_negated_plumbing_does_not_override_painting(client):
    d = _match(client, "deyal rong korte hobe, pani lagbe na", offered_wage=1300)
    assert d["predicted_trade"] == "painting", f"Got {d['predicted_trade']} via {d['explain']['source']}"


def test_basa_bodol_routes_to_moving_not_carpentry(client):
    d = _match(client, "basa bodol korbo, furniture niye jete hobe", offered_wage=1300)
    assert d["predicted_trade"] == "moving_shifting", f"Got {d['predicted_trade']} via {d['explain']['source']}"


def test_tv_fault_routes_to_appliance_repair(client):
    d = _match(client, "TV dekhay na, kharap hoye gese", offered_wage=1500)
    assert d["predicted_trade"] == "appliance_repair", f"Got {d['predicted_trade']} via {d['explain']['source']}"


def test_bkash_payment_without_advance_fee_is_not_flagged(client):
    d = _match(client, "office porishkar korte hobe, bkash e payment dibo", offered_wage=1200)
    assert "advance_fee_keyword" not in d["guardrail"]["flags"], d["guardrail"]
    assert d["guardrail"]["verdict"] != "high_risk", d["guardrail"]


def test_bkash_with_advance_fee_is_flagged(client):
    d = _match(client, "bkash 500 tk age pathan for advance registration fee", offered_wage=5000)
    assert "advance_fee_keyword" in d["guardrail"]["flags"], d["guardrail"]
    assert d["guardrail"]["verdict"] == "high_risk", d["guardrail"]


def test_washing_machine_spinning_not_flagged_for_pin(client):
    d = _match(client, "washing machine spinning problem", offered_wage=1500)
    assert "advance_fee_keyword" not in d["guardrail"]["flags"], d["guardrail"]


def test_fair_wage_band_not_circular_for_high_wage(client):
    d = _match(client, "raj mistri lagbe", offered_wage=9000)
    assert d["predicted_trade"] == "masonry"
    assert d["wage_advice"]["verdict"] == "above market", d["wage_advice"]
    assert "above_fair_band" in d["guardrail"]["flags"], d["guardrail"]
    assert d["guardrail"]["verdict"] != "legitimate", d["guardrail"]


def test_fair_wage_band_not_circular_for_low_wage(client):
    d = _match(client, "raj mistri lagbe", offered_wage=300)
    assert d["predicted_trade"] == "masonry"
    assert d["wage_advice"]["verdict"] == "below market", d["wage_advice"]
    assert "below_fair_band" in d["guardrail"]["flags"], d["guardrail"]
    assert d["guardrail"]["verdict"] != "legitimate", d["guardrail"]


def test_accept_job_requires_matching_worker_token(client):
    b_resp = client.post(
        "/api/v1/broadcast_job",
        json={
            "raw_text": "basay plumber lagbe, pipe leak",
            "lat": 23.792,
            "lon": 90.414,
            "offered_wage": 1300,
            "candidates": SAMPLE_CANDIDATES,
        },
    )
    assert b_resp.status_code == 200
    b = b_resp.json()
    job_id = b["job_id"]
    worker_id = b["broadcasted_recipients"][0]["worker_id"]
    tokens = b["worker_tokens"]
    valid_token = tokens[worker_id]

    # Missing token -> 401
    r_no_auth = client.post("/api/v1/accept_job", json={"job_id": job_id, "worker_id": worker_id})
    assert r_no_auth.status_code == 401

    # Wrong token -> 403
    r_bad_tok = client.post(
        "/api/v1/accept_job",
        json={"job_id": job_id, "worker_id": worker_id, "worker_token": "invalid-token"},
    )
    assert r_bad_tok.status_code == 403

    # Valid token for matching worker -> 200
    r_ok = client.post(
        "/api/v1/accept_job",
        json={"job_id": job_id, "worker_id": worker_id},
        headers={"Authorization": f"Bearer {valid_token}"},
    )
    assert r_ok.status_code == 200

    # Duplicate accept -> 409
    r_dup = client.post(
        "/api/v1/accept_job",
        json={"job_id": job_id, "worker_id": worker_id, "worker_token": valid_token},
    )
    assert r_dup.status_code == 409


def test_metrics_endpoint_matches_metrics_json(client):
    metrics_file = ROOT / "metrics.json"
    assert metrics_file.exists(), "metrics.json must be generated by train_step03_classifiers.py"
    expected = json.loads(metrics_file.read_text(encoding="utf-8"))
    resp = client.get("/api/v1/metrics")
    assert resp.status_code == 200
    assert resp.json() == expected


def test_reliability_uses_bayesian_beta_not_fake_hmm(client):
    d = _match(client, "plumber lagbe leak repair", offered_wage=1300)
    assert d["market_regime_method"] == "demand_index_heuristic"
    assert all(r["reliability_method"] == "bayesian_beta_wilson" for r in d["ranked_workers"])
