"use client";

import { useCallback, useRef, useState } from "react";
import type { Annotation, Position, Trade } from "@/lib/api/schemas";
import { SessionFeeds } from "./session-feeds";
import {
  TvChart,
  tradeKey,
  type Candle,
  type EquityPoint,
  type TvChartHandle,
} from "./tv-chart";
import { SectionLabel } from "./ui";

type Props = {
  sessionId: string;
  candlesBySymbol: Record<string, Candle[]>;
  equity: EquityPoint[];
  interval: string;
  initialPositions: Position[];
  initialTrades: Trade[];
  tradeCursor: string | null;
  initialAnnotations: Annotation[];
  annotationCursor: string | null;
  throughLabel: string;
};

export function SessionWorkstation({
  sessionId,
  candlesBySymbol,
  equity,
  interval,
  initialPositions,
  initialTrades,
  tradeCursor,
  initialAnnotations,
  annotationCursor,
  throughLabel,
}: Props) {
  const chart = useRef<TvChartHandle>(null);
  const [trades, setTrades] = useState(initialTrades);
  const [pinnedTrades, setPinnedTrades] = useState<Trade[]>([]);
  const [selectedTradeKey, setSelectedTradeKey] = useState<string | null>(null);
  const [hoveredTradeKey, setHoveredTradeKey] = useState<string | null>(null);
  const [scrollTradeRequest, setScrollTradeRequest] = useState<{ key: string; sequence: number } | null>(null);

  const selectTrade = useCallback((trade: Trade, pin = true, scrollTape = false) => {
    if (pin) setPinnedTrades([trade]);
    const key = tradeKey(trade);
    setSelectedTradeKey(key);
    if (scrollTape) {
      setScrollTradeRequest((current) => ({ key, sequence: (current?.sequence ?? 0) + 1 }));
    }
    chart.current?.scrollTo(trade.t, trade.symbol);
  }, []);

  const selectCluster = useCallback((cluster: Trade[]) => {
    setPinnedTrades(cluster);
    const selected = cluster[0] ?? null;
    const key = selected ? tradeKey(selected) : null;
    setSelectedTradeKey(key);
    if (key) {
      setScrollTradeRequest((current) => ({ key, sequence: (current?.sequence ?? 0) + 1 }));
    }
  }, []);

  const unpin = useCallback(() => {
    setPinnedTrades([]);
    setSelectedTradeKey(null);
  }, []);

  return (
    <section className="container-shell space-y-6 pb-20">
      <div className="panel min-w-0 border-[#68736b]/50">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <SectionLabel>Price / equity trace</SectionLabel>
          <span className="font-mono text-[9px] uppercase tracking-widest text-muted">
            Through {throughLabel}
          </span>
        </div>
        <TvChart
          ref={chart}
          candlesBySymbol={candlesBySymbol}
          trades={trades}
          equity={equity}
          interval={interval}
          syncQuery
          pinnedTrades={pinnedTrades}
          selectedTradeKey={selectedTradeKey}
          hoveredTradeKey={hoveredTradeKey}
          onMarkerClick={selectCluster}
          onTradeHover={(trade) => setHoveredTradeKey(trade ? tradeKey(trade) : null)}
          onPinnedTradeSelect={(trade) => selectTrade(trade, false, true)}
          onUnpin={unpin}
        />
      </div>

      <SessionFeeds
        sessionId={sessionId}
        initialPositions={initialPositions}
        initialTrades={initialTrades}
        tradeCursor={tradeCursor}
        initialAnnotations={initialAnnotations}
        annotationCursor={annotationCursor}
        selectedTradeKey={selectedTradeKey}
        hoveredTradeKey={hoveredTradeKey}
        scrollTradeRequest={scrollTradeRequest}
        onTradeClick={selectTrade}
        onTradeHover={(trade) => setHoveredTradeKey(trade ? tradeKey(trade) : null)}
        onTradesChange={setTrades}
      />
    </section>
  );
}
