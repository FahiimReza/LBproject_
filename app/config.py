from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "LABOR-HUB // Modular ML Backend"
    app_version: str = "5.1.0-phase1"
    env: str = "development"

    # Paths
    base_dir: Path = BASE_DIR
    ckpt_dir: Path = BASE_DIR / "checkpoints"
    index_path: Path = BASE_DIR / "index.html"
    employer_ui_path: Path = BASE_DIR / "web" / "employer" / "index.html"
    worker_ui_path: Path = BASE_DIR / "web" / "worker" / "index.html"
    manifest_path: Path = BASE_DIR / "web" / "manifest.webmanifest"
    sw_path: Path = BASE_DIR / "web" / "sw.js"
    metrics_path: Path = BASE_DIR / "metrics.json"
    trade_edge_log_path: Path = BASE_DIR / "logs" / "trade_edge_cases.jsonl"

    # Database & Redis (PostgreSQL+PostGIS and Redis in production; SQLite/in-memory in dev/tests)
    database_url: str = f"sqlite:///{(BASE_DIR / 'labor_hub.db').as_posix()}"
    redis_url: str = ""

    # Auth & webhooks (change secrets in production!)
    secret_key: str = "dev-insecure-change-me-in-production"
    payment_webhook_secret: str = "dev-payment-webhook-secret"
    otp_ttl_seconds: int = 300
    token_ttl_seconds: int = 86_400
    dev_expose_otp: bool = True

    # Rate limiting
    rate_limit_requests: int = 200
    rate_limit_window_seconds: int = 60

    # ML thresholds
    top_k: int = 3
    low_conf_threshold: float = 0.50
    unclear_threshold: float = 0.35
    rule_override_conf_max: float = 0.60
    rule_override_margin_max: float = 0.15
    bert_blend_threshold: float = 0.75
    nb_blend_weight: float = 0.45

    # Whisper ASR
    whisper_fallback_model: str = "openai/whisper-small"
    whisper_force_language: str = "bn"
    max_audio_upload_bytes: int = 15 * 1024 * 1024

    # Edge logging
    log_trade_edge_cases: bool = True


settings = Settings()
