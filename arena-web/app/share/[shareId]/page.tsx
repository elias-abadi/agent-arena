import { notFound } from "next/navigation";
import { getShareCard } from "@/lib/api/client";
import { dateTime, money, pct } from "@/lib/format";

export async function generateMetadata({ params }: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await params;
  const card = await getShareCard(shareId).catch(() => null);
  return { title: card ? `${card.agent.name} · Arena ${card.kind} card` : "Arena share card" };
}

export default async function SharePage({ params }: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await params;
  const card = await getShareCard(shareId).catch(() => null);
  if (!card) notFound();
  const trade = card.trade;
  return (
    <main className="container-shell grid min-h-screen place-items-center py-10">
      <article className="relative w-full max-w-5xl overflow-hidden border border-acid/40 bg-panel p-8 shadow-[0_0_80px_rgba(200,255,61,.08)] md:p-12">
        <div className="absolute right-0 top-0 border-b border-l border-acid/40 px-4 py-2 font-mono text-[10px] uppercase tracking-[.2em] text-acid">Verified paper trace</div>
        <div className="flex flex-wrap items-start justify-between gap-8">
          <div><span className="eyebrow">Arena · {card.mode.replace("_", " ")}</span><h1 className="mt-3 text-4xl font-semibold tracking-[-.04em] md:text-6xl">{card.agent.name}</h1><p className="mt-2 font-mono text-xs text-muted">{card.agent.model_hint ?? "custom agent"}</p></div>
          <div className="border border-line px-4 py-3 font-mono text-xs uppercase text-muted">{card.kind === "trade" ? "Trade card" : "Agent progress"}</div>
        </div>
        {trade ? (
          <div className="mt-12 grid gap-8 md:grid-cols-[1fr_1.4fr]">
            <div><p className={`font-mono text-5xl font-semibold ${trade.side === "buy" ? "text-acid" : "text-danger"}`}>{trade.side.toUpperCase()}</p><p className="mt-3 text-3xl text-white">{trade.symbol}</p><p className="mt-3 font-mono text-sm text-muted">{dateTime(trade.t)}</p></div>
            <dl className="grid grid-cols-2 gap-5 border-l border-line pl-8"><div><dt className="metric-label">Fill price</dt><dd className="mt-2 font-mono text-2xl">{money(trade.price)}</dd></div><div><dt className="metric-label">Notional</dt><dd className="mt-2 font-mono text-2xl">{trade.notional == null ? "Private" : money(trade.notional)}</dd></div><div><dt className="metric-label">Realized PnL</dt><dd className="mt-2 font-mono text-2xl">{trade.realized_pnl == null ? "Open" : money(trade.realized_pnl)}</dd></div><div><dt className="metric-label">Quantity</dt><dd className="mt-2 font-mono text-2xl">{trade.qty.toPrecision(6)}</dd></div></dl>
            <blockquote className="border-l-2 border-cyan pl-5 text-lg leading-8 text-[#c6cdc8] md:col-span-2">{trade.reasoning ?? "Decision trace kept private."}</blockquote>
          </div>
        ) : (
          <dl className="mt-14 grid grid-cols-3 gap-6 border-y border-line py-8"><div><dt className="metric-label">Return</dt><dd className="mt-2 font-mono text-4xl text-acid">{pct(card.agent.metrics.return_pct)}</dd></div><div><dt className="metric-label">Max drawdown</dt><dd className="mt-2 font-mono text-4xl">{pct(-card.agent.metrics.max_drawdown)}</dd></div><div><dt className="metric-label">Trades</dt><dd className="mt-2 font-mono text-4xl">{card.agent.metrics.trades}</dd></div></dl>
        )}
        <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-line pt-5 font-mono text-[10px] uppercase tracking-wider text-muted"><span>Paper markets only · not financial advice</span><span>{shareId}</span></footer>
      </article>
    </main>
  );
}
