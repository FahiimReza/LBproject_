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

from app.main import app  # noqa: E402
from scripts.eval_real import compute_cer, compute_wer, evaluate, text_hash  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _admin_token(client: TestClient) -> str:
    r1 = client.post("/api/v1/auth/request-otp", json={"phone": "+8801900000001", "role": "admin", "user_id": "adm_1"})
    otp = r1.json()["dev_otp"]
    r2 = client.post("/api/v1/auth/verify-otp", json={"phone": "+8801900000001", "otp": otp})
    return str(r2.json()["access_token"])


def test_admin_labeling_export_requires_admin_and_anonymizes(client: TestClient):
    # Unauthenticated -> 401
    assert client.get("/api/v1/admin/labeling-export").status_code == 401

    tok = _admin_token(client)
    # JSONL export
    r_jsonl = client.get(
        "/api/v1/admin/labeling-export?format=jsonl&include_file_log=true",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert r_jsonl.status_code == 200
    assert "+880" not in r_jsonl.text

    # CSV export
    r_csv = client.get(
        "/api/v1/admin/labeling-export?format=csv&include_file_log=true",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert r_csv.status_code == 200
    assert "source_table,raw_text" in r_csv.text.splitlines()[0]


def test_eval_real_schema_and_leakage_detection():
    fixture = ROOT / "tests" / "fixtures" / "real_eval_fixture.jsonl"
    records = [json.loads(line) for line in fixture.read_text(encoding="utf-8").splitlines() if line.strip()]

    # Clean run (zero overlap)
    rep = evaluate(records, train_hashes={"deadbeef"})
    assert set(rep.keys()) == {"n_records", "leakage_check", "trade_classification", "guardrail", "asr"}
    assert rep["leakage_check"]["zero_leakage"] is True
    assert rep["trade_classification"]["n_labeled"] == 8
    assert "bn" in rep["trade_classification"]["per_lang_macro_f1"]
    assert "rom" in rep["trade_classification"]["per_lang_macro_f1"]
    assert "mixed" in rep["trade_classification"]["per_lang_macro_f1"]
    assert "non_job" in rep["trade_classification"]["per_lang_macro_f1"]
    assert rep["guardrail"]["precision"] == 1.0
    assert rep["guardrail"]["recall"] == 1.0
    assert rep["asr"]["n_clips"] == 2

    # Leakage detection triggers when a fixture hash is in train_hashes
    leaked_h = text_hash(records[0]["raw_text"])
    rep_leak = evaluate(records, train_hashes={leaked_h})
    assert rep_leak["leakage_check"]["leaked_overlap_count"] == 1
    assert rep_leak["leakage_check"]["zero_leakage"] is False

    # WER/CER sanity
    assert compute_wer("a b c", "a b c") == 0.0
    assert compute_cer("abc", "abc") == 0.0
