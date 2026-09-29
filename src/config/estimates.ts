import type { EstimateAssumptions } from "@/lib/types";

/**
 * Starting assumptions for sale estimates. These are rough PROTOTYPE
 * defaults, not market data — every company can edit them, and they can be
 * replaced by the company's own sell-through history once it has some.
 */
export const DEFAULT_ASSUMPTIONS: EstimateAssumptions = {
  sell_through: {
    default: 0.72,
    Furniture: 0.7,
    Lighting: 0.75,
    "Kitchen & Dining": 0.8,
    "Small Appliances": 0.8,
    "Tools & Hardware": 0.85,
    Electronics: 0.65,
    "Art & Decor": 0.55,
    "Glassware & Ceramics": 0.6,
    "Jewelry & Watches": 0.85,
    Collectibles: 0.6,
    "Books & Media": 0.45,
    "Clothing & Accessories": 0.45,
    "Linens & Textiles": 0.5,
    "Outdoor & Garden": 0.8,
  },
  // Share of eventually-sold items that sell on each day, and that day's discount.
  day_shares: [0.55, 0.28, 0.17],
  day_discounts: [0, 0.25, 0.5],
  sell_through_band: 0.12,
};

export const DEFAULT_COMMISSION_PCT = 35;
