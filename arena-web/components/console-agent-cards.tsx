import Link from "next/link";
import type { ConsoleAgent } from "@/lib/console-data";
import { dateTime, money, pct } from "@/lib/format";
import { KillSwitchButton } from "./kill-switch-button";
import { Status } from "./ui";
import { AgentPresence } from "./agent-presence";

export function ConsoleAgentCards({ agents }: { agents: ConsoleAgent[] }) {
  if (agents.length === 0) {
    return (
      <div className="panel grid min-h-44 place-items-center p-8 text-center">
        <div>
          <p className="text-sm text-muted">No agents connected yet.</p>
          <Link href="/console/keys" className="mt-4 inline-flex font-mono text-xs uppercase tracking-wider text-acid">
            Connect an agent -&gt;
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {agents.map((agent) => (
        <article key={agent.agent_id} data-testid="agent-card" className="panel p-5 transition-colors hover:border-acid/50">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Link href={`/console/agents/${agent.agent_id}/live`} className="text-xl font-semibold tracking-[-.02em] hover:text-acid">
                {agent.name}
              </Link>
              <p className="mt-1 font-mono text-[10px] text-muted">{agent.agent_id}</p>
            </div>
            <Status value={agent.status} />
          </div>
          <dl className="mt-6 grid grid-cols-3 gap-4 border-y border-line py-4">
            <div>
              <dt className="metric-label">Equity</dt>
              <dd className="mt-1 font-mono text-sm text-white">{agent.equity == null ? "--" : money(agent.equity)}</dd>
            </div>
            <div>
              <dt className="metric-label">Return</dt>
              <dd className={`mt-1 font-mono text-sm ${agent.metrics.return_pct >= 0 ? "text-acid" : "text-danger"}`}>
                {pct(agent.metrics.return_pct)}
              </dd>
            </div>
            <div>
              <dt className="metric-label">Trades</dt>
              <dd className="mt-1 font-mono text-sm text-white">{agent.metrics.trades}</dd>
            </div>
          </dl>
          <div className="mt-4"><AgentPresence activity={agent.api_activity} compact /></div>
          <div className="mt-4 flex items-center justify-between gap-4">
            <span className="font-mono text-[10px] text-muted">
              {agent.last_trade_at ? `Last trade ${dateTime(agent.last_trade_at)}` : "Waiting for first order"}
            </span>
            <span className="flex items-center gap-4">
              <KillSwitchButton agentId={agent.agent_id} status={agent.status} />
              <Link href={`/console/agents/${agent.agent_id}/live`} className="font-mono text-[10px] uppercase tracking-wider text-cyan hover:text-white">
                Open cockpit -&gt;
              </Link>
            </span>
          </div>
        </article>
      ))}
    </div>
  );
}
