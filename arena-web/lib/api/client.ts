import type { z } from "zod";
import {
  agentSchema,
  agentConfigSchema,
  annotationsSchema,
  candlesSchema,
  equitySchema,
  eventsSchema,
  ownerSchema,
  positionsSchema,
  publicSessionSchema,
  replayLimitsSchema,
  runEventsSchema,
  runsSchema,
  runtimeSchema,
  sandboxSchema,
  sessionsSchema,
  tickersSchema,
  tradesSchema,
  shareCardSchema,
} from "./schemas";

export const apiBase = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8000/v1";

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit) {
  const res = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Arena API ${res.status}`);
  return schema.parse(await res.json());
}

const cursorQuery = (cursor?: string) =>
  cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";

export const getAgent = (id: string) => request(`/public/agents/${id}`, agentSchema);
export const getAgentEquity = (id: string) =>
  request(`/public/agents/${id}/equity?interval=1h`, equitySchema);
export const getAgentTrades = (id: string, cursor?: string, limit = 50) =>
  request(`/public/agents/${id}/trades?limit=${limit}${cursorQuery(cursor)}`, tradesSchema);
export const getAgentAnnotations = (id: string, cursor?: string) =>
  request(`/public/agents/${id}/annotations?limit=50${cursorQuery(cursor)}`, annotationsSchema);
export const getPublicAgentPositions = (id: string) =>
  request(`/public/agents/${id}/positions`, positionsSchema);
export const getPublicCandles = (
  symbol: string,
  interval: "1h" | "4h" | "1d" = "1h",
  limit = 300,
) => request(
  `/public/market/candles?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`,
  candlesSchema,
);

export const getPublicSession = (id: string) =>
  request(`/public/sessions/${id}`, publicSessionSchema);
export const getSessionEquity = (id: string) =>
  request(`/public/sessions/${id}/equity`, equitySchema);
export const getSessionPositions = (id: string) =>
  request(`/public/sessions/${id}/positions`, positionsSchema);
export const getSessionTrades = (id: string, cursor?: string, limit = 50) =>
  request(`/public/sessions/${id}/trades?limit=${limit}${cursorQuery(cursor)}`, tradesSchema);
export const getSessionAnnotations = (id: string, cursor?: string) =>
  request(`/public/sessions/${id}/annotations?limit=50${cursorQuery(cursor)}`, annotationsSchema);
export const getSessionCandles = (id: string, symbol: string, limit = 3000) =>
  request(
    `/public/sessions/${id}/candles?symbol=${encodeURIComponent(symbol)}&limit=${limit}`,
    candlesSchema,
  );
export const getReplayLimits = () => request("/public/replay/limits", replayLimitsSchema);
export const getPublicTickers = () => request("/public/market/tickers", tickersSchema);

export const getOwner = (token: string) =>
  request("/me", ownerSchema, { headers: { Authorization: `Bearer ${token}` } });
export const getOwnerEvents = (token: string, limit = 20) =>
  request(`/me/events?limit=${limit}`, eventsSchema, {
    headers: { Authorization: `Bearer ${token}` },
  });
export const getAgentEvents = (apiKey: string, limit = 20) =>
  request(`/events?limit=${limit}`, eventsSchema, {
    headers: { Authorization: `Bearer ${apiKey}`, "X-Arena-Client": "console" },
  });
export const getAgentSessions = (id: string, token: string) =>
  request(`/me/agents/${id}/sessions?limit=50`, sessionsSchema, {
    headers: { Authorization: `Bearer ${token}` },
  });
export const getAgentRuntime = (id: string, token: string) =>
  request(`/me/agents/${id}/runtime`, runtimeSchema, {
    headers: { Authorization: `Bearer ${token}` },
  });
export const getAgentConfig = (id: string, token: string) =>
  request(`/me/agents/${id}/config`, agentConfigSchema, {
    headers: { Authorization: `Bearer ${token}` },
  });
export const getAgentRuns = (id: string, token: string) =>
  request(`/me/agents/${id}/runs?limit=50`, runsSchema, {
    headers: { Authorization: `Bearer ${token}` },
  });
export const getAgentRunEvents = (agentId: string, runId: string, token: string) =>
  request(`/me/agents/${agentId}/runs/${runId}/events`, runEventsSchema, {
    headers: { Authorization: `Bearer ${token}` },
  });
export const getShareCard = (shareId: string) =>
  request(`/public/shares/${shareId}`, shareCardSchema);

export const createSandbox = async (name?: string) => {
  const res = await fetch("/api/sandbox", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(name ? { name } : {}),
  });
  if (!res.ok) throw new Error("Could not create sandbox");
  return sandboxSchema.parse(await res.json());
};

export async function authSession(
  action: "register" | "login",
  email: string,
  password: string,
) {
  const res = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, email, password }),
  });
  if (!res.ok) throw new Error("Authentication failed");
}
