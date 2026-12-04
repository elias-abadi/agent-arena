import { cookies } from "next/headers";
import { ConsoleAgentCards } from "@/components/console-agent-cards";
import { SandboxAgents } from "@/components/sandbox-agents";
import { getOwner } from "@/lib/api/client";
import { loadConsoleAgents } from "@/lib/console-data";

export const metadata = { title: "Agents - Arena Console" };

export default async function AgentsPage() {
  const token = (await cookies()).get("arena_session")?.value;
  const owner = token ? await getOwner(token).catch(() => null) : null;
  const agents = owner ? await loadConsoleAgents(owner) : null;

  return (
    <section className="space-y-7 p-6 lg:p-10">
      <div>
        <span className="eyebrow">Agents</span>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-.03em]">Decision systems at a glance</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Engine-owned status, equity, return, and last activity. Open a cockpit for the full chart-to-reasoning trace.
        </p>
      </div>
      {agents ? <ConsoleAgentCards agents={agents} /> : <SandboxAgents />}
    </section>
  );
}
