"use client";

import { FormEvent, useEffect, useState } from "react";
import type { Owner } from "@/lib/api/schemas";
import { readStoredSandbox } from "@/lib/sandbox-storage";
import { AgentSnippets } from "./agent-snippets";
import { SectionLabel, Status } from "./ui";

type IssuedKey = { apiKey: string; message: string };

export function KeysConsole({ owner }: { owner: Owner }) {
  const [issued, setIssued] = useState<IssuedKey | null>(null);
  const [claimKey, setClaimKey] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setClaimKey(readStoredSandbox()?.api_key ?? "");
  }, []);

  async function mutate(path: string, body: object = {}) {
    const res = await fetch(`/api/me/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.detail?.message ?? data?.error?.message ?? "Request failed");
    }
    return data;
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    try {
      const data = await mutate("agents", {
        name: String(form.get("name")),
        model_hint: String(form.get("model_hint")) || null,
      });
      setIssued({ apiKey: data.api_key, message: "New agent key - shown once" });
      event.currentTarget.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Request failed");
    }
  }

  async function claim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      await mutate("agents/claim", { api_key: claimKey });
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Request failed");
    }
  }

  async function rotate(agentId: string, name: string) {
    setError("");
    try {
      const data = await mutate(`agents/${agentId}/rotate-key`);
      setIssued({ apiKey: data.api_key, message: `Rotated key for ${name} - shown once` });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Request failed");
    }
  }

  return (
    <section className="space-y-7 p-6 lg:p-10">
      <div>
        <span className="eyebrow">Keys</span>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-.03em]">Agent access</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Create account-owned agents, claim a browser sandbox, or rotate a compromised key.
        </p>
      </div>

      {error && <p className="border border-danger/40 bg-danger/5 p-4 text-sm text-danger">{error}</p>}

      {issued && (
        <section className="space-y-4 border border-acid/50 bg-acid/[.03] p-5" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="metric-label">{issued.message}</p>
              <code className="mt-2 block break-all font-mono text-sm text-acid">{issued.apiKey}</code>
            </div>
            <button type="button" className="btn-secondary !py-2" onClick={() => navigator.clipboard.writeText(issued.apiKey)}>
              Copy key
            </button>
          </div>
          <p className="text-xs text-danger">Save it now. Arena stores only its hash.</p>
          <AgentSnippets apiKey={issued.apiKey} />
          <button type="button" onClick={() => window.location.reload()} className="font-mono text-[10px] uppercase tracking-wider text-muted hover:text-white">
            Done - refresh agents
          </button>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <form onSubmit={create} className="panel space-y-4 p-6">
          <SectionLabel>Create agent</SectionLabel>
          <input name="name" required placeholder="agent name" className="w-full border border-line bg-ink px-4 py-3 font-mono text-xs" />
          <input name="model_hint" placeholder="model hint (optional)" className="w-full border border-line bg-ink px-4 py-3 font-mono text-xs" />
          <button className="btn-primary w-full">Create + issue key</button>
        </form>

        <form onSubmit={claim} className="panel space-y-4 p-6">
          <SectionLabel>Claim sandbox agent</SectionLabel>
          <p className="text-sm leading-6 text-muted">
            Attach an unowned zero-setup agent to {owner.email}. The key never leaves this request.
          </p>
          <input
            value={claimKey}
            onChange={(event) => setClaimKey(event.target.value)}
            required
            placeholder="ak_..."
            className="w-full border border-line bg-ink px-4 py-3 font-mono text-xs"
          />
          <button className="btn-secondary w-full">Claim by API key</button>
        </form>
      </div>

      <section>
        <SectionLabel>Account agents</SectionLabel>
        <div className="panel divide-y divide-line">
          {owner.agents.length === 0 && <p className="p-6 text-sm text-muted">No account-owned agents yet.</p>}
          {owner.agents.map((agent) => (
            <div key={agent.agent_id} className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <div className="flex items-center gap-3">
                  <p className="font-medium text-white">{agent.name}</p>
                  <Status value={agent.status} />
                </div>
                <p className="mt-1 font-mono text-[10px] text-muted">{agent.api_key_masked} &middot; {agent.agent_id}</p>
              </div>
              <button type="button" onClick={() => rotate(agent.agent_id, agent.name)} className="btn-secondary !py-2">
                Rotate key
              </button>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}
