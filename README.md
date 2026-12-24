# LABOR-HUB — Dhaka Informal-Sector Voice-First Job Matching

A modular FastAPI backend and split-role web PWA for transcribing Dhaka Bangla/Banglish/English job requests, classifying trades with uncertainty gating (`unclear` + quick-tap clarification), running fair-wage & fraud guardrails, spatially matching nearby workers, and managing the full job lifecycle (`posted → offered → accepted → started → completed → rated`).

> **Status:** Research & engineering prototype with production-ready backend foundations, CI, Docker/PostGIS/Redis config, and offline pilot/retraining pipelines. **Real Dhaka pilot data collection (Phase 3/4) is pending.**

---

## Screenshots

### Mobile PWAs — Employer (Match & Clarification) & Worker (OTP Login)
| Employer PWA — Clear Job Match (`/`) | Employer PWA — `unclear` Clarification (`/`) | Worker Offer PWA (`/worker`) |
|---|---|---|
| ![Employer PWA Match](docs/screenshots/new_employer_pwa_match.png) | ![Employer PWA Clarification](docs/screenshots/new_employer_pwa_clarify.png) | ![Worker Offer PWA](docs/screenshots/new_worker_pwa.png) |

### Test Cases — Bangla, English, Banglish, Legit vs. Scam & Wage Warnings
| Bangla (`bn`) — Legit (`প্লাম্বিং 100%`) | English (`en`) — Legit (`ইলেকট্রিক্যাল 100%`) | Banglish (`rom`) — Legit bKash (`ক্লিনিং 97%`) |
|---|---|---|
| ![Bangla Legit Case](docs/screenshots/case_bn_legit.png) | ![English Legit Case](docs/screenshots/case_en_legit.png) | ![Banglish bKash Legit Case](docs/screenshots/case_banglish_bkash_legit.png) |

| Scam / Advance Fee — **`উচ্চ ঝুঁকি`** + Chips | Above-Market Wage (`9000 tk`) — **`উচ্চ ঝুঁকি`** | Below-Market Wage (`300 tk`) — **`উচ্চ ঝুঁকি`** |
|---|---|---|
| ![Scam High Risk Case](docs/screenshots/case_scam_high_risk.png) | ![Above Market Wage Case](docs/screenshots/case_wage_above_caution.png) | ![Below Market Wage Case](docs/screenshots/case_wage_below_caution.png) |

### Admin Telemetry & Explainability Console (`/admin`)
![Admin Telemetry Console](docs/screenshots/new_admin_console.png)

---

## Architecture & Repository Layout

```text
LBproject/
├── app/
│   ├── config.py                # pydantic-settings configuration
│   ├── logging_utils.py         # Structured JSON logging + X-Request-ID
│   ├── main.py                  # FastAPI app factory & middleware
│   ├── api/                     # Routes, schemas, webhooks, admin exports
│   ├── auth/                    # Phone-number OTP auth (employer/worker/admin)
│   ├── cache/                   # Redis store (locks, state, rate limit) + memory fallback
│   ├── db/                      # SQLAlchemy models, PostGIS SQL migrations, repo
│   ├── nlp/                     # Normalizer, cues, negation, calibration, classifier
│   ├── guardrail/               # Non-circular WAGE_PRIORS band & scam-intent rules
│   ├── matching/                # Spatial filter (ST_DWithin/Haversine), ranker, skill gap
│   └── asr/                     # Whisper service (bn lock, 15 MB cap, threadpool)
├── web/
│   ├── employer/index.html      # Bangla-first Employer PWA (/)
│   ├── worker/index.html        # Worker Offer PWA (/worker)
│   ├── manifest.webmanifest     # PWA manifest
│   └── sw.js                    # Service worker shell
├── scripts/                     # Training, eval_real, ablation, offline Qwen labeler
├── tests/                       # Unit, regression, adversarial, lifecycle, scale tests
├── docs/screenshots/            # Project screenshots
├── .github/workflows/ci.yml     # GitHub Actions (ruff, mypy, pytest)
├── Dockerfile
├── docker-compose.yml           # PostGIS 16 + Redis 7 + API
├── requirements.txt
├── .env.example
├── metrics.json                 # Real reproducible metrics (served by /api/v1/metrics)
└── index.html                   # Admin / telemetry debug console (/admin)
```

---

## Quickstart (Local, Zero-Docker)

```powershell
# 0. Clone the repository
git clone https://github.com/FahiimReza/LBproject_.git
cd LBproject_

# 1. Create and activate virtual environment (Windows PowerShell)
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# 2. Install dependencies
pip install -r requirements.txt

# 3. Copy environment template
Copy-Item .env.example .env

# 4. Run the API & PWAs
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

| Interface | URL |
|---|---|
| Employer PWA (Bangla-first) | http://127.0.0.1:8000/ |
| Worker Offer PWA | http://127.0.0.1:8000/worker |
| Admin Telemetry Console | http://127.0.0.1:8000/admin |
| Interactive API Docs (Swagger) | http://127.0.0.1:8000/docs |

By default, local runs use SQLite (`labor_hub.db`) and an in-memory Redis fallback so you can run immediately without Docker.

---

## Quickstart (Docker: PostgreSQL + PostGIS + Redis)

```bash
docker compose up -d
```

This starts `postgis/postgis:16-3.4` (with `app/db/migrations/001_init_postgis.sql` applied automatically), `redis:7-alpine`, and the FastAPI container on port `8000`.

---

## Honest Evaluation Metrics (from `metrics.json`)

All numbers below are generated by `scripts/train_nb_with_unclear.py` using a strict **zero-leakage 3-way `StratifiedGroupKFold(n_splits=10)`** (fold 0 = test, fold 1 = val, folds 2..9 = train), with hyperparameter tuning and temperature calibration fitted on **val only** and evaluated **once** on **test**:

| Metric | Value | Notes |
|---|---|---|
| **11-class Test Macro-F1** (incl. `unclear`) | **`0.7931`** | Up from `0.6471` (10-class zero-leakage) |
| **`unclear` class F1** | **`0.9574`** | Precision `1.0000`, Recall `0.9183` (526 OOD test rows) |
| **Temperature Calibration (`T`)** | **`2.4586`** | Fit on validation fold only |
| **Brier Score (before → after)** | `0.3409 → 0.3012` | Lower is better |
| **ECE (before → after)** | `0.1291 → 0.0404` | 3.2× reduction in calibration error |
| **Adversarial Matrix (`41` cases)** | **`38 / 41 (92.7%)`** | Up from `28 / 41 (68.3%)` baseline |

> **Honesty note:** Previous prototype metrics (e.g., `0.9997` F1 and `1.0000` guardrail AUC) were inflated by template leakage and circular synthetic scam rules. Guardrail and ranker production metrics are withheld until real pilot data is collected (see `scripts/eval_real.py` and `scripts/train_ranker_lambdarank.py`).

### Remaining Known Adversarial Gaps (3 / 41)
- `wasing mashin problem urgent` → `electrical` (needs phonetic-typo-augmented BanglishBERT retraining)
- `bathroom tiles lagabo ar deyal rong korbo` → `multi_trade=False` (`tile` vs plural `tiles` in lexicon)
- `grill welding korbo ar dorja repair lagbe` → `multi_trade=False` (`door` vs Banglish `dorja` in lexicon)

---

## Large Datasets & Optional Weights

Heavy datasets and large neural weights are excluded from Git blobs so clones stay fast.

### Download Model Checkpoints (Google Drive)
Download **`whisper-banspeech-dhaka-slang-final/`** (~922 MB) and **`banglishbert_trade/`** (~422 MB) from:
**[LABOR-HUB Model Checkpoints (Google Drive)](https://drive.google.com/drive/folders/1puMU5tNV7TCGvQQzQBKJkHRHn7k7wW3g?usp=sharing)**

Place them directly inside `checkpoints/` so your layout matches:

```text
LBproject/
└── checkpoints/
    ├── whisper-banspeech-dhaka-slang-final/   ← from Drive (includes config.json with "use_cache": true)
    │   ├── config.json
    │   ├── generation_config.json
    │   ├── model.safetensors
    │   ├── processor_config.json
    │   ├── tokenizer.json
    │   └── tokenizer_config.json
    ├── banglishbert_trade/                    ← from Drive
    │   ├── config.json
    │   ├── model.safetensors
    │   ├── tokenizer.json
    │   └── tokenizer_config.json
    ├── local_llm/                             ← optional (download via: python snapshot_download.py)
    ├── tfidf_nb_trade/                        ← already in Git
    ├── gbdt_dual_objective_ranker.joblib      ← already in Git
    ├── lgbm_fraud_guardrail.joblib            ← already in Git
    └── skill_gap_recommender.joblib           ← already in Git
```

Once placed there, the app detects them automatically (Whisper loads on the first audio upload with `"bn"` forced at inference; BanglishBERT lazy-loads on low-confidence text).

- **Optional offline LLM (`local_llm/`, ~5.9 GB `Qwen2.5-3B-Instruct`):** skip Drive and download straight from Hugging Face with `python snapshot_download.py` (used **strictly offline** via `scripts/offline_qwen_labeler.py`).
- **Large Datasets:** keep `dhaka_trade_dataset_2m_full.csv` (~299 MB, SHA-256: `046f2848436c4e2e4f76e424875ace7bb3cbcfc5b73714eb4b3e22e65921c01f`) and `dhaka_trade_dataset_2m_part{1..4}of4.csv.gz` + `*_meta.csv` locally in the repo root for retraining.
- **Regenerate calibrated NB:** `python scripts/train_nb_with_unclear.py` refreshes `checkpoints/tfidf_nb_trade/` and `metrics.json`.

---

## Verification

```powershell
python -m pytest -v --tb=short
python -m ruff check app tests scripts
python -m mypy app/
```

To run the optional mobile-viewport Playwright smoke test (`390×844`):
```powershell
pip install playwright
playwright install chromium
python tests/e2e_playwright_smoke.py
```

## License
MIT
