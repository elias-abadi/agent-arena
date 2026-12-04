import { notFound } from "next/navigation";
import { SessionWorkstation } from "@/components/session-workstation";
import type { Candle } from "@/components/tv-chart";
import { Metric, SectionLabel } from "@/components/ui";
import {
  getPublicSession,
  getSessionAnnotations,
  getSessionCandles,
  getSessionEquity,
  getSessionPositions,
  getSessionTrades,
} from "@/lib/api/client";
import { dateTime, pct } from "@/lib/format";

export default async function BacktestSharePage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;

  let session;
  try {
    session = await getPublicSession(sessionId);
  } catch {
    return notFound();
  }

  const [equity, positions, trades, annotations] = await Promise.all([
    getSessionEquity(sessionId),
    getSessionPositions(sessionId),
    getSessionTrades(sessionId, undefined, 200),
    getSessionAnnotations(sessionId),
  ]);

  const tradeCounts = trades.trades.reduce<Record<string, number>>((counts, trade) => {
    counts[trade.symbol] = (counts[trade.symbol] ?? 0) + 1;
    return counts;
  }, {});
  const symbols = Object.entries(tradeCounts)
    .sort(([, left], [, right]) => right - left)
    .map(([symbol]) => symbol);
  const candlesBySymbol: Record<string, Candle[]> = {};

  await Promise.all(symbols.map(async (symbol) => {
    try {
      candlesBySymbol[symbol] = (await getSessionCandles(sessionId, symbol)).candles;
    } catch {
      candlesBySymbol[symbol] = [];
    }
  }));

  const running = session.status !== "done";

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_75%_0%,rgba(145,159,150,.08),transparent_32rem)]">
      <section className="container-shell py-8 md:py-12">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <span className="border border-[#68736b] bg-[#68736b]/10 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[.2em] text-[#b3bdb6]">
            Backtest
          </span>
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted">
            Shared capability link · {session.session_id}
          </span>
        </div>

        <div className={`panel p-6 md:p-8 ${session.halted ? "border-danger/50" : "border-[#68736b]/60"}`}>
          <div className="flex flex-col justify-between gap-8 xl:flex-row xl:items-end">
            <div>
              <SectionLabel>Replay run</SectionLabel>
              <h1 className="text-3xl font-semibold tracking-[-.04em] md:text-5xl">
                {session.agent_name}
              </h1>
              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 font-mono text-xs text-muted">
                <span>{session.period}</span>
                <span>{session.interval}</span>
                <span>{session.rules_preset} rules</span>
                <span>{session.speed}</span>
                {session.halted && <span className="text-danger">HALTED</span>}
              </div>
              {running && (
                <p className="mt-4 font-mono text-xs text-cyan">
                  Running · current simulation time {dateTime(session.sim_time)}
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-7 md:gap-10">
              <Metric label="return" value={pct(session.return_pct)} accent />
              <Metric label="max DD" value={pct(-session.max_drawdown)} />
              <Metric label="trades" value={session.trades} />
            </div>
          </div>
        </div>
      </section>

      <SessionWorkstation
        sessionId={sessionId}
        candlesBySymbol={candlesBySymbol}
        equity={equity.points}
        interval={session.interval}
        initialPositions={positions.positions}
        initialTrades={trades.trades}
        tradeCursor={trades.next_cursor}
        initialAnnotations={annotations.annotations}
        annotationCursor={annotations.next_cursor}
        throughLabel={dateTime(session.sim_time)}
      />
    </div>
  );
}
