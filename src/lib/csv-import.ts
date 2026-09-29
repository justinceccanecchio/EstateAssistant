/** Parse CSV text (RFC 4180 quotes, CRLF/LF) into rows. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const HEADERS: Record<string, string[]> = {
  title: ["title", "name", "item", "description", "item name"],
  category: ["category", "type"],
  location: ["room", "location", "area"],
  quantity: ["quantity", "qty", "count"],
  price: ["price", "tag price", "tag", "amount", "approved price"],
  notes: ["notes", "note", "comments"],
};

export interface CsvItemRow {
  line: number;
  title: string;
  category: string | null;
  location: string | null;
  quantity: number;
  price: number | null;
  notes: string | null;
}

/** Map a spreadsheet to item rows. Unknown columns are ignored; bad rows are reported, not guessed. */
export function csvToItems(text: string, maxRows = 5000): { rows: CsvItemRow[]; errors: { line: number; error: string }[]; columns: string[] } {
  const all = parseCsv(text);
  if (!all.length) return { rows: [], errors: [{ line: 1, error: "The file is empty." }], columns: [] };
  const header = all[0].map((h) => h.trim().toLowerCase());
  const col = (k: string) => header.findIndex((h) => HEADERS[k].includes(h));
  const idx = Object.fromEntries(Object.keys(HEADERS).map((k) => [k, col(k)])) as Record<string, number>;
  if (idx.title < 0) return { rows: [], errors: [{ line: 1, error: "Add a column named Title (or Name / Item)." }], columns: header };
  const rows: CsvItemRow[] = [];
  const errors: { line: number; error: string }[] = [];
  const get = (r: string[], k: string) => (idx[k] >= 0 ? (r[idx[k]] ?? "").trim() : "");
  for (const [n, r] of all.slice(1).entries()) {
    const line = n + 2;
    if (rows.length >= maxRows) {
      errors.push({ line, error: `Only the first ${maxRows} rows are imported.` });
      break;
    }
    const title = get(r, "title").slice(0, 200);
    if (!title) {
      errors.push({ line, error: "Missing title" });
      continue;
    }
    const qtyRaw = get(r, "quantity");
    const quantity = qtyRaw ? Number.parseInt(qtyRaw, 10) : 1;
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 10000) {
      errors.push({ line, error: `Quantity "${qtyRaw}" isn't a whole number` });
      continue;
    }
    const priceRaw = get(r, "price").replace(/[$,\s]/g, "");
    const price = priceRaw ? Number(priceRaw) : null;
    if (price != null && (!Number.isFinite(price) || price < 0 || price > 10_000_000)) {
      errors.push({ line, error: `Price "${get(r, "price")}" isn't a number` });
      continue;
    }
    rows.push({ line, title, category: get(r, "category").slice(0, 80) || null, location: get(r, "location").slice(0, 80) || null, quantity, price: price != null ? Math.round(price * 100) / 100 : null, notes: get(r, "notes").slice(0, 2000) || null });
  }
  return { rows, errors, columns: header };
}
