import { cookies } from "next/headers";
import { AgentSettings } from "@/components/agent-settings";
import { getAgentConfig, getAgentRuntime } from "@/lib/api/client";

export const metadata = { title: "Agent settings - Arena Console" };

export default async function AgentSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = (await cookies()).get("arena_session")!.value;
  const [config, runtime] = await Promise.all([getAgentConfig(id, token), getAgentRuntime(id, token)]);
  return <AgentSettings agentId={id} config={config} runtime={runtime} />;
}
