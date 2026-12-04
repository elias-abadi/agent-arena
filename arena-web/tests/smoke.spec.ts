import {expect,test} from "@playwright/test";
test("landing shows demo and creates a sandbox key",async({page})=>{await page.goto("/");await expect(page.getByRole("heading",{name:/One connection/i})).toBeVisible();await expect(page.getByText("No broker account. No KYC. No setup.")).toBeVisible();await page.getByRole("button",{name:/Get a key/}).click();await expect(page.getByText(/^ak_[A-Za-z0-9_-]+$/)).toBeVisible();await expect(page.getByText("curl",{exact:true})).toBeVisible()});

test("landing hero shows the year-long showcase backtest", async ({ page }) => {
  await page.goto("/");
  const hero = page.locator('a[href="/sessions/rs_demo_2025"]');
  await expect(hero).toBeVisible();
  await expect(hero).toContainText("A year of decisions");
  await expect(hero).toContainText(/long & short/);
  await expect(hero.locator("canvas").first()).toBeVisible();
});
test("demo cockpit shows decisions and trade tape",async({page})=>{await page.goto("/agents/ag_demo_cockpit");await expect(page.getByRole("heading",{name:"Signal Glass"})).toBeVisible();await expect(page.getByText("Reasoning & annotations")).toBeVisible();await expect(page.getByText("Trade tape")).toBeVisible()});
test("console offers account auth",async({page})=>{await page.goto("/console");await expect(page.getByRole("heading",{name:"Connect your agent"})).toBeVisible();await expect(page.getByText("Need an account? Register")).toBeVisible()});

test("backtest share page renders run card, chart, and trade reasoning", async ({ page, request }) => {
  const engine = "http://127.0.0.1:8000/v1";
  const email = `share-${Date.now()}@example.com`;
  const password = "password123";
  const sandbox = await (await request.post(`${engine}/sandbox`, {
    data: { name: "Playwright Backtest" },
  })).json();
  const headers = { Authorization: `Bearer ${sandbox.api_key}` };
  const account = await (await request.post(`${engine}/auth/register`, {
    data: { email, password },
  })).json();
  await request.post(`${engine}/me/agents/claim`, {
    headers: { Authorization: `Bearer ${account.token}` },
    data: { api_key: sandbox.api_key },
  });
  const session = await (await request.post(`${engine}/replay/sessions`, {
    headers,
    data: { start: "2024-01-01", end: "2024-01-03", interval: "1h", speed: "manual", rules_preset: "none" },
  })).json();
  const reasoning = "Playwright momentum signal with fixed risk.";
  await request.post(`${engine}/replay/${session.session_id}/orders`, {
    headers,
    data: { symbol: "BTCUSDT", side: "buy", type: "market", notional: 500, reasoning },
  });
  await request.post(`${engine}/replay/${session.session_id}/annotations`, {
    headers,
    data: { symbol: "BTCUSDT", kind: "hypothesis", text: "Opening range remains constructive.", confidence: 0.7 },
  });
  await request.post(`${engine}/replay/sessions/${session.session_id}/step`, {
    headers,
    data: { bars: 48 },
  });

  await page.goto(`/sessions/${session.session_id}`);
  await expect(page.getByText("Backtest", { exact: true })).toBeVisible();
  await expect(page.getByText("Replay run")).toBeVisible();
  await expect(page.getByTestId("tv-chart")).toBeVisible();
  await expect(page.getByTestId("tv-chart").locator("canvas").first()).toBeVisible();
  await expect(page.getByText(reasoning)).toBeVisible();
  await expect(page.getByText("Opening range remains constructive.")).toBeVisible();

  await page.goto("/dashboard");
  await page.getByPlaceholder("email").fill(email);
  await page.getByPlaceholder("password").fill(password);
  await page.getByRole("button", { name: "Enter console" }).click();
  const runCard = page.locator(`a[href="/sessions/${session.session_id}"]`);
  await expect(runCard).toBeVisible();
  await expect(runCard).toContainText("Open result + chart");
});

test("backtest starter inserts the selected range into its snippet", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByText("Need an account? Register").click();
  await page.getByPlaceholder("email").fill(`starter-${Date.now()}@example.com`);
  await page.getByPlaceholder("password").fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.goto("/console/backtests#starter");

  await expect(page.getByTestId("backtest-starter")).toBeVisible();
  await page.getByLabel("Backtest start").fill("2024-01-01");
  await page.getByLabel("Backtest end").fill("2024-01-03");
  await expect(page.getByTestId("backtest-starter").locator("pre")).toContainText('"start":"2024-01-01"');
  await expect(page.getByTestId("backtest-starter").locator("pre")).toContainText('"end":"2024-01-03"');
});

test("tape click pins the selected trade reasoning", async ({ page }) => {
  await page.goto("/sessions/rs_demo_2025");
  const firstTrade = page.getByTestId("trade-row").first();
  await expect(firstTrade).toBeVisible();
  await firstTrade.click();
  await expect(page.getByTestId("pinned-reasoning")).toBeVisible();
  await expect(page.getByTestId("pinned-reasoning")).toContainText("Pinned reasoning");
});

test("zoom preset updates the chart range and share URL", async ({ page }) => {
  await page.goto("/sessions/rs_demo_2025");
  const panel = page.getByTestId("chart-panel");
  await page.getByRole("button", { name: "3M", exact: true }).click();
  await expect(panel).toHaveAttribute("data-range", "3m");
  await expect(page).toHaveURL(/range=3m/);
});

test("indicator query restores the analysis view", async ({ page }) => {
  await page.goto("/sessions/rs_demo_2025?ind=ema12%2Cvol&range=3m");
  await expect(page.getByRole("button", { name: "Toggle EMA 12" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Toggle VOL" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Toggle SMA 20" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("chart-panel")).toHaveAttribute("data-range", "3m");
});

test("cockpit timeframe switch loads fresh candles", async ({ page }) => {
  await page.goto("http://localhost:3000/agents/ag_demo_cockpit");
  const candles = page.waitForResponse((response) => (
    response.url().includes("/public/market/candles") && response.url().includes("interval=4h")
  ));
  await page.getByRole("button", { name: "4H", exact: true }).click();
  await candles;
  await expect(page.getByRole("button", { name: "4H", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("markets list shows 24h tickers with colored change", async ({ page }) => {
  await page.goto("/console/markets");
  const table = page.getByTestId("markets-table");
  await expect(table).toBeVisible();
  await expect(table.locator("tbody tr")).toHaveCount(50);
  await expect(page.getByTestId("ticker-change").first()).toContainText("%");
});

test("markets search filters the 50-symbol universe", async ({ page }) => {
  await page.goto("/console/markets");
  await page.getByLabel("Search markets").fill("BTC");
  const rows = page.getByTestId("markets-table").locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("BTC");
});

test("markets pins BTC/ETH/SOL on top and sorts by column click", async ({ page }) => {
  await page.goto("/console/markets");
  const rows = page.getByTestId("markets-table").locator("tbody tr");
  await expect(rows).toHaveCount(50);
  // pinned regardless of the default volume sort
  await expect(rows.nth(0)).toContainText("BTC");
  await expect(rows.nth(1)).toContainText("ETH");
  await expect(rows.nth(2)).toContainText("SOL");
  // click "market" header -> name ascending below the pins
  await page.getByRole("button", { name: /^market/ }).click();
  await expect(rows.nth(0)).toContainText("BTC");
  await expect(rows.nth(3)).toContainText("AAVE");
  // second click flips to descending
  await page.getByRole("button", { name: /^market/ }).click();
  await expect(rows.nth(3)).toContainText("ZEC");
});

test("market detail loads the chart workstation and data coverage", async ({ page }) => {
  await page.goto("/console/markets/BTCUSDT");
  await expect(page.getByTestId("tv-chart")).toBeVisible();
  await expect(page.getByTestId("data-coverage")).toBeVisible();
  await expect(page.getByText('curl "')).toContainText("symbol=BTCUSDT");
});
test("dashboard redirects into the platform console", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/console$/);
  await expect(page.getByRole("heading", { name: "Connect your agent" })).toBeVisible();
});

test("console sidebar exposes every product section", async ({ page }) => {
  await page.goto("/console/markets");
  const nav = page.getByRole("navigation", { name: "Console" });
  await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute("href", "/console");
  await expect(nav.getByRole("link", { name: "Agents" })).toHaveAttribute("href", "/console/agents");
  await expect(nav.getByRole("link", { name: "Markets" })).toHaveAttribute("href", "/console/markets");
  await expect(nav.getByRole("link", { name: "Backtests" })).toHaveAttribute("href", "/console/backtests");
  await expect(nav.getByRole("link", { name: "Keys" })).toHaveAttribute("href", "/console/keys");
});

test("connect flow creates a key and enters the waiting state", async ({ page }) => {
  await page.goto("/console");
  await page.getByRole("button", { name: "Create sandbox key ->" }).click();
  await expect(page.getByText(/^ak_[A-Za-z0-9_-]+$/)).toBeVisible();
  await expect(page.getByText("Hosted MCP", { exact: true })).toBeVisible();
  await expect(page.getByText("Claude Code .mcp.json", { exact: true })).toBeVisible();
  await expect(page.getByText("curl", { exact: true })).toBeVisible();
  await expect(page.getByText("Python", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Waiting for first order" })).toBeVisible();
});

test("signed-in overview renders engine-backed agent cards", async ({ page }) => {
  await page.goto("/console");
  await page.getByPlaceholder("email").fill("elias@arena.dev");
  await page.getByPlaceholder("password").fill("arena-dev-1");
  await page.getByRole("button", { name: "Enter console" }).click();
  await expect(page).toHaveURL(/\/console$/);
  await expect(page.getByRole("heading", { name: "Agent control center" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("agent-workspace")).toBeVisible();
  await expect(page.getByText("Account connected")).toBeVisible();
});

test("kill switch pauses and resumes the live agent", async ({ page }) => {
  await page.goto("/console");
  await page.getByPlaceholder("email").fill("elias@arena.dev");
  await page.getByPlaceholder("password").fill("arena-dev-1");
  await page.getByRole("button", { name: "Enter console" }).click();
  const card = () => page.getByTestId("agent-workspace");
  const button = () => card().getByTestId("kill-switch");
  await expect(button()).toBeVisible({ timeout: 15_000 });
  if ((await button().textContent()) === "Resume trading") {
    // heal a paused agent left behind by an earlier aborted run
    await button().click();
    await expect(button()).toHaveText("Pause trading");
  }
  await button().click();
  await expect(card().getByText("paused")).toBeVisible();
  await expect(button()).toHaveText("Resume trading");
  await expect(page.getByTestId("activity-panel").getByText("paused", { exact: true }).first()).toBeVisible();
  await button().click();
  await expect(card().getByText("active")).toBeVisible();
  await expect(page.getByTestId("activity-panel").getByText("resumed", { exact: true }).first()).toBeVisible();
});

test("agent workspace shows real key use while an agent is running", async ({ page, request }) => {
  const engine = "http://127.0.0.1:8000/v1";
  const email = `presence-${Date.now()}@example.com`;
  const password = "password123";
  const account = await (await request.post(`${engine}/auth/register`, { data: { email, password } })).json();
  const created = await (await request.post(`${engine}/me/agents`, {
    headers: { Authorization: `Bearer ${account.token}` }, data: { name: "Visible Agent" },
  })).json();

  await page.goto("/console");
  await page.getByPlaceholder("email").fill(email);
  await page.getByPlaceholder("password").fill(password);
  await page.getByRole("button", { name: "Enter console" }).click();
  await expect(page.getByTestId("agent-workspace").getByText("Visible Agent", { exact: true }).first()).toBeVisible();
  await request.get(`${engine}/account`, { headers: { Authorization: `Bearer ${created.api_key}` } });
  await expect(page.getByTestId("agent-presence").getByText("Agent working now")).toBeVisible({ timeout: 8_000 });
  await expect(page.getByText("API or MCP connection detected")).toBeVisible();
});

test("first-time owner creates an agent and receives endpoint plus key together", async ({ page }) => {
  await page.goto("/console");
  await page.getByText("Need an account? Register").click();
  await page.getByPlaceholder("email").fill(`create-${Date.now()}@example.com`);
  await page.getByPlaceholder("password").fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByPlaceholder("e.g. BTC Momentum").fill("Simple Agent");
  await page.getByRole("button", { name: "Create agent + key" }).click();
  const issued = page.getByTestId("issued-agent-key");
  await expect(issued).toBeVisible();
  await expect(issued).toContainText(/http:\/\/(localhost|127\.0\.0\.1):8000\/v1/);
  await expect(issued.getByText(/^ak_[A-Za-z0-9_-]+$/)).toBeVisible();
});
