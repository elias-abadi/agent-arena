"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiBase } from "@/lib/api/client";
import { readStoredSandbox } from "@/lib/sandbox-storage";

export function ConsoleTopbar({ email }: { email?: string }) {
  const [busy, setBusy] = useState(false);
  const [hasAlert, setHasAlert] = useState(false);

  useEffect(() => {
    const update = (event: Event) => setHasAlert(Boolean((event as CustomEvent).detail?.hasAlert));
    window.addEventListener("arena:events", update);
    const sandbox = email ? null : readStoredSandbox();
    const url = email ? "/api/me/events?limit=20" : sandbox ? `${apiBase}/events?limit=20` : null;
    if (url) void fetch(url, {
      cache: "no-store",
      headers: sandbox ? { Authorization: `Bearer ${sandbox.api_key}` } : undefined,
    }).then((response) => response.ok ? response.json() : null).then((data) => {
      setHasAlert(Boolean(data?.events?.some((item: { type: string }) =>
        item.type === "halted" || item.type === "drawdown_warning")));
    }).catch(() => undefined);
    return () => window.removeEventListener("arena:events", update);
  }, [email]);

  async function logout() {
    setBusy(true);
    await fetch("/api/auth/session", { method: "DELETE" });
    window.location.assign("/console");
  }

  return (
    <header className="flex min-h-12 items-center justify-between gap-4 border-b border-line bg-ink/75 px-6 py-2 backdrop-blur lg:px-10">
      <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-muted">
        <span className="status-dot" />
        {email ? "Account connected" : "Local sandbox mode"}
        {hasAlert && <span className="border border-danger/50 px-2 py-0.5 text-danger" data-testid="activity-alert">Alert</span>}
      </div>
      {email ? (
        <div className="flex items-center gap-4">
          <span className="hidden font-mono text-[10px] text-muted sm:inline">{email}</span>
          <button
            type="button"
            onClick={logout}
            disabled={busy}
            className="font-mono text-[10px] uppercase tracking-widest text-muted hover:text-white disabled:opacity-50"
          >
            {busy ? "Signing out..." : "Log out"}
          </button>
        </div>
      ) : (
        <Link href="/console/keys" className="font-mono text-[10px] uppercase tracking-widest text-cyan hover:text-white">
          Sign in / Register
        </Link>
      )}
    </header>
  );
}
