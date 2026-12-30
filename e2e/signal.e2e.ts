import type { Locator, Page } from "@playwright/test";
import { expect, open, ready, test } from "./fixtures";

/** A page is settled when React controls it and its stylesheet is applied. */
async function settled(page: Page) {
  await page.waitForFunction(
    () =>
      document.readyState === "complete" &&
      [...document.querySelectorAll("link[rel=stylesheet]")].every(
        (link) => (link as HTMLLinkElement).sheet,
      ),
  );
  await ready(page);
}

// Worked out by hand. The newest event is 10 Mar 2026 12:00 UTC, so every window ends there.
//   24H = after 9 Mar 12:00: alpha 10 + alpha 5 + beta 2.5 + beta 7 = 24.5 (4 events, 2 segments)
//   7D adds gamma 100 (5 Mar) = 124.5 (5 events, 3 segments); delta (20 Feb) is older than 7 days
//   30D adds delta 1000 = 1,124.5 (6 events, 4 segments)
const CSV = [
  "timestamp,segment,value",
  "2026-03-10T12:00:00Z,alpha,10",
  "2026-03-10T11:30:00Z,alpha,5",
  "2026-03-10T06:00:00Z,beta,2.5",
  "2026-03-09T12:30:00Z,beta,7",
  "2026-03-05T00:00:00Z,gamma,100",
  "2026-02-20T00:00:00Z,delta,1000",
].join("\n");

const file = (name: string, text: string | Buffer) => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.isBuffer(text) ? text : Buffer.from(text),
});
const chooser = (page: Page) => page.getByLabel("Choose CSV file");
const stats = (page: Page, period: string) =>
  page.getByRole("list", { name: `${period} at a glance` });
// The whole text of one element, so "8%" does not pass on "18%", nor "24.5" on "124.5".
const figure = (list: Locator, label: string) =>
  list
    .getByRole("listitem")
    .filter({ has: list.page().locator(".ds-stat-label", { hasText: label }) })
    .locator(".ds-stat-value");
const detail = (row: Locator) => row.locator(".ds-row-detail");
const segments = (page: Page) =>
  page
    .getByRole("region")
    .or(page.locator("section"))
    .filter({ has: page.getByRole("heading", { name: "Segments" }) });
const period = (page: Page, key: string) =>
  page.getByRole("group", { name: "Period" }).getByRole("button", { name: key, exact: true });

async function loadFile(page: Page, name: string, text: string | Buffer) {
  await chooser(page).setInputFiles(file(name, text));
}

test("opens on the sample: figures agree with each other and the data is labelled", async ({
  page,
}) => {
  await open(page);
  await expect(page.getByText("Sample data", { exact: true })).toBeVisible();
  await expect(page.getByText("Sample data generated in this browser")).toBeVisible();
  await period(page, "30D").click();
  const glance = stats(page, "Last 30 days");
  await expect(figure(glance, "Segments")).toHaveText("3");
  // 400 events of value 1 each: nearly all fall in the newest 30 days; events = total value.
  const text = (await glance.innerText()).replace(/\s+/g, " ");
  const events = Number(/Events ([\d,]+)/i.exec(text)![1].replace(/,/g, ""));
  const total = Number(/Total value ([\d,]+)/i.exec(text)![1].replace(/,/g, ""));
  expect(events).toBeGreaterThan(390);
  expect(events).toBeLessThanOrEqual(400);
  expect(total).toBe(events);
  // The three segment rows add up to the same event count.
  const rows = await segments(page).getByRole("listitem").allInnerTexts();
  const sum = rows.reduce(
    (all, row) => all + Number(/([\d,]+) events/.exec(row)![1].replace(/,/g, "")),
    0,
  );
  expect(rows).toHaveLength(3);
  expect(sum).toBe(events);
  await settled(page);
});

test("a CSV is read in the browser and every figure matches the hand calculation", async ({
  page,
}) => {
  // Nothing leaves the browser: every address the page asks for (GET too) is this site.
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await open(page);
  await loadFile(page, "events.csv", CSV);
  await expect(page.getByText("Your file", { exact: true })).toBeVisible();
  await expect(page.getByText("events.csv · 6 rows read")).toBeVisible();

  // 24H: 24.5 over 4 events; alpha 15 = 61%, beta 9.5 = 39%; newest 12:00 on 10 Mar 2026.
  const day = stats(page, "Last 24 hours");
  await expect(figure(day, "Events")).toHaveText("4");
  await expect(figure(day, "Total value")).toHaveText("24.5");
  await expect(figure(day, "Segments")).toHaveText("2");
  await expect(day).toContainText("Newest event12:00UTC10 Mar 2026");
  const list = segments(page).getByRole("listitem");
  await expect(list).toHaveCount(2);
  await expect(list.nth(0)).toContainText("alpha");
  await expect(detail(list.nth(0))).toHaveText("2 events · 61% of value");
  await expect(list.nth(0).locator(".ds-row-value")).toHaveText("15");
  await expect(list.nth(1)).toContainText("beta");
  await expect(detail(list.nth(1))).toHaveText("2 events · 39% of value");
  await expect(list.nth(1).locator(".ds-row-value")).toHaveText("9.5");

  // The chart table: 7 in the first hour (12:00 on 9 Mar), 2.5 at 06:00, 15 in the last hour (11:00) = the peak.
  await page.getByText("Show table").click();
  const table = page.getByRole("region", { name: "Value over time as a table" });
  await expect(table.getByRole("row")).toHaveCount(25);
  await expect(table.getByRole("row", { name: /^12:00 7$/ })).toBeVisible();
  await expect(table.getByRole("row", { name: /^06:00 2\.5$/ })).toBeVisible();
  await expect(table.getByRole("row", { name: /^11:00 15 \(peak\)$/ })).toBeVisible();

  // 7D: gamma 100 joins: 124.5, 5 events, 3 segments; gamma 80%, alpha 12%, beta 8%.
  await period(page, "7D").click();
  await expect(period(page, "7D")).toHaveAttribute("aria-pressed", "true");
  const week = stats(page, "Last 7 days");
  await expect(figure(week, "Events")).toHaveText("5");
  await expect(figure(week, "Total value")).toHaveText("124.5");
  await expect(figure(week, "Segments")).toHaveText("3");
  await expect(list.nth(0)).toContainText("gamma");
  await expect(detail(list.nth(0))).toHaveText("1 events · 80% of value");
  await expect(list.nth(1)).toContainText("alpha");
  await expect(detail(list.nth(1))).toHaveText("2 events · 12% of value");
  await expect(list.nth(2)).toContainText("beta");
  await expect(detail(list.nth(2))).toHaveText("2 events · 8% of value");

  // 30D: delta 1000 joins: 1,124.5, 6 events, 4 segments; delta 89%, gamma 9%, alpha 1%, beta 1%.
  await period(page, "30D").click();
  const own = new URL(page.url()).origin;
  expect(asked.filter((url) => new URL(url).origin !== own)).toEqual([]);
  const month = stats(page, "Last 30 days");
  await expect(figure(month, "Events")).toHaveText("6");
  await expect(figure(month, "Total value")).toHaveText("1,124.5");
  await expect(figure(month, "Segments")).toHaveText("4");
  await expect(list.nth(0)).toContainText("delta");
  await expect(detail(list.nth(0))).toHaveText("1 events · 89% of value");
  await expect(detail(list.nth(1))).toHaveText("1 events · 9% of value");
  await settled(page);
});

test("refunds below zero are listed as a signed table and shares are left out", async ({
  page,
}) => {
  await open(page);
  // Total 10 - 4 - 8 = -2; segment a = 6, segment b = -8.
  await loadFile(
    page,
    "refunds.csv",
    "timestamp,segment,value\n2026-03-10T12:00:00Z,a,10\n2026-03-10T11:00:00Z,a,-4\n2026-03-10T10:00:00Z,b,-8\n",
  );
  await expect(figure(stats(page, "Last 24 hours"), "Total value")).toHaveText("-2");
  await expect(page.getByText("Some hours sum below zero")).toBeVisible();
  const signed = page.getByRole("region", { name: "Value over time as a table" });
  await expect(signed.getByRole("row", { name: /^10:00 -8$/ })).toBeVisible();
  // An event exactly at the end of the window counts in the last hour: 10 + -4 = 6 at 11:00.
  await expect(signed.getByRole("row", { name: /^11:00 6$/ })).toBeVisible();
  await expect(page.getByText("Shares are left out: some segments sum below zero")).toBeVisible();
  const list = segments(page).getByRole("listitem");
  await expect(list.nth(0)).toContainText("a");
  await expect(list.nth(0).locator(".ds-row-value")).toHaveText("6");
  await expect(list.nth(1).locator(".ds-row-value")).toHaveText("-8");
  await expect(page.getByText("% of value")).toHaveCount(0);
  await settled(page);
});

test("wrong files give a readable message and never break the page", async ({ page }) => {
  await open(page);
  await loadFile(
    page,
    "messy.csv",
    "timestamp,segment,value\n2026-03-10T12:00:00Z,a,1\nnot-a-date,a,1\n2026-03-10T11:00:00Z,a,abc\n2026-02-30T00:00:00Z,a,1\n",
  );
  const alert = page.locator("ul[role=alert]");
  await expect(alert).toContainText("Row 3: invalid timestamp.");
  await expect(alert).toContainText("Row 4: value is not a number.");
  await expect(alert).toContainText("Row 5: invalid timestamp.");
  await expect(page.getByText("messy.csv · 1 rows read")).toBeVisible();

  await loadFile(page, "nohead.csv", "when,what\n1,2\n");
  await expect(alert).toContainText('Header row must include a "timestamp" column.');
  await expect(page.getByRole("heading", { name: "No data yet" })).toBeVisible();

  await loadFile(page, "empty.csv", "");
  await expect(alert).toContainText("The file is empty.");

  // A file over 10 MB is refused before it is read.
  await loadFile(page, "big.csv", Buffer.alloc(10 * 1024 * 1024 + 1, "a"));
  await expect(alert).toContainText("The file is larger than 10 MB; export a smaller range.");
  await settled(page);
});

test("clear, load the sample again, and a reload returns to the sample", async ({ page }) => {
  await open(page);
  await loadFile(page, "events.csv", CSV);
  await expect(page.getByText("events.csv · 6 rows read")).toBeVisible();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No data yet" })).toBeVisible();
  await expect(page.getByText("No data loaded", { exact: true })).toBeVisible();
  await expect(chooser(page)).toBeFocused();

  // Keyboard only: the empty state's own button hands focus to the new figures.
  await page.getByLabel("No data yet").getByRole("button", { name: "Load sample data" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Sample data generated in this browser")).toBeVisible();
  await expect(stats(page, "Last 24 hours")).toBeFocused();

  await page.getByRole("button", { name: "Clear sample" }).click();
  await expect(page.getByRole("heading", { name: "No data yet" })).toBeVisible();
  await page.reload();
  await settled(page);
  await expect(page.getByText("Sample data generated in this browser")).toBeVisible();
});

test("CSV details: BOM, CRLF, epoch seconds and milliseconds, quoted cells, no segment", async ({
  page,
}) => {
  await open(page);
  // Epoch 1773144000 s = 10 Mar 2026 12:00 UTC, 1773140400000 ms = 11:00, a space-separated time and a date.
  const text =
    '\uFEFFtimestamp,value,segment\r\n1773144000,2,"north, west"\r\n' +
    '1773140400000,3,"line\nbreak"\r\n2026-03-10 09:00:00,4,\r\n2026-03-10,5,date-only\r\n';
  await loadFile(page, "formats.csv", text);
  await expect(page.getByText("formats.csv · 4 rows read")).toBeVisible();
  await expect(page.locator("ul[role=alert]")).toHaveCount(0);
  const day = stats(page, "Last 24 hours");
  await expect(figure(day, "Total value")).toHaveText("14");
  await expect(figure(day, "Segments")).toHaveText("3");
  await expect(day).toContainText("Newest event12:00UTC10 Mar 2026");
  // 5 / 14 = 36%, 4 / 14 = 29%, 3 / 14 = 21%, 2 / 14 = 14%.
  const list = segments(page).getByRole("listitem");
  await expect(list).toHaveCount(4);
  await expect(list.nth(0)).toContainText("date-only");
  await expect(detail(list.nth(0))).toHaveText("1 events · 36% of value");
  await expect(list.nth(1)).toContainText("No segment");
  await expect(detail(list.nth(1))).toHaveText("1 events · 29% of value");
  await expect(list.nth(2)).toContainText(/line\s*break/);
  await expect(detail(list.nth(2))).toHaveText("1 events · 21% of value");
  await expect(list.nth(3)).toContainText("north, west");
  await expect(detail(list.nth(3))).toHaveText("1 events · 14% of value");
  await settled(page);
});

test("a long segment list is shown 50 at a time, largest first", async ({ page }) => {
  await open(page);
  // 120 segments worth 1..120: total 120 x 121 / 2 = 7,260; the largest is 120 = 2% of it.
  const rows = ["timestamp,segment,value"];
  for (let i = 1; i <= 120; i += 1) rows.push(`2026-03-10T12:00:00Z,s${i},${i}`);
  await loadFile(page, "many.csv", rows.join("\n"));
  await expect(figure(stats(page, "Last 24 hours"), "Total value")).toHaveText("7,260");
  await expect(figure(stats(page, "Last 24 hours"), "Segments")).toHaveText("120");
  const list = segments(page).getByRole("listitem");
  await expect(list).toHaveCount(50);
  await expect(list.first()).toContainText("s120");
  await expect(detail(list.first())).toHaveText("1 events · 2% of value");
  await expect(page.getByText("Showing 50 of 120 segments, largest first.")).toBeVisible();
  await page.getByRole("button", { name: "Show 50 more" }).click();
  await expect(list).toHaveCount(100);
  await page.getByRole("button", { name: "Show 20 more" }).click();
  await expect(list).toHaveCount(120);
  await expect(list.last()).toContainText("s1");
  await expect(page.getByRole("button", { name: /^Show \d+ more$/ })).toHaveCount(0);
  await settled(page);
});

test("the MCP endpoint summarises a CSV the same way, and rejects bad calls", async ({
  request,
}) => {
  const call = (params: unknown, id = 1) =>
    request.post("/api/mcp", { data: { jsonrpc: "2.0", id, method: "tools/call", params } });
  const answered = async (args: unknown) => {
    const response = await call({ name: "summarize_events_csv", arguments: args });
    expect(response.status()).toBe(200);
    return JSON.parse((await response.json()).result.content[0].text);
  };
  const summary = await answered({ csv: CSV, window: "24H" });
  expect(summary).toMatchObject({
    window: "24H",
    rowsRead: 6,
    total: 24.5,
    eventCount: 4,
    segments: 2,
    lastObservation: "2026-03-10T12:00:00.000Z",
  });
  const week = await answered({ csv: CSV });
  expect(week).toMatchObject({ window: "7D", total: 124.5, eventCount: 5, segments: 3 });
  const bad = await (
    await call({ name: "summarize_events_csv", arguments: { csv: CSV, window: "1Y" } })
  ).json();
  expect(JSON.stringify(bad)).toContain("Unknown window");
  expect(bad.error !== undefined || bad.result?.isError === true).toBe(true);
  const malformed = await request.post("/api/mcp", {
    data: Buffer.from("{not json"),
    headers: { "content-type": "application/json" },
  });
  expect((await malformed.json()).error.code).toBe(-32700);
});

test("security headers, and a real 404 page", async ({ request }) => {
  const home = await request.get("/");
  expect(home.headers()).toMatchObject({
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
  });
  expect(home.headers()["content-security-policy"]).toBe(
    "frame-ancestors 'self' https://bookchaowalit.com https://*.bookchaowalit.com",
  );
  const missing = await request.get("/no-such-page");
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain("<h1");
});
