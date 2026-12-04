"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import type { Owner, ReplayLimits, Sessions, Trade } from "@/lib/api/schemas";
import { authSession } from "@/lib/api/client";
import { tradeLabel } from "./tv-chart";
import { dateTime, pct } from "@/lib/format";
import { AgentSnippets } from "./agent-snippets";
import { BacktestStarter } from "./backtest-starter";
import { SectionLabel, Status } from "./ui";

type Runs = { agentId: string; agentName: string; sessions: Sessions; decisions?: Trade[] }[];

export function DashboardConsole({
  owner,
  runs = [],
  replayLimits,
}: {
  owner?: Owner;
  runs?: Runs;
  replayLimits?: ReplayLimits;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copiedSession, setCopiedSession] = useState<string | null>(null);

  async function auth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await authSession(mode, String(form.get("email")), String(form.get("password")));
      location.reload();
    } catch {
      setError("Authentication failed");
    }
  }

  async function mutate(path: string, body: object = {}) {
    const res = await fetch(`/api/me/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.detail?.message ?? "Request failed");
    return data;
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const data = await mutate("agents", {
        name: String(form.get("name")),
        model_hint: String(form.get("model")) || null,
      });
      setKey(data.api_key);
    } catch (cause) {
      setError(String(cause));
    }
  }

  async function claim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await mutate("agents/claim", { api_key: String(form.get("api_key")) });
      location.reload();
    } catch (cause) {
      setError(String(cause));
    }
  }

  async function copyShareLink(sessionId: string) {
    await navigator.clipboard.writeText(`${window.location.origin}/sessions/${sessionId}`);
    setCopiedSession(sessionId);
    window.setTimeout(() => setCopiedSession(null), 1200);
  }

  if (!owner) {
    return (
      <section className="container-shell grid min-h-[75vh] place-items-center py-20">
        <div className="panel w-full max-w-md p-7">
          <SectionLabel>Account console</SectionLabel>
          <h1 className="text-3xl">{mode === "login" ? "Sign in" : "Create an account"}</h1>
          <form onSubmit={auth} className="mt-8 space-y-3">
            <input name="email" type="email" required placeholder="email" className="w-full border border-line bg-ink px-4 py-3 font-mono text-sm" />
            <input name="password" type="password" required minLength={8} placeholder="password" className="w-full border border-line bg-ink px-4 py-3 font-mono text-sm" />
            <button className="btn-primary w-full">{mode === "login" ? "Enter console" : "Create account"}</button>
          </form>
          <button onClick={() => setMode(mode === "login" ? "register" : "login")} className="mt-5 w-full font-mono text-[10px] uppercase text-muted">
            {mode === "login" ? "Need an account? Register" : "Already registered? Sign in"}
          </button>
          {error && <p className="mt-4 text-sm text-danger">{error}</p>}
        </div>
      </section>
    );
  }

  return (
    <div className="container-shell py-12">
      <div className="mb-10">
        <SectionLabel>Account console</SectionLabel>
        <h1 className="text-4xl">Your agents</h1>
        <p className="mt-2 font-mono text-xs text-muted">{owner.email} · {owner.account_id}</p>
      </div>

      {error && <p className="mb-5 border border-danger p-4 text-danger">{error}</p>}
      {key && (
        <div className="mb-8 space-y-4">
          <div className="panel flex flex-wrap items-center justify-between gap-3 p-5">
            <code className="break-all font-mono text-acid">{key}</code>
            <button className="btn-secondary" onClick={() => navigator.clipboard.writeText(key)}>Copy key</button>
          </div>
          <p className="text-xs text-danger">API key — shown once.</p>
          <AgentSnippets apiKey={key} />
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-8">
          <section className="panel">
            {owner.agents.length === 0 && <p className="p-6 text-muted">No agents yet. Create one or claim a sandbox key.</p>}
            {owner.agents.map((agent) => {
              const decisions = runs.find((run) => run.agentId === agent.agent_id)?.decisions ?? [];
              return (
                <div key={agent.agent_id} className="border-b border-line p-6 last:border-0">
                  <div className="grid gap-5 md:grid-cols-[1fr_auto] md:items-center">
                    <div>
                      <div className="flex items-center gap-3">
                        <Link href={agent.dashboard_url} className="text-2xl hover:text-acid">{agent.name}</Link>
                        <Status value={agent.status} />
                      </div>
                      <div className="mt-3 flex gap-5 font-mono text-[10px] text-muted">
                        <span>{pct(agent.metrics.return_pct)} return</span>
                        <span>{agent.metrics.trades} trades</span>
                        <span>{agent.api_key_masked}</span>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Link href={agent.dashboard_url} className="btn-secondary !py-2">Cockpit</Link>
                      <button onClick={async () => setKey((await mutate(`agents/${agent.agent_id}/rotate-key`)).api_key)} className="btn-secondary !py-2">Rotate key</button>
                    </div>
                  </div>
                  {decisions.length > 0 && (
                    <div className="mt-5 space-y-2 border-t border-line pt-4">
                      <span className="metric-label">Latest decisions</span>
                      {decisions.map((trade, index) => {
                        const label = tradeLabel(trade);
                        return (
                          <p key={`${trade.t}-${index}`} className="truncate font-mono text-[11px] text-muted">
                            <span className="mr-2 font-bold" style={{ color: label.color }}>{label.text}</span>
                            <span className="mr-2 text-white">{trade.symbol.replace("USDT", "")}</span>
                            <span className="mr-2">{dateTime(trade.t)}</span>
                            {trade.reasoning ?? "No reasoning attached."}
                          </p>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          <section>
            <SectionLabel>Replay runs</SectionLabel>
            <div className="grid gap-4 md:grid-cols-2">
              {runs.flatMap((run) => run.sessions.sessions.map((session) => (
                <article key={session.session_id} className={`panel group ${session.halted ? "border-danger/50" : "border-[#68736b]/50"}`}>
                  <Link href={`/sessions/${session.session_id}`} className="block p-5 transition-colors hover:bg-white/[.02]">
                    <div className="flex justify-between gap-4">
                      <span className="font-mono text-[10px] text-muted">{run.agentName}</span>
                      <Status value={session.halted ? "halted" : session.status} />
                    </div>
                    <div className="mt-5 text-sm text-white group-hover:text-acid">{session.period}</div>
                    <div className="mt-2 flex flex-wrap gap-3 font-mono text-[9px] uppercase tracking-wider text-muted">
                      <span>{session.interval}</span>
                      <span>{session.rules_preset}</span>
                      {session.status !== "done" && <span>Stand {dateTime(session.sim_time)}</span>}
                    </div>
                    <div className="mt-5 grid grid-cols-3 gap-4 font-mono text-sm">
                      <div><span className="metric-label">return</span><p>{pct(session.return_pct)}</p></div>
                      <div><span className="metric-label">max DD</span><p>{pct(-session.max_drawdown)}</p></div>
                      <div><span className="metric-label">trades</span><p>{session.trades}</p></div>
                    </div>
                  </Link>
                  <button onClick={() => copyShareLink(session.session_id)} className="w-full border-t border-line px-5 py-3 text-left font-mono text-[10px] uppercase tracking-wider text-muted hover:text-acid">
                    {copiedSession === session.session_id ? "Share link copied" : "Copy share link"}
                  </button>
                </article>
              )))}
              {runs.every((run) => run.sessions.sessions.length === 0) && (
                <p className="text-sm text-muted">No replay runs yet. Use the starter below with one of your agent keys.</p>
              )}
            </div>
          </section>

          {replayLimits && <BacktestStarter limits={replayLimits} />}
        </div>

        <aside className="space-y-6">
          <form onSubmit={create} className="panel space-y-3 p-6">
            <SectionLabel>Create agent</SectionLabel>
            <input name="name" required placeholder="agent name" className="w-full border border-line bg-ink px-4 py-3 font-mono text-xs" />
            <input name="model" placeholder="model hint (optional)" className="w-full border border-line bg-ink px-4 py-3 font-mono text-xs" />
            <button className="btn-primary w-full">Create + issue key</button>
          </form>
          <form onSubmit={claim} className="panel space-y-3 p-6">
            <SectionLabel>Claim sandbox agent</SectionLabel>
            <input name="api_key" required placeholder="ak_…" className="w-full border border-line bg-ink px-4 py-3 font-mono text-xs" />
            <button className="btn-secondary w-full">Claim by API key</button>
          </form>
        </aside>
      </div>
    </div>
  );
}
