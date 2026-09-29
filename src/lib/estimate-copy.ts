import type { EstimateResult } from "./estimates";

/** Plain-language methodology and caveats for the client estimate report. */
export function methodologyText(r: EstimateResult, custom?: string | null) {
  if (custom?.trim()) return custom.trim();
  const days = r.byDay.map((d) => `day ${d.day}${d.discount ? ` at ${Math.round(d.discount * 100)}% off` : " at full price"}`).join(", ");
  return `We priced each item from its condition and recent comparable sales, then estimated how many items typically sell in each category and how sales spread across the sale (${days}). The low and high figures show what happens if fewer or more items sell than usual.`;
}

export const ESTIMATE_DISCLAIMER =
  "This is an estimate for planning, not a guarantee or a formal appraisal. Actual results depend on turnout, weather, buyer demand and final pricing decisions.";
