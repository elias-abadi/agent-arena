import { notFound } from "next/navigation";
import { CockpitWorkstation } from "@/components/cockpit-workstation";
import type { Candle } from "@/components/tv-chart";
import { BudgetBar, Metric, SectionLabel, Status } from "@/components/ui";
import { dateTime, money, pct } from "@/lib/format";
import {
  getAgent,
  getAgentAnnotations,
  getAgentEquity,
  getAgentTrades,
  getPublicAgentPositions,
  getPublicCandles,
} from "@/lib/api/client";

export default async function Cockpit({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let agent;
  try {
    agent = await getAgent(id);
  } catch {
    return notFound();
  }

  const [equity, trades, annotations, positions] = await Promise.all([
    getAgentEquity(id),
    getAgentTrades(id),
    getAgentAnnotations(id),
    getPublicAgentPositions(id),
  ]);
  const symbols = [...new Set([
    ...trades.trades.map((trade) => trade.symbol),
    ...positions.positions.map((position) => position.symbol),
  ])].slice(0, 8);
  const candlesBySymbol: Record<string, Candle[]> = {};
  await Promise.all(symbols.map(async (symbol) => {
    try {
      candlesBySymbol[symbol] = (await getPublicCandles(symbol)).candles;
    } catch {
      candlesBySymbol[symbol] = [];
    }
  }));

  const halted = agent.status === "halted";
  const currentEquity = equity.points.at(-1)?.equity;

  return (
    <div className={halted ? "bg-[radial-gradient(circle_at_50%_0%,rgba(255,91,91,.08),transparent_35rem)]" : ""}>
      <section className="container-shell py-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <Status value={agent.status} />
              <span className="font-mono text-[10px] uppercase tracking-widest text-muted">
                {agent.model_hint ?? "custom"} · {agent.agent_id}
              </span>
            </div>
            <h1 className="text-4xl font-semibold tracking-[-.04em] md:text-5xl">{agent.name}</h1>
            {agent.description && (
              <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">{agent.description}</p>
            )}
            <p className="mt-4 text-xs text-muted">
              Paper trading sandbox — replay results are not proof; forward performance is.
            </p>
          </div>
        </div>

        {halted && agent.rule_state && (
          <div className="mt-6 border border-danger bg-danger/10 p-4">
            <span className="eyebrow !text-danger">Account halted</span>
            <p className="mt-1">
              {agent.rule_state.halt_reason}{" "}
              <span className="font-mono text-xs text-muted">
                // {agent.rule_state.halted_at ? dateTime(agent.rule_state.halted_at) : "—"}
              </span>
            </p>
          </div>
        )}

        <div className="panel mt-6 grid gap-6 p-5 lg:grid-cols-[repeat(4,minmax(110px,1fr))_minmax(300px,1.6fr)] lg:items-center">
          <Metric label="equity" value={currentEquity == null ? "—" : money(currentEquity)} accent />
          <Metric label="return" value={pct(agent.metrics.return_pct)} />
          <Metric label="max DD" value={pct(-agent.metrics.max_drawdown)} />
          <Metric label="trades" value={agent.metrics.trades} />
          {agent.rules_preset === "prop" && agent.rule_state ? (
            <div className="grid gap-3 border-l border-line pl-5 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <BudgetBar label="Max drawdown" used={agent.rule_state.dd_used} limit={agent.rule_state.dd_limit} />
              <BudgetBar label="Daily loss" used={agent.rule_state.daily_used} limit={agent.rule_state.daily_limit} />
            </div>
          ) : (
            <div className="border-l border-line pl-5 font-mono text-[10px] uppercase tracking-wider text-muted">
              Rule budgets · none preset
            </div>
          )}
        </div>
      </section>

      <CockpitWorkstation
        agentId={id}
        symbols={symbols}
        initialCandlesBySymbol={candlesBySymbol}
        equity={equity.points}
        initialTrades={trades.trades}
        tradeCursor={trades.next_cursor}
        initialAnnotations={annotations.annotations}
        annotationCursor={annotations.next_cursor}
      />

      <section className="container-shell pb-20">
        <div className="panel p-5">
          <SectionLabel>Open positions</SectionLabel>
          {positions.positions.length === 0 ? (
            <p className="text-sm text-muted">Flat — no open positions.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] font-mono text-xs">
                <tbody>
                  {positions.positions.map((position) => (
                    <tr key={position.symbol} className="border-t border-line">
                      <td className="py-3 text-white">{position.symbol}</td>
                      <td className={position.qty > 0 ? "text-acid" : "text-danger"}>
                        {position.qty > 0 ? "LONG" : "SHORT"}
                      </td>
                      <td>{money(Math.abs(position.qty) * position.mark_price)}</td>
                      <td className={position.unrealized_pnl >= 0 ? "text-acid" : "text-danger"}>
                        {money(position.unrealized_pnl)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
