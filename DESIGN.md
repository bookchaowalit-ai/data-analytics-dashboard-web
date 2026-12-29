# Design direction — Signal Ledger, the trading terminal

**Identity in one line:** a graphite trading terminal: hairline-ruled panels, every figure in a tabular
mono face, amber controls, green for values at or above zero and red below, and a ticker strip of the totals.

The page keeps the shared Dashboard shell for structure (`app/dashboard-shell.css`,
`components/dashboard-shell.tsx`, `DASHBOARD.md`); the terminal theme at the end of `app/globals.css`
overrides its tokens and a few shapes. `dashboard-shell.css` stays byte-identical to the shell.

## Type

- **Barlow** (400/500/600, `app/fonts.ts`): headings, body text and buttons. Thai falls back to Noto Sans Thai.
- **Martian Mono** (variable, `app/fonts.ts`): every number (tiles, chart axes, table, segment values), the
  brand, labels in small caps (tile labels, period line, pills, panel titles) and the ticker.

## Palette (one theme: graphite in light and dark colour schemes)

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--ds-bg` | `#121417` | page | — |
| `--ds-surface` | `#1a1d21` | panels and tiles (1px `#2a2f35` rule, no shadow) | — |
| `--ds-fg` | `#e6e8eb` | text | 15.0:1 page, 13.8:1 panel |
| `--ds-muted` | `#9aa3ad` | secondary text | 7.2:1 page, 6.6:1 panel, 5.9:1 selected |
| `--ds-accent` | `#f5b041` amber | buttons, links, chosen period | 9.0:1 on panel; `#121417` on amber 9.8:1 |
| `--ds-chart` / `--ds-green` | `#3ddc84` | chart line, share bars, values >= 0 | 9.5:1 on panel |
| `--ds-red` | `#ff8a80` | values below zero, issues | 7.4:1 on panel |
| `--ds-focus` | `#ffcf5c` | 3px focus ring | 12.6:1 |
| `--ds-field-line`, `--ds-chart-grid` | `#7a848f` | control edges, chart grid | 4.5:1 panel, 4.0:1 selected (UI needs 3:1) |
| `--sl-tape` | `#0b0d0f` | top bar and ticker tape | amber 10.4:1, muted 7.6:1, green 10.9:1, red 7.0:1 |

Pills on their tints: green 8.6:1, amber 7.8:1, red 7.0:1, grey 7.9:1.

## Signature

The ticker strip under the data source: one line of tape with EVENTS, VALUE and SEGMENTS for the window,
then the three largest segments, each value green at or above zero and red below. It is decorative
(`aria-hidden`): the stat tiles and the segment list carry the same figures. It never moves, and it wraps on
phones instead of scrolling the page. No arrows or changes are shown, because the data has no earlier period
to compare with.

## First viewport

The page opens on labelled sample data ("Sample data" pill, a sample note on the source panel and under the
figures) so the chart and figures show at once. The period switch (24H / 7D / 30D) sits top right; on phones
it is full width under the title. Clearing the sample gives an honest empty state with "Load sample data".

## Responsive and states

Desktop: four tiles, then the chart beside the segment list. Phones: tiles become one ruled list with the
value on the right; the chart is 200px tall. Focus rings are amber, forced-colors rules come from the shell,
and nothing animates.
