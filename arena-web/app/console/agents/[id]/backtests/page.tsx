import { cookies } from "next/headers";
import { AgentBacktestConsole } from "@/components/agent-backtest-console";
import { getAgentConfig, getAgentRuns, getAgentRuntime, getReplayLimits } from "@/lib/api/client";

export const metadata = { title: "Agent backtests - Arena Console" };

export default async function AgentBacktestsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = (await cookies()).get("arena_session")!.value;
  const [limits, config, runs, runtime] = await Promise.all([
    getReplayLimits(), getAgentConfig(id, token), getAgentRuns(id, token), getAgentRuntime(id, token),
  ]);
  return <AgentBacktestConsole agentId={id} limits={limits} config={config} initialRuns={runs.runs} runtime={runtime} />;
}
