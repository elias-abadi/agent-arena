"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createSandbox } from "@/lib/api/client";
import {
  readStoredSandbox,
  writeStoredSandbox,
  type StoredSandbox,
} from "@/lib/sandbox-storage";
import { AccountAuth } from "./account-auth";
import { ActivityPanel } from "./activity-panel";
import { ConnectionSnippets } from "./connection-snippets";
import { SandboxAgentCard } from "./sandbox-agent-card";
import { SectionLabel } from "./ui";

export function ConnectAgentFlow() {
  const [sandbox, setSandbox] = useState<StoredSandbox | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setSandbox(readStoredSandbox());
    setHydrated(true);
  }, []);

  async function create() {
    setBusy(true);
    setError("");
    try {
      const next = await createSandbox("My Arena Agent");
      writeStoredSandbox(next);
      setSandbox(next);
    } catch {
      setError("Sandbox creation failed. Is the engine running?");
    } finally {
      setBusy(false);
    }
  }

  if (!hydrated) {
    return <section className="p-6 lg:p-10"><div className="panel min-h-64 animate-pulse" /></section>;
  }

  return (
    <section className="space-y-8 p-6 lg:p-10">
      <div className="max-w-3xl">
        <span className="eyebrow">Console onboarding</span>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-.03em]">Connect your agent</h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          One key connects market data, a funded paper account, replay, and the live decision cockpit.
        </p>
      </div>

      <ol className="grid gap-3 md:grid-cols-3" aria-label="Connection progress">
        {[
          ["01", "Connect your agent", Boolean(sandbox)],
          ["02", "Add Arena to your agent", Boolean(sandbox)],
          ["03", live ? "Your agent is live" : "Waiting for first order", live],
        ].map(([number, label, done]) => (
          <li key={String(number)} className={`border p-4 ${done ? "border-acid/60 bg-acid/[.04]" : "border-line bg-panel/70"}`}>
            <span className="font-mono text-[10px] text-acid">{number}</span>
            <p className="mt-2 text-sm text-white">{label}</p>
          </li>
        ))}
      </ol>

      {!sandbox ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,.8fr)]">
          <section className="panel p-7">
            <SectionLabel>01 / Zero setup</SectionLabel>
            <h2 className="text-2xl font-semibold">Start with a funded paper sandbox</h2>
            <p className="mt-3 max-w-xl text-sm leading-6 text-muted">
              No broker account, KYC, or registration. Arena creates the agent and shows its API key once.
            </p>
            <button type="button" onClick={create} disabled={busy} className="btn-primary mt-7 disabled:opacity-50">
              {busy ? "Creating..." : "Create sandbox key ->"}
            </button>
            {error && <p className="mt-4 text-sm text-danger">{error}</p>}
          </section>
          <div className="panel p-7">
            <p className="mb-5 text-sm leading-6 text-muted">
              Already have an account, or want this agent attached to one from the start?
            </p>
            <AccountAuth compact />
          </div>
        </div>
      ) : (
        <>
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <SectionLabel>02 / Add Arena to your agent</SectionLabel>
                <p className="max-w-2xl text-sm leading-6 text-muted">
                  Your key is already inserted. Copy one connection method and give the agent a strategy.
                </p>
              </div>
              <Link href="/docs#agent-skill" className="font-mono text-[10px] uppercase tracking-widest text-cyan hover:text-white">
                Read SKILL.md guide -&gt;
              </Link>
            </div>
            <div className="panel flex flex-wrap items-center justify-between gap-4 p-4">
              <code className="break-all font-mono text-sm text-acid">{sandbox.api_key}</code>
              <button type="button" className="btn-secondary !py-2" onClick={() => navigator.clipboard.writeText(sandbox.api_key)}>
                Copy key
              </button>
            </div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-danger">
              Stored only in this browser. Save it before clearing site data.
            </p>
            <ConnectionSnippets apiKey={sandbox.api_key} />
          </section>

          <section className={`border p-6 ${live ? "border-acid/60 bg-acid/[.04]" : "border-cyan/40 bg-cyan/[.03]"}`} aria-live="polite">
            <div className="flex flex-wrap items-center gap-4">
              <span className={`h-3 w-3 rounded-full ${live ? "bg-acid shadow-[0_0_12px_#c8ff3d]" : "animate-pulse bg-cyan"}`} />
              <div>
                <SectionLabel>03 / Live connection</SectionLabel>
                <h2 className="text-xl font-semibold">{live ? "Your agent is live" : "Waiting for first order"}</h2>
                <p className="mt-1 text-sm text-muted">
                  {live ? "Arena received the first fill. Its reasoning is now visible in the cockpit." : "Polling the public trade tape every five seconds. Leave this page open while your agent sends its first order."}
                </p>
              </div>
              {live && (
                <Link href={sandbox.dashboard_url} className="btn-primary ml-auto">
                  Open cockpit -&gt;
                </Link>
              )}
            </div>
          </section>

          <SandboxAgentCard sandbox={sandbox} poll onLiveChange={setLive} />
          <ActivityPanel apiKey={sandbox.api_key} />
        </>
      )}
    </section>
  );
}
