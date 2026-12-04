import { cookies } from "next/headers";
import type { Candle } from "@/components/tv-chart";
import { CockpitWorkstation } from "@/components/cockpit-workstation";
import { ShareCardButton } from "@/components/share-card-button";
import { Metric, RuntimeStatus, SectionLabel } from "@/components/ui";
import { money, pct } from "@/lib/format";
import {
  getAgent, getAgentAnnotations, getAgentEquity, getAgentRuntime, getAgentTrades,
  getPublicAgentPositions, getPublicCandles,
} from "@/lib/api/client";

export const metadata = { title: "Live agent - Arena Console" };

export default async function AgentLivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = (await cookies()).get("arena_session")!.value;
  const [agent, equity, trades, annotations, positions, runtime] = await Promise.all([
    getAgent(id), getAgentEquity(id), getAgentTrades(id), getAgentAnnotations(id),
    getPublicAgentPositions(id), getAgentRuntime(id, token),
  ]);
  const symbols = [...new Set([
    ...trades.trades.map((trade) => trade.symbol),
    ...positions.positions.map((position) => position.symbol),
  ])].slice(0, 8);
  const chartSymbols = symbols.length ? symbols : ["BTCUSDT"];
  const candlesBySymbol: Record<string, Candle[]> = {};
  await Promise.all(chartSymbols.map(async (symbol) => {
    candlesBySymbol[symbol] = await getPublicCandles(symbol).then((data) => data.candles).catch(() => []);
  }));
  const currentEquity = equity.points.at(-1)?.equity;

  return (
    <div className="space-y-8 py-8">
      <section className="px-6 lg:px-10">
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="panel grid gap-5 p-5 sm:grid-cols-4">
            <Metric label="Equity" value={currentEquity == null ? "—" : money(currentEquity)} accent />
            <Metric label="Return" value={pct(agent.metrics.return_pct)} />
            <Metric label="Max DD" value={pct(-agent.metrics.max_drawdown)} />
            <Metric label="Trades" value={agent.metrics.trades} />
          </div>
          <aside className="panel p-5">
            <SectionLabel>Runtime</SectionLabel>
            <RuntimeStatus value={runtime.status} />
            <p className="mt-3 text-sm leading-6 text-muted">
              {runtime.status === "offline" ? "Start arena-runner with this agent's key to control it from the Console." : `${runtime.strategy_name ?? "Custom strategy"} on ${runtime.runner_id}`}
            </p>
            <div className="mt-4"><ShareCardButton agentId={id} /></div>
          </aside>
        </div>
      </section>

      <CockpitWorkstation
        agentId={id} symbols={chartSymbols} initialCandlesBySymbol={candlesBySymbol}
        equity={equity.points} initialTrades={trades.trades} tradeCursor={trades.next_cursor}
        initialAnnotations={annotations.annotations} annotationCursor={annotations.next_cursor}
        ownerAgentId={id}
      />

      <section className="px-6 lg:px-10">
        <div className="panel p-5">
          <SectionLabel>Open positions</SectionLabel>
          {positions.positions.length === 0 ? <p className="text-sm text-muted">Flat — no open positions.</p> : (
            <div className="overflow-x-auto"><table className="w-full min-w-[560px] font-mono text-xs"><tbody>
              {positions.positions.map((position) => <tr key={position.symbol} className="border-t border-line">
                <td className="py-3 text-white">{position.symbol}</td>
                <td className={position.qty > 0 ? "text-acid" : "text-danger"}>{position.qty > 0 ? "LONG" : "SHORT"}</td>
                <td>{money(Math.abs(position.qty) * position.mark_price)}</td>
                <td className={position.unrealized_pnl >= 0 ? "text-acid" : "text-danger"}>{money(position.unrealized_pnl)}</td>
              </tr>)}
            </tbody></table></div>
          )}
        </div>
      </section>
    </div>
  );
}
