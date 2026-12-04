"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import type { ConsoleAgent, ConsoleRunGroup } from "@/lib/console-data";
import { apiActivitySchema, sessionsSchema, type ApiActivity } from "@/lib/api/schemas";
import { apiBase } from "@/lib/api/client";
import { pct } from "@/lib/format";
import { AgentPresence } from "./agent-presence";
import { ConnectionSnippets } from "./connection-snippets";
import { KillSwitchButton } from "./kill-switch-button";
import { Status } from "./ui";

type LatestRun = ConsoleRunGroup["sessions"]["sessions"][number];
type Issued = { agentId: string; apiKey: string };

export function AgentWorkspace({ agents, runs }: { agents: ConsoleAgent[]; runs: ConsoleRunGroup[] }) {
  const [selectedId, setSelectedId] = useState(agents[0]?.agent_id ?? "");
  const selected = agents.find((agent) => agent.agent_id === selectedId) ?? agents[0] ?? null;
  const initialRun = useMemo(() => runs.find((run) => run.agentId === selected?.agent_id)?.sessions.sessions[0] ?? null, [runs, selected?.agent_id]);
  const [activity, setActivity] = useState<ApiActivity | null>(selected?.api_activity ?? null);
  const [latestRun, setLatestRun] = useState<LatestRun | null>(initialRun);
  const [showCreate, setShowCreate] = useState(agents.length === 0);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = apiBase;

  useEffect(() => {
    if (!selected) return;
    setActivity(selected.api_activity);
    setLatestRun(initialRun);
    let alive = true;
    const refresh = async () => {
      try {
        const [activityRes, sessionsRes] = await Promise.all([
          fetch(`/api/me/agents/${selected.agent_id}/activity`, { cache: "no-store" }),
          fetch(`/api/me/agents/${selected.agent_id}/sessions?limit=1`, { cache: "no-store" }),
        ]);
        if (!activityRes.ok || !sessionsRes.ok) return;
        const nextActivity = apiActivitySchema.parse(await activityRes.json());
        const nextSessions = sessionsSchema.parse(await sessionsRes.json());
        if (alive) {
          setActivity(nextActivity);
          setLatestRun(nextSessions.sessions[0] ?? null);
        }
      } catch {
        // Keep the last good state; the page remains usable during a transient refresh failure.
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 3_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [initialRun, selected]);

  async function createAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/me/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: String(form.get("name")), model_hint: null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.detail?.message ?? "Could not create agent");
      setIssued({ agentId: data.agent_id, apiKey: data.api_key });
      setShowCreate(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create agent");
    } finally {
      setBusy(false);
    }
  }

  const lastSeen = activity?.last_seen_at ? Date.parse(activity.last_seen_at) : 0;
  const workingNow = lastSeen > 0 && Date.now() - lastSeen <= 15_000;
  const runActive = latestRun != null && latestRun.status !== "done";
  const resultReady = latestRun?.status === "done" || (selected?.metrics.trades ?? 0) > 0;
  const steps = [
    { label: "Agent selected", copy: selected ? selected.name : "Create your first agent", done: Boolean(selected) },
    { label: "Key connected", copy: activity?.last_seen_at ? "API or MCP connection detected" : "Waiting for first key use", done: Boolean(activity?.last_seen_at) },
    { label: "Agent working", copy: workingNow ? "Requests are arriving now" : runActive ? "Backtest is running" : "Ready when your agent starts", done: workingNow || runActive },
    { label: "Result ready", copy: resultReady ? "Open the chart and decisions" : "Appears here automatically", done: resultReady },
  ];

  return (
    <section className="space-y-5" data-testid="agent-workspace">
      <div className="grid gap-4 md:grid-cols-4">
        {steps.map((step, index) => (
          <div key={step.label} className={`border p-4 ${step.done ? "border-acid/50 bg-acid/[.035]" : "border-line bg-panel/70"}`}>
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted">0{index + 1}</span>
              <span className={`h-2 w-2 rounded-full ${step.done ? "bg-acid" : "bg-[#455048]"}`} />
            </div>
            <p className="mt-3 text-sm font-medium text-white">{step.label}</p>
            <p className="mt-1 text-xs leading-5 text-muted">{step.copy}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="panel p-4">
          <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
            <p className="metric-label">Your agents</p>
            <button type="button" onClick={() => setShowCreate((value) => !value)} className="font-mono text-[10px] uppercase text-acid hover:text-white">
              + New
            </button>
          </div>
          <div className="mt-3 space-y-2">
            {agents.map((agent) => (
              <button key={agent.agent_id} type="button" onClick={() => setSelectedId(agent.agent_id)}
                className={`w-full border p-3 text-left transition ${selected?.agent_id === agent.agent_id ? "border-cyan/60 bg-cyan/[.05]" : "border-line hover:border-white/30"}`}>
                <span className="flex items-center justify-between gap-3">
                  <span className="truncate text-sm text-white">{agent.name}</span>
                  <span className={`h-2 w-2 shrink-0 rounded-full ${agent.status === "halted" ? "bg-danger" : "bg-acid"}`} />
                </span>
                <span className="mt-1 block truncate font-mono text-[9px] text-muted">{agent.agent_id}</span>
              </button>
            ))}
            {agents.length === 0 && <p className="p-3 text-sm leading-6 text-muted">Create one agent. Arena gives you its key immediately.</p>}
          </div>
        </aside>

        <div className="panel p-5 md:p-6">
          {showCreate ? (
            <form onSubmit={createAgent} className="mx-auto max-w-xl py-4">
              <span className="eyebrow">New agent</span>
              <h2 className="mt-2 text-2xl font-semibold">Name it. Get the key. Start testing.</h2>
              <p className="mt-2 text-sm leading-6 text-muted">No configuration required. You can change the strategy in your own code at any time.</p>
              <label className="metric-label mt-6 block">Agent name
                <input name="name" required maxLength={40} autoFocus placeholder="e.g. BTC Momentum" className="input mt-2 w-full" />
              </label>
              {error && <p className="mt-3 text-sm text-danger">{error}</p>}
              <div className="mt-5 flex gap-3">
                <button className="btn-primary" disabled={busy}>{busy ? "Creating..." : "Create agent + key"}</button>
                {agents.length > 0 && <button type="button" className="btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>}
              </div>
            </form>
          ) : selected ? (
            <div>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="metric-label">Selected agent</p>
                  <h2 className="mt-2 text-2xl font-semibold">{selected.name}</h2>
                  <p className="mt-1 font-mono text-[10px] text-muted">{selected.agent_id}</p>
                </div>
                <Status value={selected.status} />
              </div>
              <div className="mt-5"><AgentPresence activity={activity ?? selected.api_activity} /></div>
              <p className="mt-3 font-mono text-[10px] text-muted">{activity?.total_requests ?? 0} external API/MCP requests observed</p>

              <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
                <div className="border border-line bg-white/[.015] p-5">
                  <p className="metric-label">Latest result</p>
                  {latestRun ? (
                    <div className="mt-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <p className="text-white">{latestRun.period}</p>
                        <Status value={latestRun.halted ? "halted" : latestRun.status} />
                      </div>
                      <div className="mt-4 flex gap-8 font-mono text-sm">
                        <span><small className="metric-label block">Return</small>{pct(latestRun.return_pct)}</span>
                        <span><small className="metric-label block">Trades</small>{latestRun.trades}</span>
                      </div>
                      <Link href={`/sessions/${latestRun.session_id}`} className="btn-primary mt-5">Open result + chart -&gt;</Link>
                    </div>
                  ) : selected.metrics.trades > 0 ? (
                  <div className="mt-3"><p className="text-sm text-muted">Live trades are ready in the cockpit.</p><Link href={`/console/agents/${selected.agent_id}/live`} className="btn-primary mt-4">Open live results -&gt;</Link></div>
                  ) : (
                    <div className="mt-3"><p className="text-sm leading-6 text-muted">No result yet. Start a backtest; the finished run appears here automatically.</p><Link href={`/console/agents/${selected.agent_id}/backtests`} className="btn-primary mt-4">Start first backtest -&gt;</Link></div>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 lg:flex-col">
                  <KillSwitchButton agentId={selected.agent_id} status={selected.status} />
                  <Link href={`/console/agents/${selected.agent_id}/live`} className="btn-secondary">Live cockpit</Link>
                  <Link href={`/console/agents/${selected.agent_id}/backtests`} className="btn-secondary">New backtest</Link>
                  <Link href="/console/keys" className="btn-secondary">Manage key</Link>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {issued && (
        <section className="border border-acid/60 bg-acid/[.04] p-5 md:p-6" aria-live="polite" data-testid="issued-agent-key">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div>
              <span className="eyebrow">Agent created</span>
              <h2 className="mt-2 text-2xl font-semibold">Copy this key into your agent</h2>
              <p className="mt-2 text-sm text-muted">It is shown once. The Console will light up as soon as the key is used.</p>
            </div>
            <button type="button" className="btn-primary" onClick={() => navigator.clipboard.writeText(issued.apiKey)}>Copy API key</button>
          </div>
          <dl className="mt-5 grid gap-3 md:grid-cols-2">
            <div className="border border-line bg-ink p-4"><dt className="metric-label">API endpoint</dt><dd className="mt-2 break-all font-mono text-xs text-cyan">{endpoint}</dd></div>
            <div className="border border-line bg-ink p-4"><dt className="metric-label">API key</dt><dd className="mt-2 break-all font-mono text-xs text-acid">{issued.apiKey}</dd></div>
          </dl>
          <div className="mt-5"><ConnectionSnippets apiKey={issued.apiKey} /></div>
          <button type="button" onClick={() => window.location.reload()} className="btn-secondary mt-5">I saved it — show my agent</button>
        </section>
      )}
    </section>
  );
}
