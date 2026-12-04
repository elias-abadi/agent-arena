"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { runtimeSchema } from "@/lib/api/schemas";
import type { Owner } from "@/lib/api/schemas";

export function ConsoleAgentSwitcher({ agents }: { agents: Owner["agents"] }) {
  const pathname = usePathname();
  const [liveAgents, setLiveAgents] = useState(agents);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const next = await Promise.all(agents.map(async (agent) => {
        try {
          const response = await fetch(`/api/me/agents/${agent.agent_id}/runtime`, { cache: "no-store" });
          if (!response.ok) return agent;
          return { ...agent, runtime: runtimeSchema.parse(await response.json()) };
        } catch {
          return agent;
        }
      }));
      if (alive) setLiveAgents(next);
    };
    void refresh();
    const timer = window.setInterval(refresh, 3_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [agents]);
  return (
    <section className="border-t border-line px-3 py-4">
      <div className="mb-3 flex items-center justify-between px-1">
        <span className="metric-label">Your agents</span>
        <Link href="/console/keys" className="font-mono text-[10px] uppercase text-acid">+ New</Link>
      </div>
      <div className="space-y-1.5">
        {liveAgents.map((agent) => {
          const selected = pathname.startsWith(`/console/agents/${agent.agent_id}`);
          const runtime = agent.runtime.status;
          const dot = runtime === "live" ? "bg-acid animate-pulse" : runtime === "backtesting"
            ? "bg-cyan animate-pulse" : runtime === "error" ? "bg-danger" : runtime === "idle" ? "bg-white" : "bg-[#455048]";
          return (
            <Link key={agent.agent_id} href={`/console/agents/${agent.agent_id}/live`}
              className={`block border px-3 py-2.5 transition ${selected ? "border-cyan/60 bg-cyan/[.05]" : "border-transparent hover:border-line"}`}>
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-xs text-white">{agent.name}</span>
                <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
              </span>
              <span className="mt-1 flex items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-wider text-muted">
                <span>{runtime}</span>
                {runtime === "backtesting" && agent.runtime.current_run_id && <span>run</span>}
              </span>
            </Link>
          );
        })}
        {liveAgents.length === 0 && <p className="px-1 text-xs leading-5 text-muted">Create your first agent to start.</p>}
      </div>
    </section>
  );
}
