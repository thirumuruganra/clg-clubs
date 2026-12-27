import json
import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import Request

logger = logging.getLogger("security.audit")


def client_ip(request: Request) -> str:
    # Heroku's router appends the real client address, so only the last
    # entry is trustworthy. request.client.host is the first one, because
    # the Procfile runs uvicorn with --forwarded-allow-ips='*'.
    forwarded_for = request.headers.getlist("x-forwarded-for")
    if forwarded_for:
        return forwarded_for[-1].split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


def log_security_event(event: str, **fields: Any) -> None:
    """Write security audit event as structured JSON."""
    record = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "event": event,
        **fields,
    }
    logger.info(json.dumps(record, default=str))
