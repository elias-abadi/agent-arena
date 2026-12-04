import { ImageResponse } from "next/og";
import { getShareCard } from "@/lib/api/client";

export const alt = "Arena agent progress card";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const percent = (value: number) => `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
const dollars = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);

export default async function Image({ params }: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await params;
  const card = await getShareCard(shareId);
  const trade = card.trade;
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: 58, color: "#edf4ef", background: "#050706", border: "3px solid #c8ff3d", fontFamily: "Arial" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div style={{ display: "flex", flexDirection: "column" }}><div style={{ color: "#c8ff3d", fontSize: 20, letterSpacing: 5 }}>ARENA · LIVE PAPER</div><div style={{ marginTop: 18, fontSize: 58, fontWeight: 700 }}>{card.agent.name}</div></div>
        <div style={{ display: "flex", border: "1px solid #68736b", padding: "12px 18px", color: "#aab4ad", fontSize: 18 }}>{trade ? "TRADE CARD" : "AGENT PROGRESS"}</div>
      </div>
      {trade ? <div style={{ display: "flex", flex: 1, alignItems: "center", gap: 60 }}>
        <div style={{ display: "flex", flexDirection: "column", minWidth: 330 }}><div style={{ color: trade.side === "buy" ? "#c8ff3d" : "#ff5b5b", fontSize: 74, fontWeight: 700 }}>{trade.side.toUpperCase()}</div><div style={{ marginTop: 10, fontSize: 42 }}>{trade.symbol}</div></div>
        <div style={{ display: "flex", flexDirection: "column", borderLeft: "2px solid #303a33", paddingLeft: 55, gap: 15 }}><div style={{ color: "#aab4ad", fontSize: 20 }}>FILL {dollars(trade.price)} · {trade.notional == null ? "SIZE PRIVATE" : dollars(trade.notional)}</div><div style={{ fontSize: 28, lineHeight: 1.35 }}>{(trade.reasoning ?? "Decision trace private.").slice(0, 180)}</div></div>
      </div> : <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "space-between" }}>
        {[['RETURN', percent(card.agent.metrics.return_pct)], ['MAX DD', percent(-card.agent.metrics.max_drawdown)], ['TRADES', String(card.agent.metrics.trades)]].map(([label, value]) => <div key={label} style={{ display: "flex", flexDirection: "column", gap: 12 }}><div style={{ color: "#aab4ad", fontSize: 19, letterSpacing: 3 }}>{label}</div><div style={{ color: label === "RETURN" ? "#c8ff3d" : "#edf4ef", fontSize: 66 }}>{value}</div></div>)}
      </div>}
      <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid #303a33", paddingTop: 20, color: "#89938c", fontSize: 17, letterSpacing: 2 }}><span>PAPER MARKETS ONLY · NOT FINANCIAL ADVICE</span><span>{shareId}</span></div>
    </div>, size,
  );
}
