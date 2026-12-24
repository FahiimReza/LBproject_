"""Backward-compatible entrypoint delegating to the modular `app` package."""
from app.main import app, create_app

__all__ = ["app", "create_app"]
