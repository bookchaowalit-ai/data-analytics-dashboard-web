import { expect, test } from "@playwright/test";
import { open, watch } from "../../e2e/fixtures";
import { send } from "../http";

const FRAME = "frame-ancestors 'self' https://bookchaowalit.com https://*.bookchaowalit.com";

test("pages, data routes, files and the 404 page all carry the security headers", async ({ request }) => {
  for (const path of ["/", "/robots.txt", "/fonts/nothing.woff2", "/no-such-page"]) {
    expect((await request.get(path)).headers(), path).toMatchObject({
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "content-security-policy": FRAME,
    });
  }
});

test("no address on this site can be used to send a visitor somewhere else", async ({ request, baseURL }) => {
  const own = [new URL(baseURL!).host, "bookchaowalit.com"];
  const tries = [
    "/more-projects?next=https://evil.example",
    "/more-projects?url=//evil.example",
    "//evil.example/",
    "/%2F%2Fevil.example/",
    "/%5Cevil.example/",
  ];
  for (const path of tries) {
    const response = await request.get(`${baseURL}${path}`, { maxRedirects: 0 });
    const location = response.headers()["location"];
    if (location) expect(own, `${path} -> ${location}`).toContain(new URL(location, baseURL).host);
  }
});

test("the server's own files are not served", async ({ request }) => {
  for (const path of ["/.env", "/.env.local", "/package.json", "/.next/BUILD_ID", "/next.config.ts"]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test("markup sent to the MCP route comes back as data, not as a page", async ({ request }) => {
  const script = "<script>alert(1)</script>";
  const response = await send(request, "/api/mcp", { jsonrpc: "2.0", id: script, method: script });
  expect(response.headers()["content-type"]).toContain("application/json");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
});

test("markup in a CSV segment is listed as text and never runs", async ({ page, baseURL }) => {
  const check = await watch(page, baseURL!);
  const bad = "<img src=x onerror=window.pwned=1>";
  await open(page);
  await page.getByLabel("Choose CSV file").setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from(`timestamp,segment,value\n2026-03-10T12:00:00Z,${bad},3`) });
  await expect(page.getByRole("listitem").filter({ hasText: bad }).first()).toBeVisible();
  expect(await page.evaluate(() => (window as { pwned?: number }).pwned)).toBeUndefined();
  await check();
});

test("a CSV over the size limit is refused, not parsed", async ({ request }) => {
  const reply = await send(request, "/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "summarize_events_csv", arguments: { csv: "x".repeat(2_000_001) } } });
  const { result } = await reply.json();
  expect(result.isError).toBe(true);
  expect(result.content[0].text).toContain("too large");
});
