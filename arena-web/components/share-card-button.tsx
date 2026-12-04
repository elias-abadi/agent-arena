"use client";

import { useState } from "react";

export function ShareCardButton({ agentId, fillId, compact = false }: {
  agentId: string; fillId?: string; compact?: boolean;
}) {
  const [state, setState] = useState<"idle" | "busy" | "ready" | "error">("idle");
  const [shareUrl, setShareUrl] = useState("");
  async function share() {
    setState("busy");
    const path = fillId
      ? `/api/me/agents/${agentId}/trades/${fillId}/share`
      : `/api/me/agents/${agentId}/share`;
    try {
      const response = await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ redact_notional: false, redact_reasoning: false }),
      });
      if (!response.ok) throw new Error("share failed");
      const data = await response.json();
      const url = `${window.location.origin}${data.url}`;
      setShareUrl(url);
      try { await navigator.clipboard.writeText(url); } catch { /* The visible link is the fallback. */ }
      setState("ready");
    } catch {
      setState("error");
    }
  }
  const classes = compact ? "font-mono text-[9px] uppercase text-cyan hover:text-white" : "btn-secondary !py-2";
  if (state === "ready") return <a href={shareUrl} target="_blank" rel="noreferrer" className={classes}>Open share card ↗</a>;
  return <button type="button" onClick={share} disabled={state === "busy"} className={classes}>
    {state === "busy" ? "Creating…" : state === "error" ? "Try again" : fillId ? "Share card" : "Share agent card"}
  </button>;
}
