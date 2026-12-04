"""Outbound agent runner: heartbeat, claim dashboard jobs, execute user strategy.

The strategy stays in user code. Point ``--strategy`` at ``module:function``;
the function receives a context dict and returns ``target`` (long/short/flat),
``reasoning`` and optional ``confidence``. The runner can run locally or on a VPS.
"""
from __future__ import annotations

import argparse
import importlib
import os
import socket
import time
from datetime import datetime, timezone
from typing import Callable

import httpx


class ArenaApi:
    def __init__(self, base: str, key: str):
        self.http = httpx.Client(
            base_url=base.rstrip("/"),
            headers={"Authorization": f"Bearer {key}", "X-Arena-Runner": "1"},
            timeout=60,
        )

    def request(self, method: str, path: str, **kwargs) -> dict:
        while True:
            response = self.http.request(method, path, **kwargs)
            if response.status_code == 429:
                time.sleep(max(1, int(response.headers.get("Retry-After", "3"))))
                continue
            response.raise_for_status()
            return response.json()

    def get(self, path: str, **params) -> dict:
        return self.request("GET", path, params=params or None)

    def post(self, path: str, body: dict | None = None) -> dict:
        return self.request("POST", path, json=body or {})


def load_strategy(reference: str) -> tuple[Callable[[dict], dict | None], dict, str]:
    module_name, function_name = reference.split(":", 1)
    module = importlib.import_module(module_name)
    function = getattr(module, function_name)
    return function, getattr(module, "CONFIG_SCHEMA", {}), module_name


class Runner:
    def __init__(self, api: ArenaApi, strategy: Callable[[dict], dict | None],
                 schema: dict, strategy_name: str, runner_id: str):
        self.api, self.strategy, self.schema = api, strategy, schema
        self.strategy_name, self.runner_id = strategy_name, runner_id
        self.account_config: dict = {"values": {}}
        self.live_last_target: str | None = None

    def heartbeat(self, status: str = "idle", run_id: str | None = None) -> dict:
        return self.api.post("/runtime/heartbeat", {
            "runner_id": self.runner_id, "status": status,
            "strategy_name": self.strategy_name, "runner_version": "0.1.0",
            "current_run_id": run_id, "config_schema": self.schema,
        })

    def event(self, run_id: str, kind: str, message: str, **payload) -> None:
        self.api.post(f"/runtime/jobs/{run_id}/events", {
            "kind": kind, "message": message, "payload": payload,
        })

    def status(self, run_id: str, status: str, progress: float | None = None,
               **extra) -> dict:
        body = {"status": status, **extra}
        if progress is not None:
            body["progress"] = progress
        return self.api.post(f"/runtime/jobs/{run_id}/status", body)

    def _rebalance(self, session_id: str | None, symbol: str, target: str, reasoning: str,
                   size_pct: float) -> list[str]:
        scope = f"/replay/{session_id}" if session_id else ""
        positions = {item["symbol"]: item for item in self.api.get(f"{scope}/positions")["positions"]}
        held = positions.get(symbol, {}).get("qty", 0.0)
        notes: list[str] = []
        if target == "flat" and held == 0:
            return notes
        if (target == "long" and held > 0) or (target == "short" and held < 0):
            return notes
        if held:
            self.api.post(f"{scope}/orders", {
                "symbol": symbol, "side": "sell" if held > 0 else "buy", "type": "market",
                "qty": abs(held), "reduce_only": True, "reasoning": reasoning,
            })
            notes.append("closed existing position")
        if target in {"long", "short"}:
            equity = self.api.get(f"{scope}/account")["equity"]
            notional = round(equity * size_pct, 2)
            if notional >= 10:
                self.api.post(f"{scope}/orders", {
                    "symbol": symbol, "side": "buy" if target == "long" else "sell",
                    "type": "market", "notional": notional, "reasoning": reasoning,
                })
                notes.append(f"opened {target}")
        return notes

    def run_backtest(self, run: dict, account_config: dict) -> None:
        rid, config = run["run_id"], run["config"]
        parameters = {**account_config.get("values", {}), **config.get("parameters", {})}
        self.status(rid, "running", 0)
        self.heartbeat("backtesting", rid)
        created = self.api.post("/replay/sessions", {
            "start": config["start"], "end": config["end"], "interval": config["interval"],
            "speed": "manual", "rules_preset": config["rules_preset"],
            "balance": config["starting_equity"],
        })
        sid = created["session_id"]
        self.status(rid, "running", 0, session_id=sid)
        self.event(rid, "started", "Replay session started", session_id=sid)
        start = datetime.strptime(config["start"], "%Y-%m-%d").replace(tzinfo=timezone.utc)
        end = datetime.strptime(config["end"], "%Y-%m-%d").replace(tzinfo=timezone.utc)
        seconds = {"1h": 3600, "4h": 14400, "1d": 86400}[config["interval"]]
        total_bars = max(1, int((end - start).total_seconds() / seconds))
        bars, last_target, last_progress_bucket = 0, None, -1
        while created["status"] != "done":
            current = self.api.get(f"/runtime/jobs/{rid}")
            if current["status"] == "cancelled":
                self.event(rid, "cancelled", "Runner stopped the cancelled backtest")
                return
            scope = f"/replay/{sid}"
            candles = self.api.get(
                f"{scope}/market/candles", symbol=config["symbol"],
                interval=config["interval"], limit=500,
            )["candles"]
            context = {
                "symbol": config["symbol"], "interval": config["interval"],
                "candles": candles, "parameters": parameters,
                "account": self.api.get(f"{scope}/account"),
                "positions": self.api.get(f"{scope}/positions")["positions"],
            }
            decision = self.strategy(context)
            if decision and decision.get("target") != last_target:
                target = decision["target"]
                reasoning = decision.get("reasoning") or f"Strategy target changed to {target}."
                notes = self._rebalance(
                    sid, config["symbol"], target, reasoning,
                    float(parameters.get("size_pct", 0.5)),
                )
                self.api.post(f"{scope}/annotations", {
                    "symbol": config["symbol"], "kind": "thought", "text": reasoning,
                    "confidence": decision.get("confidence"),
                })
                self.event(rid, "decision", reasoning, target=target, actions=notes)
                last_target = target
            created = self.api.post(f"/replay/sessions/{sid}/step", {"bars": 1})
            bars += 1
            progress = min(0.99, bars / total_bars)
            bucket = int(progress * 20)
            if bucket != last_progress_bucket:
                self.status(rid, "running", progress, session_id=sid)
                self.event(rid, "progress", f"Backtest {progress:.0%} complete",
                           progress=progress, sim_time=created["sim_time"])
                self.heartbeat("backtesting", rid)
                last_progress_bucket = bucket
        summary = self.api.get(f"/replay/sessions/{sid}/summary")
        self.status(rid, "completed", 1, session_id=sid, result=summary)
        self.event(rid, "completed", "Backtest completed", **summary)
        self.heartbeat("idle")

    def live_cycle(self, symbol: str, interval: str) -> None:
        parameters = self.account_config.get("values", {})
        account = self.api.get("/account")
        if account["status"] != "active":
            return
        candles = self.api.get("/market/candles", symbol=symbol, interval=interval, limit=500)["candles"]
        positions = self.api.get("/positions")["positions"]
        decision = self.strategy({
            "symbol": symbol, "interval": interval, "candles": candles,
            "parameters": parameters, "account": account, "positions": positions,
        })
        if decision and decision.get("target") != self.live_last_target:
            target = decision["target"]
            reasoning = decision.get("reasoning") or f"Strategy target changed to {target}."
            self._rebalance(None, symbol, target, reasoning, float(parameters.get("size_pct", 0.5)))
            self.api.post("/annotations", {
                "symbol": symbol, "kind": "thought", "text": reasoning,
                "confidence": decision.get("confidence"),
            })
            self.live_last_target = target

    def cycle(self, idle_status: str = "idle") -> bool:
        heartbeat = self.heartbeat(idle_status)
        self.account_config = heartbeat["config"]
        run = self.api.post("/runtime/jobs/next", {"runner_id": self.runner_id})["run"]
        if not run:
            return False
        try:
            self.run_backtest(run, heartbeat["config"])
        except Exception as exc:
            self.status(run["run_id"], "failed", error=str(exc))
            self.event(run["run_id"], "error", "Runner failed", error=str(exc))
            self.heartbeat("error", run["run_id"])
        return True


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--key", default=os.environ.get("ARENA_API_KEY"))
    parser.add_argument("--base", default=os.environ.get("ARENA_API_BASE", "http://localhost:8000/v1"))
    parser.add_argument("--strategy", default=os.environ.get(
        "ARENA_STRATEGY", "arena_engine.runner_strategy:decide"))
    parser.add_argument("--runner-id", default=os.environ.get("ARENA_RUNNER_ID", socket.gethostname()))
    parser.add_argument("--poll", type=float, default=3)
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--live", action="store_true", help="run strategy on the live paper account between jobs")
    parser.add_argument("--live-symbol", default="BTCUSDT")
    parser.add_argument("--live-interval", choices=["1h", "4h", "1d"], default="1h")
    parser.add_argument("--live-sleep", type=float, default=60)
    args = parser.parse_args()
    if not args.key:
        parser.error("provide --key or set ARENA_API_KEY")
    strategy, schema, name = load_strategy(args.strategy)
    runner = Runner(ArenaApi(args.base, args.key), strategy, schema, name, args.runner_id)
    while True:
        worked = runner.cycle("live" if args.live else "idle")
        if args.once:
            return
        if not worked and args.live:
            runner.live_cycle(args.live_symbol, args.live_interval)
            time.sleep(args.live_sleep)
        elif not worked:
            time.sleep(args.poll)


if __name__ == "__main__":
    main()
