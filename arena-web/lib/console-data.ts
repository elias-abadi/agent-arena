import {
  getAgentEquity,
  getAgentSessions,
  getAgentTrades,
} from "@/lib/api/client";
import type { Owner, Sessions } from "@/lib/api/schemas";

export type ConsoleAgent = Owner["agents"][number] & {
  equity: number | null;
  last_trade_at: string | null;
};

export type ConsoleRunGroup = {
  agentId: string;
  agentName: string;
  sessions: Sessions;
};

export async function loadConsoleAgents(owner: Owner): Promise<ConsoleAgent[]> {
  return Promise.all(owner.agents.map(async (agent) => {
    const [equity, trades] = await Promise.all([
      getAgentEquity(agent.agent_id).catch(() => ({ points: [] })),
      getAgentTrades(agent.agent_id, undefined, 1).catch(() => ({ trades: [], next_cursor: null })),
    ]);
    return {
      ...agent,
      equity: equity.points.at(-1)?.equity ?? null,
      last_trade_at: trades.trades[0]?.t ?? null,
    };
  }));
}

export async function loadConsoleRuns(owner: Owner, token: string): Promise<ConsoleRunGroup[]> {
  return Promise.all(owner.agents.map(async (agent) => ({
    agentId: agent.agent_id,
    agentName: agent.name,
    sessions: await getAgentSessions(agent.agent_id, token),
  })));
}
