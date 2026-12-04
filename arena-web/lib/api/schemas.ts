import { z } from "zod";

export const ruleStateSchema = z.object({
  dd_used: z.number(),
  dd_limit: z.number(),
  daily_used: z.number(),
  daily_limit: z.number(),
  halted_at: z.string().nullable(),
  halt_reason: z.string().nullable(),
});

export const metricsSchema = z.object({
  return_pct: z.number(),
  max_drawdown: z.number(),
  trades: z.number(),
  days_active: z.number(),
});

export const apiActivitySchema = z.object({
  agent_id: z.string(),
  last_seen_at: z.string().nullable(),
  last_method: z.string().nullable(),
  last_path: z.string().nullable(),
  total_requests: z.number().int().nonnegative(),
});

export const agentSchema = z.object({
  agent_id: z.string(),
  name: z.string(),
  status: z.enum(["active", "paused", "halted"]),
  created_at: z.string(),
  model_hint: z.string().nullable(),
  description: z.string().nullable(),
  rules_preset: z.enum(["none", "prop"]),
  rule_state: ruleStateSchema.nullable(),
  metrics: metricsSchema,
});

export const equityPointSchema = z.object({ t: z.string(), equity: z.number() });
export const equitySchema = z.object({ points: z.array(equityPointSchema) });

export const tradeSchema = z.object({
  fill_id: z.string(),
  t: z.string(),
  symbol: z.string(),
  side: z.enum(["buy", "sell"]),
  qty: z.number(),
  price: z.number(),
  notional: z.number(),
  realized_pnl: z.number().nullable(),
  reasoning: z.string().nullable(),
  action: z.string().optional(),
});
export const tradesSchema = z.object({
  trades: z.array(tradeSchema),
  next_cursor: z.string().nullable(),
});

export const annotationSchema = z.object({
  id: z.string(),
  t: z.string(),
  symbol: z.string().nullable().optional(),
  kind: z.enum(["thought", "hypothesis", "risk", "postmortem"]),
  text: z.string(),
  confidence: z.number().nullable(),
});
export const annotationsSchema = z.object({
  annotations: z.array(annotationSchema),
  next_cursor: z.string().nullable(),
});

export const positionSchema = z.object({
  symbol: z.string(),
  qty: z.number(),
  entry_price: z.number(),
  mark_price: z.number(),
  unrealized_pnl: z.number(),
  leverage: z.number(),
});
export const positionsSchema = z.object({ positions: z.array(positionSchema) });

export const candleSchema = z.object({
  t: z.string(),
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  volume: z.number(),
});
export const candlesSchema = z.object({
  symbol: z.string(),
  interval: z.string(),
  candles: z.array(candleSchema),
  sim_time: z.string().optional(),
});

export const tickerSchema = z.object({
  symbol: z.string(),
  asset_class: z.string(),
  quote: z.string(),
  last: z.number(),
  change_24h_pct: z.number(),
  high_24h: z.number(),
  low_24h: z.number(),
  volume_24h_quote: z.number(),
});
export const tickersSchema = z.object({
  tickers: z.array(tickerSchema),
  as_of: z.string(),
});

export const eventSchema = z.object({
  event_id: z.string(),
  agent_id: z.string(),
  type: z.enum([
    "halted", "paused", "resumed", "reset", "claimed", "first_fill",
    "drawdown_warning", "session_done", "key_used",
  ]),
  t: z.string(),
  payload: z.record(z.unknown()),
});
export const eventsSchema = z.object({
  events: z.array(eventSchema),
  next_cursor: z.string().nullable(),
});

export const sessionSchema = z.object({
  session_id: z.string(),
  period: z.string(),
  start: z.string(),
  end: z.string(),
  interval: z.string(),
  status: z.string(),
  sim_time: z.string(),
  rules_preset: z.enum(["none", "prop"]),
  return_pct: z.number(),
  max_drawdown: z.number(),
  halted: z.boolean(),
  trades: z.number(),
});
export const sessionsSchema = z.object({
  sessions: z.array(sessionSchema),
  next_cursor: z.string().nullable(),
});

export const publicSessionSchema = sessionSchema.extend({
  speed: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
});

export const replayLimitsSchema = z.object({
  symbols: z.array(z.object({ symbol: z.string(), earliest: z.string() })),
  intervals: z.array(z.enum(["1h", "4h", "1d"])),
  speeds: z.array(z.enum(["manual", "1x", "10x", "60x"])),
  rules_presets: z.array(z.enum(["none", "prop"])),
  max_days: z.number().int().positive(),
  latest: z.string(),
});

export const runtimeSchema = z.object({
  agent_id: z.string(),
  status: z.enum(["offline", "idle", "live", "backtesting", "error"]),
  runner_id: z.string().nullable(),
  strategy_name: z.string().nullable(),
  runner_version: z.string().nullable(),
  current_run_id: z.string().nullable(),
  last_heartbeat_at: z.string().nullable(),
  config_schema: z.record(z.unknown()),
});

export const agentConfigSchema = z.object({
  agent_id: z.string(),
  values: z.record(z.unknown()),
  version: z.number().int().positive(),
  updated_at: z.string(),
  schema: z.record(z.unknown()),
});

export const runSchema = z.object({
  run_id: z.string(), agent_id: z.string(), kind: z.literal("backtest"),
  status: z.enum(["queued", "claimed", "running", "completed", "failed", "cancelled"]),
  config: z.record(z.unknown()), session_id: z.string().nullable(), progress: z.number(),
  result: z.record(z.unknown()).nullable(), error: z.string().nullable(),
  created_at: z.string(), started_at: z.string().nullable(), finished_at: z.string().nullable(),
});
export const runsSchema = z.object({ runs: z.array(runSchema) });
export const runEventSchema = z.object({
  event_id: z.string(), run_id: z.string(), agent_id: z.string(), kind: z.string(),
  message: z.string(), payload: z.record(z.unknown()), t: z.string(),
});
export const runEventsSchema = z.object({ events: z.array(runEventSchema) });

export const shareCardSchema = z.object({
  share_id: z.string(), kind: z.enum(["agent", "trade"]), mode: z.string(),
  created_at: z.string(),
  agent: z.object({ agent_id: z.string(), name: z.string(), model_hint: z.string().nullable(), metrics: metricsSchema }),
  equity: z.array(equityPointSchema).optional(),
  trade: z.object({
    fill_id: z.string(), t: z.string(), symbol: z.string(), side: z.enum(["buy", "sell"]),
    qty: z.number(), price: z.number(), realized_pnl: z.number().nullable(),
    reasoning: z.string().nullable(), notional: z.number().nullable(),
  }).optional(),
});

export const ownerSchema = z.object({
  account_id: z.string(),
  email: z.string(),
  agents: z.array(z.object({
    agent_id: z.string(),
    name: z.string(),
    status: z.enum(["active", "paused", "halted"]),
    model_hint: z.string().nullable(),
    api_key_masked: z.string(),
    created_at: z.string(),
    dashboard_url: z.string(),
    api_activity: apiActivitySchema,
    metrics: metricsSchema,
    runtime: runtimeSchema,
  })),
});

export const sandboxSchema = z.object({
  agent_id: z.string(),
  api_key: z.string(),
  dashboard_url: z.string(),
});

export type Agent = z.infer<typeof agentSchema>;
export type Trade = z.infer<typeof tradeSchema>;
export type Position = z.infer<typeof positionSchema>;
export type Annotation = z.infer<typeof annotationSchema>;
export type Owner = z.infer<typeof ownerSchema>;
export type Sessions = z.infer<typeof sessionsSchema>;
export type PublicSession = z.infer<typeof publicSessionSchema>;
export type ReplayLimits = z.infer<typeof replayLimitsSchema>;
export type Ticker = z.infer<typeof tickerSchema>;
export type ArenaEvent = z.infer<typeof eventSchema>;
export type ApiActivity = z.infer<typeof apiActivitySchema>;
export type Runtime = z.infer<typeof runtimeSchema>;
export type AgentConfig = z.infer<typeof agentConfigSchema>;
export type ArenaRun = z.infer<typeof runSchema>;
export type RunEvent = z.infer<typeof runEventSchema>;
export type ShareCard = z.infer<typeof shareCardSchema>;
