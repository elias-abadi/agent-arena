"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Annotation, Trade } from "@/lib/api/schemas";
import { dateTime, money, qty } from "@/lib/format";
import { tradeKey, tradeLabel } from "./tv-chart";
import { SectionLabel } from "./ui";
import { ShareCardButton } from "./share-card-button";

const apiBase = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8000/v1";

type Props = {
  agentId: string;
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
  ownerAgentId?: string;
  live?: boolean;
};

export function CockpitFeeds({
  agentId,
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
  ownerAgentId,
  live = false,
}: Props) {
  const [trades, setTrades] = useState(initialTrades);
  const [nextTrades, setNextTrades] = useState(tradeCursor);
  const [annotations, setAnnotations] = useState(initialAnnotations);
  const [nextAnnotations, setNextAnnotations] = useState(annotationCursor);
  const [loading, setLoading] = useState<"trades" | "annotations" | null>(null);
  const tradeRows = useRef(new Map<string, HTMLTableRowElement>());

  useEffect(() => {
    if (!live) return;
    let active = true;
    const refresh = async () => {
      try {
        const [tradeResponse, annotationResponse] = await Promise.all([
          fetch(`${apiBase}/public/agents/${agentId}/trades?limit=50`, { cache: "no-store" }),
          fetch(`${apiBase}/public/agents/${agentId}/annotations?limit=50`, { cache: "no-store" }),
        ]);
        if (!tradeResponse.ok || !annotationResponse.ok) return;
        const tradeData = await tradeResponse.json();
        const annotationData = await annotationResponse.json();
        if (!active) return;
        setTrades((current) => {
          const incoming = tradeData.trades as Trade[];
          const ids = new Set(incoming.map((item) => item.fill_id));
          const next = [...incoming, ...current.filter((item) => !ids.has(item.fill_id))];
          onTradesChange(next);
          return next;
        });
        setAnnotations((current) => {
          const incoming = annotationData.annotations as Annotation[];
          const ids = new Set(incoming.map((item) => item.id));
          return [...incoming, ...current.filter((item) => !ids.has(item.id))];
        });
      } catch { /* retain last good state */ }
    };
    const timer = window.setInterval(refresh, 3_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [agentId, live, onTradesChange]);

  useEffect(() => {
    if (!scrollTradeRequest) return;
    tradeRows.current.get(scrollTradeRequest.key)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [scrollTradeRequest]);

  async function loadMore(kind: "trades" | "annotations", cursor: string) {
    setLoading(kind);
    try {
      const response = await fetch(
        `${apiBase}/public/agents/${agentId}/${kind}?limit=50&cursor=${encodeURIComponent(cursor)}`,
      );
      if (!response.ok) throw new Error(`Arena API ${response.status}`);
      const data = await response.json();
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

  const feed = useMemo(() => [
    ...trades.filter((trade) => trade.reasoning).map((trade) => ({
      id: tradeKey(trade),
      t: trade.t,
      kind: "order",
      title: `${tradeLabel(trade).text} ${trade.symbol}`,
      text: trade.reasoning!,
      trade,
    })),
    ...annotations.map((annotation) => ({
      id: annotation.id,
      t: annotation.t,
      kind: annotation.kind,
      title: annotation.symbol ?? "MARKET",
      text: annotation.text,
      trade: null,
    })),
  ].sort((left, right) => Date.parse(right.t) - Date.parse(left.t)), [annotations, trades]);

  return (
    <>
      <section className="panel min-w-0 overflow-hidden">
        <div className="border-b border-line px-5 py-4">
          <SectionLabel>Trade tape</SectionLabel>
        </div>
        <div className="max-h-[720px] overflow-auto">
          <table className="w-full min-w-[860px] text-left">
            <thead className="metric-label sticky top-0 z-10 bg-panel">
              <tr>
                {['time', 'market', 'action', 'side', 'qty', 'price', 'notional', 'realized', ...(ownerAgentId ? ['share'] : [])].map((heading) => (
                  <th key={heading} className="px-4 py-3 font-normal">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {trades.map((trade) => {
                const key = tradeKey(trade);
                const selected = key === selectedTradeKey;
                const hovered = key === hoveredTradeKey;
                const pnlClass = trade.realized_pnl == null
                  ? "text-muted"
                  : trade.realized_pnl >= 0 ? "text-acid" : "text-danger";
                return (
                  <tr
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
                    className={`cursor-pointer border-t border-line outline-none transition-colors ${
                      selected ? "bg-cyan/[.08] ring-1 ring-inset ring-cyan/40"
                        : hovered ? "bg-white/[.045]" : "hover:bg-white/[.025]"
                    }`}
                  >
                    <td className="px-4 py-3 text-muted">{dateTime(trade.t)}</td>
                    <td className="px-4 text-white">{trade.symbol}</td>
                    <td className="px-4">
                      <span
                        className="inline-flex border border-current/30 px-2 py-1 text-[10px] font-bold uppercase"
                        style={{ color: tradeLabel(trade).color }}
                      >
                        {tradeLabel(trade).text}
                      </span>
                    </td>
                    <td className={`px-4 uppercase ${trade.side === "buy" ? "text-acid" : "text-danger"}`}>
                      {trade.side}
                    </td>
                    <td className="px-4">{qty(trade.qty)}</td>
                    <td className="px-4">{money(trade.price)}</td>
                    <td className="px-4">{money(trade.notional)}</td>
                    <td className={`px-4 ${pnlClass}`}>
                      {trade.realized_pnl == null ? "—" : money(trade.realized_pnl)}
                    </td>
                    {ownerAgentId && (
                      <td className="px-4">
                        <span onClick={(event) => event.stopPropagation()}>
                          <ShareCardButton agentId={ownerAgentId} fillId={trade.fill_id} compact />
                        </span>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {nextTrades && (
          <button
            onClick={() => loadMore("trades", nextTrades)}
            disabled={loading === "trades"}
            className="btn-secondary m-5 disabled:opacity-50"
          >
            {loading === "trades" ? "Loading..." : "Load more trades"}
          </button>
        )}
      </section>

      <aside className="panel flex max-h-[720px] flex-col">
        <div className="border-b border-line px-5 py-4">
          <SectionLabel>Reasoning & annotations</SectionLabel>
        </div>
        <div className="overflow-y-auto">
          {feed.map((item) => (
            <article
              key={`${item.kind}-${item.id}`}
              onClick={() => item.trade && onTradeClick(item.trade)}
              onMouseEnter={() => onTradeHover(item.trade)}
              onMouseLeave={() => onTradeHover(null)}
              className={`border-b border-line px-5 py-4 ${
                item.trade ? "cursor-pointer hover:bg-white/[.025]" : ""
              }`}
            >
              <div className="mb-2 flex justify-between gap-3">
                <span className={`font-mono text-[9px] uppercase ${
                  item.kind === "risk" ? "text-danger" : item.kind === "order" ? "text-acid" : "text-cyan"
                }`}>
                  {item.kind}
                </span>
                <time className="font-mono text-[9px] text-muted">{dateTime(item.t)}</time>
              </div>
              <div className="font-mono text-xs text-white">{item.title}</div>
              <p className="mt-1 text-sm leading-6 text-muted">{item.text}</p>
            </article>
          ))}
          {nextAnnotations && (
            <button
              onClick={() => loadMore("annotations", nextAnnotations)}
              disabled={loading === "annotations"}
              className="btn-secondary m-4 disabled:opacity-50"
            >
              {loading === "annotations" ? "Loading..." : "Load more notes"}
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
