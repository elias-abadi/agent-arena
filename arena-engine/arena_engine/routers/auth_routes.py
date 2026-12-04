"""Dashboard authentication."""

from __future__ import annotations
import re
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from .. import auth, db, ratelimit

router = APIRouter(prefix="/v1/auth", tags=["auth"])

MAX_EMAIL = 254
MAX_PASSWORD = 200  # scrypt cost is per byte — cap to keep hashing cheap


def _guard(request: Request, email: str, password: str) -> None:
    ratelimit.check_auth(request.client.host if request.client else "unknown")
    if len(email) > MAX_EMAIL or len(password) > MAX_PASSWORD:
        raise HTTPException(
            422, detail={"code": "bad_credentials", "message": "email or password too long"}
        )


class RegisterBody(BaseModel):
    email: str
    password: str


class LoginBody(BaseModel):
    email: str
    password: str


@router.post("/register")
def register(body: RegisterBody, request: Request):
    _guard(request, body.email, body.password)
    email = body.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(
            422, detail={"code": "bad_email", "message": "invalid email"}
        )
    if len(body.password) < 8:
        raise HTTPException(
            422,
            detail={
                "code": "weak_password",
                "message": "password must be at least 8 chars",
            },
        )
    if db.one("SELECT id FROM users WHERE email=?", (email,)):
        raise HTTPException(
            409, detail={"code": "email_taken", "message": "email already registered"}
        )
    uid = db.new_id("us")
    db.execute(
        "INSERT INTO users (id,email,pw_hash,created_at) VALUES (?,?,?,?)",
        (uid, email, auth.hash_password(body.password), db.utcnow()),
    )
    return {"token": auth.make_token(uid)}


@router.post("/login")
def login(body: LoginBody, request: Request):
    _guard(request, body.email, body.password)
    user = db.one("SELECT * FROM users WHERE email=?", (body.email.strip().lower(),))
    if not user or not auth.verify_password(body.password, user["pw_hash"]):
        raise HTTPException(
            401,
            detail={"code": "bad_credentials", "message": "wrong email or password"},
        )
    return {"token": auth.make_token(user["id"])}
