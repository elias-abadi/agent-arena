"use client";

import { useState } from "react";
import { apiBase } from "@/lib/api/client";

export function KillSwitchButton({ agentId, status, apiKey }: { agentId: string; status: string; apiKey?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (status === "halted") return null;
  const paused = status === "paused";

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiKey
        ? `${apiBase}/account/${paused ? "resume" : "pause"}`
        : `/api/me/agents/${agentId}/${paused ? "resume" : "pause"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}`, "X-Arena-Client": "console" } : {}) },
        body: "{}",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail?.message ?? data?.error?.message ?? "Request failed");
      }
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Request failed");
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-3">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        data-testid="kill-switch"
        title={paused ? "Resume trading: new orders are accepted again." : "Kill switch: cancels resting orders and rejects new ones. Positions stay open and keep marking."}
        className={`font-mono text-[10px] uppercase tracking-wider disabled:opacity-50 ${paused ? "text-acid hover:text-white" : "text-danger hover:text-white"}`}
      >
        {busy ? "..." : paused ? "Resume trading" : "Pause trading"}
      </button>
      {error && <span className="font-mono text-[10px] text-danger">{error}</span>}
    </span>
  );
}
