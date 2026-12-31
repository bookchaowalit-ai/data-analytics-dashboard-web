import { expect, test, type APIRequestContext } from "@playwright/test";
import { open, watch } from "../../e2e/fixtures";
import { send } from "../http";
const CSV = [
  "timestamp,segment,value",
  "2026-03-10T12:00:00Z,alpha,10",
  "2026-03-10T11:30:00Z,alpha,5",
  "2026-03-05T00:00:00Z,gamma,100",
].join("\n");
const summarize = async (request: APIRequestContext, args: object) =>
  (await send(request, "/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "summarize_events_csv", arguments: args } })).json();

// The built server as a whole: what one route says another must serve.

test("every page the sitemap lists is served, and robots.txt points to that sitemap", async ({ request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  const sitemapAt = /^Sitemap:\s*(\S+)$/im.exec(robots)?.[1];
  expect(sitemapAt).toBeTruthy();
  const served = await request.get(new URL(sitemapAt!).pathname);
  expect(served.status()).toBe(200);
  const pages = [...(await served.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  expect(pages.length).toBeGreaterThan(0);
  for (const page of pages) {
    expect(new URL(page).origin, page).toBe(new URL(sitemapAt!).origin);
    expect((await request.get(new URL(page).pathname)).status(), page).toBe(200);
  }
});

test("every script, style, font and share picture the home page names is served", async ({ request }) => {
  const html = await (await request.get("/")).text();
  const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/(?:_next|fonts)\/[^"]+)"/g)].map((match) => match[1]))];
  expect(assets.some((asset) => asset.split("?")[0].endsWith(".js"))).toBe(true);
  expect(assets.some((asset) => asset.split("?")[0].endsWith(".css"))).toBe(true);
  for (const asset of assets) {
    const response = await request.get(asset.replaceAll("&amp;", "&"));
    expect(response.status(), asset).toBe(200);
    if (asset.startsWith("/fonts/")) expect(response.headers()["cache-control"], asset).toContain("immutable");
  }

  const picture = /property="og:image" content="([^"]+)"/.exec(html)?.[1];
  expect(picture).toBeTruthy();
  const shown = new URL(picture!.replaceAll("&amp;", "&"));
  const response = await request.get(shown.pathname + shown.search);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("image/");
});

test("the page and the MCP tool read the same file to the same figures", async ({ page, request, baseURL }) => {
  const check = await watch(page, baseURL!);
  const reply = await summarize(request, { csv: CSV, window: "7D" });
  const told = JSON.parse(reply.result.content[0].text) as { total: number; eventCount: number; segments: number };
  await open(page);
  await page.getByLabel("Choose CSV file").setInputFiles({ name: "events.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByText("events.csv · 3 rows read")).toBeVisible();
  await page.getByRole("group", { name: "Period" }).getByRole("button", { name: "7D", exact: true }).click();
  const glance = page.getByRole("list", { name: "Last 7 days at a glance" });
  for (const [label, value] of [["Events", told.eventCount], ["Total value", told.total], ["Segments", told.segments]] as const) {
    const figure = glance.getByRole("listitem").filter({ has: page.locator(".ds-stat-label", { hasText: label }) }).locator(".ds-stat-value");
    await expect(figure, label).toHaveText(value.toLocaleString("en-US"));
  }
  await check();
});
