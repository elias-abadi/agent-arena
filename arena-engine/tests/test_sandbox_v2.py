import os
os.environ.setdefault("ARENA_DB", os.path.join(os.path.dirname(__file__), "test.db"))
os.environ.setdefault("ARENA_RATE_LIMIT_PER_MIN", "0")

import pytest
from fastapi.testclient import TestClient
from arena_engine import db, market, paper, ratelimit, replay
from arena_engine.app import app

@pytest.fixture(autouse=True)
def clean(monkeypatch):
    db.close()
    for suffix in ("", "-wal", "-shm"):
        try: os.remove(os.environ["ARENA_DB"] + suffix)
        except FileNotFoundError: pass
    ratelimit.reset_for_tests()
    market._ticker_cache.clear()
    market._candle_cache.clear()
    market._tickers_24h_cache = None
    monkeypatch.setattr(market, "ticker", lambda symbol: 100.0)
    yield
    db.close()

@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c

def sandbox(client, name="Test Agent"):
    response=client.post("/v1/sandbox",json={"name":name})
    assert response.status_code==200
    return response.json()

def owned_agent(client, email="owner@example.com", name="Owned Agent"):
    token = client.post("/v1/auth/register", json={
        "email": email, "password": "password123",
    }).json()["token"]
    owner = {"Authorization": f"Bearer {token}"}
    created = client.post("/v1/me/agents", json={"name": name}, headers=owner)
    assert created.status_code == 200, created.text
    return owner, created.json()

def test_sandbox_rate_limit_prunes_old_days(monkeypatch):
    monkeypatch.setenv("ARENA_SANDBOX_PER_DAY", "5")
    ratelimit._sandbox_hits[("old-ip", "2000-01-01")] = 3

    ratelimit.check_sandbox("current-ip")

    assert ("old-ip", "2000-01-01") not in ratelimit._sandbox_hits
    assert len(ratelimit._sandbox_hits) == 1

def test_sandbox_returns_one_time_key_and_enforces_daily_ip_limit(client, monkeypatch):
    monkeypatch.setenv("ARENA_SANDBOX_PER_DAY", "2")
    first=sandbox(client); sandbox(client,"Second")
    assert first["agent_id"].startswith("ag_") and first["api_key"].startswith("ak_")
    assert first["dashboard_url"]==f"/agents/{first['agent_id']}"
    assert db.one("SELECT api_key_hash FROM agents WHERE id=?",(first["agent_id"],))["api_key_hash"] != first["api_key"]
    assert client.post("/v1/sandbox",json={}).status_code==429

def test_claim_unowned_agent_and_reject_second_owner(client):
    item=sandbox(client)
    def register(email):
        return client.post("/v1/auth/register",json={"email":email,"password":"password123"}).json()["token"]
    one,two=register("one@example.com"),register("two@example.com")
    response=client.post("/v1/me/agents/claim",json={"api_key":item["api_key"]},headers={"Authorization":f"Bearer {one}"})
    assert response.status_code==200 and response.json()["agent_id"]==item["agent_id"]
    response=client.post("/v1/me/agents/claim",json={"api_key":item["api_key"]},headers={"Authorization":f"Bearer {two}"})
    assert response.status_code==409

def test_none_never_halts_prop_halts_and_reset_reactivates(client):
    none=sandbox(client,"No Rules"); none_acc=paper.live_account(none["agent_id"])
    db.execute("UPDATE accounts SET balance=1000 WHERE id=?",(none_acc["id"],))
    assert paper.mark(db.one("SELECT * FROM accounts WHERE id=?",(none_acc["id"],)))["status"]=="active"
    prop=sandbox(client,"Guarded"); prop_acc=paper.live_account(prop["agent_id"])
    db.execute("UPDATE accounts SET rules_preset='prop',balance=1000 WHERE id=?",(prop_acc["id"],))
    assert paper.mark(db.one("SELECT * FROM accounts WHERE id=?",(prop_acc["id"],)))["status"]=="halted"
    response=client.post("/v1/account/reset",json={"balance":12000},headers={"Authorization":f"Bearer {prop['api_key']}"})
    assert response.status_code==200
    account=response.json()["account"]
    assert account["status"]=="active" and account["balance"]==12000 and account["rules_preset"]=="prop"
    assert account["rule_state"]["halted_at"] is None

def test_auth_rate_limit_blocks_bruteforce(client, monkeypatch):
    monkeypatch.setenv("ARENA_AUTH_PER_5MIN", "3")
    for _ in range(3):
        assert client.post("/v1/auth/login", json={"email": "x@example.com", "password": "wrongpass"}).status_code == 401
    response = client.post("/v1/auth/login", json={"email": "x@example.com", "password": "wrongpass"})
    assert response.status_code == 429
    assert "Retry-After" in response.headers

def test_auth_rejects_oversized_credentials(client):
    response = client.post("/v1/auth/register", json={"email": "a@b.co", "password": "p" * 201})
    assert response.status_code == 422

def test_security_headers_present(client):
    response = client.get("/v1/health")
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"

def test_public_trades_carry_long_short_actions(client):
    item = sandbox(client, "Directional")
    headers = {"Authorization": f"Bearer {item['api_key']}"}
    def order(side, qty, reduce_only=False):
        response = client.post("/v1/orders", json={"symbol": "BTCUSDT", "side": side, "type": "market", "qty": qty, "reduce_only": reduce_only, "reasoning": "t"}, headers=headers)
        assert response.status_code == 200, response.text
    order("buy", 1.0)          # open long
    order("buy", 0.5)          # add
    order("sell", 3.0)         # flip to short 1.5
    order("buy", 1.5)          # close short
    trades = client.get(f"/v1/public/agents/{item['agent_id']}/trades").json()["trades"]
    actions = [t["action"] for t in trades]  # newest first
    assert actions == ["close_short", "flip_short", "add_long", "open_long"]

def test_public_market_tickers_from_candle_cache(client, monkeypatch):
    def fake_candles(symbol, interval, limit=500):
        assert (interval, limit) == ("1h", 25)
        return [{"t": f"2026-07-{12 + h // 24:02d}T{h % 24:02d}:00:00Z",
                 "open": 90 + 0.5 * h, "high": 91 + 0.5 * h, "low": 89 + 0.5 * h,
                 "close": 90 + 0.5 * h, "volume": 10.0} for h in range(25)]
    monkeypatch.setattr(market, "candles", fake_candles)
    data = client.get("/v1/public/market/tickers").json()
    assert [t["symbol"] for t in data["tickers"]] == market.SYMBOLS  # order matches /v1/market/symbols
    assert data["as_of"] == "2026-07-13T00:00:00Z"
    first = data["tickers"][0]
    assert first["asset_class"] == "crypto" and first["quote"] == "USDT"
    assert first["last"] == 100.0                              # patched ticker()
    assert first["change_24h_pct"] == round(100.0 / 90.0 - 1, 6)  # vs close 24 bars back, as fraction
    assert first["high_24h"] == 103.0 and first["low_24h"] == 89.5  # newest 24 bars only
    assert first["volume_24h_quote"] == 23100.0                # sum(close*volume) over the window

def test_symbol_metadata_is_central_complete_and_well_formed():
    import re
    assert len(market.SYMBOL_METADATA) == 50
    assert len(set(market.SYMBOLS)) == 50
    assert all(item["quote"] == "USDT" and item["asset_class"] == "crypto"
               for item in market.SYMBOL_METADATA)
    assert all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", item["listed"])
               and item["synth_base"] > 0 for item in market.SYMBOL_METADATA)

def test_tickers_24h_caches_the_complete_result(monkeypatch):
    calls = {"candles": 0, "ticker": 0}
    def fake_candles(symbol, interval, limit=500):
        calls["candles"] += 1
        return [{"t": f"2026-07-13T{h:02d}:00:00Z", "open": 100, "high": 101,
                 "low": 99, "close": 100, "volume": 1} for h in range(25)]
    def fake_ticker(symbol):
        calls["ticker"] += 1
        return 100.0
    monkeypatch.setattr(market, "candles", fake_candles)
    monkeypatch.setattr(market, "ticker", fake_ticker)
    first = market.tickers_24h()
    second = market.tickers_24h()
    assert first is second
    assert calls == {"candles": 50, "ticker": 50}

def test_pause_cancels_open_orders_blocks_new_ones_and_resume_reactivates(client):
    item = sandbox(client, "Kill Switch")
    headers = {"Authorization": f"Bearer {item['api_key']}"}
    response = client.post("/v1/orders", json={"symbol": "BTCUSDT", "side": "buy", "type": "limit", "qty": 1, "limit_price": 90}, headers=headers)
    assert response.status_code == 200, response.text
    response = client.post("/v1/account/pause", headers=headers)
    assert response.status_code == 200 and response.json()["account"]["status"] == "paused"
    assert client.get("/v1/orders?status=open", headers=headers).json()["orders"] == []
    blocked = client.post("/v1/orders", json={"symbol": "BTCUSDT", "side": "buy", "type": "market", "notional": 500}, headers=headers)
    assert blocked.status_code == 422 and blocked.json()["detail"]["code"] == "paused"
    response = client.post("/v1/account/resume", headers=headers)
    assert response.status_code == 200 and response.json()["account"]["status"] == "active"
    assert client.post("/v1/orders", json={"symbol": "BTCUSDT", "side": "buy", "type": "market", "notional": 500}, headers=headers).status_code == 200

def test_owner_kill_switch_and_halted_needs_reset(client):
    item = sandbox(client, "Owned")
    token = client.post("/v1/auth/register", json={"email": "kill@example.com", "password": "password123"}).json()["token"]
    owner = {"Authorization": f"Bearer {token}"}
    assert client.post("/v1/me/agents/claim", json={"api_key": item["api_key"]}, headers=owner).status_code == 200
    response = client.post(f"/v1/me/agents/{item['agent_id']}/pause", headers=owner)
    assert response.status_code == 200 and response.json()["status"] == "paused"
    me = client.get("/v1/me", headers=owner).json()
    assert me["agents"][0]["status"] == "paused"
    response = client.post(f"/v1/me/agents/{item['agent_id']}/resume", headers=owner)
    assert response.status_code == 200 and response.json()["status"] == "active"
    acc = paper.live_account(item["agent_id"])
    db.execute("UPDATE accounts SET status='halted' WHERE id=?", (acc["id"],))
    assert client.post(f"/v1/me/agents/{item['agent_id']}/pause", headers=owner).status_code == 422
    assert client.post(f"/v1/me/agents/{item['agent_id']}/resume", headers=owner).status_code == 422

def test_pause_resume_reset_and_halt_emit_transition_events(client):
    item = sandbox(client, "Eventful")
    headers = {"Authorization": f"Bearer {item['api_key']}"}
    assert client.post("/v1/account/pause", headers=headers).status_code == 200
    assert client.post("/v1/account/pause", headers=headers).status_code == 200
    assert client.post("/v1/account/resume", headers=headers).status_code == 200
    assert client.post("/v1/account/resume", headers=headers).status_code == 200
    assert client.post("/v1/account/reset", json={}, headers=headers).status_code == 200
    acc = paper.live_account(item["agent_id"])
    db.execute("UPDATE accounts SET rules_preset='prop',balance=1000 WHERE id=?", (acc["id"],))
    assert paper.mark(db.one("SELECT * FROM accounts WHERE id=?", (acc["id"],)))["status"] == "halted"
    feed = client.get("/v1/events", headers=headers).json()["events"]
    types = [event["type"] for event in feed]
    assert types.count("paused") == types.count("resumed") == types.count("reset") == 1
    assert types.count("halted") == 1
    assert next(event for event in feed if event["type"] == "halted")["payload"]["halt_reason"]

def test_first_fill_only_once_for_live_account(client):
    item = sandbox(client, "First fill")
    headers = {"Authorization": f"Bearer {item['api_key']}"}
    for _ in range(2):
        response = client.post("/v1/orders", json={"symbol": "BTCUSDT", "side": "buy",
            "type": "market", "notional": 100, "reasoning": "event test"}, headers=headers)
        assert response.status_code == 200, response.text
    feed = client.get("/v1/events", headers=headers).json()["events"]
    assert [event["type"] for event in feed].count("first_fill") == 1
    assert client.post("/v1/account/reset", json={}, headers=headers).status_code == 200
    assert client.post("/v1/orders", json={"symbol": "BTCUSDT", "side": "buy",
        "type": "market", "notional": 100}, headers=headers).status_code == 200
    feed = client.get("/v1/events", headers=headers).json()["events"]
    assert [event["type"] for event in feed].count("first_fill") == 1

def test_drawdown_warning_once_per_reset_cycle(client):
    item = sandbox(client, "Warning")
    headers = {"Authorization": f"Bearer {item['api_key']}"}
    def cross_warning():
        acc = paper.live_account(item["agent_id"])
        db.execute("UPDATE accounts SET rules_preset='prop',balance=9510,day_anchor_equity=9510 WHERE id=?",
                   (acc["id"],))
        paper.mark(db.one("SELECT * FROM accounts WHERE id=?", (acc["id"],)))
        paper.mark(db.one("SELECT * FROM accounts WHERE id=?", (acc["id"],)))
    cross_warning()
    assert [e["type"] for e in client.get("/v1/events", headers=headers).json()["events"]].count("drawdown_warning") == 1
    client.post("/v1/account/reset", json={}, headers=headers)
    cross_warning()
    feed = client.get("/v1/events", headers=headers).json()["events"]
    warnings = [e for e in feed if e["type"] == "drawdown_warning"]
    assert len(warnings) == 2 and all(e["payload"]["dd_limit"] == paper.MAX_DRAWDOWN for e in warnings)

def test_owner_events_merge_agents_newest_first(client):
    token = client.post("/v1/auth/register", json={"email": "events@example.com",
        "password": "password123"}).json()["token"]
    owner = {"Authorization": f"Bearer {token}"}
    items = [sandbox(client, "Merge one"), sandbox(client, "Merge two")]
    for item in items:
        assert client.post("/v1/me/agents/claim", json={"api_key": item["api_key"]}, headers=owner).status_code == 200
        assert client.post(f"/v1/me/agents/{item['agent_id']}/pause", headers=owner).status_code == 200
    feed = client.get("/v1/me/events?limit=20", headers=owner).json()
    assert {event["agent_id"] for event in feed["events"]} == {item["agent_id"] for item in items}
    assert [event["t"] for event in feed["events"]] == sorted(
        [event["t"] for event in feed["events"]], reverse=True)
    assert [event["type"] for event in feed["events"]].count("claimed") == 2

def test_session_done_event_emits_once_with_engine_return(client):
    item = sandbox(client, "Done replay")
    account = paper.create_account(item["agent_id"], mode="replay")
    session_id = db.new_id("rs")
    db.execute(
        "INSERT INTO replay_sessions (id,agent_id,account_id,start_ts,end_ts,interval,speed,status,"
        "sim_cursor_ts,clock_anchor_wall,clock_anchor_sim,rules_preset,created_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (session_id, item["agent_id"], account["id"], 0, 3600, "1h", "manual", "running",
         0, 0.0, 0, "none", db.utcnow()),
    )
    session = db.one("SELECT * FROM replay_sessions WHERE id=?", (session_id,))
    done = replay._finish(session, 3600, "done")
    replay._finish(done, 3600, "done")
    headers = {"Authorization": f"Bearer {item['api_key']}"}
    events = client.get("/v1/events", headers=headers).json()["events"]
    completed = [event for event in events if event["type"] == "session_done"]
    assert len(completed) == 1
    assert completed[0]["payload"] == {"session_id": session_id, "return_pct": 0.0}

def test_replay_rate_limit_budget_is_separate_from_live(client, monkeypatch):
    monkeypatch.setenv("ARENA_RATE_LIMIT_PER_MIN", "3")
    monkeypatch.setenv("ARENA_REPLAY_RATE_LIMIT_PER_MIN", "8")
    item = sandbox(client, "Loop Runner")
    headers = {"Authorization": f"Bearer {item['api_key']}"}
    for _ in range(3):
        assert client.get("/v1/account", headers=headers).status_code == 200
    live_blocked = client.get("/v1/account", headers=headers)
    assert live_blocked.status_code == 429 and "Retry-After" in live_blocked.headers
    # the replay surface keeps its own, larger budget
    for _ in range(5):
        assert client.get("/v1/replay/sessions", headers=headers).status_code == 200

def test_public_session_candles_serve_data(client):
    item = sandbox(client, "Chart Check")
    headers = {"Authorization": f"Bearer {item['api_key']}"}
    session = client.post("/v1/replay/sessions", json={
        "start": "2024-01-01", "end": "2024-01-05", "interval": "1h",
        "speed": "manual", "rules_preset": "none"}, headers=headers).json()
    assert client.post(f"/v1/replay/sessions/{session['session_id']}/step",
                       json={"bars": 24}, headers=headers).status_code == 200
    response = client.get(f"/v1/public/sessions/{session['session_id']}/candles?symbol=BTCUSDT&limit=3000")
    assert response.status_code == 200, response.text
    candles = response.json()["candles"]
    assert len(candles) > 0 and {"open", "high", "low", "close"} <= set(candles[0])
    positions = client.get(f"/v1/public/sessions/{session['session_id']}/positions")
    assert positions.status_code == 200 and positions.json() == {"positions": []}
    # account view carries the agent identity so any script can print its links
    account = client.get("/v1/account", headers=headers).json()
    assert account["agent_id"] == item["agent_id"]
    assert account["dashboard_url"] == f"/agents/{item['agent_id']}"

def test_external_key_use_is_visible_but_console_refresh_is_not(client):
    item = sandbox(client, "Visible workflow")
    headers = {"Authorization": f"Bearer {item['api_key']}"}
    first = client.get("/v1/account", headers=headers)
    assert first.status_code == 200
    activity = first.json()["api_activity"]
    assert activity["last_path"] == "/v1/account"
    assert activity["total_requests"] == 1

    console_headers = {**headers, "X-Arena-Client": "console"}
    second = client.get("/v1/account", headers=console_headers)
    assert second.status_code == 200
    assert second.json()["api_activity"]["total_requests"] == 1
    feed = client.get("/v1/events", headers=console_headers).json()["events"]
    key_events = [event for event in feed if event["type"] == "key_used"]
    assert len(key_events) == 1
    assert key_events[0]["payload"] == {"method": "GET", "path": "/v1/account"}

    token = client.post("/v1/auth/register", json={
        "email": "visible@example.com", "password": "password123"}).json()["token"]
    owner = {"Authorization": f"Bearer {token}"}
    assert client.post("/v1/me/agents/claim", json={"api_key": item["api_key"]}, headers=owner).status_code == 200
    owner_activity = client.get(f"/v1/me/agents/{item['agent_id']}/activity", headers=owner)
    assert owner_activity.status_code == 200
    assert owner_activity.json()["total_requests"] == 1

def test_runner_presence_config_and_dashboard_run_lifecycle(client):
    owner, item = owned_agent(client, "runner@example.com", "Runner Agent")
    agent = {"Authorization": f"Bearer {item['api_key']}"}
    schema = {"type": "object", "properties": {"fast": {"type": "integer", "default": 20}}}
    heartbeat = client.post("/v1/runtime/heartbeat", headers=agent, json={
        "runner_id": "runner-test", "status": "idle", "strategy_name": "test.strategy",
        "runner_version": "1", "config_schema": schema,
    })
    assert heartbeat.status_code == 200, heartbeat.text
    assert heartbeat.json()["runtime"]["status"] == "idle"
    saved = client.post(f"/v1/me/agents/{item['agent_id']}/config", headers=owner,
                        json={"values": {"fast": 12}})
    assert saved.status_code == 200 and saved.json()["version"] == 2
    assert saved.json()["schema"] == schema
    created = client.post(f"/v1/me/agents/{item['agent_id']}/runs", headers=owner, json={
        "symbol": "BTCUSDT", "start": "2024-01-01", "end": "2024-01-03",
        "interval": "1h", "starting_equity": 25000, "rules_preset": "none",
        "parameters": {"fast": 12},
    })
    assert created.status_code == 200, created.text
    run = created.json()
    assert run["status"] == "queued" and run["config"]["starting_equity"] == 25000
    claimed = client.post("/v1/runtime/jobs/next", headers=agent,
                          json={"runner_id": "runner-test"}).json()["run"]
    assert claimed["run_id"] == run["run_id"] and claimed["status"] == "claimed"
    client.post(f"/v1/runtime/jobs/{run['run_id']}/events", headers=agent,
                json={"kind": "decision", "message": "Going long", "payload": {"confidence": .8}})
    completed = client.post(f"/v1/runtime/jobs/{run['run_id']}/status", headers=agent,
                            json={"status": "completed", "progress": 1,
                                  "session_id": "rs_test", "result": {"return_pct": .1}})
    assert completed.status_code == 200 and completed.json()["result"]["return_pct"] == .1
    events = client.get(
        f"/v1/me/agents/{item['agent_id']}/runs/{run['run_id']}/events", headers=owner
    ).json()["events"]
    assert [event["kind"] for event in events] == ["queued", "claimed", "decision"]

def test_owner_reset_balance_and_share_cards(client):
    owner, item = owned_agent(client, "share@example.com", "Share Agent")
    reset = client.post(f"/v1/me/agents/{item['agent_id']}/account/reset", headers=owner,
                        json={"balance": 42000, "rules_preset": "prop"})
    assert reset.status_code == 200
    assert reset.json()["account"]["balance"] == 42000
    agent = {"Authorization": f"Bearer {item['api_key']}"}
    order = client.post("/v1/orders", headers=agent, json={
        "symbol": "BTCUSDT", "side": "buy", "type": "market", "notional": 500,
        "reasoning": "Shareable decision",
    })
    assert order.status_code == 200, order.text
    trade = client.get(f"/v1/public/agents/{item['agent_id']}/trades").json()["trades"][0]
    assert trade["fill_id"].startswith("fil_")
    shared = client.post(
        f"/v1/me/agents/{item['agent_id']}/trades/{trade['fill_id']}/share",
        headers=owner, json={"redact_notional": True},
    )
    assert shared.status_code == 200
    card = client.get(f"/v1/public/shares/{shared.json()['share_id']}")
    assert card.status_code == 200
    assert card.json()["kind"] == "trade"
    assert card.json()["trade"]["notional"] is None
    assert card.json()["trade"]["reasoning"] == "Shareable decision"
