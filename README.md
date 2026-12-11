# Signal Ledger — analytics dashboard

A browser-only analytics console. Attach a CSV export of events and the page
summarises it per window (24H / 7D / 30D) without uploading anything. The page
opens on synthetic sample data labelled "Sample data" so a first visitor sees
the chart at once; "Choose CSV file" replaces it with your own export and
"Clear sample" empties the page (the empty state then offers "Load sample data"
again). Nothing is stored between page loads, so a reload returns to the sample.
Nothing is uploaded. The page uses the shared Dashboard shell (see DASHBOARD.md).

## CSV contract
- Header row with `timestamp` (ISO 8601, epoch seconds, or epoch ms; ISO date-times without an offset are read as UTC).
- Optional `segment` (string) and `value` (number, default 1).
- Up to 10 MB / 100,000 rows; invalid rows are skipped and reported.
- The window ends at the newest event in the file, so historical exports work.

## Features
- Events in window, total value, distinct segments, last observation, and a
  per-bucket trace computed by `lib/analytics.ts`.
- `/api/mcp` JSON-RPC endpoint with a stateless `summarize_events_csv` tool.
- `robots.txt` / `sitemap.xml` generated from `lib/site.ts`
  (override with `NEXT_PUBLIC_SITE_URL`).

## Run
```bash
npm ci
npm run dev
```

## Checks (same as CI)
```bash
npm run lint
npm run typecheck
npm test
npm run build
```

CI (`.github/workflows/ci.yml`) runs these through the shared `platform-ci-workflows` `ci-node.yml` on pushes to `main` and on pull requests, plus its `security.yml` scans (Gitleaks, Semgrep, OSV-Scanner, Trivy). Reviewed OSV exceptions live in `osv-scanner.toml`.
