"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { ChartPanel, Pill, Segmented, Stat } from "@/components/dashboard-shell";
import { WINDOWS, axisTicks, bucketLabel, dayLabel, bucketStarts, newestTimestamp, parseEventsCsv, sampleCsv, segmentBreakdown, summarizeWindow, type AnalyticsEvent, type WindowKey } from "@/lib/analytics";

type Source = { kind: "file"; name: string } | { kind: "demo" };

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const PERIODS = (Object.keys(WINDOWS) as WindowKey[]).map((id) => ({ id, label: id }));
const SAMPLE_LINE = "Sample data generated in this browser";
const BUCKET_UNIT: Record<WindowKey, string> = { "24H": "hour", "7D": "day", "30D": "day" };
const numberFormat = new Intl.NumberFormat("en-US");
const formatNumber = (value: number) => numberFormat.format(Math.round(value * 100) / 100);
/** Display only: drops float noise (0.1 + 0.2 → 0.3) before formatting; the chart, its peak and the tables use raw sums. */
const exact = (value: number) => Number(value.toPrecision(15));
const valueFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const smallValueFormat = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 });
/** A value for display: two decimals, but a non-zero value under 0.01 keeps three significant digits (never 0 or -0). */
export function formatValue(value: number): string {
  const clean = exact(value);
  if (clean === 0) return "0";
  return Math.abs(clean) < 0.01 ? smallValueFormat.format(clean) : valueFormat.format(clean);
}
/** Segment rows rendered at a time; the stats and shares still use every segment. */
export const SEGMENT_PAGE = 50;

type TickerItem = { label: string; value: string; sign?: "up" | "down" };
/** Green at or above zero, red below. */
export const signOf = (value: number): "up" | "down" => (exact(value) < 0 ? "down" : "up");

/** The ticker strip: the window's totals and its largest segments on one line of tape. Decorative: the stat tiles
 * and the segment list carry the same figures, so screen readers skip it. */
export function Ticker({ items }: { items: TickerItem[] }) {
  return (
    <ul className="sl-ticker" aria-hidden="true">
      {items.map((item, index) => (
        <li key={index}><b>{item.label}</b><span data-sign={item.sign}>{item.value}</span></li>
      ))}
    </ul>
  );
}

/** The interactive board: data source, period switch, stat tiles, chart and segment breakdown. */
export function SignalBoard() {
  const [windowKey, setWindowKey] = useState<WindowKey>("24H");
  const [events, setEvents] = useState<AnalyticsEvent[]>([]);
  const [source, setSource] = useState<Source | null>(null);
  // True in the server's HTML and until the sample is in: the page keeps the sample's layout, so nothing jumps.
  const [opening, setOpening] = useState(true);
  const [issues, setIssues] = useState<string[]>([]);
  const [shownSegments, setShownSegments] = useState(SEGMENT_PAGE);
  // Said once per load or clear in a status region that stays in the page, so screen readers hear where figures come from.
  const [announcement, setAnnouncement] = useState("");
  // Where focus goes once the next render has replaced a button that held it (Load sample in the empty state, Clear).
  const focusNext = useRef<"results" | "file" | null>(null);
  const statsRef = useRef<HTMLUListElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Set once the visitor picks a file, loads the sample or clears, so the sample that opens the page never overwrites their choice.
  const visitorChose = useRef(false);
  // Counts the visitor's choices, so a slow file read that ends after a newer choice changes nothing.
  const choice = useRef(0);
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    (target === "results" ? statsRef.current : fileRef.current)?.focus();
  });
  const period = WINDOWS[windowKey].label;
  const Period = period.charAt(0).toUpperCase() + period.slice(1);

  const view = useMemo(() => {
    if (!source) return null;
    const end = newestTimestamp(events);
    const summary = summarizeWindow(events, windowKey);
    const segments = segmentBreakdown(events, windowKey);
    // Unrounded sums for the chart, its peak and both tables; only text built for reading (tiles, summary) is formatted.
    const buckets = summary.buckets;
    return {
      end,
      summary,
      buckets,
      hasNegative: buckets.some((value) => value < 0),
      // A share of the net total only means something when nothing pulls it below zero.
      sharesValid: summary.total > 0 && segments.every((row) => row.total >= 0),
      labels: bucketStarts(end, windowKey).map((start) => bucketLabel(start, windowKey)),
      segments,
    };
  }, [events, source, windowKey]);

  // Uses only state setters, so it is stable and the mount effect below can depend on it.
  const load = useCallback((text: string, next: Source) => {
    const result = parseEventsCsv(text);
    setOpening(false);
    setIssues(result.errors);
    setShownSegments(SEGMENT_PAGE);
    if (result.events.length === 0) {
      setEvents([]);
      setSource(null);
      setAnnouncement("");
      return;
    }
    setEvents(result.events);
    setSource(next);
    const count = formatNumber(result.events.length);
    setAnnouncement(next.kind === "demo" ? `Loaded sample data: ${count} rows.` : `Loaded ${next.name}: ${count} rows read.`);
  }, []);

  // The page opens on the sample (labelled "Sample data") so a first visitor sees the chart and figures at once.
  useEffect(() => {
    if (!visitorChose.current) load(sampleCsv(Date.now()), { kind: "demo" });
  }, [load]);

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    visitorChose.current = true;
    const mine = ++choice.current;
    if (file.size > MAX_FILE_BYTES) {
      // Refused before the sample started: the sample will not come, so stop saying it is being made.
      setOpening(false);
      setIssues(["The file is larger than 10 MB; export a smaller range."]);
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      if (mine !== choice.current) return;
      // Moved, deleted or locked since it was picked. What was on screen stays, as with a file that is too large.
      setOpening(false);
      setIssues(["The file could not be read. Check that it is still there, then choose it again."]);
      return;
    }
    if (mine !== choice.current) return;
    load(text, { kind: "file", name: file.name });
  };

  const loadSample = () => {
    visitorChose.current = true;
    choice.current += 1;
    load(sampleCsv(Date.now()), { kind: "demo" });
  };
  const loadSampleFromEmpty = () => {
    focusNext.current = "results";
    loadSample();
  };
  const clear = () => {
    visitorChose.current = true;
    choice.current += 1;
    focusNext.current = "file";
    setOpening(false);
    setEvents([]);
    setSource(null);
    setIssues([]);
    setShownSegments(SEGMENT_PAGE);
    setAnnouncement("Cleared. No data loaded.");
  };
  const pickWindow = (key: WindowKey) => {
    setWindowKey(key);
    setShownSegments(SEGMENT_PAGE);
  };

  const isDemo = opening || source?.kind === "demo";
  const sourceLine = isDemo ? SAMPLE_LINE : source === null ? "No data loaded" : source.name;

  return (
    <main id="main" tabIndex={-1} className="ds-main">
      <div className="ds-head">
        <div>
          <h1>Events over time</h1>
          <p>
            {Period} · per {BUCKET_UNIT[windowKey]} · UTC
            {source || opening ? <Pill tone={isDemo ? "grey" : "green"}>{isDemo ? "Sample data" : "Your file"}</Pill> : <Pill tone="amber">No data yet</Pill>}
          </p>
        </div>
        <Segmented label="Period" options={PERIODS} value={windowKey} onChange={pickWindow} />
      </div>

      <section className="ds-panel sl-source" aria-labelledby="source-heading">
        <div className="ds-panel-head">
          <div>
            <h2 id="source-heading">Data source</h2>
            {opening ? (
              // The line of the loaded sample, unseen, holds the room it will take, so no screen width gains or loses a line.
              <p className="sl-opening">
                <span className="sl-pending" aria-hidden="true">{`${SAMPLE_LINE} · 400 rows read`}</span>
                <span className="sl-now">Making the sample data…</span>
              </p>
            ) : (
              <p>{sourceLine}{source ? ` · ${formatNumber(events.length)} rows read` : ""}</p>
            )}
          </div>
        </div>
        {isDemo ? <p className="sl-sample-note">This is made-up sample data, so you can see how the page works. Choose your own CSV to replace it, or clear the sample to start empty.</p> : null}
        <div className="ds-actions">
          <label className="ds-button sl-file">
            Choose CSV file
            <input ref={fileRef} type="file" className="ds-sr" accept=".csv,text/csv" onChange={onFile} />
          </label>
          {/* While the sample is showing, loading it again does nothing new: offer only Clear sample. */}
          {isDemo ? null : <button type="button" className="ds-plain" onClick={loadSample}>Load sample data</button>}
          {source || opening || issues.length > 0 ? <button type="button" className="ds-plain" onClick={clear}>{isDemo ? "Clear sample" : "Clear"}</button> : null}
        </div>
        <p className="ds-sr" role="status" aria-live="polite">{announcement}</p>
        <p>A header row with <code>timestamp</code> (ISO 8601 or epoch), and optional <code>segment</code> and <code>value</code> columns. Read in this browser only, up to 10 MB; nothing is uploaded.</p>
        {issues.length > 0 ? (
          <ul className="sl-issues" role="alert">
            {issues.map((issue) => <li key={issue}>{issue}</li>)}
          </ul>
        ) : null}
      </section>

      {view ? (
        <>
          <Ticker
            items={[
              { label: "Events", value: formatNumber(view.summary.eventCount) },
              { label: "Value", value: formatValue(view.summary.total), sign: signOf(view.summary.total) },
              { label: "Segments", value: formatNumber(view.summary.segments) },
              ...view.segments.slice(0, 3).map((row) => ({ label: row.segment || "No segment", value: formatValue(row.total), sign: signOf(row.total) })),
            ]}
          />
          <ul ref={statsRef} tabIndex={-1} className="ds-stats" aria-label={`${Period} at a glance`}>
            <Stat label="Events" value={formatNumber(view.summary.eventCount)} note="rows in the window" />
            <Stat label="Total value" value={formatValue(view.summary.total)} note="sum of the value column" />
            <Stat label="Segments" value={formatNumber(view.summary.segments)} note="distinct segment values" />
            <Stat
              label="Newest event"
              value={view.summary.lastObservation === null ? "None" : bucketLabel(view.summary.lastObservation, "24H")}
              unit={view.summary.lastObservation === null ? undefined : "UTC"}
              note={view.summary.lastObservation === null ? "nothing in this window" : dayLabel(view.summary.lastObservation)}
            />
          </ul>

          <div className="ds-grid">
            {view.hasNegative ? (
              // The shared chart draws from 0 up, so a bucket below zero would sit on the zero line; list every bucket instead.
              <section className="ds-panel sl-signed" aria-labelledby="signed-heading">
                <div className="ds-panel-head">
                  <div>
                    <h2 id="signed-heading">Value over time</h2>
                    <p>{Period} · sum of value per {BUCKET_UNIT[windowKey]}</p>
                  </div>
                </div>
                <p className="ds-note">Some {BUCKET_UNIT[windowKey]}s sum below zero (refunds, corrections), which the line chart cannot draw, so every {BUCKET_UNIT[windowKey]} is listed with its signed value.</p>
                <div className="ds-table-wrap sl-signed-table" tabIndex={0} role="region" aria-label="Value over time as a table">
                  <table className="ds-table">
                    <thead><tr><th scope="col">{BUCKET_UNIT[windowKey] === "hour" ? "Hour" : "Day"} from (UTC)</th><th scope="col">Value</th></tr></thead>
                    <tbody>
                      {view.buckets.map((value, index) => (
                        <tr key={index}><th scope="row">{view.labels[index]}</th><td>{value}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : (
            <ChartPanel
              title="Value over time"
              subtitle={`${Period} · sum of value per ${BUCKET_UNIT[windowKey]}`}
              summary={`Value per ${BUCKET_UNIT[windowKey]}, ${period}: total ${formatValue(view.summary.total)} across ${formatNumber(view.summary.eventCount)} events, highest bucket ${formatValue(Math.max(...view.buckets))}.`}
              values={view.buckets}
              labels={view.labels}
              ticks={axisTicks(windowKey).ticks}
              tickLabels={axisTicks(windowKey).labels}
              max={Math.max(...view.buckets)}
              unit="Value"
              labelHeading={`${BUCKET_UNIT[windowKey] === "hour" ? "Hour" : "Day"} from (UTC)`}
              buckets
            />
            )}

            <section className="ds-panel sl-segments" aria-labelledby="segments-heading">
              <div className="ds-panel-head">
                <div>
                  <h2 id="segments-heading">Segments</h2>
                  <p>{view.sharesValid ? "Share of value" : "Value"} · {period}</p>
                </div>
              </div>
              {view.segments.length === 0 ? (
                <p className="ds-note">No events fall in this window. Try a longer period.</p>
              ) : (
                <>
                  <ul className="ds-rows">
                    {view.segments.slice(0, shownSegments).map((row) => {
                      const share = view.sharesValid ? Math.round((row.total / view.summary.total) * 100) : null;
                      return (
                        <li key={row.segment} className="ds-row">
                          <span className="ds-row-name">{row.segment || "No segment"}</span>
                          <span className="ds-row-detail">{formatNumber(row.events)} events{share === null ? "" : ` · ${share}% of value`}</span>
                          <span className="ds-row-value">{formatValue(row.total)}</span>
                          {share === null ? null : <span className="ds-meter" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>}
                        </li>
                      );
                    })}
                  </ul>
                  {view.sharesValid ? null : (
                    <p className="ds-note">Shares are left out: {view.summary.total === 0 ? "the values net to zero" : "some segments sum below zero"}, so a share of the total has no clear meaning.</p>
                  )}
                  {view.segments.length > shownSegments ? (
                    <div className="ds-actions sl-more">
                      <span className="sl-more-count">Showing {formatNumber(shownSegments)} of {formatNumber(view.segments.length)} segments, largest first.</span>
                      <button type="button" className="ds-plain" onClick={() => setShownSegments((count) => count + SEGMENT_PAGE)}>
                        Show {formatNumber(Math.min(SEGMENT_PAGE, view.segments.length - shownSegments))} more
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </section>
          </div>

          <p className="ds-note">
            {isDemo
              ? "Sample data: 400 synthetic events made in this browser to show the mechanics. Do not read the trend as real behaviour."
              : "Figures come from your file, computed in this browser. Each window ends at the newest event in the file; reload the page to discard them."}
          </p>
        </>
      ) : (
        <section className="ds-panel sl-empty" data-opening={opening || undefined} aria-labelledby="empty-heading">
          <h2 id="empty-heading">No data yet</h2>
          {opening ? <noscript><p>This page needs JavaScript to read a file or make the sample. Turn it on and reload.</p></noscript> : null}
          <p>Choose a CSV export of events to see counts, value, segments and the trend for the last 24 hours, 7 or 30 days. Or load sample data to see how it works first.</p>
          <div className="ds-actions">
            <button type="button" className="ds-button" onClick={loadSampleFromEmpty}>Load sample data</button>
          </div>
        </section>
      )}
    </main>
  );
}
