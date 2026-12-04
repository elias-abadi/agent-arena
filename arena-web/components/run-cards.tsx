"use client";

import Link from "next/link";
import { useState } from "react";
import type { ConsoleRunGroup } from "@/lib/console-data";
import { dateTime, pct } from "@/lib/format";
import { Status } from "./ui";

export function RunCards({ runs, limit }: { runs: ConsoleRunGroup[]; limit?: number }) {
  const [copied, setCopied] = useState<string | null>(null);
  const sessions = runs
    .flatMap((run) => run.sessions.sessions.map((session) => ({ ...session, agentName: run.agentName })))
    .slice(0, limit);

  async function copy(sessionId: string) {
    await navigator.clipboard.writeText(`${window.location.origin}/sessions/${sessionId}`);
    setCopied(sessionId);
    window.setTimeout(() => setCopied(null), 1400);
  }

  if (sessions.length === 0) {
    return <p className="panel p-6 text-sm text-muted">No replay runs yet. Start one below and it will appear here.</p>;
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {sessions.map((session) => (
        <article key={session.session_id} className={`panel group ${session.halted ? "border-danger/50" : ""}`}>
          <Link href={`/sessions/${session.session_id}`} className="block p-5 transition-colors hover:bg-white/[.02]">
            <div className="flex justify-between gap-4">
              <span className="font-mono text-[10px] text-muted">{session.agentName}</span>
              <Status value={session.halted ? "halted" : session.status} />
            </div>
            <p className="mt-5 text-sm text-white group-hover:text-acid">{session.period}</p>
            <div className="mt-2 flex flex-wrap gap-3 font-mono text-[9px] uppercase tracking-wider text-muted">
              <span>{session.interval}</span>
              <span>{session.rules_preset}</span>
              {session.status !== "done" && <span>Stand {dateTime(session.sim_time)}</span>}
            </div>
            <dl className="mt-5 grid grid-cols-3 gap-4 font-mono text-sm">
              <div><dt className="metric-label">Return</dt><dd>{pct(session.return_pct)}</dd></div>
              <div><dt className="metric-label">Max DD</dt><dd>{pct(-session.max_drawdown)}</dd></div>
              <div><dt className="metric-label">Trades</dt><dd>{session.trades}</dd></div>
            </dl>
          </Link>
          <button
            type="button"
            onClick={() => copy(session.session_id)}
            className="w-full border-t border-line px-5 py-3 text-left font-mono text-[10px] uppercase tracking-wider text-muted hover:text-acid"
          >
            {copied === session.session_id ? "Share link copied" : "Copy share link"}
          </button>
        </article>
      ))}
    </div>
  );
}
