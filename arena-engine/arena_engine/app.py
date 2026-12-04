"""FastAPI application for the trading-agent sandbox."""

from __future__ import annotations
import asyncio, contextlib, os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from . import __version__, db, paper
from .routers import agent_api, auth_routes, me, public, replay_api, runtime_api, sandbox, ws
from .mcp_server import mcp

mcp_http = mcp.streamable_http_app()

TICK_SECONDS = 10


@contextlib.asynccontextmanager
async def lifespan(app: FastAPI):
    db.connect()

    async def ticks():
        while True:
            await asyncio.sleep(TICK_SECONDS)
            await asyncio.to_thread(paper.tick_all_live_accounts)

    task = asyncio.create_task(ticks())
    async with mcp_http.router.lifespan_context(mcp_http):
        yield
    task.cancel()


app = FastAPI(
    title="Arena Engine",
    version=__version__,
    description="Market data, paper broker, replay, and observability for trading agents.",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        o.strip()
        for o in os.environ.get("ARENA_CORS_ORIGINS", "http://localhost:3000").split(",")
        if o.strip()
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    return response
for r in (
    sandbox.router,
    public.router,
    auth_routes.router,
    me.router,
    agent_api.router,
    replay_api.router,
    runtime_api.router,
    ws.router,
):
    app.include_router(r)


@app.get("/v1/health")
def health():
    return {"status": "ok", "version": __version__}


app.mount("/", mcp_http)
