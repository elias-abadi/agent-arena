"use client";

import { useEffect, useState } from "react";
import type { ApiActivity } from "@/lib/api/schemas";
import { dateTime } from "@/lib/format";

export function activityAction(path: string | null) {
  if (!path) return "Waiting for the first API or MCP call";
  if (path.includes("/replay/")) return "Running a backtest";
  if (path.includes("/orders")) return "Working with orders";
  if (path.includes("/market/")) return "Reading market data";
  if (path.includes("/annotations")) return "Writing strategy notes";
  if (path.includes("/account")) return "Checking the paper account";
  return "Connected to Arena";
}

export function AgentPresence({ activity, compact = false }: { activity: ApiActivity; compact?: boolean }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, []);

  const seen = activity.last_seen_at ? Date.parse(activity.last_seen_at) : 0;
  const age = now && seen ? (now - seen) / 1000 : Number.POSITIVE_INFINITY;
  const working = age <= 15;
  const recent = age <= 300;
  const label = working ? "Agent working now" : recent ? "Connected recently" : activity.last_seen_at ? "Agent idle" : "Key ready";
  const detail = working || recent
    ? activityAction(activity.last_path)
    : activity.last_seen_at
      ? `Last key use ${dateTime(activity.last_seen_at)}`
      : "Waiting for the first API or MCP call";

  return (
    <div className={`flex items-start gap-3 ${compact ? "text-xs" : "border border-line bg-ink/60 p-4"}`} data-testid="agent-presence">
      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${working ? "animate-pulse bg-acid shadow-[0_0_12px_#c8ff3d]" : recent ? "bg-cyan" : "bg-[#455048]"}`} />
      <div>
        <p className={`font-medium ${working ? "text-acid" : recent ? "text-cyan" : "text-white"}`}>{label}</p>
        <p className="mt-0.5 text-muted">{detail}</p>
      </div>
    </div>
  );
}
