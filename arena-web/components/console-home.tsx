import { cookies } from "next/headers";
import { ActivityPanel } from "./activity-panel";
import { AgentWorkspace } from "./agent-workspace";
import { ConnectAgentFlow } from "./connect-agent-flow";
import { getOwner, getOwnerEvents } from "@/lib/api/client";
import { loadConsoleAgents, loadConsoleRuns } from "@/lib/console-data";

export default async function ConsoleHome() {
  const token = (await cookies()).get("arena_session")?.value;
  if (!token) return <ConnectAgentFlow />;

  try {
    const owner = await getOwner(token);
    const [agents, runs, activity] = await Promise.all([
      loadConsoleAgents(owner),
      loadConsoleRuns(owner, token),
      getOwnerEvents(token),
    ]);

    return (
      <section className="space-y-8 p-6 lg:p-10">
        <div>
          <span className="eyebrow">Overview</span>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-.03em]">Agent control center</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Choose an agent, watch its key activity, and open the latest result without hunting through the Console.</p>
          <p className="mt-2 font-mono text-[10px] text-muted">{owner.email} &middot; {owner.account_id}</p>
        </div>

        <AgentWorkspace agents={agents} runs={runs} />

        <ActivityPanel initialEvents={activity.events} />
      </section>
    );
  } catch {
    return <ConnectAgentFlow />;
  }
}
