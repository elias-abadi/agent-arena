"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import type { AgentConfig, ArenaRun, ReplayLimits, RunEvent, Runtime } from "@/lib/api/schemas";
import { dateTime, pct } from "@/lib/format";
import { RuntimeStatus, SectionLabel, Status } from "./ui";

const iso = (date: Date) => date.toISOString().slice(0, 10);

type JsonProperty = { type?: string; title?: string; default?: unknown; minimum?: number; maximum?: number };

export function AgentBacktestConsole({ agentId, limits, config, initialRuns, runtime }: {
  agentId: string; limits: ReplayLimits; config: AgentConfig; initialRuns: ArenaRun[]; runtime: Runtime;
}) {
  const latest = limits.latest;
  const defaultStartDate = new Date(`${latest}T00:00:00Z`);
  defaultStartDate.setUTCDate(defaultStartDate.getUTCDate() - 30);
  const [runs, setRuns] = useState(initialRuns);
  const [activeRunId, setActiveRunId] = useState(initialRuns.find((run) => !["completed", "failed", "cancelled"].includes(run.status))?.run_id ?? null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const properties = ((config.schema.properties ?? {}) as Record<string, JsonProperty>);
  const activeRun = runs.find((run) => run.run_id === activeRunId) ?? null;

  useEffect(() => {
    if (!activeRunId) return;
    let alive = true;
    const refresh = async () => {
      const [runResponse, eventResponse] = await Promise.all([
        fetch(`/api/me/agents/${agentId}/runs/${activeRunId}`, { cache: "no-store" }),
        fetch(`/api/me/agents/${agentId}/runs/${activeRunId}/events`, { cache: "no-store" }),
      ]);
      if (!runResponse.ok || !eventResponse.ok || !alive) return;
      const nextRun = await runResponse.json() as ArenaRun;
      const nextEvents = (await eventResponse.json()).events as RunEvent[];
      if (!alive) return;
      setRuns((current) => [nextRun, ...current.filter((item) => item.run_id !== nextRun.run_id)]);
      setEvents(nextEvents);
    };
    void refresh();
    const timer = window.setInterval(refresh, 1_500);
    return () => { alive = false; window.clearInterval(timer); };
  }, [activeRunId, agentId]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    const parameters: Record<string, unknown> = {};
    for (const [name, property] of Object.entries(properties)) {
      const raw = form.get(`parameter:${name}`);
      parameters[name] = property.type === "boolean" ? raw === "on"
        : property.type === "integer" ? Number.parseInt(String(raw), 10)
        : property.type === "number" ? Number(raw) : String(raw ?? "");
    }
    try {
      const response = await fetch(`/api/me/agents/${agentId}/runs`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: form.get("symbol"), start: form.get("start"), end: form.get("end"),
          interval: form.get("interval"), starting_equity: Number(form.get("starting_equity")),
          rules_preset: form.get("rules_preset"), parameters,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.detail?.message ?? "Could not queue backtest");
      setRuns((current) => [data, ...current]); setActiveRunId(data.run_id); setEvents([]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not queue backtest"); }
    finally { setBusy(false); }
  }

  async function cancel() {
    if (!activeRun) return;
    await fetch(`/api/me/agents/${agentId}/runs/${activeRun.run_id}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  }

  const progressLabel = useMemo(() => `${Math.round((activeRun?.progress ?? 0) * 100)}%`, [activeRun?.progress]);

  return (
    <section className="grid gap-6 p-6 lg:p-10 xl:grid-cols-[minmax(360px,.8fr)_minmax(0,1.2fr)]">
      <form onSubmit={create} className="panel self-start p-6">
        <SectionLabel>New backtest</SectionLabel>
        <p className="mb-5 text-sm leading-6 text-muted">The Console queues a real job. Your connected runner executes the strategy code and streams its decisions back here.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="metric-label">Symbol<select name="symbol" className="input mt-2 w-full">{limits.symbols.map((item) => <option key={item.symbol}>{item.symbol}</option>)}</select></label>
          <label className="metric-label">Interval<select name="interval" defaultValue="4h" className="input mt-2 w-full">{limits.intervals.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="metric-label">Start<input name="start" type="date" defaultValue={iso(defaultStartDate)} max={latest} className="input mt-2 w-full" /></label>
          <label className="metric-label">End<input name="end" type="date" defaultValue={latest} max={latest} className="input mt-2 w-full" /></label>
          <label className="metric-label">Starting equity<input name="starting_equity" type="number" min="100" step="100" defaultValue="10000" className="input mt-2 w-full" /></label>
          <label className="metric-label">Risk rules<select name="rules_preset" className="input mt-2 w-full">{limits.rules_presets.map((item) => <option key={item}>{item}</option>)}</select></label>
        </div>
        {Object.keys(properties).length > 0 && <div className="mt-6 border-t border-line pt-5"><SectionLabel>Strategy parameters</SectionLabel><div className="grid gap-4 sm:grid-cols-2">
          {Object.entries(properties).map(([name, property]) => property.type === "boolean" ? (
            <label key={name} className="flex items-center gap-3 text-sm text-muted"><input name={`parameter:${name}`} type="checkbox" defaultChecked={Boolean(config.values[name] ?? property.default)} />{property.title ?? name}</label>
          ) : (
            <label key={name} className="metric-label">{property.title ?? name}<input name={`parameter:${name}`} type={property.type === "number" || property.type === "integer" ? "number" : "text"} step={property.type === "number" ? "any" : undefined} min={property.minimum} max={property.maximum} defaultValue={String(config.values[name] ?? property.default ?? "")} className="input mt-2 w-full" /></label>
          ))}
        </div></div>}
        {error && <p className="mt-4 text-sm text-danger">{error}</p>}
        <button disabled={busy} className="btn-primary mt-6 w-full">{busy ? "Queueing…" : "Start backtest"}</button>
        <div className="mt-5 border-t border-line pt-4"><RuntimeStatus value={runtime.status} /><p className="mt-2 text-xs leading-5 text-muted">{runtime.status === "offline" ? <>The job will wait until <code>arena-runner</code> connects. <Link href={`/console/agents/${agentId}/settings`} className="text-cyan">Setup instructions →</Link></> : "Runner connected and ready to claim jobs."}</p></div>
      </form>

      <div className="space-y-6">
        {activeRun && <section className="panel p-6" aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-4"><div><SectionLabel>Active run</SectionLabel><div className="flex items-center gap-3"><Status value={activeRun.status} /><span className="font-mono text-xs text-muted">{activeRun.run_id}</span></div></div>{!["completed", "failed", "cancelled"].includes(activeRun.status) && <button onClick={cancel} className="btn-secondary !py-2">Cancel</button>}</div>
          <div className="mt-5 h-2 bg-white/5"><div className="h-full bg-cyan transition-all" style={{ width: progressLabel }} /></div>
          <div className="mt-2 flex justify-between font-mono text-[10px] text-muted"><span>{activeRun.status}</span><span>{progressLabel}</span></div>
          {activeRun.error && <p className="mt-4 text-sm text-danger">{activeRun.error}</p>}
          {activeRun.session_id && <Link href={`/sessions/${activeRun.session_id}`} className="btn-primary mt-5">Open chart + result →</Link>}
          <div className="mt-6 max-h-80 space-y-0 overflow-y-auto border-t border-line">
            {events.map((item) => <article key={item.event_id} className="border-b border-line py-3"><div className="flex justify-between gap-4"><span className="font-mono text-[9px] uppercase text-cyan">{item.kind}</span><time className="font-mono text-[9px] text-muted">{dateTime(item.t)}</time></div><p className="mt-1 text-sm text-muted">{item.message}</p></article>)}
          </div>
        </section>}
        <section><SectionLabel>Run history</SectionLabel><div className="grid gap-3 sm:grid-cols-2">
          {runs.map((run) => <button key={run.run_id} onClick={() => setActiveRunId(run.run_id)} className={`panel p-4 text-left ${activeRunId === run.run_id ? "border-cyan/60" : ""}`}><div className="flex justify-between gap-3"><Status value={run.status} /><span className="font-mono text-[9px] text-muted">{dateTime(run.created_at)}</span></div><p className="mt-3 text-sm text-white">{String(run.config.symbol)} · {String(run.config.interval)}</p><p className="mt-2 font-mono text-xs text-muted">{run.result && typeof run.result.return_pct === "number" ? pct(run.result.return_pct) : `${Math.round(run.progress * 100)}%`}</p></button>)}
          {runs.length === 0 && <p className="panel p-6 text-sm text-muted sm:col-span-2">No dashboard runs yet.</p>}
        </div></section>
      </div>
    </section>
  );
}
