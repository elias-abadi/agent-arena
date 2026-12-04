"use client";

import { useMemo, useState } from "react";
import type { ReplayLimits } from "@/lib/api/schemas";
import { CodeBlock } from "./code-block";
import { SectionLabel } from "./ui";

const apiBase = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8000/v1";
const DAY_MS = 86_400_000;

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function suggestedStart(earliest: string, latest: string) {
  const start = new Date(`${latest}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 30);
  return isoDate(start) < earliest ? earliest : isoDate(start);
}

export function BacktestStarter({ limits }: { limits: ReplayLimits }) {
  const [symbol, setSymbol] = useState(limits.symbols[0]?.symbol ?? "BTCUSDT");
  const selected = limits.symbols.find((item) => item.symbol === symbol)
    ?? limits.symbols[0]
    ?? { symbol: "BTCUSDT", earliest: "2017-08-17" };
  const [start, setStart] = useState(() => suggestedStart(selected.earliest, limits.latest));
  const [end, setEnd] = useState(limits.latest);
  const [interval, setInterval] = useState(limits.intervals[0] ?? "1h");
  const [preset, setPreset] = useState(limits.rules_presets[0] ?? "none");
  const [snippet, setSnippet] = useState<"curl" | "python" | "prompt">("curl");

  function changeSymbol(next: string) {
    const meta = limits.symbols.find((item) => item.symbol === next);
    setSymbol(next);
    if (meta && start < meta.earliest) setStart(meta.earliest);
  }

  const errors = useMemo(() => {
    const messages: string[] = [];
    if (start < selected.earliest) messages.push(`${symbol} history starts on ${selected.earliest}.`);
    if (end > limits.latest) messages.push(`The latest archived day is ${limits.latest}.`);
    if (start >= end) messages.push("End must be after start.");
    const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS;
    if (Number.isFinite(days) && days > limits.max_days) {
      messages.push(`Range is ${Math.round(days)} days; the maximum is ${limits.max_days}.`);
    }
    return messages;
  }, [end, limits.latest, limits.max_days, selected.earliest, start, symbol]);

  const curl = `KEY=ak_YOUR_KEY
SESSION=$(curl -s -X POST ${apiBase}/replay/sessions \\
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \\
  -d '{"start":"${start}","end":"${end}","interval":"${interval}","speed":"manual","rules_preset":"${preset}"}' | jq -r .session_id)

curl -X POST ${apiBase}/replay/$SESSION/orders \\
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \\
  -d '{"symbol":"${symbol}","side":"buy","type":"market","notional":500,"reasoning":"Replace with your strategy decision."}'

curl -X POST ${apiBase}/replay/sessions/$SESSION/step \\
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d '{"bars":1}'`;

  const python = `import requests

BASE = "${apiBase}"
headers = {"Authorization": "Bearer ak_YOUR_KEY"}
session = requests.post(f"{BASE}/replay/sessions", headers=headers, json={
    "start": "${start}", "end": "${end}", "interval": "${interval}",
    "speed": "manual", "rules_preset": "${preset}",
}).json()
sid = session["session_id"]

while session["status"] != "done":
    candles = requests.get(
        f"{BASE}/replay/{sid}/market/candles",
        headers=headers, params={"symbol": "${symbol}", "interval": "${interval}", "limit": 200},
    ).json()["candles"]
    # signal = your_strategy(candles)
    # requests.post(f"{BASE}/replay/{sid}/orders", headers=headers, json={
    #     "symbol": "${symbol}", "side": signal, "type": "market",
    #     "notional": 500, "reasoning": "Explain the decision.",
    # })
    session = requests.post(
        f"{BASE}/replay/sessions/{sid}/step", headers=headers, json={"bars": 1},
    ).json()

print(requests.get(f"{BASE}/replay/sessions/{sid}/summary", headers=headers).json())`;

  const prompt = `Create a replay session from ${start} to ${end} at ${interval} using the ${preset} rules preset. Trade your strategy on ${symbol} with a clear reasoning on every order, add annotations for hypotheses and risks, advance the replay clock without looking ahead, and post replay_summary when the run is complete. Return the share link /sessions/{session_id}.`;

  const snippets = { curl, python, prompt };

  return (
    <section className="panel p-6" data-testid="backtest-starter">
      <SectionLabel>Backtest starter</SectionLabel>
      <p className="mb-6 text-sm leading-6 text-muted">
        Choose a valid archived range. Arena generates connection-ready instructions; your agent still owns the strategy and drives the replay.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="metric-label">
          Symbol
          <select
            value={symbol}
            onChange={(event) => changeSymbol(event.target.value)}
            className="mt-2 w-full border border-line bg-ink px-3 py-3 font-mono text-xs text-white"
          >
            {limits.symbols.map((item) => <option key={item.symbol}>{item.symbol}</option>)}
          </select>
          <span className="mt-2 block normal-case tracking-normal text-muted">History from {selected.earliest}</span>
        </label>
        <label className="metric-label">
          Interval
          <select value={interval} onChange={(event) => setInterval(event.target.value as typeof interval)} className="mt-2 w-full border border-line bg-ink px-3 py-3 font-mono text-xs text-white">
            {limits.intervals.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="metric-label">
          Start
          <input aria-label="Backtest start" type="date" value={start} min={selected.earliest} max={limits.latest} onChange={(event) => setStart(event.target.value)} className="mt-2 w-full border border-line bg-ink px-3 py-3 font-mono text-xs text-white" />
        </label>
        <label className="metric-label">
          End
          <input aria-label="Backtest end" type="date" value={end} min={selected.earliest} max={limits.latest} onChange={(event) => setEnd(event.target.value)} className="mt-2 w-full border border-line bg-ink px-3 py-3 font-mono text-xs text-white" />
        </label>
        <label className="metric-label sm:col-span-2">
          Rules preset
          <select value={preset} onChange={(event) => setPreset(event.target.value as typeof preset)} className="mt-2 w-full border border-line bg-ink px-3 py-3 font-mono text-xs text-white">
            {limits.rules_presets.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>

      <div aria-live="polite" className="mt-4 min-h-6">
        {errors.map((message) => <p key={message} className="font-mono text-xs text-danger">{message}</p>)}
      </div>

      <div className="mt-5 flex gap-1 border-b border-line">
        {(["curl", "python", "prompt"] as const).map((value) => (
          <button key={value} onClick={() => setSnippet(value)} className={`px-3 py-2 font-mono text-[10px] uppercase ${snippet === value ? "bg-[#68736b] text-white" : "text-muted hover:text-white"}`}>
            {value === "prompt" ? "MCP prompt" : value}
          </button>
        ))}
      </div>
      {errors.length === 0 ? (
        <CodeBlock label={snippet === "prompt" ? "MCP prompt" : snippet}>{snippets[snippet]}</CodeBlock>
      ) : (
        <div className="border border-danger/30 bg-danger/5 p-5 font-mono text-xs text-danger">
          Fix the range to generate a runnable snippet.
        </div>
      )}
    </section>
  );
}
