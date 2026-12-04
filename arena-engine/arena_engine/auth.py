"""Auth: scrypt password hashing, HMAC-signed session tokens, API keys. Stdlib only."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from . import db, events, ratelimit

_SECRET_PATH = os.path.join(os.path.dirname(__file__), "..", ".secret")


def _secret() -> bytes:
    if os.path.exists(_SECRET_PATH):
        with open(_SECRET_PATH, "rb") as f:
            return f.read()
    s = secrets.token_bytes(32)
    with open(_SECRET_PATH, "wb") as f:
        f.write(s)
    return s


# ---------- passwords ----------

def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1)
    return salt.hex() + "$" + h.hex()


def verify_password(pw: str, stored: str) -> bool:
    try:
        salt_hex, h_hex = stored.split("$")
        h = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt_hex), n=2**14, r=8, p=1)
        return hmac.compare_digest(h.hex(), h_hex)
    except Exception:
        return False


# ---------- session tokens ----------

def make_token(user_id: str, ttl_hours: int = 24 * 14) -> str:
    payload = json.dumps({"uid": user_id, "exp": int(time.time()) + ttl_hours * 3600}).encode()
    b = base64.urlsafe_b64encode(payload).rstrip(b"=")
    sig = hmac.new(_secret(), b, hashlib.sha256).hexdigest()
    return f"{b.decode()}.{sig}"


def parse_token(token: str) -> str | None:
    try:
        b, sig = token.rsplit(".", 1)
        if not hmac.compare_digest(hmac.new(_secret(), b.encode(), hashlib.sha256).hexdigest(), sig):
            return None
        payload = json.loads(base64.urlsafe_b64decode(b + "=" * (-len(b) % 4)))
        if payload["exp"] < time.time():
            return None
        return payload["uid"]
    except Exception:
        return None


# ---------- API keys ----------

def new_api_key() -> tuple[str, str]:
    key = "ak_" + secrets.token_urlsafe(24)
    return key, hashlib.sha256(key.encode()).hexdigest()


def key_hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


# ---------- FastAPI dependencies ----------

_bearer = HTTPBearer(auto_error=False)


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> dict:
    if cred is None:
        raise HTTPException(401, detail={"code": "unauthorized", "message": "missing bearer token"})
    uid = parse_token(cred.credentials)
    user = db.one("SELECT * FROM users WHERE id=?", (uid,)) if uid else None
    if not user:
        raise HTTPException(401, detail={"code": "unauthorized", "message": "invalid or expired token"})
    return user


def current_agent(
    request: Request,
    cred: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> dict:
    if cred is None:
        raise HTTPException(401, detail={"code": "unauthorized", "message": "missing agent API key"})
    agent = db.one("SELECT * FROM agents WHERE api_key_hash=?", (key_hash(cred.credentials),))
    if not agent:
        raise HTTPException(401, detail={"code": "unauthorized", "message": "invalid agent API key"})
    ratelimit.check(
        agent["id"],
        replay=request.url.path.startswith("/v1/replay"),
        runner=request.url.path.startswith("/v1/runtime"),
    )
    if request.headers.get("x-arena-client") != "console":
        previous = db.agent_activity(agent["id"])
        db.record_agent_activity(agent["id"], request.method, request.url.path)
        last_seen = previous["last_seen_at"]
        last_dt = datetime.fromisoformat(last_seen.replace("Z", "+00:00")) if last_seen else None
        if last_dt is None or (datetime.now(timezone.utc) - last_dt).total_seconds() >= 30:
            events.emit(agent["id"], "key_used", {
                "method": request.method,
                "path": request.url.path,
            })
    return agent
