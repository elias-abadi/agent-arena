# Vision — Agentic Trading Infrastructure (v4-Notizen, 2026-07-13)

Basis: Elias' Produkt-Notizen (drydock, 2026-07-13) + Claudes Bewertung. Ergänzt CONCEPT.md (v3), ersetzt es nicht.

## Die These

Erste Anlaufstelle für **"Finanzdaten + Claude Code"** — analog zu fal/Higgsfield für Bilder/Video. Trading Agents sind der Wedge, nicht das Endprodukt. Kern = MCP-Server + API; darüber eine visuell hochwertige, simple UI (Referenz: Robinhood/Hyperliquid-Polish für ein Dev-Tool, nicht Broker-Verwaltungs-UI wie Alpaca/Polygon).

**Use Cases:** (1) Trading Agent bauen, (2) Strategie-These schnell backtesten, (6) laufende Agents beobachten = **Wedge**. (3) Portfolio-Analyse, (4) Research/Screening, (5) Finanz-Apps vibecoden = **Erweiterung** zur allgemeinen Finanzdaten-Anlaufstelle. Alles läuft über zwei Bausteine: Daten-API/MCP und UI-Schicht.

**Differenzierung liegt im Bundle:** einheitliches Schema, MCP-nativ, Daten + Simulation + Glass-Box-UI aus einer Hand, Doku als SKILL.md (agent-lesbar) statt Swagger. Krypto-first, weil Marktdaten lizenzfrei sind (Binance data.binance.vision, öffentliche Exchange-APIs).

**Business:** Freemium, usage-based (Vorbild fal/Anthropic API). Gratis: begrenzte Historie/Auflösung/Requests. Bezahlt: volle Historie, hohe Limits, parallele Sandboxen, Reasoning-Dashboards, Teams. Rohware kostet fast nichts; der Wert ist Bequemlichkeit (CoinGecko verkauft API-Abos für hunderte $/Monat).

**Distribution:** MCP-Registries (Anthropic, Smithery, mcpmarket), öffentliches Repo mit SKILL.md + Starter-Templates, Claude-Code-Integration-Listing, Use-Case-Content ("Trading Agent in 5 Minuten"). Gratis-Tier als Hebel.

## Claudes Bewertung (bindende Priorisierung, siehe D20)

1. **Wedge vor Breite.** Use Cases 1/2/6 sind genau das, was gebaut ist (Sandbox + Replay + Cockpit). 3/4/5 erst, wenn der Wedge extern genutzt wird — jeder davon hat eigene UX und verwässert jetzt den Fokus. Was 3/4/5 später brauchen (public market data API), existiert im Kern schon (`/v1/public/market/candles`); ausbauen bei Nachfrage.
2. **Multi-Exchange-Pipeline ist verfrüht.** Binance (REST + data.binance.vision) deckt den Wedge zu 100 %. Kein ClickHouse, kein Normalisierungs-Layer, bevor es Nutzer gibt. Das API-Schema bleibt erweiterbar (`asset_class` existiert; ein späteres `exchange`-Feld ist additiv und bricht nichts).
3. **Der akute Pain Point ist die Console-Qualität.** Ein Agent-Builder bleibt, wenn das Cockpit sein Agent-Verhalten besser zeigt als sein eigenes Terminal: Chart-Analyse (Indikatoren, Timeframes), Entscheidungs-Trace (Marker ↔ Reasoning ↔ Tape verlinkt), Positionsphasen sichtbar (long/short shading). Das ist Use Case 6 = Retention und gleichzeitig die Demo, die verkauft.
4. **Distribution ist der günstigste ungenutzte Hebel.** SKILL.md, Registry-Listings und ein Starter-Template kosten Stunden, nicht Wochen.

## Datenpipeline-Kosten (Überschlag, offener Punkt aus den Notizen)

- **Klines (heutiger Bedarf):** 8 Symbole × 1h/4h/1d ≈ einstellige MB/Monat — irrelevant.
- **Alle Binance-Spot-Paare (~2000) auf 1m-Klines:** ~86 Mrd. Zeilen-Äquivalent/Jahr klingt groß, ist als Parquet aber ~1–2 GB/Monat. S3/R2-Storage: < $1/Monat; R2-Egress: $0.
- **Tick-/Trade-Daten (alle Paare):** ~50–100 GB/Monat komprimiert → ~$1–2/Monat Storage, wachsend. Erst relevant, wenn ein zahlender Use Case Tick-Auflösung verlangt.
- **Serving:** Ein VPS (~$20/Monat) mit SQLite/DuckDB + Parquet-Cache trägt Klines-Serving bis weit in tausende Nutzer; ClickHouse ist ein Skalierungs-, kein Startthema.
- **Fazit:** Datenkosten sind kein Risiko. Die knappe Ressource ist Engineering-Zeit — deshalb Wedge zuerst.

## Reihenfolge

1. ~~Console als Analyse-Workstation (Codex Runde 3) + SKILL.md + Demo-Qualität.~~ ✅ 2026-07-13
2. **Jetzt (Runde 4):** Plattform-Console (D21) — App-Shell mit Overview/Agents/Markets/Backtests/Keys, Connect-Agent-Onboarding-Flow, Markets als Daten-Oberfläche (Tickers v2.4). Robinhood/Hyperliquid-Polish, ein Produkt statt loser Seiten.
3. **Danach:** Deployment auf echte Domain (Engine + Web), Registry-Listings (Anthropic/Smithery/mcpmarket), Starter-Template-Repo, Content („Trading Agent in 5 Minuten").
4. **Bei Traktion:** Gratis-Tier-Limits formalisieren (Rate/Historie), Usage-Metering, dann Use Cases 4/5 als public API-Produkte, dann Multi-Exchange.
