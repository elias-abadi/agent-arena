"use client";

import { useCallback, useEffect, useState } from "react";
import { apiBase } from "@/lib/api/client";
import { eventsSchema, type ArenaEvent } from "@/lib/api/schemas";
import { dateTime } from "@/lib/format";
import { SectionLabel } from "./ui";

const dangerous = new Set(["halted", "drawdown_warning"]);

function payloadText(payload: Record<string, unknown>) {
  return Object.entries(payload).map(([key, value]) =>
    `${key.replaceAll("_", " ")}: ${typeof value === "string" ? value : JSON.stringify(value)}`,
  ).join(" · ");
}

export function ActivityPanel({
  initialEvents = [],
  apiKey,
}: {
  initialEvents?: ArenaEvent[];
  apiKey?: string;
}) {
  const [events, setEvents] = useState(initialEvents);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(apiKey ? `${apiBase}/events?limit=20` : "/api/me/events?limit=20", {
        cache: "no-store",
        headers: apiKey ? { Authorization: `Bearer ${apiKey}`, "X-Arena-Client": "console" } : undefined,
      });
      if (!response.ok) throw new Error("Activity unavailable");
      const next = eventsSchema.parse(await response.json()).events;
      setEvents(next);
      window.dispatchEvent(new CustomEvent("arena:events", {
        detail: { hasAlert: next.some((event) => dangerous.has(event.type)) },
      }));
    } catch {
      setError("Could not refresh activity.");
    } finally {
      setBusy(false);
    }
  }, [apiKey]);

  useEffect(() => {
    if (apiKey || initialEvents.length === 0) void refresh();
  }, [apiKey, initialEvents.length, refresh]);

  return (
    <section className="panel overflow-hidden" data-testid="activity-panel">
      <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
        <div>
          <SectionLabel>Activity</SectionLabel>
          <p className="-mt-3 text-xs text-muted">Private control events from the engine.</p>
        </div>
        <button type="button" onClick={refresh} disabled={busy} className="btn-secondary !px-3 !py-2 disabled:opacity-50">
          {busy ? "Refreshing..." : "Refresh"}
        </button>
      </div>
      {error && <p className="border-b border-line px-5 py-3 text-sm text-danger">{error}</p>}
      {events.length === 0 ? (
        <p className="px-5 py-7 text-sm text-muted">No control events yet.</p>
      ) : (
        <ol className="divide-y divide-line">
          {events.map((event) => {
            const alert = dangerous.has(event.type);
            const detail = payloadText(event.payload);
            return (
              <li key={event.event_id} className={`grid gap-2 px-5 py-4 md:grid-cols-[150px_1fr_auto] ${alert ? "bg-danger/[.06]" : ""}`}>
                <span className={`w-fit border px-2 py-1 font-mono text-[9px] uppercase tracking-wider ${alert ? "border-danger/50 text-danger" : "border-line text-cyan"}`}>
                  {event.type === "key_used" ? "key used" : event.type.replaceAll("_", " ")}
                </span>
                <div className="min-w-0">
                  <p className="font-mono text-[10px] text-muted">{event.agent_id}</p>
                  {detail && <p className={`mt-1 break-words text-xs ${alert ? "text-danger" : "text-white"}`}>{detail}</p>}
                </div>
                <time className="font-mono text-[10px] text-muted" dateTime={event.t}>{dateTime(event.t)}</time>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
