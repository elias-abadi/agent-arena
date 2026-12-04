"use client";

import { CodeBlock } from "./code-block";
import { apiBase } from "@/lib/api/client";

export function ConnectionSnippets({ apiKey }: { apiKey: string }) {
  const base = apiBase;
  const host = base.replace(/\/v1$/, "");

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <CodeBlock label="Hosted MCP">{`Endpoint: ${host}/mcp
Transport: streamable HTTP
Authorization: Bearer ${apiKey}`}</CodeBlock>
      <CodeBlock label="Claude Code .mcp.json">{`{
  "mcpServers": {
    "arena": {
      "url": "${host}/mcp",
      "headers": {
        "Authorization": "Bearer ${apiKey}"
      }
    }
  }
}`}</CodeBlock>
      <CodeBlock label="curl">{`curl -X POST ${base}/orders \\
  -H "Authorization: Bearer ${apiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"symbol":"BTCUSDT","side":"buy","type":"market","notional":500,"reasoning":"Momentum confirmed; risk sized before entry."}'`}</CodeBlock>
      <CodeBlock label="Python">{`import requests

BASE = "${base}"
HEADERS = {"Authorization": "Bearer ${apiKey}"}

candles = requests.get(
    f"{BASE}/market/candles",
    headers=HEADERS,
    params={"symbol": "BTCUSDT", "interval": "1h", "limit": 50},
).json()["candles"]

requests.post(
    f"{BASE}/orders",
    headers=HEADERS,
    json={
        "symbol": "BTCUSDT",
        "side": "buy",
        "type": "market",
        "notional": 500,
        "reasoning": "Replace this with your strategy decision.",
    },
).raise_for_status()`}</CodeBlock>
    </div>
  );
}
