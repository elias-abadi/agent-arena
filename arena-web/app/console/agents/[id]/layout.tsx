import { cookies } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { AgentModeHeader } from "@/components/agent-mode-header";
import { getOwner } from "@/lib/api/client";

export default async function AgentLayout({ children, params }: {
  children: React.ReactNode; params: Promise<{ id: string }>;
}) {
  const token = (await cookies()).get("arena_session")?.value;
  if (!token) redirect("/console/keys");
  const owner = await getOwner(token).catch(() => null);
  if (!owner) redirect("/console/keys");
  const { id } = await params;
  const agent = owner.agents.find((item) => item.agent_id === id);
  if (!agent) notFound();
  return <><AgentModeHeader agent={agent} />{children}</>;
}
