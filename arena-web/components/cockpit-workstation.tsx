"use client";

import { useCallback, useRef, useState } from "react";
import type { Annotation, Trade } from "@/lib/api/schemas";
import { getPublicCandles } from "@/lib/api/client";
import { CockpitFeeds } from "./cockpit-feeds";
import {
  TvChart,
  tradeKey,
  type Candle,
  type EquityPoint,
  type TvChartHandle,
} from "./tv-chart";
import { SectionLabel } from "./ui";

type Timeframe = "1h" | "4h" | "1d";

type Props = {
  agentId: string;
  symbols: string[];
  initialCandlesBySymbol: Record<string, Candle[]>;
  equity: EquityPoint[];
  initialTrades: Trade[];
  tradeCursor: string | null;
  initialAnnotations: Annotation[];
  annotationCursor: string | null;
  ownerAgentId?: string;
};

export function CockpitWorkstation({
  agentId,
  symbols,
  initialCandlesBySymbol,
  equity,
  initialTrades,
  tradeCursor,
  initialAnnotations,
  annotationCursor,
  ownerAgentId,
}: Props) {
  const chart = useRef<TvChartHandle>(null);
  const [candlesBySymbol, setCandlesBySymbol] = useState(initialCandlesBySymbol);
  const [timeframe, setTimeframe] = useState<Timeframe>("1h");
  const [timeframeLoading, setTimeframeLoading] = useState<Timeframe | null>(null);
  const [timeframeError, setTimeframeError] = useState(false);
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

  const switchTimeframe = async (next: Timeframe) => {
    if (next === timeframe || timeframeLoading) return;
    setTimeframeLoading(next);
    setTimeframeError(false);
    try {
      const pairs = await Promise.all(symbols.map(async (symbol) => [
        symbol,
        (await getPublicCandles(symbol, next)).candles,
      ] as const));
      setCandlesBySymbol(Object.fromEntries(pairs));
      setTimeframe(next);
    } catch {
      setTimeframeError(true);
    } finally {
      setTimeframeLoading(null);
    }
  };

  return (
    <section className="container-shell space-y-6 pb-8">
      <div className="panel min-w-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <SectionLabel>Live analysis workstation</SectionLabel>
          <span className="ml-auto flex items-center gap-1" aria-label="Chart timeframe">
            {(["1h", "4h", "1d"] as Timeframe[]).map((value) => (
              <button
                key={value}
                aria-pressed={timeframe === value}
                disabled={timeframeLoading != null}
                onClick={() => switchTimeframe(value)}
                className={`px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider transition-colors disabled:opacity-40 ${
                  timeframe === value ? "bg-cyan text-ink" : "border border-line text-muted hover:text-white"
                }`}
              >
                {timeframeLoading === value ? "..." : value.toUpperCase()}
              </button>
            ))}
          </span>
          {timeframeError && (
            <span className="font-mono text-[10px] uppercase text-danger">Could not load timeframe</span>
          )}
        </div>
        <TvChart
          ref={chart}
          candlesBySymbol={candlesBySymbol}
          trades={trades}
          equity={equity}
          interval={timeframe}
          heightClassName="h-[60vh] min-h-[480px] max-h-[760px]"
          syncQuery
          pinnedTrades={pinnedTrades}
          selectedTradeKey={selectedTradeKey}
          hoveredTradeKey={hoveredTradeKey}
          onMarkerClick={selectCluster}
          onTradeHover={(trade) => setHoveredTradeKey(trade ? tradeKey(trade) : null)}
          onPinnedTradeSelect={(trade) => selectTrade(trade, false, true)}
          onUnpin={() => {
            setPinnedTrades([]);
            setSelectedTradeKey(null);
          }}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,.65fr)]">
        <CockpitFeeds
          agentId={agentId}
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
          ownerAgentId={ownerAgentId}
          live
        />
      </div>
    </section>
  );
}
