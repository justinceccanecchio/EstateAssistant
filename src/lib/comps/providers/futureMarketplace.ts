import type { ComparableProvider } from "../types";

/**
 * Placeholder for marketplaces without a permitted public data API
 * (e.g. Facebook Marketplace). EstateAssistant does not scrape, bypass
 * logins, or work around anti-bot protections. Until a permitted connector
 * exists, operators paste these listings in via manual entry.
 *
 * To add a real connector later: implement ComparableProvider.search with an
 * official/licensed API, label price_type honestly, and register it in
 * lib/comps/index.ts.
 */
export const facebookMarketplacePlaceholder: ComparableProvider = {
  id: "facebook_marketplace",
  name: "Facebook Marketplace",
  status() {
    return {
      id: this.id,
      name: "Facebook Marketplace",
      configured: false,
      dataAvailable: ["Manual entry only"],
      limitations: ["No public API for Marketplace listing data. Paste the listing URL and price using Add Comparable."],
    };
  },
  async search() {
    return [];
  },
};
