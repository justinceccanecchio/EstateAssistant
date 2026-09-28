import type { Condition, FunctionalStatus, Sale } from "./types";

export function formatMoney(value: number | null | undefined, opts: { cents?: boolean } = {}): string {
  if (value == null || Number.isNaN(value)) return "—";
  const cents = opts.cents ?? !Number.isInteger(value);
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
}

export function formatRange(low: number | null, high: number | null): string {
  if (low == null || high == null) return "—";
  if (low === high) return formatMoney(low);
  return `${formatMoney(low)}–${formatMoney(high)}`;
}

export function itemNumber(n: number): string {
  return String(n).padStart(3, "0");
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  // Date-only strings are calendar dates; avoid timezone shifting.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatDateRange(start: string | null, end: string | null): string {
  if (!start && !end) return "Dates not set";
  if (start && end && start !== end) return `${formatDate(start)} – ${formatDate(end)}`;
  return formatDate(start ?? end);
}

export function formatRelative(value: string, now = Date.now()): string {
  const diff = now - new Date(value).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const days = Math.round(hr / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return formatDate(value);
}

export function saleLocation(sale: Pick<Sale, "address" | "city" | "state" | "zip">): string {
  const cityLine = [sale.city, [sale.state, sale.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [sale.address, cityLine].filter(Boolean).join(", ");
}

export const CONDITION_LABELS: Record<Condition, string> = {
  new: "New / unused",
  excellent: "Excellent",
  good: "Good",
  fair: "Fair",
  poor: "Poor",
  for_parts: "For parts / repair",
  unknown: "Unknown",
};

export const FUNCTIONAL_LABELS: Record<FunctionalStatus, string> = {
  working: "Working (tested)",
  not_working: "Not working",
  untested: "Untested",
  unknown: "Unknown",
  not_applicable: "Not applicable",
};

/** Round to a "tag friendly" price the way operators usually price. */
export function roundTagPrice(value: number): number {
  if (value <= 0) return 0;
  if (value < 10) return Math.max(1, Math.round(value));
  if (value < 100) return Math.round(value / 5) * 5;
  if (value < 500) return Math.round(value / 10) * 10;
  if (value < 2000) return Math.round(value / 25) * 25;
  return Math.round(value / 50) * 50;
}

/** Only allow http(s) URLs; returns null for anything else (javascript:, data:, etc.). */
export function sanitizeUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function hostnameOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
