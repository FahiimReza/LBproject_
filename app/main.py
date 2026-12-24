import time
import uuid
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse

from app.api.routes import router
from app.cache.redis_store import state_store
from app.config import settings
from app.db.session import init_db
from app.logging_utils import logger, request_id_ctx


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    logger.info("LABOR-HUB started", extra={"extra_fields": {"version": settings.app_version}})
    yield


def create_app() -> FastAPI:
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )

    @application.middleware("http")
    async def request_context_middleware(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        req_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]
        token = request_id_ctx.set(req_id)
        t0 = time.perf_counter()
        try:
            client_ip = request.client.host if request.client else "unknown"
            if request.url.path.startswith("/api/") and not state_store.allow_request(
                client_ip, settings.rate_limit_requests, settings.rate_limit_window_seconds
            ):
                return JSONResponse(status_code=429, content={"detail": "Rate limit exceeded."})
            response = await call_next(request)
            response.headers["X-Request-ID"] = req_id
            logger.info(
                "http_request",
                extra={
                    "extra_fields": {
                        "method": request.method,
                        "path": request.url.path,
                        "status": response.status_code,
                        "latency_ms": round((time.perf_counter() - t0) * 1000, 2),
                    }
                },
            )
            return response
        finally:
            request_id_ctx.reset(token)

    application.include_router(router)
    return application


app = create_app()
