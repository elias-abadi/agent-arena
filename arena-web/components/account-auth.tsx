"use client";

import { FormEvent, useState } from "react";
import { authSession } from "@/lib/api/client";
import { SectionLabel } from "./ui";

export function AccountAuth({ compact = false }: { compact?: boolean }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await authSession(mode, String(form.get("email")), String(form.get("password")));
      window.location.assign("/console");
    } catch {
      setError("Authentication failed. Check your email and password.");
      setBusy(false);
    }
  }

  return (
    <section id="account" className={compact ? "" : "panel p-6"}>
      <SectionLabel>{mode === "login" ? "Sign in to Arena" : "Create an account"}</SectionLabel>
      <form onSubmit={submit} className="space-y-3">
        <input
          name="email"
          type="email"
          required
          placeholder="email"
          className="w-full border border-line bg-ink px-4 py-3 font-mono text-sm"
        />
        <input
          name="password"
          type="password"
          required
          minLength={8}
          placeholder="password"
          className="w-full border border-line bg-ink px-4 py-3 font-mono text-sm"
        />
        <button disabled={busy} className="btn-primary w-full disabled:opacity-50">
          {busy ? "Connecting..." : mode === "login" ? "Enter console" : "Create account"}
        </button>
      </form>
      <button
        type="button"
        onClick={() => {
          setMode(mode === "login" ? "register" : "login");
          setError("");
        }}
        className="mt-4 w-full font-mono text-[10px] uppercase tracking-wider text-muted hover:text-white"
      >
        {mode === "login" ? "Need an account? Register" : "Already registered? Sign in"}
      </button>
      {error && <p className="mt-4 text-sm text-danger">{error}</p>}
    </section>
  );
}
