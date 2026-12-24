import json
import threading
import time
from typing import Any, Dict, List, Optional

from app.config import settings


class StateStore:
    """Uses Redis when REDIS_URL is configured and reachable; otherwise thread-safe memory."""

    def __init__(self, redis_url: str = "") -> None:
        self._lock = threading.Lock()
        self._kv: Dict[str, tuple[str, float]] = {}
        self._rate_hits: Dict[str, List[float]] = {}
        self._redis: Any = None
        if redis_url:
            try:
                import redis

                client = redis.Redis.from_url(redis_url, decode_responses=True, socket_timeout=1.5)
                client.ping()
                self._redis = client
            except Exception:
                self._redis = None

    @property
    def backend(self) -> str:
        return "redis" if self._redis is not None else "memory"

    def set_json(self, key: str, value: Dict[str, Any], ttl_seconds: int = 3600) -> None:
        payload = json.dumps(value, ensure_ascii=False)
        if self._redis is not None:
            self._redis.setex(key, ttl_seconds, payload)
            return
        with self._lock:
            self._kv[key] = (payload, time.monotonic() + ttl_seconds)

    def get_json(self, key: str) -> Optional[Dict[str, Any]]:
        if self._redis is not None:
            raw = self._redis.get(key)
            return json.loads(raw) if raw else None
        with self._lock:
            entry = self._kv.get(key)
            if not entry:
                return None
            payload, expires_at = entry
            if time.monotonic() > expires_at:
                self._kv.pop(key, None)
                return None
            return json.loads(payload)

    def delete(self, key: str) -> None:
        if self._redis is not None:
            self._redis.delete(key)
            return
        with self._lock:
            self._kv.pop(key, None)

    def acquire_lock(self, key: str, ttl_seconds: int = 10) -> bool:
        if self._redis is not None:
            return bool(self._redis.set(key, "1", nx=True, ex=ttl_seconds))
        with self._lock:
            now = time.monotonic()
            entry = self._kv.get(key)
            if entry and now <= entry[1]:
                return False
            self._kv[key] = ("1", now + ttl_seconds)
            return True

    def release_lock(self, key: str) -> None:
        self.delete(key)

    def allow_request(self, client_key: str, limit: int, window_seconds: int) -> bool:
        if self._redis is not None:
            rkey = f"rl:{client_key}:{int(time.time() // window_seconds)}"
            count = self._redis.incr(rkey)
            if count == 1:
                self._redis.expire(rkey, window_seconds)
            return int(count) <= limit
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            hits = [t for t in self._rate_hits.get(client_key, []) if t >= cutoff]
            if len(hits) >= limit:
                self._rate_hits[client_key] = hits
                return False
            hits.append(now)
            self._rate_hits[client_key] = hits
            return True


state_store = StateStore(settings.redis_url)
