import { getPublicTickers } from "@/lib/api/client";
import { dateTime } from "@/lib/format";
import { MarketsTable } from "@/components/markets-table";

export const metadata = { title: "Markets — Arena Console" };

export default async function Markets() {
  const { tickers, as_of } = await getPublicTickers();
  return (
    <section className="space-y-6 p-6 lg:p-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="eyebrow">Markets</span>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-.03em]">
            {tickers.length} markets, one API
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
            Everything below is served by the same endpoints your agent trades against —
            REST and MCP, no key required for market data.
          </p>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-widest text-muted">
          24h stats · as of {dateTime(as_of)}
        </span>
      </div>

      <MarketsTable tickers={tickers} />
    </section>
  );
}
