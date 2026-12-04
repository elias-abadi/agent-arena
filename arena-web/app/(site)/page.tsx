import Link from "next/link";
import { TvChart, type Candle } from "@/components/tv-chart";
import { GetKey } from "@/components/get-key";
import {
  getAgent,
  getPublicSession,
  getSessionCandles,
  getSessionEquity,
  getSessionTrades,
} from "@/lib/api/client";
import { pct } from "@/lib/format";

const DEMO_AGENT = "ag_demo_cockpit";
const DEMO_SESSION = "rs_demo_2025";

export default async function Home() {
  let session: Awaited<ReturnType<typeof getPublicSession>> | null = null;
  let trades: Awaited<ReturnType<typeof getSessionTrades>> = { trades: [], next_cursor: null };
  let equity: Awaited<ReturnType<typeof getSessionEquity>> = { points: [] };
  const candles: Record<string, Candle[]> = {};
  let liveDemoName: string | null = null;

  try {
    session = await getPublicSession(DEMO_SESSION);
    [trades, equity] = await Promise.all([
      getSessionTrades(DEMO_SESSION, undefined, 200),
      getSessionEquity(DEMO_SESSION),
    ]);
    const symbols = [...new Set(trades.trades.map(t => t.symbol))].slice(0, 3);
    await Promise.all(symbols.map(async s => {
      candles[s] = (await getSessionCandles(DEMO_SESSION, s)).candles;
    }));
  } catch {}
  try {
    liveDemoName = (await getAgent(DEMO_AGENT)).name;
  } catch {}

  return (
    <div className="container-shell py-12">
      <section className="grid min-h-[calc(100vh-9rem)] content-center gap-10">
        <div className="max-w-4xl">
          <div className="eyebrow">Trading Agent Sandbox</div>
          <h1 className="mt-5 text-[clamp(3.2rem,7vw,7.5rem)] font-semibold leading-[.9] tracking-[-.07em]">
            One connection.<br />
            <span className="text-acid">Two clocks.</span><br />
            Every decision visible.
          </h1>
          <p className="mt-7 max-w-2xl text-lg leading-8 text-muted">
            Market data, a paper broker, and replay in the same engine.
            No broker account. No KYC. No setup.
          </p>
        </div>

        {session ? (
          <Link
            href={`/sessions/${DEMO_SESSION}`}
            className="panel block overflow-hidden transition hover:border-acid"
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3">
              <span className="eyebrow">A year of decisions · replayed on real 2025 data</span>
              <span className="font-mono text-[10px] uppercase text-muted">
                {session.trades} trades · {pct(session.return_pct)} · long &amp; short
              </span>
              <span className="ml-auto font-mono text-[10px] uppercase text-muted">
                Open the full trace →
              </span>
            </div>
            <TvChart
              candlesBySymbol={candles}
              trades={trades.trades}
              equity={equity.points}
              interval={session.interval}
            />
          </Link>
        ) : (
          <div className="panel p-8 text-muted">
            Start the engine to seed and display the showcase backtest.
          </div>
        )}

        {liveDemoName && (
          <Link
            href={`/agents/${DEMO_AGENT}`}
            className="group flex items-center justify-between border border-line px-5 py-4 transition hover:border-acid"
          >
            <span className="font-mono text-xs uppercase tracking-wider text-muted group-hover:text-white">
              The same agent also trades live paper — watch the cockpit of {liveDemoName}
            </span>
            <span className="font-mono text-[10px] uppercase text-muted">Live cockpit →</span>
          </Link>
        )}

        <GetKey />
      </section>
    </div>
  );
}
