"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiBase } from "@/lib/api/client";
import type { ReplayLimits, Sessions } from "@/lib/api/schemas";
import { readStoredSandbox, type StoredSandbox } from "@/lib/sandbox-storage";
import { BacktestStarter } from "./backtest-starter";
import { RunCards } from "./run-cards";
import { SectionLabel } from "./ui";

type SessionView = { session_id: string };

export function SandboxBacktests({ limits }: { limits: ReplayLimits }) {
  const [sandbox, setSandbox] = useState<StoredSandbox | null>(null);
  const [sessions, setSessions] = useState<Sessions | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const stored = readStoredSandbox();
    setSandbox(stored);
    if (!stored) {
      setLoaded(true);
      return;
    }

    async function load() {
      try {
        const headers = { Authorization: `Bearer ${stored!.api_key}`, "X-Arena-Client": "console" };
        const listRes = await fetch(`${apiBase}/replay/sessions`, { headers, cache: "no-store" });
        if (!listRes.ok) throw new Error("Could not load sandbox runs");
        const list = await listRes.json() as { sessions: SessionView[] };
        const summaries = await Promise.all(list.sessions.map(async (session) => {
          const res = await fetch(`${apiBase}/replay/sessions/${session.session_id}/summary`, { headers, cache: "no-store" });
          if (!res.ok) throw new Error("Could not load run summary");
          return res.json();
        }));
        setSessions({ sessions: summaries, next_cursor: null } as Sessions);
      } catch {
        setError("The stored sandbox key is no longer valid, or the engine is unavailable.");
      } finally {
        setLoaded(true);
      }
    }

    void load();
  }, []);

  return (
    <section className="space-y-8 p-6 lg:p-10">
      <div>
        <span className="eyebrow">Backtests</span>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-.03em]">Replay your thesis</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Arena owns the clock and prevents look-ahead. Your agent owns every strategy decision.
        </p>
      </div>

      {!loaded ? (
        <div className="panel min-h-40 animate-pulse" />
      ) : !sandbox ? (
        <div className="panel p-6">
          <SectionLabel>Connect first</SectionLabel>
          <p className="text-sm text-muted">Create a sandbox key before loading private replay history.</p>
          <Link href="/console" className="btn-primary mt-5">Connect agent -&gt;</Link>
        </div>
      ) : (
        <section>
          <SectionLabel>Runs for {sandbox.agent_id}</SectionLabel>
          {error ? (
            <p className="border border-danger/40 bg-danger/5 p-5 text-sm text-danger">{error}</p>
          ) : (
            <RunCards runs={[{ agentId: sandbox.agent_id, agentName: "Browser sandbox", sessions: sessions ?? { sessions: [], next_cursor: null } }]} />
          )}
        </section>
      )}

      <div id="starter">
        <BacktestStarter limits={limits} />
      </div>
    </section>
  );
}
