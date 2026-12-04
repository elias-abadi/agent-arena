"""Replaceable example strategy for ``arena-runner``."""
from __future__ import annotations

CONFIG_SCHEMA = {
    "type": "object",
    "properties": {
        "fast": {"type": "integer", "title": "Fast SMA", "default": 20, "minimum": 2, "maximum": 200},
        "slow": {"type": "integer", "title": "Slow SMA", "default": 50, "minimum": 3, "maximum": 400},
        "allow_short": {"type": "boolean", "title": "Allow short", "default": True},
        "size_pct": {"type": "number", "title": "Equity per entry", "default": 0.5, "minimum": 0.01, "maximum": 1},
    },
}


def decide(context: dict) -> dict | None:
    parameters = context["parameters"]
    fast = int(parameters.get("fast", 20))
    slow = int(parameters.get("slow", 50))
    candles = context["candles"]
    if len(candles) < slow:
        return None
    closes = [item["close"] for item in candles]
    fast_value = sum(closes[-fast:]) / fast
    slow_value = sum(closes[-slow:]) / slow
    if fast_value > slow_value:
        target = "long"
    elif parameters.get("allow_short", True):
        target = "short"
    else:
        target = "flat"
    return {
        "target": target,
        "reasoning": (
            f"SMA{fast} {fast_value:.2f} vs SMA{slow} {slow_value:.2f}; "
            f"target {target}."
        ),
        "confidence": min(0.95, 0.5 + abs(fast_value / slow_value - 1) * 20),
    }
