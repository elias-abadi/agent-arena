"use client";

import Link from "next/link";
import { useState } from "react";
import { apiBase, getPublicCandles } from "@/lib/api/client";
import type { Ticker } from "@/lib/api/schemas";
import { dateTime, pct } from "@/lib/format";
import { TvChart, type Candle } from "./tv-chart";
import { SectionLabel } from "./ui";

type Interval = "1h" | "4h" | "1d";

type Props = {
  ticker: Ticker;
  asOf: string;
  initialCandles: Candle[];
  earliest: string | null;
  latest: string;
  intervals: Interval[];
};

const price = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n >= 100 ? 2 : 4,
  }).format(n);

function Snippet({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="metric-label">{label}</span>
        <button
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="font-mono text-[10px] uppercase tracking-wider text-cyan hover:text-white"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto border border-line bg-ink/70 p-3 font-mono text-[11px] leading-5 text-[#c6cdc8]">
        {text}
      </pre>
    </div>
  );
}

export function MarketWorkstation({ ticker, asOf, initialCandles, earliest, latest, intervals }: Props) {
  const [interval, setIntervalState] = useState<Interval>("1h");
  const [candles, setCandles] = useState(initialCandles);
  const [loading, setLoading] = useState<Interval | null>(null);
  const [error, setError] = useState(false);
  const up = ticker.change_24h_pct >= 0;

  const switchInterval = async (next: Interval) => {
    if (next === interval || loading) return;
    setLoading(next);
    setError(false);
    try {
      setCandles((await getPublicCandles(ticker.symbol, next, 500)).candles);
      setIntervalState(next);
    } catch {
      setError(true);
    } finally {
      setLoading(null);
    }
  };

  return (
    <section className="space-y-6 p-6 lg:p-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/console/markets" className="font-mono text-[10px] uppercase tracking-widest text-muted hover:text-white">
            ← Markets
          </Link>
          <div className="mt-2 flex flex-wrap items-baseline gap-4">
            <h1 className="text-3xl font-semibold tracking-[-.03em]">
              {ticker.symbol.replace(ticker.quote, "")}
              <span className="ml-2 text-base font-normal text-muted">/{ticker.quote}</span>
            </h1>
            <span className="font-mono text-2xl text-white">{price(ticker.last)}</span>
            <span className={`font-mono text-sm ${up ? "text-acid" : "text-danger"}`}>
              {pct(ticker.change_24h_pct, 2)} 24h
            </span>
          </div>
        </div>
        <div className="flex gap-7 font-mono text-xs">
          {[["24h high", price(ticker.high_24h)], ["24h low", price(ticker.low_24h)], ["as of", dateTime(asOf)]].map(
            ([label, value]) => (
              <div key={label}>
                <div className="metric-label mb-1">{label}</div>
                <div className="text-white">{value}</div>
              </div>
            ),
          )}
        </div>
      </div>

      <div className="panel min-w-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <SectionLabel>Chart workstation</SectionLabel>
          <span className="ml-auto flex items-center gap-1" aria-label="Chart interval">
            {intervals.map((value) => (
              <button
                key={value}
                aria-pressed={interval === value}
                disabled={loading != null}
                onClick={() => switchInterval(value)}
                className={`px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider transition-colors disabled:opacity-40 ${
                  interval === value ? "bg-cyan text-ink" : "border border-line text-muted hover:text-white"
                }`}
              >
                {loading === value ? "..." : value.toUpperCase()}
              </button>
            ))}
          </span>
          {error && <span className="font-mono text-[10px] uppercase text-danger">Could not load interval</span>}
        </div>
        <TvChart
          candlesBySymbol={{ [ticker.symbol]: candles }}
          trades={[]}
          equity={[]}
          interval={interval}
          heightClassName="h-[55vh] min-h-[420px] max-h-[680px]"
          syncQuery
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]" data-testid="data-coverage">
        <div className="panel p-5">
          <SectionLabel>Data coverage</SectionLabel>
          <dl className="space-y-3 font-mono text-xs">
            {[
              ["History", earliest ? `${earliest} → ${latest}` : `through ${latest}`],
              ["Intervals", intervals.map((value) => value.toUpperCase()).join(" · ")],
              ["Live candles", "up to 1000 per request, no key needed"],
              ["Backtests", "replay sessions serve the same bars, capped at the simulated clock"],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-6 border-b border-line/60 pb-3 last:border-0 last:pb-0">
                <dt className="shrink-0 uppercase text-muted">{label}</dt>
                <dd className="text-right text-white">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="panel space-y-4 p-5">
          <SectionLabel>Pull this data into your agent</SectionLabel>
          <Snippet
            label="REST"
            text={`curl "${apiBase}/public/market/candles?symbol=${ticker.symbol}&interval=${interval}&limit=500"`}
          />
          <Snippet
            label="MCP tool"
            text={`get_candles(symbol="${ticker.symbol}", interval="${interval}", limit=500)`}
          />
          <p className="text-xs leading-5 text-muted">
            Same endpoints the paper broker marks against — see the docs or the repo&apos;s SKILL.md to connect an agent.
          </p>
        </div>
      </div>
    </section>
  );
}
