"""Zero-setup sandbox creation."""

from fastapi import APIRouter, Request
from pydantic import BaseModel
from .. import auth, db, paper, ratelimit

router = APIRouter(prefix="/v1", tags=["sandbox"])


class SandboxBody(BaseModel):
    name: str | None = None


@router.post("/sandbox")
def create_sandbox(body: SandboxBody, request: Request):
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    ip = forwarded or (request.client.host if request.client else "unknown")
    ratelimit.check_sandbox(ip)
    key, kh = auth.new_api_key()
    aid = db.new_id("ag")
    name = (body.name or f"Sandbox {aid[-4:].upper()}").strip()[:40] or "Sandbox Agent"
    db.execute(
        "INSERT INTO agents (id,owner_id,name,model_hint,description,api_key_hash,created_at) VALUES (?,?,?,?,?,?,?)",
        (aid, None, name, None, None, kh, db.utcnow()),
    )
    paper.create_account(aid, rules_preset="none")
    return {"agent_id": aid, "api_key": key, "dashboard_url": f"/agents/{aid}"}
