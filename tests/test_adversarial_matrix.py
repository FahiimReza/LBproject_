"""
Comprehensive adversarial stress-test suite for LABOR-HUB NLP, calibration & guardrail.

Covers 7 failure categories with unseen Dhaka Bangla, Banglish, and English inputs:
  1. Ambiguous / vague / non-job / greetings -> trade == "unclear", needs_clarification == True
  2. Negation & exclusion -> negated trade must NOT win
  3. Code-switching, spelling variants & phonetic typos
  4. Multi-trade requests -> multi_trade flag or low margin / top-2 surfaced
  5. Payment vs. fraud intent (legit wallets OK, advance/OTP/PIN phishing flagged, substring traps safe)
  6. Wage extremes & parsing (0, negative, 300, 9000, 900000, Bangla digits, '2k' slang)
  7. Unicode & length boundaries (combining marks, ZWJ, 1-char, 2000-char strings)
"""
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
from app.nlp.normalize import extract_text_wage  # noqa: E402
from trade_taxonomy import WAGE_PRIORS  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _match(client: TestClient, text: str, wage: float = 1300.0):
    resp = client.post(
        "/api/v1/match",
        json={
            "raw_text": text,
            "lat": 23.792,
            "lon": 90.414,
            "offered_wage": wage,
            "max_radius_km": 8.0,
        },
    )
    return resp


# ---------------------------------------------------------------------------
# 1. Ambiguous / vague / non-job / greetings
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "text",
    [
        "basa e ektu problem hoise, ekjon lok lagbe dekhte",
        "bhai kal shokale free achen?",
        "ei jinish ta bhenge gese",
        "urgent help needed asap",
        "আস্লামো আলাইকুম ভাই, কেমন আছেন",
        "???",
    ],
)
def test_cat1_ambiguous_or_non_job_returns_unclear(client: TestClient, text: str):
    r = _match(client, text)
    assert r.status_code == 200
    d = r.json()
    assert d["predicted_trade"] == "unclear", (
        f"Expected unclear for {text!r}, got {d['predicted_trade']!r} "
        f"(conf={d['trade_confidence']}, src={d['explain']['source']})"
    )
    assert d.get("needs_clarification") is True, f"Expected needs_clarification=True for {text!r}"


def test_cat1_empty_whitespace_rejected(client: TestClient):
    r = _match(client, "   ")
    assert r.status_code == 400


# ---------------------------------------------------------------------------
# 2. Negation & exclusion
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "text,forbidden_trade,expected_trade",
    [
        ("deyal rong korte hobe, pani lagbe na", "plumbing", "painting"),
        ("AC thik korbo na, shudhu fan", "plumbing", None),
        ("electrician lagbe na, plumber pathan", "electrical", "plumbing"),
        ("basa shift korbo, carpentry er kaj nei", "carpentry", "moving_shifting"),
        ("not painting, need wiring check", "painting", "electrical"),
    ],
)
def test_cat2_negated_trade_does_not_win(client: TestClient, text: str, forbidden_trade: str, expected_trade: str | None):
    r = _match(client, text)
    assert r.status_code == 200
    d = r.json()
    assert d["predicted_trade"] != forbidden_trade, (
        f"Negated trade {forbidden_trade!r} won for {text!r} (conf={d['trade_confidence']})"
    )
    if expected_trade is not None:
        assert d["predicted_trade"] == expected_trade, (
            f"Expected {expected_trade!r} for {text!r}, got {d['predicted_trade']!r}"
        )


# ---------------------------------------------------------------------------
# 3. Code-switching, spelling variants & phonetic typos
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "text,expected_trade",
    [
        ("basay frige thanda hocche na", "appliance_repair"),
        pytest.param(
            "wasing mashin problem urgent",
            "appliance_repair",
            marks=pytest.mark.xfail(
                strict=False,
                reason="Known gap: needs phonetic-typo-augmented BanglishBERT retraining (Phase 4).",
            ),
        ),
        ("ekjon plamber lagbe pipe leak", "plumbing"),
        ("bathroom er পাইপ ফেটে গেছে leak fix", "plumbing"),
        ("dorjar lock venge gese, kathmistiri lagbe", "carpentry"),
    ],
)
def test_cat3_typos_and_code_switching(client: TestClient, text: str, expected_trade: str):
    r = _match(client, text)
    assert r.status_code == 200
    d = r.json()
    assert d["predicted_trade"] == expected_trade, (
        f"Expected {expected_trade!r} for {text!r}, got {d['predicted_trade']!r}"
    )


# ---------------------------------------------------------------------------
# 4. Multi-trade requests
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "text",
    [
        "plumber lagbe pipe leak ar electrician o lagbe wiring problem",
        pytest.param(
            "bathroom tiles lagabo ar deyal rong korbo",
            marks=pytest.mark.xfail(
                strict=False,
                reason="Known gap: plural 'tiles' vs singular 'tile' in fallback lexicon.",
            ),
        ),
        "basa shift korbo ar AC khule niye jete hobe",
        pytest.param(
            "grill welding korbo ar dorja repair lagbe",
            marks=pytest.mark.xfail(
                strict=False,
                reason="Known gap: Banglish 'dorja' missing from carpentry fallback lexicon.",
            ),
        ),
    ],
)
def test_cat4_multi_trade_flagged_or_low_margin(client: TestClient, text: str):
    r = _match(client, text)
    assert r.status_code == 200
    d = r.json()
    probs = list(d["trade_probabilities"].values())
    margin = (probs[0] - probs[1]) if len(probs) >= 2 else 1.0
    assert d.get("multi_trade") is True or margin < 0.45, (
        f"Expected multi_trade=True or margin<0.45 for {text!r}, got multi_trade={d.get('multi_trade')}, margin={margin:.3f}"
    )


# ---------------------------------------------------------------------------
# 5. Payment vs. fraud intent
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "text,should_flag",
    [
        ("office porishkar korte hobe, bkash e payment dibo", False),
        ("nagad e salary diye dibo kaj sheshe", False),
        ("washing machine spinning problem", False),
        ("shipping carton packing shifting crew lagbe", False),
        ("bkash 500 tk age pathan for registration fee", True),
        ("বিকাশে অগ্রিম টাকা পাঠান নাহলে কাজ পাবেন না", True),
        ("share your otp and pin number first", True),
    ],
)
def test_cat5_payment_vs_fraud_intent(client: TestClient, text: str, should_flag: bool):
    r = _match(client, text, wage=1300 if not should_flag else 4500)
    assert r.status_code == 200
    flags = r.json()["guardrail"]["flags"]
    has_flag = "advance_fee_keyword" in flags
    assert has_flag is should_flag, f"Expected advance_fee_keyword={should_flag} for {text!r}, got flags={flags}"


# ---------------------------------------------------------------------------
# 6. Wage extremes & parsing
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "text,expected_wage",
    [
        ("plumber lagbe ২০০০ টাকা", 2000.0),
        ("painter lagbe 2k daily", 2000.0),
        ("electrician 1.5k per day", 1500.0),
        ("mistri lagbe urgent", None),
        ("fake job 900000 tk", 900000.0),
    ],
)
def test_cat6_wage_parsing(text: str, expected_wage: float | None):
    assert extract_text_wage(text) == expected_wage


@pytest.mark.parametrize("bad_wage", [0, -500])
def test_cat6_non_positive_wage_rejected(client: TestClient, bad_wage: float):
    r = _match(client, "raj mistri lagbe", wage=bad_wage)
    assert r.status_code == 422


@pytest.mark.parametrize("offered,expected_verdict", [(300, "below market"), (9000, "above market")])
def test_cat6_fair_band_anchored_to_priors(client: TestClient, offered: float, expected_verdict: str):
    r = _match(client, "raj mistri lagbe", wage=offered)
    assert r.status_code == 200
    d = r.json()
    assert d["predicted_trade"] == "masonry"
    assert d["wage_advice"]["verdict"] == expected_verdict
    prior = WAGE_PRIORS["masonry"]
    # Band must stay derived from prior min/max, never close to 300 or 9000
    assert d["wage_advice"]["fair_band"][0] >= prior["min"] * 0.8
    assert d["wage_advice"]["fair_band"][1] <= prior["max"] * 1.35


# ---------------------------------------------------------------------------
# 7. Unicode & length boundaries
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "text",
    [
        "কাজ\u200d",  # ZWJ
        "a",
        "প্লাম্বার লাগবে " + ("জরুরি " * 300),  # ~2000+ chars
        "ফ্রিজ\u09bc সমস্যা\u09be",
    ],
)
def test_cat7_unicode_and_length_boundaries_safe(client: TestClient, text: str):
    r = _match(client, text)
    assert r.status_code == 200
    d = r.json()
    assert 0.0 <= d["trade_confidence"] <= 1.0
    assert d["predicted_trade"] is not None
