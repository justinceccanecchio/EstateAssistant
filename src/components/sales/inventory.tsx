"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { AlertTriangle, Camera, ChevronLeft, ChevronRight, Grid2x2, History, ImageOff, List, MapPin, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import { EvidenceMeter, StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { formatMoney, itemNumber } from "@/lib/format";
import { toQuery, type InventoryFilters, type Show, type Sort } from "@/lib/inventory-filters";
import type { Item } from "@/lib/types";
import { BulkBar, type BulkTarget } from "./bulk-bar";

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
    | "draft_price"
    | "evidence_quality"
    | "specialist_review"
    | "missing_information"
    | "created_at"
    | "quantity"
    | "location"
    | "assigned_to"
    | "sell_status"
  > {
  photoUrl: string | null;
  photoCount: number;
  pricingStale: boolean;
}

export interface InventoryPage {
  items: InventoryItem[];
  number: number;
  count: number;
  filteredTotal: number;
  total: number;
  counts: Record<Show, number>;
  categories: string[];
  rooms: string[];
  analyzing: boolean;
}

const SHOWS: { id: Show; label: string }[] = [
  { id: "all", label: "All" },
  { id: "review", label: "To review" },
  { id: "analyzing", label: "Analyzing" },
  { id: "approved", label: "Approved" },
  { id: "mine", label: "Assigned to me" },
  { id: "unassigned", label: "Unassigned" },
];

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

export function Inventory({
  saleId,
  page,
  filters,
  canBulk,
  members,
}: {
  saleId: string;
  page: InventoryPage;
  filters: InventoryFilters;
  canBulk: boolean;
  members: { id: string; name: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(filters.q);
  const [moreOpen, setMoreOpen] = useState(Boolean(filters.category || filters.room || filters.attention));
  const [view, setView] = useStoredView();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);

  // Filters live in the URL; the server filters, sorts and pages (sales can have thousands of items).
  const go = (patch: Partial<InventoryFilters>) => {
    const next = { ...filters, page: 1, ...patch };
    setSelected(new Set());
    setAllMatching(false);
    startTransition(() => router.replace(`${pathname}${toQuery(next)}`, { scroll: false }));
  };

  // Debounced search.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (q === filters.q) return;
    const t = setTimeout(() => go({ q }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to typing
  }, [q]);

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

  useEffect(() => {
    if (!page.analyzing) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [page.analyzing, router]);

  const extraFilters = (filters.category ? 1 : 0) + (filters.room ? 1 : 0) + (filters.attention ? 1 : 0);
  const pageIds = page.items.map((i) => i.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      setAllMatching(false);
      return n;
    });
  const target: BulkTarget | null = allMatching ? { filter: filters, count: page.filteredTotal } : selected.size ? { ids: [...selected], count: selected.size } : null;

  if (page.total === 0) {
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
        Photograph your first item, or import a whole folder of photos at once.
      </EmptyState>
    );
  }

  return (
    <div className={cn(pending && "opacity-70 transition-opacity")} aria-busy={pending || undefined}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Filter items" className="flex gap-1 overflow-x-auto rounded-lg bg-stone-100 p-1">
          {SHOWS.filter((s) => s.id !== "mine" || page.counts.mine > 0).map((s) => (
            <button
              key={s.id}
              role="tab"
              aria-selected={filters.show === s.id}
              onClick={() => go({ show: s.id })}
              className={cn("flex h-10 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors", filters.show === s.id ? "bg-white text-stone-900 shadow-sm" : "text-stone-600 hover:text-stone-900")}
            >
              {s.label}
              <span className="rounded bg-stone-200/70 px-1.5 text-xs tabular-nums text-stone-700">{page.counts[s.id]}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1 lg:w-64 lg:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" aria-hidden />
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, brand, room, #" aria-label="Search items" className="pl-9" />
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
            <input type="checkbox" className="size-5 accent-brand-600" checked={filters.attention} onChange={(e) => go({ attention: e.target.checked })} />
            Needs attention only
          </label>
          <Select value={filters.category} onChange={(e) => go({ category: e.target.value })} aria-label="Category" className="sm:w-48">
            <option value="">All categories</option>
            {page.categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select value={filters.room} onChange={(e) => go({ room: e.target.value })} aria-label="Room" className="sm:w-40">
            <option value="">All rooms</option>
            {page.rooms.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
          <Select value={filters.sort} onChange={(e) => go({ sort: e.target.value as Sort })} aria-label="Sort items" className="col-span-2 sm:w-44">
            <option value="recent">Recently added</option>
            <option value="number">Item #</option>
            <option value="status">Status</option>
            <option value="price_desc">Price high–low</option>
            <option value="price_asc">Price low–high</option>
          </Select>
          {extraFilters ? (
            <button type="button" className="col-span-2 min-h-10 text-sm font-medium text-brand-700 underline sm:ml-auto" onClick={() => go({ category: "", room: "", attention: false })}>
              Clear filters
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
        <div className="flex flex-wrap items-center gap-3">
          {canBulk && page.items.length ? (
            <label className="flex min-h-9 items-center gap-2 text-sm text-stone-700">
              <input
                type="checkbox"
                className="size-5 accent-brand-600"
                checked={allOnPage}
                onChange={(e) => {
                  setAllMatching(false);
                  setSelected(e.target.checked ? new Set(pageIds) : new Set());
                }}
                aria-label="Select all items on this page"
              />
              Select page
            </label>
          ) : null}
          {canBulk && allOnPage && page.filteredTotal > page.items.length && !allMatching ? (
            <button type="button" className="text-sm font-medium text-brand-700 underline" onClick={() => setAllMatching(true)}>
              Select all {page.filteredTotal.toLocaleString()} matching
            </button>
          ) : null}
          <span aria-live="polite" data-testid="showing-count">
            {page.filteredTotal === 0
              ? `0 of ${page.total.toLocaleString()}`
              : `Showing ${((page.number - 1) * 60 + 1).toLocaleString()}–${((page.number - 1) * 60 + page.items.length).toLocaleString()} of ${page.filteredTotal.toLocaleString()}${page.filteredTotal !== page.total ? ` (${page.total.toLocaleString()} total)` : ""}`}
          </span>
        </div>
        <Pager page={page} onGo={(n) => go({ page: n })} />
      </div>

      {page.items.length === 0 ? (
        <p className="mt-10 text-center text-sm text-stone-500">No items match. Try a different filter or search.</p>
      ) : view === "grid" ? (
        <ul className="mt-2 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4" aria-label="Items">
          {page.items.map((i) => (
            <li key={i.id} className="relative">
              <ItemCard saleId={saleId} item={i} onOpen={rememberScroll} />
              {canBulk ? <SelectBox checked={allMatching || selected.has(i.id)} onChange={() => toggle(i.id)} label={`Select item ${itemNumber(i.item_number)}`} className="absolute right-2 top-2" /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <ItemTable saleId={saleId} items={page.items} onOpen={rememberScroll} selectable={canBulk} isSelected={(id) => allMatching || selected.has(id)} onToggle={toggle} />
      )}

      {page.count > 1 ? (
        <div className="mt-4 flex justify-end">
          <Pager page={page} onGo={(n) => go({ page: n })} />
        </div>
      ) : null}

      {canBulk && target ? (
        <BulkBar
          saleId={saleId}
          target={target}
          categories={page.categories}
          rooms={page.rooms}
          members={members}
          onDone={() => {
            setSelected(new Set());
            setAllMatching(false);
            router.refresh();
          }}
          onRefresh={() => router.refresh()}
          onClear={() => {
            setSelected(new Set());
            setAllMatching(false);
          }}
        />
      ) : null}
    </div>
  );
}

function Pager({ page, onGo }: { page: InventoryPage; onGo: (n: number) => void }) {
  if (page.count <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center gap-1">
      <button type="button" disabled={page.number <= 1} onClick={() => onGo(page.number - 1)} className="grid size-9 place-items-center rounded-lg border border-stone-300 bg-white disabled:opacity-40" aria-label="Previous page">
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      <span className="px-2 text-sm tabular-nums text-stone-700">
        Page {page.number} of {page.count}
      </span>
      <button type="button" disabled={page.number >= page.count} onClick={() => onGo(page.number + 1)} className="grid size-9 place-items-center rounded-lg border border-stone-300 bg-white disabled:opacity-40" aria-label="Next page">
        <ChevronRight className="size-4" aria-hidden />
      </button>
    </nav>
  );
}

function SelectBox({ checked, onChange, label, className }: { checked: boolean; onChange: () => void; label: string; className?: string }) {
  return (
    <label className={cn("grid size-9 cursor-pointer place-items-center rounded-lg bg-white/95 shadow-sm ring-1 ring-stone-200", className)}>
      <input type="checkbox" className="size-5 accent-brand-600" checked={checked} onChange={onChange} aria-label={label} />
    </label>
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
  if (item.sell_status === "sold") return <Badge tone="green">Sold</Badge>;
  if (item.sell_status === "held") return <Badge tone="blue">On hold</Badge>;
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
  if (item.draft_price != null) {
    return (
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-lg font-semibold tabular-nums text-stone-700">{formatMoney(item.draft_price)}</span>
        <span className="text-xs text-stone-500">draft price{lot}</span>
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

function ItemTable({
  saleId,
  items,
  onOpen,
  selectable,
  isSelected,
  onToggle,
}: {
  saleId: string;
  items: InventoryItem[];
  onOpen: () => void;
  selectable: boolean;
  isSelected: (id: string) => boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <>
      <ul className="mt-2 divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white md:hidden" aria-label="Items">
        {items.map((i) => (
          <li key={i.id} className="flex items-center">
            {selectable ? <SelectBox checked={isSelected(i.id)} onChange={() => onToggle(i.id)} label={`Select item ${itemNumber(i.item_number)}`} className="ml-2 shrink-0" /> : null}
            <Link href={`/sales/${saleId}/items/${i.id}`} onClick={onOpen} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 p-3">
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
              {selectable ? (
                <th scope="col" className="w-10 px-3 py-2.5">
                  <span className="sr-only">Select</span>
                </th>
              ) : null}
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
                {selectable ? (
                  <td className="px-3 py-2">
                    <input type="checkbox" className="size-5 accent-brand-600" checked={isSelected(i.id)} onChange={() => onToggle(i.id)} aria-label={`Select item ${itemNumber(i.item_number)}`} />
                  </td>
                ) : null}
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
