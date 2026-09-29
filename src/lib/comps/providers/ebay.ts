import "server-only";
import { env } from "../../env";
import { sanitizeUrl } from "../../format";
import { ProviderUnavailableError, type ComparableProvider, type ProviderComparable } from "../types";

/**
 * eBay Browse API (official). Uses an OAuth client-credentials application
 * token. The Browse API returns ACTIVE listings only, so every result is
 * stored as an ASKING price. Sold/completed prices require eBay's
 * Marketplace Insights API, which is restricted to approved partners and is
 * not used here.
 *
 * Docs: https://developer.ebay.com/api-docs/buy/browse/resources/item_summary/methods/search
 */
const HOSTS = {
  production: "https://api.ebay.com",
  sandbox: "https://api.sandbox.ebay.com",
} as const;

let token: { value: string; expiresAt: number; key: string } | null = null;

async function getAppToken(): Promise<string> {
  const key = `${env.ebayEnvironment}:${env.ebayClientId}`;
  if (token && token.key === key && token.expiresAt > Date.now() + 60_000) return token.value;
  const res = await fetch(`${HOSTS[env.ebayEnvironment]}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${env.ebayClientId}:${env.ebayClientSecret}`).toString("base64")}`,
    },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new ProviderUnavailableError(`eBay authentication failed (${res.status}). Check EBAY_CLIENT_ID / EBAY_CLIENT_SECRET.`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000, key };
  return token.value;
}

interface EbayItemSummary {
  itemId: string;
  title: string;
  price?: { value: string; currency: string };
  image?: { imageUrl?: string };
  itemWebUrl?: string;
  condition?: string;
  itemLocation?: { city?: string; stateOrProvince?: string; postalCode?: string; country?: string };
  shippingOptions?: { shippingCost?: { value: string } }[];
  itemCreationDate?: string;
  buyingOptions?: string[];
}

export const ebayProvider: ComparableProvider = {
  id: "ebay",
  name: "eBay (Browse API)",
  status() {
    return {
      id: this.id,
      name: "eBay",
      configured: Boolean(env.ebayClientId && env.ebayClientSecret),
      dataAvailable: ["Active listings (asking prices)"],
      limitations: [
        "Sold/completed prices are not available through the public Browse API (Marketplace Insights is partner-restricted).",
        "Results are labeled as asking prices and must not be read as sales.",
      ],
    };
  },
  async search({ terms, limit }) {
    if (!this.status().configured) throw new ProviderUnavailableError("eBay is not configured.");
    const q = terms.find((t) => t.trim())?.trim();
    if (!q) return [];
    const accessToken = await getAppToken();
    const url = new URL(`${HOSTS[env.ebayEnvironment]}/buy/browse/v1/item_summary/search`);
    url.searchParams.set("q", q.slice(0, 100));
    url.searchParams.set("limit", String(Math.min(limit, 20)));
    url.searchParams.set("filter", "buyingOptions:{FIXED_PRICE|BEST_OFFER}");
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}`, "X-EBAY-C-MARKETPLACE-ID": env.ebayMarketplace },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 429) throw new ProviderUnavailableError("eBay rate limit reached. Try again later.");
    if (!res.ok) throw new ProviderUnavailableError(`eBay search failed (${res.status}).`);
    const body = (await res.json()) as { itemSummaries?: EbayItemSummary[] };
    return (body.itemSummaries ?? []).map((s, index): ProviderComparable => {
      const shipping = s.shippingOptions?.[0]?.shippingCost?.value;
      const loc = s.itemLocation;
      return {
        source_name: "eBay",
        source_type: "ebay",
        retrieval_method: "ebay_browse_api",
        title: s.title.slice(0, 300),
        url: sanitizeUrl(s.itemWebUrl),
        image_url: sanitizeUrl(s.image?.imageUrl),
        price_type: "asking", // Browse API = active listings only
        price: s.price ? Number(s.price.value) : null,
        // Kept as returned; non-USD listings are excluded from USD pricing (no conversion).
        currency: s.price?.currency ?? "USD",
        shipping: shipping != null ? Number(shipping) : null,
        buyer_premium: null,
        location: loc ? [loc.city, loc.stateOrProvince, loc.postalCode, loc.country].filter(Boolean).join(", ") : null,
        sale_date: s.itemCreationDate ? s.itemCreationDate.slice(0, 10) : null,
        condition: s.condition ?? null,
        notes: "Active eBay listing retrieved via the Browse API.",
        verified: false,
        match_score: Math.max(0.1, 1 - index * 0.08), // eBay "best match" rank, not a calibrated probability
        // Search rank is not proof of a match: the operator selects which listings to use.
        included: false,
        external_id: s.itemId,
      };
    });
  },
};
