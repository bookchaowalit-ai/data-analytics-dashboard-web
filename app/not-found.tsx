import Link from "next/link";
import { DashFoot, DashTop } from "@/components/dashboard-shell";

const SOURCE_URL = "https://github.com/bookchaowalit-ai/data-analytics-dashboard-web";

// Not-found page keeps the same skip link and main landmark as the home page (ADR-0007 design floor).
export default function NotFound() {
  return (
    <div className="ds">
      <a className="ds-skip" href="#main">Skip to content</a>
      <DashTop name="Signal Ledger" tagline="Event analytics from your own CSV" />
      <main id="main" tabIndex={-1}>
        <h1>Page not found</h1>
        <p>This page does not exist. <Link href="/">Back to the signal ledger</Link></p>
      </main>
      <DashFoot source={SOURCE_URL} />
    </div>
  );
}
