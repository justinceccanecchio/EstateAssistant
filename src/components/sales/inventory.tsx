"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Camera, Grid2x2, History, ImageOff, List, MapPin, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import { EvidenceMeter, StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { formatMoney, itemNumber } from "@/lib/format";
import { isActionable } from "@/lib/status";
import type { Item } from "@/lib/types";
import type { InventoryFilters, Show, Sort } from "@/lib/inventory-filters";

export type { InventoryFilters };

export interface InventoryItem
  extends Pick<
    Item,
    | "id"
    | "item_number"
    | "status"
    | "title"
    | "quick_label"
    | "category"
    | "brand"
    | "model"
    | "suggested_tag_price"
    | "approved_price"
    | "evidence_quality"
    | "specialist_review"
    | "missing_information"
    | "created_at"
    | "quantity"
    | "location"
  > {
  photoUrl: string | null;
  photoCount: number;
  pricingStale: boolean;
}

const SHOWS: { id: Show; label: string; match: (i: InventoryItem) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "review", label: "To review", match: (i) => isActionable(i.status) },
  { id: "analyzing", label: "Analyzing", match: (i) => i.status === "analyzing" },
  { id: "approved", label: "Approved", match: (i) => i.status === "approved" },
];

const STATUS_ORDER: Record<Item["status"], number> = { error: 0, needs_review: 1, draft: 2, ready: 3, analyzing: 4, approved: 5 };
const price = (i: InventoryItem) => (i.status === "approved" ? i.approved_price : i.pricingStale ? null : i.suggested_tag_price) ?? -1;

export function needsAttention(i: InventoryItem) {
  if (i.status === "approved") return false;
  return i.status === "error" || i.specialist_review || i.pricingStale || i.missing_information.length > 0 || i.photoCount === 0;
}

function toQuery(f: InventoryFilters) {
  const p = new URLSearchParams();
  if (f.show !== "all") p.set("show", f.show);
  if (f.q) p.set("q", f.q);
  if (f.sort !== "recent") p.set("sort", f.sort);
  if (f.category) p.set("category", f.category);
  if (f.room) p.set("room", f.room);
  if (f.attention) p.set("attention", "1");
  const s = p.toString();
  return s ? `?${s}` : "";
}

function useStoredView(): ["grid" | "list", (v: "grid" | "list") => void] {
  const [view, setView] = useState<"grid" | "list">("grid");
  useEffect(() => {
    try {
      const v = localStorage.getItem("ea.inventoryView");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore persisted preference after hydration
      if (v === "list" || v === "grid") setView(v);
    } catch {}
  }, []);
  return [
    view,
    (v) => {
      setView(v);
      try {
        localStorage.setItem("ea.inventoryView", v);
      } catch {}
    },
  ];
}

const scrollKey = (saleId: string) => `ea.scroll.${saleId}`;

export function Inventory({ saleId, items, initialFilters }: { saleId: string; items: InventoryItem[]; initialFilters: InventoryFilters }) {
  const router = useRouter();
  const [f, setF] = useState<InventoryFilters>(initialFilters);
  const [moreOpen, setMoreOpen] = useState(Boolean(initialFilters.category || initialFilters.room || initialFilters.attention));
  const [view, setView] = useStoredView();

  // Filters live in the URL (shareable, survive back/refresh) without a server round trip.
  useEffect(() => {
    const url = `/sales/${saleId}${toQuery(f)}`;
    if (window.location.pathname + window.location.search !== url) window.history.replaceState(null, "", url);
  }, [f, saleId]);

  // Return to the same scroll position after opening an item.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(scrollKey(saleId));
      if (!raw) return;
      sessionStorage.removeItem(scrollKey(saleId));
      const { y, t } = JSON.parse(raw) as { y: number; t: number };
      if (Date.now() - t < 30 * 60_000) requestAnimationFrame(() => window.scrollTo(0, y));
    } catch {}
  }, [saleId]);
  const rememberScroll = () => {
    try {
      sessionStorage.setItem(scrollKey(saleId), JSON.stringify({ y: window.scrollY, t: Date.now() }));
    } catch {}
  };

  const analyzing = items.some((i) => i.status === "analyzing");
  useEffect(() => {
    if (!analyzing) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [analyzing, router]);

  const categories = useMemo(() => [...new Set(items.map((i) => i.category).filter(Boolean) as string[])].sort(), [items]);
  const rooms = useMemo(() => [...new Set(items.map((i) => i.location).filter(Boolean) as string[])].sort(), [items]);

  const visible = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    const show = SHOWS.find((x) => x.id === f.show)!;
    const list = items.filter((i) => {
      if (!show.match(i)) return false;
      if (f.category && i.category !== f.category) return false;
      if (f.room && i.location !== f.room) return false;
      if (f.attention && !needsAttention(i)) return false;
      if (!q) return true;
      return [i.title, i.quick_label, i.brand, i.model, i.category, i.location, itemNumber(i.item_number), String(i.item_number)]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q));
    });
    const sorted = [...list];
    switch (f.sort) {
      case "recent":
        sorted.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
        break;
      case "price_desc":
        sorted.sort((a, b) => price(b) - price(a));
        break;
      case "price_asc":
        sorted.sort((a, b) => (price(a) < 0 ? 1 : price(b) < 0 ? -1 : price(a) - price(b)));
        break;
      case "status":
        sorted.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.item_number - b.item_number);
        break;
      case "number":
        sorted.sort((a, b) => a.item_number - b.item_number);
        break;
    }
    return sorted;
  }, [items, f]);

  const update = (patch: Partial<InventoryFilters>) => setF((x) => ({ ...x, ...patch }));
  const extraFilters = (f.category ? 1 : 0) + (f.room ? 1 : 0) + (f.attention ? 1 : 0);

  if (items.length === 0) {
    return (
      <EmptyState
        icon={<Camera className="size-6" aria-hidden />}
        title="No items yet"
        action={
          <ButtonLink href={`/sales/${saleId}/items/new`} size="lg" icon={<Camera className="size-5" aria-hidden />}>
            Add item
          </ButtonLink>
        }
      >
        Photograph your first item and EstateAssistant will help organize the rest.
      </EmptyState>
    );
  }

  return (
    <div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Filter items" className="flex gap-1 overflow-x-auto rounded-lg bg-stone-100 p-1">
          {SHOWS.map((s) => {
            const count = items.filter(s.match).length;
            return (
              <button
                key={s.id}
                role="tab"
                aria-selected={f.show === s.id}
                onClick={() => update({ show: s.id })}
                className={cn("flex h-10 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors", f.show === s.id ? "bg-white text-stone-900 shadow-sm" : "text-stone-600 hover:text-stone-900")}
              >
                {s.label}
                <span className="rounded bg-stone-200/70 px-1.5 text-xs tabular-nums text-stone-700">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1 lg:w-64 lg:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" aria-hidden />
            <Input type="search" value={f.q} onChange={(e) => update({ q: e.target.value })} placeholder="Search title, brand, room, #" aria-label="Search items" className="pl-9" />
          </div>
          <button
            type="button"
            onClick={() => setMoreOpen((o) => !o)}
            aria-expanded={moreOpen}
            aria-controls="more-filters"
            className={cn("flex h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium", extraFilters ? "border-brand-500 bg-brand-50 text-brand-800" : "border-stone-300 bg-white text-stone-700")}
          >
            <SlidersHorizontal className="size-4" aria-hidden />
            <span className="hidden sm:inline">Filters</span>
            {extraFilters ? <span className="tabular-nums">{extraFilters}</span> : null}
          </button>
          <div className="flex shrink-0 rounded-lg border border-stone-300 bg-white p-0.5" role="group" aria-label="View">
            <button onClick={() => setView("grid")} aria-pressed={view === "grid"} className={cn("grid size-10 place-items-center rounded-md", view === "grid" ? "bg-stone-100 text-stone-900" : "text-stone-500")} title="Grid view">
              <Grid2x2 className="size-4" aria-hidden />
              <span className="sr-only">Grid view</span>
            </button>
            <button onClick={() => setView("list")} aria-pressed={view === "list"} className={cn("grid size-10 place-items-center rounded-md", view === "list" ? "bg-stone-100 text-stone-900" : "text-stone-500")} title="List view">
              <List className="size-4" aria-hidden />
              <span className="sr-only">List view</span>
            </button>
          </div>
        </div>
      </div>

      {moreOpen ? (
        <div id="more-filters" className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-stone-200 bg-white p-3 sm:flex sm:flex-wrap sm:items-center">
          <label className="col-span-2 flex min-h-11 items-center gap-2 text-sm text-stone-700 sm:col-span-1 sm:mr-2">
            <input type="checkbox" className="size-5 accent-brand-600" checked={f.attention} onChange={(e) => update({ attention: e.target.checked })} />
            Needs attention only
          </label>
          <Select value={f.category} onChange={(e) => update({ category: e.target.value })} aria-label="Category" className="sm:w-48">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select value={f.room} onChange={(e) => update({ room: e.target.value })} aria-label="Room" className="sm:w-40">
            <option value="">All rooms</option>
            {rooms.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
          <Select value={f.sort} onChange={(e) => update({ sort: e.target.value as Sort })} aria-label="Sort items" className="col-span-2 sm:w-44">
            <option value="recent">Recently added</option>
            <option value="number">Item #</option>
            <option value="status">Status</option>
            <option value="price_desc">Price high–low</option>
            <option value="price_asc">Price low–high</option>
          </Select>
          {extraFilters ? (
            <button type="button" className="col-span-2 min-h-10 text-sm font-medium text-brand-700 underline sm:ml-auto" onClick={() => update({ category: "", room: "", attention: false })}>
              Clear filters
            </button>
          ) : null}
        </div>
      ) : null}

      <p className="mt-3 text-xs text-stone-500" aria-live="polite">
        Showing {visible.length} of {items.length}
      </p>

      {visible.length === 0 ? (
        <p className="mt-10 text-center text-sm text-stone-500">No items match. Try a different filter or search.</p>
      ) : view === "grid" ? (
        <ul className="mt-2 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4" aria-label="Items">
          {visible.map((i) => (
            <li key={i.id}>
              <ItemCard saleId={saleId} item={i} onOpen={rememberScroll} />
            </li>
          ))}
        </ul>
      ) : (
        <ItemTable saleId={saleId} items={visible} onOpen={rememberScroll} />
      )}
    </div>
  );
}

function Thumb({ item, className }: { item: InventoryItem; className?: string }) {
  return item.photoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={item.photoUrl} alt="" loading="lazy" className={cn("object-cover", className)} />
  ) : (
    <div className={cn("grid place-items-center bg-stone-100 text-stone-400", className)}>
      <ImageOff className="size-6" aria-hidden />
    </div>
  );
}

function Warnings({ item }: { item: InventoryItem }) {
  if (item.status === "approved") return null;
  return (
    <div className="flex flex-wrap gap-1">
      {item.status === "error" ? <Badge tone="red">Retry analysis</Badge> : null}
      {item.pricingStale ? (
        <Badge tone="amber">
          <History className="size-3" aria-hidden /> Price outdated
        </Badge>
      ) : null}
      {item.specialist_review ? (
        <Badge tone="violet">
          <Sparkles className="size-3" aria-hidden /> Specialist
        </Badge>
      ) : null}
      {item.missing_information.length ? (
        <Badge tone="amber">
          <AlertTriangle className="size-3" aria-hidden /> {item.missing_information.length} to check
        </Badge>
      ) : null}
      {item.photoCount === 0 ? <Badge tone="amber">No photos</Badge> : null}
    </div>
  );
}

function PriceLine({ item }: { item: InventoryItem }) {
  const lot = item.quantity > 1 ? ` · set of ${item.quantity}` : "";
  if (item.status === "approved" && item.approved_price != null) {
    return (
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-lg font-semibold tabular-nums text-stone-900">{formatMoney(item.approved_price)}</span>
        <span className="text-xs text-stone-500">approved{lot}</span>
      </div>
    );
  }
  if (item.suggested_tag_price != null && !item.pricingStale) {
    return (
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-lg font-semibold tabular-nums text-stone-700">{formatMoney(item.suggested_tag_price)}</span>
          <span className="text-xs text-stone-500">suggested{lot}</span>
        </div>
        <EvidenceMeter quality={item.evidence_quality} compact />
      </div>
    );
  }
  if (item.evidence_quality && !item.pricingStale) return <EvidenceMeter quality={item.evidence_quality} compact />;
  return <span className="text-xs text-stone-500">No current price</span>;
}

function ItemCard({ saleId, item, onOpen }: { saleId: string; item: InventoryItem; onOpen: () => void }) {
  const title = item.title ?? item.quick_label ?? (item.status === "analyzing" ? "Analyzing photos…" : "Untitled item");
  return (
    <Link
      href={`/sales/${saleId}/items/${item.id}`}
      onClick={onOpen}
      className="group flex h-full flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition-shadow hover:shadow-md"
      aria-label={`Item ${itemNumber(item.item_number)}: ${title}`}
    >
      <div className="relative">
        <Thumb item={item} className={cn("aspect-[4/3] w-full", item.status === "analyzing" && "animate-soft-pulse")} />
        <span className="absolute left-2 top-2 rounded-md bg-white/95 px-1.5 py-0.5 font-mono text-xs font-semibold text-stone-800 shadow-sm">#{itemNumber(item.item_number)}</span>
        {item.photoCount > 1 ? <span className="absolute bottom-2 right-2 rounded-md bg-stone-900/75 px-1.5 py-0.5 text-xs text-white">{item.photoCount} photos</span> : null}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <StatusBadge status={item.status} className="self-start" />
        <div className="min-w-0">
          <p className="line-clamp-2 text-sm font-semibold leading-snug text-stone-900">{title}</p>
          <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-stone-500">
            {item.location ? (
              <>
                <MapPin className="size-3 shrink-0" aria-hidden /> {item.location}
                {item.category ? " · " : ""}
              </>
            ) : null}
            {item.category}
          </p>
        </div>
        <div className="mt-auto space-y-2">
          <PriceLine item={item} />
          <Warnings item={item} />
        </div>
      </div>
    </Link>
  );
}

function ItemTable({ saleId, items, onOpen }: { saleId: string; items: InventoryItem[]; onOpen: () => void }) {
  return (
    <>
      <ul className="mt-2 divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white md:hidden" aria-label="Items">
        {items.map((i) => (
          <li key={i.id}>
            <Link href={`/sales/${saleId}/items/${i.id}`} onClick={onOpen} className="flex min-h-16 items-center gap-3 p-3">
              <Thumb item={i} className="size-14 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-stone-900">
                  <span className="font-mono text-stone-500">#{itemNumber(i.item_number)}</span> {i.title ?? i.quick_label ?? "Untitled item"}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={i.status} />
                  {i.location ? <span className="text-xs text-stone-500">{i.location}</span> : null}
                  {i.pricingStale && i.status !== "approved" ? <Badge tone="amber">Price outdated</Badge> : null}
                </div>
              </div>
              <span className="text-sm font-semibold tabular-nums">{formatMoney(i.status === "approved" ? i.approved_price : i.pricingStale ? null : i.suggested_tag_price)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-2 hidden overflow-x-auto rounded-xl border border-stone-200 bg-white md:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th scope="col" className="px-3 py-2.5 font-medium">#</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Item</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Room</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Evidence</th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">Suggested</th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">Approved</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Attention</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {items.map((i) => (
              <tr key={i.id} className="hover:bg-stone-50">
                <td className="px-3 py-2 font-mono text-stone-500">{itemNumber(i.item_number)}</td>
                <td className="px-3 py-2">
                  <Link href={`/sales/${saleId}/items/${i.id}`} onClick={onOpen} className="flex items-center gap-3 font-medium text-stone-900 hover:underline">
                    <Thumb item={i} className="size-10 shrink-0 rounded-md" />
                    <span className="min-w-0">
                      <span className="block truncate">{i.title ?? i.quick_label ?? "Untitled item"}</span>
                      <span className="block truncate text-xs font-normal text-stone-500">{[i.category, i.brand, i.model, i.quantity > 1 ? `set of ${i.quantity}` : null].filter(Boolean).join(" · ")}</span>
                    </span>
                  </Link>
                </td>
                <td className="px-3 py-2 text-stone-600">{i.location ?? "—"}</td>
                <td className="px-3 py-2">
                  <StatusBadge status={i.status} />
                </td>
                <td className="px-3 py-2">{i.pricingStale ? <span className="text-xs text-amber-800">Outdated</span> : <EvidenceMeter quality={i.evidence_quality} compact />}</td>
                <td className="px-3 py-2 text-right tabular-nums text-stone-600">{i.pricingStale ? "—" : formatMoney(i.suggested_tag_price)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{i.status === "approved" ? formatMoney(i.approved_price) : "—"}</td>
                <td className="px-3 py-2">
                  <Warnings item={i} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
