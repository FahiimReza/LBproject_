import numpy as np

from app.guardrail.rules import compute_fair_wage_band, compute_guardrail, has_advance_fee_scam_signal
from app.matching.ranker import bayesian_beta_reliability, score_candidate
from app.matching.spatial import haversine_distance_km
from app.nlp.calibration import apply_temperature_scaling
from app.nlp.normalize import extract_text_wage, normalize_banglish


def test_normalizer_handles_diacritics_and_devanagari():
    assert "rajmistri" in normalize_banglish("राजमिस्त्री লাগবে")
    assert "mohakhali" in normalize_banglish("mōhākhāli")


def test_wage_parser_bangla_and_english():
    assert extract_text_wage("জরুরি কাজ আছে ১২০০ টাকা") == 1200.0
    assert extract_text_wage("mistri lagbe 1500 tk din") == 1500.0
    assert extract_text_wage("no wage mentioned here") is None


def test_guardrail_scam_signals_and_fair_band():
    assert not has_advance_fee_scam_signal("office clean, bkash e payment dibo")
    assert not has_advance_fee_scam_signal("washing machine spinning problem")
    assert has_advance_fee_scam_signal("bkash 500 tk age pathan advance fee")
    assert has_advance_fee_scam_signal("বিকাশে অগ্রিম টাকা পাঠান")

    low, high, med = compute_fair_wage_band("masonry", wage_idx=1.0)
    assert low == 850 and high == 2500 and med == 1550.0

    g_high = compute_guardrail("raj mistri lagbe", "masonry", 9000, None, 23.79, 90.41, low, high)
    assert "above_fair_band" in g_high["flags"]
    assert g_high["verdict"] != "legitimate"


def test_spatial_distance_symmetry_and_zero():
    assert abs(haversine_distance_km(23.79, 90.41, 23.79, 90.41)) < 1e-6
    d1 = haversine_distance_km(23.8069, 90.3687, 23.7556, 90.3762)
    d2 = haversine_distance_km(23.7556, 90.3762, 23.8069, 90.3687)
    assert 5.5 <= d1 <= 6.0
    assert abs(d1 - d2) < 1e-6


def test_temperature_scaling_flattens_logits():
    log_p = np.array([-0.05, -3.5, -5.0])
    sharp = apply_temperature_scaling(log_p, 1.0)
    flat = apply_temperature_scaling(log_p, 3.5)
    assert sharp[0] > flat[0]
    assert abs(float(flat.sum()) - 1.0) < 1e-6


def test_bayesian_reliability_and_ranker_scoring():
    high_s, high_state = bayesian_beta_reliability(0.95, 40)
    low_s, low_state = bayesian_beta_reliability(0.30, 20)
    assert high_s > low_s
    assert high_state == "high_reliability"
    assert low_state == "at_risk"

    fit, acc, comb = score_candidate(
        offered_wage=1300.0,
        expected_daily_wage=1300.0,
        distance_km=1.2,
        commute_min=10.0,
        wage_per_km=1000.0,
        confidence=0.9,
        trade_prob=0.9,
        trade_match=True,
        legitimacy_score=0.95,
        is_flagged_scam=False,
        rel_score=high_s,
    )
    assert 0.0 <= fit <= 1.0
    assert 0.0 <= acc <= 1.0
    assert 0.0 <= comb <= 1.0
