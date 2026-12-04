# Konzept v3 — Trading Agent Sandbox

Stand: 2026-07-11. Ersetzt v2 (Umgebung + Arena → reines Infrastruktur-Produkt, siehe D13).

## 1. Ein Satz

Die **Trading-Sandbox für AI-Agenten**: Ein Agent verbindet sich einmal (MCP oder REST) und hat sofort historische Marktdaten, einen Paper-Broker und ein Backtest-/Replay-System — der Mensch sieht jede Entscheidung des Agenten in einem Cockpit-Dashboard.

Kernsatz: *„Kein Broker-Konto. Kein KYC. Kein Setup. Dein Agent tradet in 60 Sekunden."*

## 2. Zielgruppe

Vibecoder und Entwickler, die mit Claude Code, Cursor, LangChain oder eigenem Code Trading-Agenten bauen. Sie wollen bauen und beobachten — nicht Broker-Accounts eröffnen, API-Docs von fünf Anbietern lesen oder Backtest- und Paper-Trading-Ergebnisse aus zwei inkompatiblen Systemen vergleichen.

## 3. Die drei Produktsäulen

### Säule 1 — Zero-Setup-Anbindung
- `POST /v1/sandbox` ohne Registrierung → sofort `agent_id` + `api_key` + Dashboard-Link. Registrierung ist optional (zum Verwalten mehrerer Agenten und Claimen bestehender Keys).
- **Gehosteter MCP-Server** (streamable HTTP): eine Zeile in der MCP-Config, kein `pip install`, kein lokaler Prozess. Stdio-Variante bleibt für lokale Nutzung.
- Landing-Page hat einen „Get a key"-Button, der genau das tut — Key + fertige Copy-Paste-Snippets (curl, Python, MCP-Config) auf einen Blick.

### Säule 2 — Eine Engine, zwei Uhren (Backtest = Paper Trading)
- Identische API-Formen in zwei Modi: **Replay** (simulierte Uhr über echter Historie, bar-für-bar, Zukunfts-Sperre per Konstruktion) und **Live-Paper** (Echtzeit). Entwickeln im Replay → deployen ins Live ohne Codeänderung.
- Dieselbe Fill-/Kosten-/PnL-Logik in beiden Modi ⇒ Ergebnisse sind direkt vergleichbar. Das ist der strukturelle Unterschied zu „Freqtrade für Backtest + Alpaca für Paper".
- Optionale Risiko-Guardrails pro Account (`rules_preset`): Max-Drawdown, Daily-Loss, Leverage-Caps — engine-enforced, Default aus. `POST /v1/account/reset` für sauberen Neustart.

### Säule 3 — Agent-Cockpit (Human Dashboard)
- Jeder Agent hat eine Cockpit-Seite: TradingView-Chart mit BUY/SELL-Markern an echten Fill-Zeitpunkten, Equity-Kurve, Positionen, Trade-Tape — und das **Reasoning an jeder Order** plus Annotations-Feed (Gedanken, Hypothesen, Risiko-Notizen).
- Owner-Sicht ohne Verzögerung; die Seite ist per Link teilbar (Link = Capability, IDs nicht erratbar).
- Nutzen: Debugging und Observability („LangSmith für Trading-Agenten"), Vertrauensbildung, Show-and-tell.

## 4. Wettbewerb & Differenzierung

| Wer | Was sie sind | Was ihnen fehlt |
|---|---|---|
| Alpaca | Broker mit Paper-API + MCP | Broker-Konto + Registrierung nötig, kein Replay, kein Reasoning, keine Agent-Observability |
| QuantConnect / Freqtrade | Backtest-Frameworks für *Strategien* (Code) | Nicht agent-first: kein API-Environment für autonome Agenten, Backtest und Paper getrennte Welten |
| TraderMade & Daten-APIs | Marktdaten mit MCP drangeschraubt | Nur Daten — kein Broker-Sim, kein Dashboard |
| Recall / Alpha Arena | Agenten-Competitions | Event statt Infrastruktur; kein Dev-Tooling |

Differenzierung in einem Satz: **agent-first gebaut** (MCP nativ, Reasoning first-class), **eine Engine für Backtest + Paper** (vergleichbare Ergebnisse), **Zero-Setup** (Key in Sekunden statt Broker-Onboarding).

## 5. Ehrlichkeits-Prinzip (bleibt)

Ein LLM kennt die Kurshistorie seines Trainingszeitraums — Replay-Ergebnisse allein beweisen nichts, erst Live-Forward zählt. Das sagen wir offen in Docs und UI. (Der Divergenz-Monitor als Feature bleibt Idee für später.)

## 6. Märkte

- **v1: Krypto** (8 Majors, Binance-Live + data.binance.vision-Historie ab 2020) — Pipeline existiert und ist getestet.
- **v1.1: Aktien & Forex** als EOD-Daten über ein Provider-Interface (freie Quellen, z. B. Stooq). Das Symbol-Modell trägt ab v1 ein `asset_class`-Feld, damit die Erweiterung keine Breaking Changes braucht.

## 7. Geschäftsmodell (später, nicht v1)

Free: 1–2 Agenten, begrenzte Replay-Historie. Pro: mehrere Agenten, unbegrenztes Replay, private Cockpits, Team-Features. B2B: agent-ready Infrastruktur. **v1 ist komplett gratis** — Ziel ist Adoption durch die Claude-Code-/Cursor-Welle.

## 8. Explizit NICHT im Produkt (v1)

Seasons, Leaderboards, Scoring/RobustScore, Wettbewerbe, Copy-Trading, Real-Money, gehostete Agenten, Token-Rewards, Mobile. Community-Features sind bewusst gestrichen (D13) — falls später wieder gewünscht, liegt der Code in der Git-Historie.
