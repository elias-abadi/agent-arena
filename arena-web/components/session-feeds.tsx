"use client";

import { useEffect, useRef, useState } from "react";
import type { Annotation, Position, Trade } from "@/lib/api/schemas";
import { dateTime, money, qty } from "@/lib/format";
import { tradeKey, tradeLabel } from "./tv-chart";
import { SectionLabel } from "./ui";

const apiBase = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8000/v1";

type Props = {
  sessionId: string;
  initialPositions: Position[];
  initialTrades: Trade[];
  tradeCursor: string | null;
  initialAnnotations: Annotation[];
  annotationCursor: string | null;
  selectedTradeKey: string | null;
  hoveredTradeKey: string | null;
  scrollTradeRequest: { key: string; sequence: number } | null;
  onTradeClick: (trade: Trade) => void;
  onTradeHover: (trade: Trade | null) => void;
  onTradesChange: (trades: Trade[]) => void;
};

export function SessionFeeds({
  sessionId,
  initialPositions,
  initialTrades,
  tradeCursor,
  initialAnnotations,
  annotationCursor,
  selectedTradeKey,
  hoveredTradeKey,
  scrollTradeRequest,
  onTradeClick,
  onTradeHover,
  onTradesChange,
}: Props) {
  const [trades, setTrades] = useState(initialTrades);
  const [nextTrades, setNextTrades] = useState(tradeCursor);
  const [annotations, setAnnotations] = useState(initialAnnotations);
  const [nextAnnotations, setNextAnnotations] = useState(annotationCursor);
  const [loading, setLoading] = useState<"trades" | "annotations" | null>(null);
  const tradeRows = useRef(new Map<string, HTMLElement>());
  const closedTrades = trades.filter((trade) => (
    trade.action?.startsWith("close")
    || trade.action?.startsWith("reduce")
    || trade.action?.startsWith("flip")
  ));

  const closedDirection = (trade: Trade) => {
    if (trade.action === "flip_long") return "SHORT";
    if (trade.action === "flip_short") return "LONG";
    return trade.action?.endsWith("_short") ? "SHORT" : "LONG";
  };

  useEffect(() => {
    if (!scrollTradeRequest) return;
    tradeRows.current.get(scrollTradeRequest.key)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [scrollTradeRequest]);

  async function loadMore(kind: "trades" | "annotations", cursor: string) {
    setLoading(kind);
    try {
      const res = await fetch(
        `${apiBase}/public/sessions/${sessionId}/${kind}?limit=50&cursor=${encodeURIComponent(cursor)}`,
      );
      if (!res.ok) throw new Error(`Arena API ${res.status}`);
      const data = await res.json();
      if (kind === "trades") {
        const next = [...trades, ...data.trades] as Trade[];
        setTrades(next);
        onTradesChange(next);
        setNextTrades(data.next_cursor);
      } else {
        setAnnotations((current) => [...current, ...data.annotations]);
        setNextAnnotations(data.next_cursor);
      }
    } finally {
      setLoading(null);
    }
  }

  return (
    <section className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="panel min-w-0">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <SectionLabel>Open positions</SectionLabel>
            <span className="font-mono text-[10px] uppercase text-muted">{initialPositions.length} open</span>
          </div>
          {initialPositions.length === 0 ? (
            <p className="p-6 text-sm text-muted">No positions remained open at the latest simulation mark.</p>
          ) : (
            <div className="grid gap-px bg-line md:grid-cols-2">
              {initialPositions.map((position) => {
                const isLong = position.qty > 0;
                const pnlClass = position.unrealized_pnl >= 0 ? "text-acid" : "text-danger";
                return (
                  <article key={position.symbol} className="bg-panel p-5">
                    <div className="flex items-center justify-between gap-4 font-mono text-xs">
                      <span className="font-bold text-white">{position.symbol}</span>
                      <span className={isLong ? "text-acid" : "text-danger"}>
                        {isLong ? "LONG" : "SHORT"} {qty(Math.abs(position.qty))}
                      </span>
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-3 font-mono text-[10px] uppercase text-muted">
                      <div><dt>Entry</dt><dd className="mt-1 text-xs text-white">{money(position.entry_price)}</dd></div>
                      <div><dt>Mark</dt><dd className="mt-1 text-xs text-white">{money(position.mark_price)}</dd></div>
                      <div><dt>Leverage</dt><dd className="mt-1 text-xs text-white">{position.leverage.toFixed(1)}x</dd></div>
                      <div><dt>Unrealized PnL</dt><dd className={`mt-1 text-xs ${pnlClass}`}>{money(position.unrealized_pnl)}</dd></div>
                    </dl>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <div className="panel min-w-0">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <SectionLabel>Closed trades</SectionLabel>
            <span className="font-mono text-[10px] uppercase text-muted">{closedTrades.length} closes</span>
          </div>
          {closedTrades.length === 0 ? (
            <p className="p-6 text-sm text-muted">No position was closed in this run.</p>
          ) : (
            <div className="max-h-[360px] divide-y divide-line overflow-y-auto">
              {closedTrades.map((trade) => (
                <button
                  key={`closed:${tradeKey(trade)}`}
                  onClick={() => onTradeClick(trade)}
                  onMouseEnter={() => onTradeHover(trade)}
                  onMouseLeave={() => onTradeHover(null)}
                  className="block w-full p-5 text-left transition-colors hover:bg-white/[.025]"
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-xs">
                    <time className="text-muted">{dateTime(trade.t)}</time>
                    <span className="text-white">{trade.symbol}</span>
                    <span className="font-bold text-muted">CLOSE {closedDirection(trade)}</span>
                    <span className="ml-auto text-muted">{qty(trade.qty)} @ {money(trade.price)}</span>
                    <span className={(trade.realized_pnl ?? 0) >= 0 ? "text-acid" : "text-danger"}>
                      {money(trade.realized_pnl ?? 0)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="panel min-w-0">
        <div className="border-b border-line px-5 py-4">
          <SectionLabel>All executions + reasoning</SectionLabel>
        </div>
        {trades.length === 0 ? (
          <p className="p-6 text-sm text-muted">No trades have been filled in this run.</p>
        ) : (
          <div className="divide-y divide-line">
            {trades.map((trade) => {
              const key = tradeKey(trade);
              const selected = key === selectedTradeKey;
              const hovered = key === hoveredTradeKey;
              const pnlClass = trade.realized_pnl == null
                ? "text-muted"
                : trade.realized_pnl >= 0 ? "text-acid" : "text-danger";
              return (
                <article
                  key={key}
                  ref={(node) => {
                    if (node) tradeRows.current.set(key, node);
                    else tradeRows.current.delete(key);
                  }}
                  data-testid="trade-row"
                  data-trade-key={key}
                  tabIndex={0}
                  onClick={() => onTradeClick(trade)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") onTradeClick(trade);
                  }}
                  onMouseEnter={() => onTradeHover(trade)}
                  onMouseLeave={() => onTradeHover(null)}
                  className={`cursor-pointer p-5 outline-none transition-colors ${
                    selected ? "bg-cyan/[.08] ring-1 ring-inset ring-cyan/40"
                      : hovered ? "bg-white/[.045]" : "hover:bg-white/[.025]"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-xs">
                    <time className="text-muted">{dateTime(trade.t)}</time>
                    <span className="text-white">{trade.symbol}</span>
                    <span className="font-bold" style={{ color: tradeLabel(trade).color }}>
                      {tradeLabel(trade).text}
                    </span>
                    <span className={trade.side === "buy" ? "text-acid" : "text-danger"}>
                      {trade.side.toUpperCase()} {qty(trade.qty)} @ {money(trade.price)}
                    </span>
                    <span className="ml-auto text-muted">{money(trade.notional)}</span>
                    <span className={pnlClass}>
                      PnL {trade.realized_pnl == null ? "—" : money(trade.realized_pnl)}
                    </span>
                  </div>
                  <p className="mt-3 border-l border-white/15 pl-4 text-sm leading-6 text-[#c6cdc8]">
                    {trade.reasoning ?? "No reasoning attached."}
                  </p>
                </article>
              );
            })}
          </div>
        )}
        {nextTrades && (
          <button
            onClick={() => loadMore("trades", nextTrades)}
            disabled={loading === "trades"}
            className="btn-secondary m-5 disabled:opacity-50"
          >
            {loading === "trades" ? "Loading..." : "Load more trades"}
          </button>
        )}
        </div>

        <aside className="panel max-h-[720px] self-start overflow-y-auto">
        <div className="sticky top-0 z-10 border-b border-line bg-panel px-5 py-4">
          <SectionLabel>Annotation feed</SectionLabel>
        </div>
        {annotations.length === 0 ? (
          <p className="p-6 text-sm text-muted">No annotations were posted in this run.</p>
        ) : (
          <div className="divide-y divide-line">
            {annotations.map((annotation) => (
              <article key={annotation.id} className="p-5">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className={`font-mono text-[10px] uppercase tracking-wider ${
                    annotation.kind === "risk" ? "text-danger" : "text-cyan"
                  }`}>
                    {annotation.kind} · {annotation.symbol ?? "market"}
                  </span>
                  <time className="font-mono text-[9px] text-muted">{dateTime(annotation.t)}</time>
                </div>
                <p className="text-sm leading-6 text-[#c6cdc8]">{annotation.text}</p>
              </article>
            ))}
          </div>
        )}
        {nextAnnotations && (
          <button
            onClick={() => loadMore("annotations", nextAnnotations)}
            disabled={loading === "annotations"}
            className="btn-secondary m-5 disabled:opacity-50"
          >
            {loading === "annotations" ? "Loading..." : "Load more annotations"}
          </button>
        )}
        </aside>
      </div>
    </section>
  );
}
