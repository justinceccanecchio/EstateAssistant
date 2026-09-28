import type { Item } from "../types";
import type { NewComparable } from "../db/repository";

export type ProviderComparable = Omit<NewComparable, "item_id">;

export interface ComparableProviderStatus {
  id: string;
  name: string;
  configured: boolean;
  /** What the data actually represents. Shown on the Settings page. */
  dataAvailable: string[];
  limitations: string[];
}

/**
 * A source of comparable records. Implementations must only use official
 * APIs or other permitted access, and must label asking vs sold honestly.
 */
export interface ComparableProvider {
  readonly id: string;
  readonly name: string;
  status(): ComparableProviderStatus;
  search(query: { terms: string[]; item: Item; limit: number }): Promise<ProviderComparable[]>;
}

export class ProviderUnavailableError extends Error {}
