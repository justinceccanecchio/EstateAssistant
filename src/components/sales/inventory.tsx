"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Camera, Grid2x2, ImageOff, List, Search, Sparkles } from "lucide-react";
import { EvidenceMeter, StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { formatMoney, itemNumber } from "@/lib/format";
import type { Item } from "@/lib/types";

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
    | "suggested_low"
    | "suggested_high"
    | "approved_price"
    | "evidence_quality"
    | "specialist_review"
    | "missing_information"
    | "ai_error"
    | "created_at"
    | "updated_at"
    | "quantity"
  > {
  photoUrl: string | null;
  photoCount: number;
  compCount: number;
}

type Filter = "all" | "draft" | "review" | "approved";
type Sort = "recent" | "price_desc" | "price_asc" | "status" | "number";

const FILTERS: { id: Filter; label: string; match: (i: InventoryItem) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "draft", label: "Draft", match: (i) => i.status === "draft" || i.status === "analyzing" },
  { id: "review", label: "Needs Review", match: (i) => i.status === "needs_review" || i.status === "ready" || i.status === "error" },
  { id: "approved", label: "Approved", match: (i) => i.status === "approved" },
];

const STATUS_ORDER: Record<Item["status"], number> = { error: 0, needs_review: 1, ready: 2, analyzing: 3, draft: 4, approved: 5 };
const price = (i: InventoryItem) => i.approved_price ?? i.suggested_tag_price ?? -1;

function useStoredView(): [("grid" | "list"), (v: "grid" | "list") => void] {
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

export function Inventory({ saleId, items }: { saleId: string; items: InventoryItem[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [view, setView] = useStoredView();

  const analyzing = items.some((i) => i.status === "analyzing");
  useEffect(() => {
    if (!analyzing) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [analyzing, router]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const f = FILTERS.find((x) => x.id === filter)!;
    const list = items.filter((i) => {
      if (!f.match(i)) return false;
      if (!q) return true;
      return [i.title, i.quick_label, i.brand, i.model, i.category, itemNumber(i.item_number), String(i.item_number), i.id]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q));
    });
    const sorted = [...list];
    switch (sort) {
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
  }, [items, filter, query, sort]);

  if (items.length === 0) {
    return (
      <EmptyState
        icon={<Camera className="size-6" aria-hidden />}
        title="No items yet"
        action={
          <ButtonLink href={`/sales/${saleId}/items/new`} size="lg" icon={<Camera className="size-5" aria-hidden />}>
            Add first item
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
          {FILTERS.map((f) => {
            const count = items.filter(f.match).length;
            return (
              <button
                key={f.id}
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cn(
                  "flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors",
                  filter === f.id ? "bg-white text-stone-900 shadow-sm" : "text-stone-600 hover:text-stone-900",
                )}
              >
                {f.label}
                <span className="rounded bg-stone-200/70 px-1.5 text-xs tabular-nums text-stone-700">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1 lg:w-72 lg:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" aria-hidden />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, brand, model, #"
              aria-label="Search items"
              className="pl-9"
            />
          </div>
          <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort items" className="w-auto">
            <option value="recent">Recently added</option>
            <option value="number">Item #</option>
            <option value="status">Status</option>
            <option value="price_desc">Price high–low</option>
            <option value="price_asc">Price low–high</option>
          </Select>
          <div className="hidden rounded-lg border border-stone-300 bg-white p-0.5 sm:flex" role="group" aria-label="View">
            <button onClick={() => setView("grid")} aria-pressed={view === "grid"} className={cn("rounded-md p-2", view === "grid" ? "bg-stone-100 text-stone-900" : "text-stone-500")} title="Grid view">
              <Grid2x2 className="size-4" aria-hidden />
              <span className="sr-only">Grid view</span>
            </button>
            <button onClick={() => setView("list")} aria-pressed={view === "list"} className={cn("rounded-md p-2", view === "list" ? "bg-stone-100 text-stone-900" : "text-stone-500")} title="List view">
              <List className="size-4" aria-hidden />
              <span className="sr-only">List view</span>
            </button>
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="mt-10 text-center text-sm text-stone-500">No items match. Try a different filter or search.</p>
      ) : view === "grid" ? (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4" aria-label="Items">
          {visible.map((i) => (
            <li key={i.id}>
              <ItemCard saleId={saleId} item={i} />
            </li>
          ))}
        </ul>
      ) : (
        <ItemTable saleId={saleId} items={visible} />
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
  return (
    <div className="flex flex-wrap gap-1">
      {item.status === "error" ? <Badge tone="red">Retry analysis</Badge> : null}
      {item.specialist_review ? (
        <Badge tone="violet">
          <Sparkles className="size-3" aria-hidden />
          Specialist review
        </Badge>
      ) : null}
      {item.status !== "approved" && item.missing_information.length ? (
        <Badge tone="amber">
          <AlertTriangle className="size-3" aria-hidden />
          {item.missing_information.length} to check
        </Badge>
      ) : null}
      {item.photoCount === 0 ? <Badge tone="amber">No photos</Badge> : null}
    </div>
  );
}

function ItemCard({ saleId, item }: { saleId: string; item: InventoryItem }) {
  const title = item.title ?? item.quick_label ?? (item.status === "analyzing" ? "Analyzing photos…" : "Untitled item");
  return (
    <Link
      href={`/sales/${saleId}/items/${item.id}`}
      className="group flex h-full flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition-shadow hover:shadow-md"
      aria-label={`Item ${itemNumber(item.item_number)}: ${title}`}
    >
      <div className="relative">
        <Thumb item={item} className={cn("aspect-[4/3] w-full", item.status === "analyzing" && "animate-soft-pulse")} />
        <span className="absolute left-2 top-2 rounded-md bg-white/95 px-1.5 py-0.5 font-mono text-xs font-semibold text-stone-800 shadow-sm">
          #{itemNumber(item.item_number)}
        </span>
        {item.photoCount > 1 ? (
          <span className="absolute bottom-2 right-2 rounded-md bg-stone-900/75 px-1.5 py-0.5 text-xs text-white">{item.photoCount} photos</span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <StatusBadge status={item.status} className="self-start" />
        <div className="min-w-0">
          <p className="line-clamp-2 text-sm font-semibold leading-snug text-stone-900">{title}</p>
          {item.category ? <p className="mt-0.5 truncate text-xs text-stone-500">{item.category}</p> : null}
        </div>
        <div className="mt-auto space-y-2">
          <PriceLine item={item} />
          <Warnings item={item} />
        </div>
      </div>
    </Link>
  );
}

function PriceLine({ item }: { item: InventoryItem }) {
  if (item.approved_price != null && item.status === "approved") {
    return (
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-lg font-semibold tabular-nums text-stone-900">{formatMoney(item.approved_price)}</span>
        <span className="text-xs text-stone-500">approved</span>
      </div>
    );
  }
  if (item.suggested_tag_price != null) {
    return (
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-lg font-semibold tabular-nums text-stone-700">{formatMoney(item.suggested_tag_price)}</span>
          <span className="text-xs text-stone-500">suggested</span>
        </div>
        <EvidenceMeter quality={item.evidence_quality} compact />
      </div>
    );
  }
  return item.evidence_quality ? <EvidenceMeter quality={item.evidence_quality} compact /> : <span className="text-xs text-stone-500">No price yet</span>;
}

function ItemTable({ saleId, items }: { saleId: string; items: InventoryItem[] }) {
  return (
    <>
      {/* Mobile: compact rows */}
      <ul className="mt-4 divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white md:hidden" aria-label="Items">
        {items.map((i) => (
          <li key={i.id}>
            <Link href={`/sales/${saleId}/items/${i.id}`} className="flex items-center gap-3 p-3">
              <Thumb item={i} className="size-14 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-stone-900">
                  <span className="font-mono text-stone-500">#{itemNumber(i.item_number)}</span> {i.title ?? i.quick_label ?? "Untitled item"}
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <StatusBadge status={i.status} />
                </div>
              </div>
              <span className="text-sm font-semibold tabular-nums">{formatMoney(i.approved_price ?? i.suggested_tag_price)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {/* Desktop: table */}
      <div className="mt-4 hidden overflow-x-auto rounded-xl border border-stone-200 bg-white md:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th scope="col" className="px-3 py-2.5 font-medium">#</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Item</th>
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
                  <Link href={`/sales/${saleId}/items/${i.id}`} className="flex items-center gap-3 font-medium text-stone-900 hover:underline">
                    <Thumb item={i} className="size-10 shrink-0 rounded-md" />
                    <span className="min-w-0">
                      <span className="block truncate">{i.title ?? i.quick_label ?? "Untitled item"}</span>
                      <span className="block truncate text-xs font-normal text-stone-500">{[i.category, i.brand, i.model].filter(Boolean).join(" · ")}</span>
                    </span>
                  </Link>
                </td>
                <td className="px-3 py-2">
                  <StatusBadge status={i.status} />
                </td>
                <td className="px-3 py-2">
                  <EvidenceMeter quality={i.evidence_quality} compact />
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-stone-600">{formatMoney(i.suggested_tag_price)}</td>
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
