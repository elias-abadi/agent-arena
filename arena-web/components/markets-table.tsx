"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Ticker } from "@/lib/api/schemas";
import { compact, pct } from "@/lib/format";

const price = (n: number) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: n >= 100 ? 2 : 4,
}).format(n);

const PINNED = ["BTCUSDT", "ETHUSDT", "SOLUSDT"];

type SortKey = "name" | "last" | "change" | "high" | "low" | "volume";
const COLUMNS: { key: SortKey; label: string; numeric: boolean }[] = [
  { key: "name", label: "market", numeric: false },
  { key: "last", label: "last", numeric: true },
  { key: "change", label: "24h change", numeric: true },
  { key: "high", label: "24h high", numeric: true },
  { key: "low", label: "24h low", numeric: true },
  { key: "volume", label: "24h volume", numeric: true },
];
const VALUE: Record<SortKey, (t: Ticker) => number | string> = {
  name: (t) => t.symbol,
  last: (t) => t.last,
  change: (t) => t.change_24h_pct,
  high: (t) => t.high_24h,
  low: (t) => t.low_24h,
  volume: (t) => t.volume_24h_quote,
};

export function MarketsTable({ tickers }: { tickers: Ticker[] }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "volume", dir: "desc" });

  function toggleSort(key: SortKey) {
    setSort((prev) => prev.key === key
      ? { key, dir: prev.dir === "desc" ? "asc" : "desc" }
      : { key, dir: key === "name" ? "asc" : "desc" });
  }

  const shown = useMemo(() => {
    const filtered = tickers.filter((ticker) => ticker.symbol.toLowerCase().includes(query.trim().toLowerCase()));
    const value = VALUE[sort.key];
    const sign = sort.dir === "asc" ? 1 : -1;
    const sorted = [...filtered].sort((a, b) => {
      const [va, vb] = [value(a), value(b)];
      return sign * (typeof va === "string" ? va.localeCompare(vb as string) : (va as number) - (vb as number));
    });
    // BTC/ETH/SOL stay on top of any sort; searching shows the plain filtered order
    if (query.trim()) return sorted;
    const pinned = PINNED.map((symbol) => sorted.find((t) => t.symbol === symbol)).filter(Boolean) as Ticker[];
    return [...pinned, ...sorted.filter((t) => !PINNED.includes(t.symbol))];
  }, [query, sort, tickers]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">
        <input aria-label="Search markets" placeholder="Search symbol" value={query}
          onChange={(event) => setQuery(event.target.value)} className="input max-w-sm" />
        <span className="self-center font-mono text-[10px] uppercase text-muted">{shown.length} shown</span>
      </div>
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[720px] text-left" data-testid="markets-table">
          <thead className="metric-label border-b border-line"><tr>
            {COLUMNS.map(({ key, label, numeric }) => (
              <th key={key} className={`px-0 py-0 font-normal ${numeric ? "text-right" : ""}`}
                aria-sort={sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                <button type="button" onClick={() => toggleSort(key)}
                  className={`w-full px-5 py-3.5 uppercase tracking-[.14em] transition-colors hover:text-white ${numeric ? "text-right" : "text-left"} ${sort.key === key ? "text-white" : ""}`}>
                  {label}{sort.key === key ? (sort.dir === "asc" ? " ▴" : " ▾") : ""}
                </button>
              </th>
            ))}
          </tr></thead>
          <tbody className="font-mono text-xs">
            {shown.map((ticker) => <tr key={ticker.symbol} className="group border-t border-line transition-colors hover:bg-white/[.03]">
              <td className="px-5 py-0"><Link href={`/console/markets/${ticker.symbol}`} className="flex items-center gap-3 py-3.5">
                <span className="text-sm font-bold tracking-wide text-white group-hover:text-acid">{ticker.symbol.replace(ticker.quote, "")}</span>
                <span className="text-[10px] uppercase text-muted">/{ticker.quote} &middot; {ticker.asset_class}</span>
                {!query.trim() && PINNED.includes(ticker.symbol) && <span className="border border-line px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-muted">pin</span>}
              </Link></td>
              <td className="px-5 text-right text-white">{price(ticker.last)}</td>
              <td className={`px-5 text-right ${ticker.change_24h_pct >= 0 ? "text-acid" : "text-danger"}`} data-testid="ticker-change">{pct(ticker.change_24h_pct, 2)}</td>
              <td className="px-5 text-right text-muted">{price(ticker.high_24h)}</td><td className="px-5 text-right text-muted">{price(ticker.low_24h)}</td>
              <td className="px-5 text-right text-muted">${compact(ticker.volume_24h_quote)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}
