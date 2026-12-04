"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AreaSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type SeriesMarker,
  type UTCTimestamp,
} from "lightweight-charts";
import { money, qty } from "@/lib/format";

export type Candle = {
  t: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type ChartTrade = {
  fill_id: string;
  t: string;
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  price: number;
  notional: number;
  realized_pnl: number | null;
  reasoning: string | null;
  action?: string;
};

export type EquityPoint = { t: string; equity: number };
export type ChartRange = "1m" | "3m" | "ytd" | "all";
export type TvChartHandle = { scrollTo: (t: string, symbol?: string) => void };

type IndicatorKey = "sma20" | "sma50" | "ema12" | "ema26" | "vol" | "pos";
type MarkerApi = { setMarkers: (markers: SeriesMarker<UTCTimestamp>[]) => void };
type PriceSeries = ISeriesApi<"Candlestick">;

type TradeCluster = {
  id: string;
  time: UTCTimestamp;
  trades: ChartTrade[];
};

type MarkerKind = "LONG" | "SHORT" | "CLOSE";
type TradeMarkerGroup = {
  id: string;
  time: UTCTimestamp;
  kind: MarkerKind;
  trades: ChartTrade[];
};

type Props = {
  candlesBySymbol: Record<string, Candle[]>;
  trades: ChartTrade[];
  equity: EquityPoint[];
  interval?: string;
  heightClassName?: string;
  syncQuery?: boolean;
  pinnedTrades?: ChartTrade[];
  selectedTradeKey?: string | null;
  hoveredTradeKey?: string | null;
  onMarkerClick?: (trades: ChartTrade[]) => void;
  onTradeHover?: (trade: ChartTrade | null) => void;
  onPinnedTradeSelect?: (trade: ChartTrade) => void;
  onUnpin?: () => void;
};

const C = {
  up: "#c8ff3d",
  down: "#ff5b5b",
  cyan: "#52e8e8",
  grid: "#161b18",
  text: "#89938c",
  border: "#202722",
};

const DEFAULT_INDICATORS = new Set<IndicatorKey>(["sma20", "sma50", "pos"]);
const INDICATORS: { key: IndicatorKey; label: string; color: string }[] = [
  { key: "sma20", label: "SMA 20", color: C.cyan },
  { key: "sma50", label: "SMA 50", color: "#e8b452" },
  { key: "ema12", label: "EMA 12", color: "#d59bff" },
  { key: "ema26", label: "EMA 26", color: "#6f8cff" },
  { key: "vol", label: "VOL", color: C.text },
  { key: "pos", label: "L/S", color: C.up },
];

const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000) as UTCTimestamp;

export function tradeKey(trade: ChartTrade) {
  return trade.fill_id;
}

function movingAverage(candles: Candle[], period: number) {
  const out: { time: UTCTimestamp; value: number }[] = [];
  let sum = 0;
  for (let index = 0; index < candles.length; index++) {
    sum += candles[index].close;
    if (index >= period) sum -= candles[index - period].close;
    if (index >= period - 1) {
      out.push({ time: ts(candles[index].t), value: sum / period });
    }
  }
  return out;
}

function exponentialAverage(candles: Candle[], period: number) {
  if (candles.length < period) return [];
  const out: { time: UTCTimestamp; value: number }[] = [];
  const multiplier = 2 / (period + 1);
  let value = candles.slice(0, period).reduce((sum, candle) => sum + candle.close, 0) / period;
  out.push({ time: ts(candles[period - 1].t), value });
  for (let index = period; index < candles.length; index++) {
    value = (candles[index].close - value) * multiplier + value;
    out.push({ time: ts(candles[index].t), value });
  }
  return out;
}

/** Long/short state per bar, derived from raw fills for chart shading only. */
function positionBand(candles: Candle[], trades: ChartTrade[]) {
  const out: { time: UTCTimestamp; value: number; color: string }[] = [];
  let tradeIndex = 0;
  let position = 0;
  for (const candle of candles) {
    const barTime = Date.parse(candle.t);
    while (tradeIndex < trades.length && Date.parse(trades[tradeIndex].t) <= barTime) {
      position += trades[tradeIndex].side === "buy" ? trades[tradeIndex].qty : -trades[tradeIndex].qty;
      tradeIndex++;
    }
    if (Math.abs(position) > 1e-9) {
      out.push({
        time: ts(candle.t),
        value: 1,
        color: position > 0 ? "rgba(200,255,61,.35)" : "rgba(255,91,91,.35)",
      });
    }
  }
  return out;
}

/** Engine-computed position action -> human marker. Falls back to direction. */
export function tradeLabel(trade: ChartTrade): { text: string; color: string } {
  const action = trade.action ?? "";
  if (action.endsWith("_long") && !action.startsWith("close") && !action.startsWith("reduce")) {
    return { text: "LONG", color: C.up };
  }
  if (action.endsWith("_short") && !action.startsWith("close") && !action.startsWith("reduce")) {
    return { text: "SHORT", color: C.down };
  }
  if (action.startsWith("close") || action.startsWith("reduce")) {
    return { text: "CLOSE", color: C.text };
  }
  return trade.side === "buy"
    ? { text: "LONG", color: C.up }
    : { text: "SHORT", color: C.down };
}

function markerKinds(trade: ChartTrade): MarkerKind[] {
  if (trade.action === "flip_long") return ["CLOSE", "LONG"];
  if (trade.action === "flip_short") return ["CLOSE", "SHORT"];
  return [tradeLabel(trade).text as MarkerKind];
}

function barForTrade(candles: Candle[], trade: ChartTrade) {
  const target = Date.parse(trade.t);
  let low = 0;
  let high = candles.length - 1;
  let match = 0;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (Date.parse(candles[middle].t) <= target) {
      match = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return ts(candles[match].t);
}

function clusterTrades(candles: Candle[], trades: ChartTrade[]) {
  if (candles.length === 0) return [];
  const grouped = new Map<number, ChartTrade[]>();
  for (const trade of trades) {
    const time = barForTrade(candles, trade);
    grouped.set(time, [...(grouped.get(time) ?? []), trade]);
  }
  return [...grouped.entries()]
    .sort(([left], [right]) => left - right)
    .map(([time, cluster]) => ({
      id: `trade-cluster:${time}`,
      time: time as UTCTimestamp,
      trades: cluster,
    }));
}

function markerGroups(clusters: TradeCluster[]) {
  return clusters.flatMap((cluster) => {
    const groups = new Map<MarkerKind, ChartTrade[]>();
    for (const trade of cluster.trades) {
      for (const kind of markerKinds(trade)) {
        groups.set(kind, [...(groups.get(kind) ?? []), trade]);
      }
    }
    return [...groups.entries()].map(([kind, trades]) => ({
      id: `trade-marker:${cluster.time}:${kind.toLowerCase()}`,
      time: cluster.time,
      kind,
      trades,
    } satisfies TradeMarkerGroup));
  });
}

function markerData(groups: TradeMarkerGroup[], highlightedKey?: string | null) {
  return groups.map((group) => {
    const highlighted = highlightedKey != null && group.trades.some((trade) => tradeKey(trade) === highlightedKey);
    const closing = group.kind === "CLOSE";
    return {
      id: group.id,
      time: group.time,
      position: closing ? "inBar" : group.kind === "LONG" ? "belowBar" : "aboveBar",
      shape: closing ? "circle" : group.kind === "LONG" ? "arrowUp" : "arrowDown",
      color: closing ? C.cyan : group.kind === "LONG" ? C.up : C.down,
      text: group.kind,
      size: highlighted ? 3 : closing ? 1 : 2,
    } satisfies SeriesMarker<UTCTimestamp>;
  });
}

function clampPeriod(value: number, fallback: number) {
  return Number.isFinite(value) ? Math.min(300, Math.max(2, Math.round(value))) : fallback;
}

function parseRange(value: string | null): ChartRange {
  return value === "1m" || value === "3m" || value === "ytd" || value === "all" ? value : "all";
}

function rangeFor(times: UTCTimestamp[], range: ChartRange) {
  if (times.length === 0) return null;
  const from = times[0];
  const to = times.at(-1)!;
  if (range === "all") return { from, to };
  if (range === "ytd") {
    const lastDate = new Date(Number(to) * 1000);
    return {
      from: Math.max(from, Math.floor(Date.UTC(lastDate.getUTCFullYear(), 0, 1) / 1000)) as UTCTimestamp,
      to,
    };
  }
  const days = range === "1m" ? 30 : 90;
  return { from: Math.max(from, Number(to) - days * 86_400) as UTCTimestamp, to };
}

function syncUrl(
  indicators: Set<IndicatorKey>,
  range: ChartRange,
  periods: { smaFast: number; smaSlow: number; emaFast: number; emaSlow: number },
) {
  const url = new URL(window.location.href);
  url.searchParams.set("ind", INDICATORS.map(({ key }) => key).filter((key) => indicators.has(key)).join(","));
  url.searchParams.set("range", range);
  url.searchParams.set("sma", `${periods.smaFast},${periods.smaSlow}`);
  url.searchParams.set("ema", `${periods.emaFast},${periods.emaSlow}`);
  window.history.replaceState(null, "", `${url.pathname}?${url.searchParams.toString()}${url.hash}`);
}

export const TvChart = forwardRef<TvChartHandle, Props>(function TvChart({
  candlesBySymbol,
  trades,
  equity,
  interval = "1h",
  heightClassName = "h-[420px]",
  syncQuery = false,
  pinnedTrades = [],
  selectedTradeKey = null,
  hoveredTradeKey = null,
  onMarkerClick,
  onTradeHover,
  onPinnedTradeSelect,
  onUnpin,
}, ref) {
  const symbols = Object.keys(candlesBySymbol);
  const tabs = [...symbols, ...(equity.length > 1 ? ["EQUITY"] : [])];
  const [tab, setTab] = useState(tabs[0] ?? "EQUITY");
  const [hoveredTrades, setHoveredTrades] = useState<ChartTrade[]>([]);
  const [indicators, setIndicators] = useState<Set<IndicatorKey>>(() => new Set(DEFAULT_INDICATORS));
  const [periods, setPeriods] = useState({ smaFast: 20, smaSlow: 50, emaFast: 12, emaSlow: 26 });
  const [range, setRange] = useState<ChartRange>("all");
  const [fullscreen, setFullscreen] = useState(false);
  const [queryReady, setQueryReady] = useState(!syncQuery);
  const el = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceSeriesRef = useRef<PriceSeries | null>(null);
  const markerApiRef = useRef<MarkerApi | null>(null);
  const clustersRef = useRef<TradeCluster[]>([]);
  const pendingScroll = useRef<{ t: string; symbol?: string } | null>(null);
  const rangeRef = useRef<ChartRange>(range);
  const markerClickRef = useRef(onMarkerClick);
  const tradeHoverRef = useRef(onTradeHover);
  markerClickRef.current = onMarkerClick;
  tradeHoverRef.current = onTradeHover;
  rangeRef.current = range;

  const symbolTrades = useMemo(
    () => trades
      .filter((trade) => trade.symbol === tab)
      .sort((left, right) => Date.parse(left.t) - Date.parse(right.t)),
    [trades, tab],
  );
  const candles = tab === "EQUITY" ? [] : candlesBySymbol[tab] ?? [];
  const hasChartData = tab === "EQUITY" ? equity.length > 1 : candles.length > 0;
  const clusters = useMemo(() => clusterTrades(candles, symbolTrades), [candles, symbolTrades]);
  const markers = useMemo(() => markerGroups(clusters), [clusters]);
  const activeHighlight = hoveredTradeKey ?? selectedTradeKey ?? (
    hoveredTrades.length === 1 ? tradeKey(hoveredTrades[0]) : null
  );

  useEffect(() => {
    if (!syncQuery) return;
    const query = new URLSearchParams(window.location.search);
    const requested = query.get("ind");
    if (requested != null) {
      const values = requested.split(",").filter((value): value is IndicatorKey => (
        INDICATORS.some(({ key }) => key === value)
      ));
      setIndicators(new Set(values));
    }
    setRange(parseRange(query.get("range")));
    const sma = query.get("sma")?.split(",").map(Number);
    const ema = query.get("ema")?.split(",").map(Number);
    setPeriods((current) => ({
      smaFast: clampPeriod(sma?.[0] ?? current.smaFast, current.smaFast),
      smaSlow: clampPeriod(sma?.[1] ?? current.smaSlow, current.smaSlow),
      emaFast: clampPeriod(ema?.[0] ?? current.emaFast, current.emaFast),
      emaSlow: clampPeriod(ema?.[1] ?? current.emaSlow, current.emaSlow),
    }));
    setQueryReady(true);
  }, [syncQuery]);

  useEffect(() => {
    if (!fullscreen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [fullscreen]);

  const applyRange = useCallback((chart: IChartApi, nextRange: ChartRange) => {
    const times = tab === "EQUITY"
      ? equity.map((point) => ts(point.t))
      : (candlesBySymbol[tab] ?? []).map((candle) => ts(candle.t));
    const visible = rangeFor(times, nextRange);
    if (visible) chart.timeScale().setVisibleRange(visible);
  }, [candlesBySymbol, equity, tab]);

  const focusTime = useCallback((t: string) => {
    const chart = chartRef.current;
    if (!chart) return;
    const center = Number(ts(t));
    const data = candlesBySymbol[tab] ?? [];
    const barSeconds = data.length > 1
      ? Math.max(60, Number(ts(data[1].t)) - Number(ts(data[0].t)))
      : 3_600;
    const halfWindow = barSeconds * 24;
    chart.timeScale().setVisibleRange({
      from: (center - halfWindow) as UTCTimestamp,
      to: (center + halfWindow) as UTCTimestamp,
    });
    const trade = trades.find((candidate) => candidate.t === t && candidate.symbol === tab);
    if (trade && priceSeriesRef.current) {
      chart.setCrosshairPosition(trade.price, ts(t), priceSeriesRef.current);
    }
  }, [candlesBySymbol, tab, trades]);

  useImperativeHandle(ref, () => ({
    scrollTo(t, symbol) {
      if (symbol && symbol !== tab && symbols.includes(symbol)) {
        pendingScroll.current = { t, symbol };
        setTab(symbol);
        return;
      }
      focusTime(t);
    },
  }), [focusTime, symbols, tab]);

  useEffect(() => {
    if (!el.current || !queryReady || !hasChartData) return;
    const chart = createChart(el.current, {
      autoSize: true,
      layout: {
        background: { color: "transparent" },
        textColor: C.text,
        fontSize: 11,
        attributionLogo: true,
      },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      rightPriceScale: { borderColor: C.border },
      timeScale: { borderColor: C.border, timeVisible: true, secondsVisible: false },
      crosshair: {
        horzLine: { labelBackgroundColor: "#2a332c" },
        vertLine: { labelBackgroundColor: "#2a332c" },
      },
    });
    chartRef.current = chart;
    priceSeriesRef.current = null;
    markerApiRef.current = null;
    clustersRef.current = clusters;

    if (tab === "EQUITY") {
      const area = chart.addSeries(AreaSeries, {
        lineColor: C.up,
        topColor: "rgba(200,255,61,.25)",
        bottomColor: "rgba(200,255,61,.02)",
        lineWidth: 2,
      });
      area.setData(equity.map((point) => ({ time: ts(point.t), value: point.equity })));
    } else {
      const series = chart.addSeries(CandlestickSeries, {
        upColor: "transparent",
        downColor: C.down,
        borderUpColor: C.up,
        borderDownColor: C.down,
        wickUpColor: C.up,
        wickDownColor: C.down,
      });
      priceSeriesRef.current = series;
      series.setData(candles.map((candle) => ({
        time: ts(candle.t),
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
      })));

      const addLine = (data: { time: UTCTimestamp; value: number }[], color: string) => {
        if (data.length === 0) return;
        const line = chart.addSeries(LineSeries, {
          color,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        line.setData(data);
      };
      if (indicators.has("sma20")) addLine(movingAverage(candles, periods.smaFast), C.cyan);
      if (indicators.has("sma50")) addLine(movingAverage(candles, periods.smaSlow), "#e8b452");
      if (indicators.has("ema12")) addLine(exponentialAverage(candles, periods.emaFast), "#d59bff");
      if (indicators.has("ema26")) addLine(exponentialAverage(candles, periods.emaSlow), "#6f8cff");

      if (indicators.has("pos") && symbolTrades.length > 0) {
        const band = chart.addSeries(HistogramSeries, {
          priceScaleId: "position",
          priceLineVisible: false,
          lastValueVisible: false,
          priceFormat: { type: "volume" },
        });
        band.setData(positionBand(candles, symbolTrades));
        chart.priceScale("position").applyOptions({
          scaleMargins: { top: 0.94, bottom: 0 },
          visible: false,
        });
      }

      if (indicators.has("vol")) {
        const volume = chart.addSeries(HistogramSeries, {
          priceFormat: { type: "volume" },
          priceLineVisible: false,
          lastValueVisible: false,
        }, 1);
        volume.setData(candles.map((candle) => ({
          time: ts(candle.t),
          value: candle.volume,
          color: candle.close >= candle.open ? "rgba(200,255,61,.35)" : "rgba(255,91,91,.35)",
        })));
      }

      markerApiRef.current = createSeriesMarkers(series, markerData(markers));
      const markerById = new Map(markers.map((marker) => [marker.id, marker]));
      chart.subscribeClick((param) => {
        const marker = typeof param.hoveredObjectId === "string"
          ? markerById.get(param.hoveredObjectId)
          : undefined;
        if (marker) markerClickRef.current?.(marker.trades);
      });
      const barSeconds = candles.length > 1
        ? Math.max(60, Number(ts(candles[1].t)) - Number(ts(candles[0].t)))
        : 3_600;
      chart.subscribeCrosshairMove((param) => {
        if (param.time == null) {
          setHoveredTrades([]);
          tradeHoverRef.current?.(null);
          return;
        }
        const cursor = Number(param.time);
        let best: TradeCluster | null = null;
        let distance = barSeconds;
        for (const cluster of clustersRef.current) {
          const candidate = Math.abs(Number(cluster.time) - cursor);
          if (candidate <= distance) {
            best = cluster;
            distance = candidate;
          }
        }
        setHoveredTrades(best?.trades ?? []);
        tradeHoverRef.current?.(best?.trades[0] ?? null);
      });
    }

    applyRange(chart, rangeRef.current);
    if (pendingScroll.current && (!pendingScroll.current.symbol || pendingScroll.current.symbol === tab)) {
      const pending = pendingScroll.current;
      pendingScroll.current = null;
      window.requestAnimationFrame(() => focusTime(pending.t));
    }

    return () => {
      chart.remove();
      chartRef.current = null;
      priceSeriesRef.current = null;
      markerApiRef.current = null;
    };
  }, [
    applyRange,
    candles,
    clusters,
    equity,
    focusTime,
    hasChartData,
    indicators,
    markers,
    periods,
    queryReady,
    symbolTrades,
    tab,
  ]);

  useEffect(() => {
    clustersRef.current = clusters;
    markerApiRef.current?.setMarkers(markerData(markers, activeHighlight));
  }, [activeHighlight, clusters, markers]);

  const updateIndicators = (next: Set<IndicatorKey>) => {
    setIndicators(next);
    if (syncQuery) syncUrl(next, range, periods);
  };

  const toggleIndicator = (key: IndicatorKey) => {
    const next = new Set(indicators);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    updateIndicators(next);
  };

  const chooseRange = (next: ChartRange) => {
    setRange(next);
    if (chartRef.current) applyRange(chartRef.current, next);
    if (syncQuery) syncUrl(indicators, next, periods);
  };

  const updatePeriod = (key: keyof typeof periods, value: number) => {
    const next = { ...periods, [key]: clampPeriod(value, periods[key]) };
    setPeriods(next);
    if (syncQuery) syncUrl(indicators, range, next);
  };

  if (tabs.length === 0) {
    return <div className="p-10 text-sm text-muted">No market data yet — the chart appears with the first trade.</div>;
  }

  const hoverPreview = hoveredTrades.length === 1 ? hoveredTrades[0] : null;

  return (
    <div
      data-testid="chart-panel"
      data-range={range}
      className={fullscreen
        ? "fixed inset-3 z-50 flex flex-col overflow-auto border border-cyan/50 bg-panel shadow-2xl"
        : "bg-panel/90"}
    >
      <div className="flex flex-wrap items-center gap-1 border-b border-line p-2">
        {tabs.map((symbol) => (
          <button
            key={symbol}
            onClick={() => {
              setTab(symbol);
              setHoveredTrades([]);
              tradeHoverRef.current?.(null);
            }}
            className={`px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
              tab === symbol ? "bg-acid text-ink" : "text-muted hover:text-white"
            }`}
          >
            {symbol.replace("USDT", "")}
            {symbol !== "EQUITY" && trades.length > 0 && (
              <span className="ml-1 opacity-60">{trades.filter((trade) => trade.symbol === symbol).length}</span>
            )}
          </button>
        ))}

        <span className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {(["1m", "3m", "ytd", "all"] as ChartRange[]).map((value) => (
            <button
              key={value}
              aria-pressed={range === value}
              onClick={() => chooseRange(value)}
              className={`px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                range === value ? "bg-white/10 text-white" : "text-muted hover:text-white"
              }`}
            >
              {value.toUpperCase()}
            </button>
          ))}
          <button
            aria-label={fullscreen ? "Exit fullscreen chart" : "Fullscreen chart"}
            aria-pressed={fullscreen}
            onClick={() => setFullscreen((value) => !value)}
            className="px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-cyan hover:text-white"
          >
            {fullscreen ? "EXIT" : "FULL"}
          </button>
        </span>
      </div>

      {tab !== "EQUITY" && (
        <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1.5">
          {INDICATORS.map(({ key, label, color }) => (
            <button
              key={key}
              aria-label={`Toggle ${label}`}
              aria-pressed={indicators.has(key)}
              onClick={() => toggleIndicator(key)}
              className={`px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                indicators.has(key) ? "bg-white/[.04]" : "text-muted hover:text-white"
              }`}
              style={indicators.has(key) ? { color } : undefined}
            >
              {key === "sma20" ? `SMA ${periods.smaFast}`
                : key === "sma50" ? `SMA ${periods.smaSlow}`
                  : key === "ema12" ? `EMA ${periods.emaFast}`
                    : key === "ema26" ? `EMA ${periods.emaSlow}`
                      : label}
            </button>
          ))}
          <details className="relative ml-1">
            <summary className="cursor-pointer list-none px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-muted hover:text-white">
              Periods
            </summary>
            <div className="absolute right-0 top-full z-20 mt-2 grid w-56 grid-cols-2 gap-3 border border-line bg-panel p-4 shadow-2xl">
              {([
                ["smaFast", "SMA fast"],
                ["smaSlow", "SMA slow"],
                ["emaFast", "EMA fast"],
                ["emaSlow", "EMA slow"],
              ] as [keyof typeof periods, string][]).map(([key, label]) => (
                <label key={key} className="font-mono text-[9px] uppercase tracking-wider text-muted">
                  {label}
                  <input
                    type="number"
                    min={2}
                    max={300}
                    value={periods[key]}
                    onChange={(event) => updatePeriod(key, Number(event.target.value))}
                    className="mt-1 w-full border border-line bg-ink px-2 py-1 text-xs text-white outline-none focus:border-cyan"
                  />
                </label>
              ))}
            </div>
          </details>
          <span className="ml-auto pr-2 font-mono text-[10px] uppercase text-muted">
            {trades.length > 0 ? `${interval} · hover or click a marker` : interval}
          </span>
        </div>
      )}

      {hasChartData ? (
        <div ref={el} data-testid="tv-chart" className={`${fullscreen ? "min-h-[65vh] flex-1" : heightClassName} w-full`} />
      ) : (
        <div data-testid="chart-empty-state" className={`${fullscreen ? "min-h-[65vh] flex-1" : heightClassName} grid w-full place-items-center bg-[radial-gradient(circle_at_center,rgba(82,232,232,.06),transparent_60%)] p-8 text-center`}>
          <div className="max-w-md">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-cyan/30 font-mono text-cyan">!</div>
            <p className="mt-4 text-lg font-medium text-white">Chart data is not available yet</p>
            <p className="mt-2 text-sm leading-6 text-muted">
              {tab === "EQUITY"
                ? "The equity line appears after the engine has marked more than one point."
                : "The run and its trades are safe. Refresh this page; if this persists, the engine could not load the session candles."}
            </p>
          </div>
        </div>
      )}

      {hoverPreview && (!selectedTradeKey || tradeKey(hoverPreview) !== selectedTradeKey) && (
        <div className="border-t border-line bg-white/[.015] px-4 py-2 text-xs leading-5" data-testid="hover-reasoning">
          <span className="mr-2 font-mono text-[10px] uppercase" style={{ color: tradeLabel(hoverPreview).color }}>
            Hover · {tradeLabel(hoverPreview).text} {hoverPreview.symbol}
          </span>
          <span className="text-[#c6cdc8]">{hoverPreview.reasoning ?? "No reasoning attached."}</span>
        </div>
      )}

      {pinnedTrades.length > 0 ? (
        <div className="border-t border-cyan/25 bg-cyan/[.025] p-4" data-testid="pinned-reasoning">
          <div className="mb-3 flex items-center justify-between gap-3">
            <span className="font-mono text-[10px] uppercase tracking-[.18em] text-cyan">
              Pinned reasoning · {pinnedTrades.length === 1 ? "1 trade" : `${pinnedTrades.length} trades in this bar`}
            </span>
            <button onClick={onUnpin} className="font-mono text-[10px] uppercase text-muted hover:text-white">
              Unpin
            </button>
          </div>
          <div className={pinnedTrades.length > 1 ? "grid gap-2 lg:grid-cols-2" : ""}>
            {pinnedTrades.map((trade) => {
              const active = tradeKey(trade) === selectedTradeKey;
              return (
                <button
                  key={tradeKey(trade)}
                  onClick={() => onPinnedTradeSelect?.(trade)}
                  className={`w-full border p-3 text-left transition-colors ${
                    active ? "border-cyan/60 bg-cyan/[.06]" : "border-line bg-ink/50 hover:border-white/30"
                  }`}
                >
                  <span className="font-mono text-[10px] uppercase" style={{ color: tradeLabel(trade).color }}>
                    {tradeLabel(trade).text} {trade.symbol} · {qty(trade.qty)} @ {money(trade.price)}
                  </span>
                  <span className="mt-1 block text-sm leading-6 text-[#c6cdc8]">
                    {trade.reasoning ?? "No reasoning attached."}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="border-t border-line px-4 py-3 text-sm text-muted">
          {tab === "EQUITY"
            ? "Account value over time, marked by the engine."
            : trades.length > 0
              ? "Hover a marker for a preview. Click a marker or tape row to pin the agent's reasoning."
              : "Toggle indicators above — the view (indicators, periods, range) is shareable via the URL."}
        </div>
      )}
    </div>
  );
});
