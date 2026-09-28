/**
 * Links that open ordinary marketplace searches in the operator's own
 * browser, so they can research by hand and then add a comparable.
 * The server never fetches these pages.
 */
export function researchLinks(term: string) {
  const q = encodeURIComponent(term.trim());
  return [
    { label: "eBay sold", href: `https://www.ebay.com/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1`, note: "Completed sales" },
    { label: "eBay active", href: `https://www.ebay.com/sch/i.html?_nkw=${q}`, note: "Asking prices" },
    { label: "Marketplace", href: `https://www.facebook.com/marketplace/search/?query=${q}`, note: "Asking prices" },
    { label: "Google", href: `https://www.google.com/search?q=${q}+price`, note: "Mixed" },
  ];
}
