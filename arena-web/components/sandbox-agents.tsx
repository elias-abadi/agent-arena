"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { readStoredSandbox, type StoredSandbox } from "@/lib/sandbox-storage";
import { SandboxAgentCard } from "./sandbox-agent-card";
import { SectionLabel } from "./ui";

export function SandboxAgents() {
  const [sandbox, setSandbox] = useState<StoredSandbox | null | undefined>(undefined);

  useEffect(() => {
    setSandbox(readStoredSandbox());
  }, []);

  if (sandbox === undefined) return <div className="panel min-h-44 animate-pulse" />;
  if (!sandbox) {
    return (
      <div className="panel p-6">
        <SectionLabel>No local agent</SectionLabel>
        <p className="text-sm text-muted">Connect a sandbox agent or sign in to see account-owned agents here.</p>
        <Link href="/console" className="btn-primary mt-5">Connect agent -&gt;</Link>
      </div>
    );
  }
  return <SandboxAgentCard sandbox={sandbox} poll />;
}
