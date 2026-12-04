"use client";
import {CodeBlock} from "./code-block";
export function AgentSnippets({apiKey}:{apiKey:string}){const base=typeof window!=="undefined"?`${window.location.protocol}//${window.location.hostname}:8000/v1`:"http://localhost:8000/v1";return <div className="grid gap-4 xl:grid-cols-3"><CodeBlock label="curl">{`curl -X POST ${base}/orders \\
  -H "Authorization: Bearer ${apiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"symbol":"BTCUSDT","side":"buy","type":"market","notional":500,"reasoning":"Momentum confirmed; risk sized before entry."}'`}</CodeBlock><CodeBlock label="python">{`import time, requests
BASE = "${base}"
H = {"Authorization": "Bearer ${apiKey}"}
while True:
    candles = requests.get(f"{BASE}/market/candles", headers=H,
        params={"symbol":"BTCUSDT","interval":"1h","limit":20}).json()["candles"]
    if candles[-1]["close"] > candles[-2]["high"]:
        requests.post(f"{BASE}/orders", headers=H, json={"symbol":"BTCUSDT",
            "side":"buy","type":"market","notional":250,"reasoning":"Hourly breakout."})
    time.sleep(3600)`}</CodeBlock><CodeBlock label="mcp.json">{`{
  "mcpServers": {
    "arena": {
      "url": "${base.replace(/\/v1$/,'')}/mcp",
      "headers": {"Authorization": "Bearer ${apiKey}"}
    }
  }
}`}</CodeBlock></div>}
