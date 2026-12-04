import { notFound } from "next/navigation";
import { MarketWorkstation } from "@/components/market-workstation";
import { getPublicCandles, getPublicTickers, getReplayLimits } from "@/lib/api/client";

export default async function MarketDetail({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  const [{ tickers, as_of }, limits] = await Promise.all([getPublicTickers(), getReplayLimits()]);
  const ticker = tickers.find((item) => item.symbol === symbol);
  if (!ticker) return notFound();

  const candles = (await getPublicCandles(symbol, "1h", 500)).candles;
  const earliest = limits.symbols.find((item) => item.symbol === symbol)?.earliest ?? null;

  return (
    <MarketWorkstation
      ticker={ticker}
      asOf={as_of}
      initialCandles={candles}
      earliest={earliest}
      latest={limits.latest}
      intervals={limits.intervals}
    />
  );
}
