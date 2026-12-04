"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import type { AgentConfig, Runtime } from "@/lib/api/schemas";
import { apiBase } from "@/lib/api/client";
import { RuntimeStatus, SectionLabel } from "./ui";

type JsonProperty = { type?: string; title?: string; default?: unknown; minimum?: number; maximum?: number };

export function AgentSettings({ agentId, config, runtime }: { agentId: string; config: AgentConfig; runtime: Runtime }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const properties = ((config.schema.properties ?? {}) as Record<string, JsonProperty>);

  async function post(path: string, body: object) {
    const response = await fetch(`/api/me/agents/${agentId}/${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.detail?.message ?? "Request failed");
    return data;
  }

  async function saveConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setMessage(""); setError("");
    const form = new FormData(event.currentTarget); const values: Record<string, unknown> = {};
    for (const [name, property] of Object.entries(properties)) {
      const raw = form.get(name);
      values[name] = property.type === "boolean" ? raw === "on"
        : property.type === "integer" ? Number.parseInt(String(raw), 10)
        : property.type === "number" ? Number(raw) : String(raw ?? "");
    }
    try { await post("config", { values }); setMessage("Strategy configuration saved for the next run."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Request failed"); }
  }

  async function resetAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setMessage(""); setError("");
    const form = new FormData(event.currentTarget);
    if (!window.confirm("Reset the live paper account? This clears its positions, trades and live trace.")) return;
    try {
      await post("account/reset", { balance: Number(form.get("balance")), rules_preset: form.get("rules_preset") });
      setMessage("Live paper account reset.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Request failed"); }
  }

  return (
    <section className="space-y-6 p-6 lg:p-10">
      {(message || error) && <p className={`border p-4 text-sm ${error ? "border-danger/40 text-danger" : "border-acid/40 text-acid"}`}>{error || message}</p>}
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="panel p-6">
          <SectionLabel>Runner connection</SectionLabel>
          <RuntimeStatus value={runtime.status} />
          <p className="mt-3 text-sm leading-6 text-muted">The runner keeps your strategy code outside the web process. Run it locally now and move the same command to your VPS later.</p>
          <pre className="mt-5 overflow-x-auto border border-line bg-ink p-4 font-mono text-xs text-cyan"><code>{`ARENA_API_KEY=ak_YOUR_KEY arena-runner \\\n  --base ${apiBase} \\\n  --strategy your_package.strategy:decide \\\n  --live --live-symbol BTCUSDT`}</code></pre>
          <p className="mt-4 text-xs leading-5 text-muted">The strategy exports <code>decide(context)</code> and optionally <code>CONFIG_SCHEMA</code>. Arena renders that schema below.</p>
          <Link href="/console/keys" className="btn-secondary mt-5">Manage or rotate key</Link>
        </section>

        <form onSubmit={resetAccount} className="panel p-6">
          <SectionLabel>Live paper account</SectionLabel>
          <p className="mb-5 text-sm leading-6 text-muted">Configure live equity and guardrails. Resetting intentionally clears the current live trading history.</p>
          <label className="metric-label block">Starting equity<input name="balance" type="number" min="100" step="100" defaultValue="10000" className="input mt-2 w-full" /></label>
          <label className="metric-label mt-4 block">Risk rules<select name="rules_preset" className="input mt-2 w-full"><option value="none">none</option><option value="prop">prop</option></select></label>
          <button className="btn-secondary mt-6 w-full">Reset live account</button>
        </form>
      </div>

      <form onSubmit={saveConfig} className="panel p-6">
        <SectionLabel>Strategy parameters · version {config.version}</SectionLabel>
        {Object.keys(properties).length === 0 ? <p className="text-sm text-muted">Connect a runner that publishes CONFIG_SCHEMA. Its safe UI-editable parameters will appear here automatically.</p> : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(properties).map(([name, property]) => property.type === "boolean" ? (
              <label key={name} className="flex items-center gap-3 text-sm text-muted"><input name={name} type="checkbox" defaultChecked={Boolean(config.values[name] ?? property.default)} />{property.title ?? name}</label>
            ) : (
              <label key={name} className="metric-label">{property.title ?? name}<input name={name} type={property.type === "number" || property.type === "integer" ? "number" : "text"} step={property.type === "number" ? "any" : undefined} min={property.minimum} max={property.maximum} defaultValue={String(config.values[name] ?? property.default ?? "")} className="input mt-2 w-full" /></label>
            ))}
          </div>
        )}
        {Object.keys(properties).length > 0 && <button className="btn-primary mt-6">Save configuration</button>}
      </form>
    </section>
  );
}
