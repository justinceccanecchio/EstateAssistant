import "server-only";
import { ebayProvider } from "./providers/ebay";
import { facebookMarketplacePlaceholder } from "./providers/futureMarketplace";
import { webSearchProvider } from "./providers/webSearch";
import type { ComparableProvider } from "./types";

/** Registered external comparable sources, in search order. */
export const comparableProviders: ComparableProvider[] = [ebayProvider, webSearchProvider, facebookMarketplacePlaceholder];

export function configuredProviders() {
  return comparableProviders.filter((p) => p.status().configured);
}

export * from "./types";
