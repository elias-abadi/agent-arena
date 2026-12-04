"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { runtimeSchema, type Owner } from "@/lib/api/schemas";
import { RuntimeStatus, Status } from "./ui";

export function AgentModeHeader({ agent }: { agent: Owner["agents"][number] }) {
  const pathname = usePathname();
  const [runtime, setRuntime] = useState(agent.runtime);
  const base = `/console/agents/${agent.agent_id}`;
  const tabs = [
    ["Live", `${base}/live`], ["Backtests", `${base}/backtests`], ["Settings", `${base}/settings`],
  ];

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const response = await fetch(`/api/me/agents/${agent.agent_id}/runtime`, { cache: "no-store" });
        if (response.ok && alive) setRuntime(runtimeSchema.parse(await response.json()));
      } catch {
        // Keep the last runtime state while the engine reconnects.
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 3_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [agent.agent_id]);

  return (
    <header className="border-b border-line bg-panel/35 px-6 pt-6 lg:px-10">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <div className="flex flex-wrap items-center gap-3"><RuntimeStatus value={runtime.status} /><Status value={agent.status} /></div>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-.03em]">{agent.name}</h1>
          <p className="mt-1 font-mono text-[10px] text-muted">{agent.agent_id} · {runtime.strategy_name ?? "runner not connected"}</p>
        </div>
        <Link href={`/agents/${agent.agent_id}`} className="btn-secondary !py-2">Public cockpit ↗</Link>
      </div>
      <nav className="mt-6 flex gap-1" aria-label="Agent mode">
        {tabs.map(([label, href]) => <Link key={href} href={href}
          className={`border-b-2 px-4 py-3 font-mono text-[10px] uppercase tracking-wider ${pathname === href ? "border-acid text-acid" : "border-transparent text-muted hover:text-white"}`}>
          {label}
        </Link>)}
      </nav>
    </header>
  );
}
