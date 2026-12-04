"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { apiBase } from "@/lib/api/client";
import type { Agent, ApiActivity } from "@/lib/api/schemas";
import type { StoredSandbox } from "@/lib/sandbox-storage";
import { dateTime, money, pct } from "@/lib/format";
import { Status } from "./ui";
import { KillSwitchButton } from "./kill-switch-button";
import { AgentPresence } from "./agent-presence";

type Snapshot = {
  agent: Agent;
  equity: number | null;
  lastTradeAt: string | null;
  activity: ApiActivity;
};

export function SandboxAgentCard({
  sandbox,
  poll = false,
  onLiveChange,
}: {
  sandbox: StoredSandbox;
  poll?: boolean;
  onLiveChange?: (live: boolean) => void;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [agentRes, equityRes, tradesRes, accountRes] = await Promise.all([
        fetch(`${apiBase}/public/agents/${sandbox.agent_id}`, { cache: "no-store" }),
        fetch(`${apiBase}/public/agents/${sandbox.agent_id}/equity?interval=1h`, { cache: "no-store" }),
        fetch(`${apiBase}/public/agents/${sandbox.agent_id}/trades?limit=1`, { cache: "no-store" }),
        fetch(`${apiBase}/account`, {
          cache: "no-store",
          headers: { Authorization: `Bearer ${sandbox.api_key}`, "X-Arena-Client": "console" },
        }),
      ]);
      if (!agentRes.ok || !equityRes.ok || !tradesRes.ok || !accountRes.ok) throw new Error("Agent unavailable");
      const agent = await agentRes.json() as Agent;
      const equity = await equityRes.json() as { points: { equity: number }[] };
      const trades = await tradesRes.json() as { trades: { t: string }[] };
      const account = await accountRes.json() as { api_activity: ApiActivity };
      const live = trades.trades.length > 0;
      setSnapshot({
        agent,
        equity: equity.points.at(-1)?.equity ?? null,
        lastTradeAt: trades.trades[0]?.t ?? null,
        activity: account.api_activity,
      });
      setUnavailable(false);
      onLiveChange?.(live);
    } catch {
      setUnavailable(true);
    }
  }, [onLiveChange, sandbox.agent_id]);

  useEffect(() => {
    void refresh();
    if (!poll) return;
    const timer = window.setInterval(refresh, 5000);
    return () => window.clearInterval(timer);
  }, [poll, refresh]);

  const agent = snapshot?.agent;

  return (
    <article data-testid="sandbox-agent-card" className="panel p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xl font-semibold">{agent?.name ?? "Sandbox agent"}</p>
          <p className="mt-1 font-mono text-[10px] text-muted">{sandbox.agent_id}</p>
        </div>
        {agent ? <Status value={agent.status} /> : <span className="font-mono text-[10px] uppercase text-muted">Loading</span>}
      </div>
      {unavailable && <p className="mt-4 text-sm text-danger">The engine is temporarily unavailable.</p>}
      {snapshot && <div className="mt-5"><AgentPresence activity={snapshot.activity} /></div>}
      <dl className="mt-5 grid grid-cols-3 gap-4 border-y border-line py-4">
        <div>
          <dt className="metric-label">Equity</dt>
          <dd className="mt-1 font-mono text-sm">{snapshot?.equity == null ? "--" : money(snapshot.equity)}</dd>
        </div>
        <div>
          <dt className="metric-label">Return</dt>
          <dd className="mt-1 font-mono text-sm">{agent ? pct(agent.metrics.return_pct) : "--"}</dd>
        </div>
        <div>
          <dt className="metric-label">Trades</dt>
          <dd className="mt-1 font-mono text-sm">{agent?.metrics.trades ?? "--"}</dd>
        </div>
      </dl>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-[10px] text-muted">
          {snapshot?.lastTradeAt ? `Last trade ${dateTime(snapshot.lastTradeAt)}` : "Waiting for first order"}
        </span>
        <Link href={sandbox.dashboard_url} className="font-mono text-[10px] uppercase tracking-wider text-cyan hover:text-white">
          Open cockpit -&gt;
        </Link>
      </div>
      {agent && (
        <div className="mt-4 border-t border-line pt-4">
          <KillSwitchButton agentId={sandbox.agent_id} status={agent.status} apiKey={sandbox.api_key} />
        </div>
      )}
      <p className="mt-5 border-t border-line pt-4 text-xs leading-5 text-muted">
        This agent lives only in this browser. <Link href="/console/keys" className="text-acid hover:text-white">Sign in and claim it</Link> to keep it in your account.
      </p>
    </article>
  );
}
