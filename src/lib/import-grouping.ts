/**
 * Group imported photos into items by when they were taken: consecutive
 * photos less than `gapSeconds` apart belong to the same item. Photos with
 * no time keep their file order and each start a new item.
 */
export interface ImportFile {
  key: string;
  name: string;
  /** ms since epoch (EXIF DateTimeOriginal, else the file's last-modified time). */
  time: number | null;
}

export function sortForImport<T extends ImportFile>(files: T[]): T[] {
  return [...files].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export function groupByTime<T extends ImportFile>(files: T[], gapSeconds = 20, maxPerItem = 12): T[][] {
  const sorted = sortForImport(files);
  const groups: T[][] = [];
  for (const f of sorted) {
    const current = groups[groups.length - 1];
    const prev = current?.[current.length - 1];
    const close = prev && prev.time != null && f.time != null && f.time - prev.time <= gapSeconds * 1000;
    if (current && close && current.length < maxPerItem) current.push(f);
    else groups.push([f]);
  }
  return groups;
}

/** Merge group i into the one before it. */
export function mergeWithPrevious<T>(groups: T[][], i: number): T[][] {
  if (i <= 0 || i >= groups.length) return groups;
  const next = groups.map((g) => [...g]);
  next[i - 1].push(...next[i]);
  next.splice(i, 1);
  return next;
}

/** Split group i so that photo j starts a new group. */
export function splitAt<T>(groups: T[][], i: number, j: number): T[][] {
  if (!groups[i] || j <= 0 || j >= groups[i].length) return groups;
  const next = groups.map((g) => [...g]);
  const tail = next[i].splice(j);
  next.splice(i + 1, 0, tail);
  return next;
}

/** Stable short hash for idempotent upload ids (re-importing the same files won't duplicate). */
export function fileKey(f: { name: string; size: number; lastModified: number }) {
  const s = `${f.name}|${f.size}|${f.lastModified}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619);
    h2 = Math.imul(h2 ^ s.charCodeAt(i), 2246822519);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}
