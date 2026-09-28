import "server-only";
import { env } from "../../env";
import { sanitizeUrl } from "../../format";
import { ProviderUnavailableError, type ComparableProvider, type ProviderComparable } from "../types";

/**
 * Optional web search via a search API (Tavily or Serper). Results are
 * research LEADS: the price type is always "unknown" and they are NOT
 * included in pricing until the operator opens the link, confirms the price
 * and marks it asking or sold.
 */
const SUPPORTED = ["tavily", "serper"] as const;
type Supported = (typeof SUPPORTED)[number];

function providerName(): Supported | null {
  return (SUPPORTED as readonly string[]).includes(env.searchProvider) ? (env.searchProvider as Supported) : null;
}

/** Extract a price only when exactly one dollar amount appears in the snippet. */
export function extractSinglePrice(text: string): number | null {
  const matches = [...text.matchAll(/\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)/g)];
  const values = [...new Set(matches.map((m) => Number(m[1].replace(/,/g, ""))))];
  return values.length === 1 && values[0] > 0 ? values[0] : null;
}

export const webSearchProvider: ComparableProvider = {
  id: "web_search",
  name: "Web search",
  status() {
    const p = providerName();
    return {
      id: this.id,
      name: p ? `Web search (${p === "tavily" ? "Tavily" : "Serper"})` : "Web search",
      configured: Boolean(p && env.searchApiKey),
      dataAvailable: ["Research leads (unverified)"],
      limitations: [
        "Web results are never treated as sold prices.",
        "Leads are excluded from pricing until you confirm the price and mark it asking or sold.",
      ],
    };
  },
  async search({ terms, limit }) {
    const p = providerName();
    if (!p || !env.searchApiKey) throw new ProviderUnavailableError("Web search is not configured.");
    const q = terms.find((t) => t.trim())?.trim();
    if (!q) return [];
    const query = `${q} price for sale`;
    const results: { title: string; url: string; snippet: string }[] = [];

    if (p === "tavily") {
      const res = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.searchApiKey}` },
        body: JSON.stringify({ query, max_results: Math.min(limit, 10) }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new ProviderUnavailableError(`Web search failed (${res.status}).`);
      const body = (await res.json()) as { results?: { title: string; url: string; content?: string }[] };
      for (const r of body.results ?? []) results.push({ title: r.title, url: r.url, snippet: r.content ?? "" });
    } else {
      const res = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-API-KEY": env.searchApiKey },
        body: JSON.stringify({ q: query, num: Math.min(limit, 10) }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new ProviderUnavailableError(`Web search failed (${res.status}).`);
      const body = (await res.json()) as { organic?: { title: string; link: string; snippet?: string }[] };
      for (const r of body.organic ?? []) results.push({ title: r.title, url: r.link, snippet: r.snippet ?? "" });
    }

    return results.slice(0, limit).flatMap((r): ProviderComparable[] => {
      const url = sanitizeUrl(r.url);
      if (!url) return [];
      return [
        {
          source_name: new URL(url).hostname.replace(/^www\./, ""),
          source_type: "web_search",
          retrieval_method: `web_search:${p}`,
          title: r.title.slice(0, 300),
          url,
          image_url: null,
          price_type: "unknown",
          price: extractSinglePrice(`${r.title} ${r.snippet}`),
          currency: "USD",
          shipping: null,
          buyer_premium: null,
          location: null,
          sale_date: null,
          condition: null,
          notes: r.snippet ? `Search snippet: ${r.snippet.slice(0, 400)}` : null,
          verified: false,
          match_score: null,
          included: false,
          external_id: url,
        },
      ];
    });
  },
};
