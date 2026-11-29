"""Redis-backed distributed locks, progress caching, and background task coordination with graceful fallback."""
import json
import threading
from typing import Any, Callable, Dict, Optional
from fastapi import BackgroundTasks
from app.core.config import settings
from app.core.logging_config import logger

_local_locks: set[str] = set()
_local_lock_mutex = threading.Lock()


def _get_redis_client():
    if not settings.REDIS_URL:
        return None
    try:
        import redis
        return redis.Redis.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=1.5)
    except Exception:
        return None


def check_redis_health() -> str:
    """Return 'unconfigured', 'healthy', or 'unhealthy'."""
    if not settings.REDIS_URL:
        return "unconfigured"
    client = _get_redis_client()
    if client is None:
        return "unhealthy"
    try:
        client.ping()
        return "healthy"
    except Exception:
        return "unhealthy"
    finally:
        try:
            client.close()
        except Exception:
            pass


def acquire_job_lock(lock_key: str, ttl_seconds: int = 300) -> bool:
    """Acquire a distributed lock via Redis when available, or process-local mutex."""
    client = _get_redis_client()
    if client is not None:
        try:
            acquired = bool(client.set(f"sg:lock:{lock_key}", "1", nx=True, ex=ttl_seconds))
            return acquired
        except Exception as exc:
            logger.warning("Redis lock fallback to local mutex", extra={"error": str(exc)[:80]})
        finally:
            try:
                client.close()
            except Exception:
                pass

    with _local_lock_mutex:
        if lock_key in _local_locks:
            return False
        _local_locks.add(lock_key)
        return True


def release_job_lock(lock_key: str) -> None:
    """Release distributed or local job lock."""
    client = _get_redis_client()
    if client is not None:
        try:
            client.delete(f"sg:lock:{lock_key}")
        except Exception:
            pass
        finally:
            try:
                client.close()
            except Exception:
                pass

    with _local_lock_mutex:
        _local_locks.discard(lock_key)


def publish_job_progress(job_key: str, payload: Dict[str, Any]) -> None:
    """Cache latest processing stage in Redis when configured."""
    client = _get_redis_client()
    if client is None:
        return
    try:
        serialized = json.dumps(payload)
        client.setex(f"sg:progress:{job_key}", 600, serialized)
        client.publish(f"sg:events:{job_key}", serialized)
    except Exception:
        pass
    finally:
        try:
            client.close()
        except Exception:
            pass


def enqueue_background_task(
    background_tasks: BackgroundTasks,
    func: Callable[..., Any],
    *args: Any,
    job_name: Optional[str] = None,
    **kwargs: Any,
) -> None:
    """Schedule task via FastAPI BackgroundTasks (with Redis telemetry/locking when configured)."""
    if job_name and settings.REDIS_URL:
        publish_job_progress(job_name, {"status": "queued", "progress": 10})
    background_tasks.add_task(func, *args, **kwargs)
