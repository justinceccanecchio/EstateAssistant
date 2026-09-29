/** Round to an amount that reads well on a price tag. */
export function tagFriendly(price: number): number {
  if (price <= 0) return 0;
  const step = price < 20 ? 1 : price < 100 ? 5 : price < 500 ? 10 : 25;
  return Math.max(1, Math.round(price / step) * step);
}
