import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.promotion_gate import check_promotion_gate  # noqa: E402
from scripts.train_ranker_lambdarank import train_lambdarank  # noqa: E402
from scripts.train_reliability_and_fraud_real import fit_beta_prior  # noqa: E402


def test_promotion_gate_accepts_and_rejects():
    ok = check_promotion_gate(metric_name="macro_f1", candidate_score=0.78, baseline_score=0.72, higher_is_better=True)
    assert ok["promoted"] is True

    bad = check_promotion_gate(metric_name="macro_f1", candidate_score=0.70, baseline_score=0.72, higher_is_better=True)
    assert bad["promoted"] is False

    wer_ok = check_promotion_gate(metric_name="wer", candidate_score=0.18, baseline_score=0.25, higher_is_better=False)
    assert wer_ok["promoted"] is True


def test_lambdarank_trainer_runs_on_interaction_logs(tmp_path: Path):
    rng = np.random.default_rng(7)
    rows = []
    for j in range(15):
        for w in range(5):
            tm = float(w == 0)
            dist = float(rng.uniform(0.5, 10.0))
            wr = float(rng.uniform(0.7, 1.3))
            rel = float(rng.uniform(0.5, 0.98))
            legit = float(rng.uniform(0.6, 1.0))
            lbl = 3 if (tm == 1.0 and dist < 5.0) else (1 if tm == 1.0 else 0)
            rows.append({
                "job_id": f"j_{j}",
                "trade_match": tm,
                "distance_km": dist,
                "wage_ratio": wr,
                "reliability_score": rel,
                "legitimacy_score": legit,
                "label": lbl,
            })
    df = pd.DataFrame(rows)
    out = tmp_path / "lambdarank.joblib"
    summary = train_lambdarank(df, out)
    assert out.exists()
    assert 0.0 <= summary["baseline_hit_at_3"] <= 1.0
    assert 0.0 <= summary["lambdarank_hit_at_3"] <= 1.0


def test_empirical_beta_prior_fit():
    df = pd.DataFrame({"completed_jobs": [9, 8, 10, 6, 7], "total_jobs": [10, 10, 10, 10, 10]})
    prior = fit_beta_prior(df)
    assert prior["alpha"] > 0 and prior["beta"] > 0
    assert 0.7 <= prior["mean"] <= 0.9


def test_metrics_json_contains_ablation():
    mp = ROOT / "metrics.json"
    data = json.loads(mp.read_text(encoding="utf-8"))
    assert "ablation" in data
    assert "trade_ablation" in data["ablation"]
    assert "rules_only_macro_f1" in data["ablation"]["trade_ablation"]
    assert "hybrid_blend_macro_f1" in data["ablation"]["trade_ablation"]
