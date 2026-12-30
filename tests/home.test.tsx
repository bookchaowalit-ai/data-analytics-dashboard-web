// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";
import RootLayout from "@/app/layout";
import { MAX_FILE_BYTES } from "@/components/signal-board";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.UTC(2026, 10, 19, 12, 0);
let root: Root;
let host: HTMLDivElement;
const $ = <T extends Element = HTMLElement>(selector: string) => host.querySelector(selector) as T | null;
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
const press = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
const stats = () => [...host.querySelectorAll(".ds-stat")].map((tile) => tile.textContent);
const upload = async (file: File) => {
  const input = $('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<Home />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("Signal Ledger on the Dashboard shell", () => {
  it("opens on labelled sample data so the chart and figures show at once", () => {
    expect($("h1")?.textContent).toBe("Events over time");
    expect($(".ds-head .ds-pill")?.textContent).toBe("Sample data");
    expect($("#source-heading + p")?.textContent).toBe("Sample data generated in this browser · 400 rows read");
    expect($(".sl-sample-note")?.textContent).toContain("made-up sample data");
    expect($(".sl-empty")).toBeNull();
    expect(stats()).toHaveLength(4);
    expect(stats()[0]).toMatch(/^Events\d+rows in the window$/);
    expect(stats()[3]).toMatch(/^Newest event\d\d:\d\dUTC\d+ Nov 2026$/);
    expect(host.textContent).toContain("Do not read the trend as real behaviour");
    expect($("svg")).not.toBeNull();
    expect($('input[type="file"]')).not.toBeNull();
    expect(button("Clear sample")).toBeDefined();
    // The sample is already loaded, so the source panel does not offer to load it again.
    expect(button("Load sample data")).toBeUndefined();
    expect(host.querySelector("button:disabled")).toBeNull();
    expect($(".ds-skip")?.getAttribute("href")).toBe("#main");
    const links = [...host.querySelectorAll(".ds-foot a")].map((a) => a.getAttribute("href"));
    expect(links).toContain("https://bookchaowalit.com/");
    expect(links).toContain("https://github.com/bookchaowalit-ai/data-analytics-dashboard-web");
  });

  it("has the sample's layout in the server's HTML, so nothing jumps when it loads", () => {
    const html = renderToString(<Home />);
    expect(html).toContain("sl-sample-note");
    expect(html).toContain('data-opening="true"');
    expect(html).toContain("Making the sample data…");
    expect(html).toContain("<noscript><p>This page needs JavaScript"); // and says so when the sample can never arrive
    expect($("[data-opening]")).toBeNull(); // the sample is in
    press(button("Clear sample")!);
    expect($(".sl-empty")?.hasAttribute("data-opening")).toBe(false);
  });

  it("holds the room of the row count while the sample is being made", () => {
    const server = document.createElement("div");
    server.innerHTML = renderToString(<Home />);
    const pending = server.querySelector(".sl-pending");
    expect(pending?.getAttribute("aria-hidden")).toBe("true");
    // The same words as the line once the sample is in, so both take the same room.
    expect(pending?.textContent).toBe($("#source-heading + p")?.textContent);
    expect($(".sl-pending")).toBeNull();
  });

  it("stops saying the sample is being made when a too-large file is refused before it starts", async () => {
    act(() => root.unmount());
    const big = new File(["x"], "big.csv", { type: "text/csv" });
    Object.defineProperty(big, "size", { value: MAX_FILE_BYTES + 1 });
    // A layout effect runs before the page's startup effect, so the file is chosen first.
    function ChooseFirst() {
      useLayoutEffect(() => {
        const input = $('input[type="file"]') as HTMLInputElement;
        Object.defineProperty(input, "files", { configurable: true, value: [big] });
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, []);
      return null;
    }
    root = createRoot(host);
    await act(async () => root.render(<><Home /><ChooseFirst /></>));

    expect($(".sl-issues")?.textContent).toContain("larger than 10 MB");
    expect($("#source-heading + p")?.textContent).toBe("No data loaded");
    expect($(".ds-head .ds-pill")?.textContent).toBe("No data yet");
    expect($(".sl-empty")?.hasAttribute("data-opening")).toBe(false);
  });

  it("says so when a file cannot be read, also when it was chosen before the sample started", async () => {
    const broken = () => {
      const file = new File(["x"], "gone.csv", { type: "text/csv" });
      Object.defineProperty(file, "text", { value: () => Promise.reject(new Error("NotReadableError")) });
      return file;
    };
    await upload(broken());
    expect($(".sl-issues")?.textContent).toContain("could not be read");
    expect($(".ds-head .ds-pill")?.textContent).toBe("Sample data");

    act(() => root.unmount());
    function ChooseFirst() {
      useLayoutEffect(() => {
        const input = $('input[type="file"]') as HTMLInputElement;
        Object.defineProperty(input, "files", { configurable: true, value: [broken()] });
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, []);
      return null;
    }
    root = createRoot(host);
    await act(async () => root.render(<><Home /><ChooseFirst /></>));
    expect($(".sl-issues")?.textContent).toContain("could not be read");
    expect($("#source-heading + p")?.textContent).toBe("No data loaded");
    expect($(".sl-empty")?.hasAttribute("data-opening")).toBe(false);
  });

  it("ignores a slow file read that ends after a newer choice", async () => {
    let fail: (error: Error) => void = () => {};
    const slow = new File(["x"], "slow.csv", { type: "text/csv" });
    Object.defineProperty(slow, "text", { value: () => new Promise((_, reject) => { fail = reject; }) });
    await upload(slow);
    await upload(new File(["timestamp,segment,value\n2026-11-19T10:00:00Z,web,3"], "second.csv", { type: "text/csv" }));
    await act(async () => fail(new Error("NotReadableError")));
    expect($(".sl-issues")).toBeNull();
    expect($("#source-heading + p")?.textContent).toBe("second.csv · 1 rows read");
  });

  it("clears the sample to an honest empty state, then loads it again from there", () => {
    press(button("Clear sample")!);
    expect($(".ds-head .ds-pill")?.textContent).toBe("No data yet");
    expect($(".sl-empty h2")?.textContent).toBe("No data yet");
    expect($(".ds-stats")).toBeNull();
    expect($("svg")).toBeNull();
    expect($(".sl-sample-note")).toBeNull();
    expect(button("Clear")).toBeUndefined();
    expect($(".sl-source .ds-actions")?.textContent).toContain("Load sample data");
    press($(".sl-empty .ds-button")!);
    expect($(".ds-head .ds-pill")?.textContent).toBe("Sample data");
    expect($("#source-heading + p")?.textContent).toBe("Sample data generated in this browser · 400 rows read");
    expect(stats()).toHaveLength(4);
    expect(host.textContent).toContain("Do not read the trend as real behaviour");
    expect([...host.querySelectorAll(".ds-chart-x span")].map((s) => s.textContent)).toEqual(["−24h", "−12h", "newest"]);
    expect([...host.querySelectorAll(".ds-rows .ds-row-name")].map((s) => s.textContent).sort()).toEqual(["direct", "organic", "referral"]);
  });

  it("switches the period and recomputes the window", () => {
    const events24 = stats()[0];
    press(button("30D")!);
    expect(button("30D")?.getAttribute("aria-pressed")).toBe("true");
    expect(stats()[0]).toBe("Events400rows in the window");
    expect(stats()[0]).not.toBe(events24);
    expect($(".ds-head p")?.textContent).toContain("Last 30 days · per day · UTC");
    expect([...host.querySelectorAll(".ds-chart-x span")].map((s) => s.textContent)).toEqual(["−30d", "−15d", "newest"]);
    press(button("7D")!);
    expect($(".ds-table thead")?.textContent).toBe("Day from (UTC)Value");
    expect(host.querySelectorAll(".ds-table tbody tr")).toHaveLength(7);
  });

  it("reads an uploaded file in place of the sample, names it and clears back to empty", async () => {
    await upload(new File(["timestamp,segment,value\n2026-11-19T10:00:00Z,web,3\n2026-11-19T11:30:00Z,,2\nbad,web,1"], "events.csv", { type: "text/csv" }));
    expect($(".ds-head .ds-pill")?.textContent).toBe("Your file");
    expect($("#source-heading + p")?.textContent).toBe("events.csv · 2 rows read");
    expect($(".sl-sample-note")).toBeNull();
    expect($(".sl-issues")?.textContent).toBe("Row 4: invalid timestamp.");
    expect(stats()).toEqual(["Events2rows in the window", "Total value5sum of the value column", "Segments1distinct segment values", "Newest event11:30UTC19 Nov 2026"]);
    expect([...host.querySelectorAll(".ds-rows .ds-row")].map((r) => r.textContent)).toEqual(["web1 events · 60% of value3", "No segment1 events · 40% of value2"]);
    expect(host.textContent).toContain("Figures come from your file");
    press(button("Clear")!);
    expect($(".sl-empty")).not.toBeNull();
    expect($(".sl-issues")).toBeNull();
  });

  it("refuses an oversized file and keeps the sample showing", async () => {
    const big = new File(["x"], "big.csv");
    Object.defineProperty(big, "size", { value: MAX_FILE_BYTES + 1 });
    await upload(big);
    expect($(".sl-issues")?.textContent).toContain("larger than 10 MB");
    expect($(".ds-head .ds-pill")?.textContent).toBe("Sample data");
    expect(stats()).toHaveLength(4);
  });

  it("falls back to the empty state for a file with no usable rows, without the sample", async () => {
    await upload(new File(["when,value\n1,2"], "nope.csv"));
    expect($(".sl-issues")?.textContent).toContain('"timestamp"');
    expect($(".sl-empty")).not.toBeNull();
    expect(button("Clear")).toBeDefined();
    // No file chosen (the picker was cancelled): nothing changes.
    const input = $('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect($(".sl-empty")).not.toBeNull();
  });

  it("ends every window at the newest event, so an old row only counts in the longer windows", async () => {
    await upload(new File(["timestamp\n2026-11-19T10:00:00Z\n2026-10-01T10:00:00Z"], "gap.csv"));
    expect(stats()[0]).toBe("Events1rows in the window");
    press(button("30D")!);
    expect(stats()[0]).toBe("Events1rows in the window");
    expect([...host.querySelectorAll(".ds-rows .ds-row-name")].map((s) => s.textContent)).toEqual(["No segment"]);
  });
});

describe("review fixes 2026-11-19", () => {
  const csv = (rows: string[], name = "f.csv") => new File([["timestamp,segment,value", ...rows].join("\n")], name, { type: "text/csv" });
  const segmentRows = () => [...host.querySelectorAll("section[aria-labelledby='segments-heading'] .ds-row")];

  it("keeps a bucket that sums below zero out of the line chart and lists it as signed values instead", async () => {
    await upload(csv(["2026-11-19T09:00:00Z,web,5", "2026-11-19T11:00:00Z,web,-20"]));
    expect($(".ds-chart-panel")).toBeNull();
    const panel = $(".sl-signed")!;
    expect(panel.textContent).toContain("below zero");
    const cells = [...panel.querySelectorAll(".ds-table td")].map((td) => td.textContent);
    expect(cells).toContain("-20");
    expect(cells).toContain("5");
  });

  it("charts the real bucket values, so tiny values keep their order and the peak", async () => {
    await upload(csv(["2026-11-19T09:00:00Z,web,0.003", "2026-11-19T11:00:00Z,web,0.004"]));
    const cells = [...host.querySelectorAll(".ds-chart-panel .ds-table td")].map((td) => td.textContent);
    expect(cells).toContain("0.003");
    expect(host.querySelector(".ds-chart-panel tr[data-peak] td")?.textContent).toBe("0.004 (peak)");
  });

  it("renders segments 50 at a time while the stats still count all of them", async () => {
    await upload(csv(Array.from({ length: 120 }, (_, i) => `2026-11-19T11:00:00Z,s${i},1`)));
    expect(stats()[2]).toBe("Segments120distinct segment values");
    expect(segmentRows()).toHaveLength(50);
    press(button("Show 50 more")!);
    expect(segmentRows()).toHaveLength(100);
    press(button("Show 20 more")!);
    expect(segmentRows()).toHaveLength(120);
    expect(button("Show 20 more")).toBeUndefined();
    press(button("7D")!);
    expect(segmentRows()).toHaveLength(50);
  });

  it("leaves out shares and bars when a share of the net total has no meaning", async () => {
    await upload(csv(["2026-11-19T10:00:00Z,in,5", "2026-11-19T10:00:00Z,out,-5"]));
    expect(segmentRows().map((row) => row.textContent)).toEqual(["in1 events5", "out1 events-5"]);
    expect(host.querySelector("section[aria-labelledby='segments-heading'] .ds-meter")).toBeNull();
    expect($("section[aria-labelledby='segments-heading']")?.textContent).toContain("Shares are left out");
  });

  it("picks the peak from the real bucket totals, even 13-digit ones that differ in the last digit", async () => {
    await upload(csv(["2026-11-19T09:00:00Z,web,1234567890123", "2026-11-19T11:00:00Z,web,1234567890124"]));
    expect(host.querySelector(".ds-chart-panel tr[data-peak] td")?.textContent).toBe("1234567890124 (peak)");
  });

  it("never shows a non-zero value as 0 or -0", async () => {
    await upload(csv(["2026-11-19T11:00:00Z,web,0.003"]));
    expect(stats()[1]).toBe("Total value0.003sum of the value column");
    expect(segmentRows()[0].querySelector(".ds-row-value")?.textContent).toBe("0.003");
    await upload(csv(["2026-11-19T09:00:00Z,web,1", "2026-11-19T11:00:00Z,web,-0.0004"]));
    const cells = [...host.querySelectorAll(".sl-signed .ds-table td")].map((td) => td.textContent);
    expect(cells).toContain("-0.0004");
    expect(cells).not.toContain("-0");
  });

  it("picks the peak and fills the chart table from the unrounded totals (16-digit sums a double holds exactly)", async () => {
    await upload(csv(["2026-11-19T09:00:00Z,web,1000000000000001", "2026-11-19T11:00:00Z,web,1000000000000002"]));
    const cells = [...host.querySelectorAll(".ds-chart-panel .ds-table td")].map((td) => td.textContent);
    expect(cells).toContain("1000000000000001");
    expect(host.querySelector(".ds-chart-panel tr[data-peak] td")?.textContent).toBe("1000000000000002 (peak)");
  });

  it("lists signed bucket totals at full precision", async () => {
    await upload(csv(["2026-11-19T09:00:00Z,web,0.0144", "2026-11-19T11:00:00Z,web,-0.0123"]));
    const cells = [...host.querySelectorAll(".sl-signed .ds-table td")].map((td) => td.textContent);
    expect(cells).toContain("0.0144");
    expect(cells).toContain("-0.0123");
  });

  it("moves focus to the results after Load sample from the empty state, and to the file picker after Clear sample", () => {
    const clearButton = button("Clear sample")!;
    clearButton.focus();
    press(clearButton);
    expect(document.activeElement).toBe($('input[type="file"]'));
    const empty = $(".sl-empty .ds-button")!;
    empty.focus();
    press(empty);
    expect(document.activeElement).toBe($(".ds-stats"));
  });

  it("runs a ticker strip of the totals and the largest segments, green at or above zero and red below", async () => {
    await upload(csv(["2026-11-19T09:00:00Z,web,5", "2026-11-19T10:00:00Z,refunds,-20", "2026-11-19T11:00:00Z,,3"]));
    const ticker = $(".sl-ticker")!;
    // Decorative: the tiles and the segment list carry the same figures for screen readers.
    expect(ticker.getAttribute("aria-hidden")).toBe("true");
    const items = [...ticker.querySelectorAll("li")].map((li) => [li.querySelector("b")?.textContent, li.querySelector("span")?.textContent, li.querySelector("span")?.getAttribute("data-sign")]);
    expect(items.slice(0, 3)).toEqual([["Events", "3", null], ["Value", "-12", "down"], ["Segments", "2", null]]);
    expect(items).toContainEqual(["web", "5", "up"]);
    expect(items).toContainEqual(["refunds", "-20", "down"]);
    expect(items).toContainEqual(["No segment", "3", "up"]);
    press(button("Clear")!);
    expect($(".sl-ticker")).toBeNull();
  });

  it("lets a long segment total shrink and wrap instead of squeezing the name (app-local, shell untouched)", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(css).toMatch(/\.sl-segments \.ds-row \{[^}]*grid-template-columns: minmax\(50%, 1fr\) minmax\(0, max-content\)/);
    expect(css).toMatch(/\.sl-segments \.ds-row-value \{[^}]*min-width: 0;[^}]*overflow-wrap: anywhere/);
  });

  it("announces each load and clear in a polite status region that stays in the page", async () => {
    const status = () => $(".sl-source [role='status']");
    expect(status()?.getAttribute("aria-live")).toBe("polite");
    expect(status()?.textContent).toBe("Loaded sample data: 400 rows.");
    await upload(csv(["2026-11-19T10:00:00Z,web,3", "2026-11-19T11:30:00Z,,2"], "events.csv"));
    expect(status()?.textContent).toBe("Loaded events.csv: 2 rows read.");
    press(button("Load sample data")!);
    expect(status()?.textContent).toBe("Loaded sample data: 400 rows.");
    press(button("Clear sample")!);
    expect(status()?.textContent).toBe("Cleared. No data loaded.");
  });
});

describe("layout and metadata", () => {
  it("puts the Barlow and Martian Mono variables on <html>", () => {
    expect(renderToString(<RootLayout><p>child</p></RootLayout>)).toContain('<html lang="en" class="ff-barlow ff-martian">');
  });

  // SITE_URL is read when lib/site loads, so each case sets the environment first and imports fresh modules.
  const loadSite = async () => {
    vi.resetModules();
    const [{ metadata: meta }, { default: siteMap }, { default: robotsTxt }] = await Promise.all([import("@/app/layout"), import("@/app/sitemap"), import("@/app/robots")]);
    return { base: String(meta.metadataBase), urls: siteMap().map((entry) => entry.url), robotsSitemap: robotsTxt().sitemap };
  };
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

  it("uses the site's own domain when NEXT_PUBLIC_SITE_URL is unset", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", undefined);
    expect(await loadSite()).toEqual({
      base: "https://analytics-dashboard.bookchaowalit.com/",
      urls: ["https://analytics-dashboard.bookchaowalit.com"],
      robotsSitemap: "https://analytics-dashboard.bookchaowalit.com/sitemap.xml",
    });
  });

  it("uses NEXT_PUBLIC_SITE_URL when it is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://stats.example.test/");
    expect(await loadSite()).toEqual({
      base: "https://stats.example.test/",
      urls: ["https://stats.example.test"],
      robotsSitemap: "https://stats.example.test/sitemap.xml",
    });
  });
});
