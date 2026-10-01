"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, History, Keyboard, Loader2, PartyPopper, PencilLine, Sparkles, Undo2 } from "lucide-react";
import { ChecksList, useApproval } from "@/components/items/approval-panel";
import { PhotoViewer } from "@/components/items/photo-viewer";
import { useGuardedNavigation } from "@/components/navigation-guard";
import { EvidenceMeter, StatusBadge } from "@/components/status-badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, MoneyInput } from "@/components/ui/field";
import { SaveIndicator } from "@/components/ui/save-indicator";
import { StickyBar } from "@/components/ui/sticky-bar";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { useAutosave } from "@/lib/client/use-autosave";
import { CONDITION_LABELS, formatMoney, formatRange, itemNumber } from "@/lib/format";
import { compRef } from "@/lib/pricing/engine";
import type { EvidenceSnapshot, Item } from "@/lib/types";

export type ReviewItem = Item & { photoUrls: string[]; pricingStale: boolean; usedEvidence: EvidenceSnapshot[]; foundListings: number };

interface CardHandle {
  flush: () => Promise<boolean>;
  approve: () => Promise<boolean>;
  focusPrice: () => void;
}

export function BatchReview({
  saleId,
  items,
  analyzing,
  initialItemId,
}: {
  saleId: string;
  items: ReviewItem[];
  analyzing: { id: string; item_number: number; label: string }[];
  initialItemId: string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const nav = useGuardedNavigation();
  const [approvedHere, setApprovedHere] = useState<{ id: string; number: number; price: number }[]>([]);
  const [lastApproved, setLastApproved] = useState<{ id: string; number: number; price: number } | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(initialItemId);
  // Per-item edits made in this session (also autosaved), so skip/back never shows stale values.
  const [edits, setEdits] = useState<Record<string, { title?: string; price?: string }>>({});
  const card = useRef<CardHandle>(null);

  // The queue follows fresh server data; items approved here stay out even before the server catches up.
  const approvedIds = new Set(approvedHere.map((a) => a.id));
  const queue = items.filter((i) => !approvedIds.has(i.id));
  const index = Math.max(0, queue.findIndex((i) => i.id === currentId));
  const item = queue[index] ?? null;

  useEffect(() => {
    if (!item) return;
    // Keep the position in the URL so returning from full edit (or a refresh) resumes here.
    const url = `/sales/${saleId}/review?item=${item.id}`;
    if (window.location.pathname + window.location.search !== url) window.history.replaceState(null, "", url);
  }, [item, saleId]);

  // Pick up finished analyses without leaving the page.
  useEffect(() => {
    if (!analyzing.length) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [analyzing.length, router]);

  const go = useCallback(
    async (delta: number) => {
      if (!queue.length) return;
      await card.current?.flush();
      const next = queue[Math.min(Math.max(index + delta, 0), queue.length - 1)];
      setCurrentId(next.id);
    },
    [queue, index],
  );

  const onApproved = useCallback(
    (approved: Item) => {
      const entry = { id: approved.id, number: approved.item_number, price: approved.approved_price ?? 0 };
      setApprovedHere((a) => [...a, entry]);
      setLastApproved(entry);
      const rest = queue.filter((i) => i.id !== approved.id);
      setCurrentId(rest[Math.min(index, rest.length - 1)]?.id ?? null);
      router.refresh();
    },
    [queue, index, router],
  );

  async function undo() {
    if (!lastApproved) return;
    try {
      await api(`/api/items/${lastApproved.id}/reopen`, { method: "POST" });
      setApprovedHere((a) => a.filter((x) => x.id !== lastApproved.id));
      setCurrentId(lastApproved.id);
      toast(`#${itemNumber(lastApproved.number)} reopened`);
      setLastApproved(null);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
        if (e.key === "Escape") (target as HTMLInputElement).blur();
        return;
      }
      if (target.closest("[role=dialog]")) return;
      if (e.key === "ArrowRight") void go(1);
      else if (e.key === "ArrowLeft") void go(-1);
      else if (e.key.toLowerCase() === "a") void card.current?.approve();
      else if (e.key.toLowerCase() === "e" && item) void nav.push(`/sales/${saleId}/items/${item.id}?from=review`);
      else if (e.key.toLowerCase() === "p") {
        e.preventDefault();
        card.current?.focusPrice();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, item, nav, saleId]);

  const undoBanner = lastApproved ? (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200" role="status" data-testid="approved-banner">
      <span>
        Approved #{itemNumber(lastApproved.number)} at {formatMoney(lastApproved.price)}.
      </span>
      <Button size="sm" variant="ghost" className="h-10 text-emerald-900" onClick={undo} icon={<Undo2 className="size-4" aria-hidden />}>
        Undo
      </Button>
    </div>
  ) : null;

  if (!item) {
    return (
      <div className="mt-6 space-y-4">
        {undoBanner}
        {analyzing.length ? <AnalyzingList analyzing={analyzing} saleId={saleId} /> : null}
        <EmptyState
          icon={approvedHere.length ? <PartyPopper className="size-6" aria-hidden /> : <CheckCircle2 className="size-6" aria-hidden />}
          title={approvedHere.length ? `${approvedHere.length} item${approvedHere.length === 1 ? "" : "s"} approved` : analyzing.length ? "Waiting for analysis" : "Nothing waiting for review"}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <ButtonLink href={`/sales/${saleId}/tags`}>Print tags</ButtonLink>
              <ButtonLink href={`/sales/${saleId}`} variant="secondary">
                Back to inventory
              </ButtonLink>
            </div>
          }
        >
          {approvedHere.length
            ? `Approved in this session: ${formatMoney(approvedHere.reduce((s, d) => s + d.price, 0))}.`
            : analyzing.length
              ? "Items still being analyzed will appear here automatically."
              : "Every item in this sale is approved."}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="mt-5 pb-44 sm:pb-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-stone-600" data-testid="review-progress">
          <span className="font-semibold tabular-nums text-stone-900">{index + 1}</span> of {queue.length} to review
          {analyzing.length ? <span className="ml-2 text-sky-800">· {analyzing.length} analyzing</span> : null}
          {approvedHere.length ? <span className="ml-2 text-emerald-700">· {approvedHere.length} approved</span> : null}
        </span>
        <span className="hidden items-center gap-1.5 text-xs text-stone-500 md:flex">
          <Keyboard className="size-4" aria-hidden /> <Kbd>A</Kbd> approve &amp; next <Kbd>←</Kbd>
          <Kbd>→</Kbd> move <Kbd>P</Kbd> price <Kbd>E</Kbd> full edit
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-stone-200" aria-hidden>
        <div className="h-full bg-brand-600 transition-all" style={{ width: `${(approvedHere.length / (approvedHere.length + queue.length)) * 100}%` }} />
      </div>
      <div className="mt-3 space-y-2">{undoBanner}</div>

      <ReviewCard
        key={item.id}
        ref={card}
        item={item}
        saleId={saleId}
        edits={edits[item.id]}
        onEdit={(e) => setEdits((all) => ({ ...all, [item.id]: { ...all[item.id], ...e } }))}
        onApproved={onApproved}
      />

      <div className="mt-3 hidden items-center justify-between sm:flex">
        <div className="flex gap-1">
          <Button variant="ghost" onClick={() => go(-1)} disabled={index === 0}>
            <ChevronLeft className="size-4" aria-hidden /> Previous
          </Button>
          <Button variant="ghost" onClick={() => go(1)} disabled={index >= queue.length - 1}>
            Skip <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
        <Link href={`/sales/${saleId}/items/${item.id}?from=review`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline">
          <PencilLine className="size-4" aria-hidden /> Full edit
        </Link>
      </div>
      {analyzing.length ? (
        <div className="mt-4">
          <AnalyzingList analyzing={analyzing} saleId={saleId} />
        </div>
      ) : null}

      <StickyBar label="Review actions">
        <div className="mb-2 grid grid-cols-3 gap-2">
          <Button variant="secondary" onClick={() => go(-1)} disabled={index === 0}>
            <ChevronLeft className="size-4" aria-hidden /> Prev
          </Button>
          <Button variant="secondary" onClick={() => go(1)} disabled={index >= queue.length - 1}>
            Skip <ChevronRight className="size-4" aria-hidden />
          </Button>
          <ButtonLink href={`/sales/${saleId}/items/${item.id}?from=review`} variant="secondary">
            Full edit
          </ButtonLink>
        </div>
        <Button size="lg" className="w-full" onClick={() => card.current?.approve()}>
          Approve &amp; next
        </Button>
      </StickyBar>
    </div>
  );
}

function AnalyzingList({ analyzing, saleId }: { analyzing: { id: string; item_number: number; label: string }[]; saleId: string }) {
  return (
    <div className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-sky-200" data-testid="analyzing-list">
      <p className="flex items-center gap-2 font-medium">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Still analyzing — they&apos;ll join the queue when ready:
      </p>
      <ul className="mt-1 flex flex-wrap gap-x-3 text-xs">
        {analyzing.map((a) => (
          <li key={a.id}>
            <Link href={`/sales/${saleId}/items/${a.id}`} className="underline underline-offset-2">
              #{itemNumber(a.item_number)} {a.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ReviewCard = forwardRef<
  CardHandle,
  { item: ReviewItem; saleId: string; edits?: { title?: string; price?: string }; onEdit: (e: { title?: string; price?: string }) => void; onApproved: (i: Item) => void }
>(function ReviewCard({ item, edits, onEdit, onApproved }, ref) {
  const [title, setTitle] = useState(edits?.title ?? item.title ?? item.quick_label ?? "");
  const [price, setPrice] = useState(
    edits?.price ?? (item.draft_price != null ? String(item.draft_price) : item.suggested_tag_price != null && !item.pricingStale ? String(item.suggested_tag_price) : ""),
  );
  const [photo, setPhoto] = useState(0);
  const [viewer, setViewer] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const priceRef = useRef<HTMLInputElement>(null);
  const [live, setLive] = useState<Item>(item);
  const autosave = useAutosave<Record<string, unknown>, { item: Item }>({ url: `/api/items/${item.id}`, label: "review edits", onSaved: (res) => setLive(res.item) });
  const approval = useApproval({
    item: { ...live, title: title || null },
    priceText: price,
    pricingStale: item.pricingStale,
    beforeApprove: () => autosave.flush(),
    onApproved: (i) => onApproved(i),
  });

  useImperativeHandle(ref, () => ({
    flush: () => autosave.flush(),
    approve: () => approval.approve(true),
    focusPrice: () => {
      priceRef.current?.focus();
      priceRef.current?.select();
    },
  }));

  const photos = item.photoUrls;
  const lot = item.quantity > 1;
  return (
    <Card className="mt-4 overflow-hidden" data-testid="review-card">
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <div className="min-w-0 bg-stone-100">
          {photos.length ? (
            <button type="button" className="block w-full" onClick={() => setViewer(true)} aria-label="Enlarge photo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photos[photo]} alt={`${title || "Item"} photo ${photo + 1}`} className="aspect-[4/3] w-full cursor-zoom-in object-contain md:aspect-auto md:h-[min(56vh,500px)]" />
            </button>
          ) : (
            <div className="grid aspect-[4/3] place-items-center text-sm text-stone-500">No photos</div>
          )}
          {photos.length > 1 ? (
            <div className="flex gap-1.5 overflow-x-auto p-2">
              {photos.map((u, i) => (
                <button key={u} onClick={() => setPhoto(i)} aria-label={`Show photo ${i + 1}`} className={`shrink-0 overflow-hidden rounded-md ring-2 ${i === photo ? "ring-brand-600" : "ring-transparent"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt="" className="size-12 object-cover" />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-semibold text-stone-500">#{itemNumber(item.item_number)}</span>
              <StatusBadge status={item.status} />
              {item.location ? <span className="text-xs text-stone-500">{item.location}</span> : null}
            </div>
            <SaveIndicator status={autosave.status} error={autosave.error} onRetry={() => void autosave.retry()} />
          </div>
          <div>
            <label htmlFor="review-title" className="text-xs font-medium text-stone-500">
              Title
            </label>
            <Input
              id="review-title"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                onEdit({ title: e.target.value });
                autosave.queue({ title: e.target.value.trim() || null });
              }}
              className="mt-1 h-12 text-lg font-semibold"
            />
            <p className="mt-1.5 text-sm text-stone-600">
              {[item.category, item.brand, item.model, item.condition !== "unknown" ? CONDITION_LABELS[item.condition] : "Condition unknown", lot ? `Lot of ${item.quantity}` : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {item.description ? (
              <div className="mt-2 text-sm leading-relaxed text-stone-700">
                <p className={expanded ? undefined : "line-clamp-3"}>{item.description}</p>
                {item.description.length > 180 ? (
                  <button type="button" onClick={() => setExpanded((x) => !x)} className="mt-1 min-h-8 text-sm font-medium text-brand-700" aria-expanded={expanded}>
                    {expanded ? "Show less" : "Show full description"}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {item.status === "error" ? (
            <p className="flex gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900 ring-1 ring-red-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> Analysis failed. Retry from Full edit, or set the price yourself here.
            </p>
          ) : null}

          <div className="rounded-xl bg-stone-50 p-3 ring-1 ring-stone-200/70">
            {item.pricingStale && item.suggested_tag_price != null ? (
              <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-amber-900">
                <History className="size-3.5" aria-hidden /> The previous suggestion ({formatMoney(item.suggested_tag_price)}) is out of date.
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Suggested</p>
                <p className="text-2xl font-semibold tabular-nums text-stone-900">{item.pricingStale ? "—" : formatMoney(item.suggested_tag_price)}</p>
                {!item.pricingStale && item.suggested_low != null ? <p className="text-xs text-stone-600">Range {formatRange(item.suggested_low, item.suggested_high)}</p> : null}
              </div>
              <EvidenceMeter quality={item.pricingStale ? null : item.evidence_quality} />
            </div>
            {!item.pricingStale && item.pricing_rationale ? <p className="mt-2 text-sm text-stone-600">{item.pricing_rationale}</p> : null}
            {item.usedEvidence.length ? (
              <ul className="mt-2 space-y-1 text-xs text-stone-700" aria-label="Comparables used">
                {item.usedEvidence.slice(0, 4).map((e) => (
                  <li key={e.id} className="flex min-w-0 gap-1.5">
                    <span className="rounded bg-stone-800 px-1 font-mono text-[10px] font-semibold text-white">{compRef(e.ref)}</span>
                    <span className="font-medium uppercase">{e.price_type}</span>
                    <span className="tabular-nums">{formatMoney(e.price)}</span>
                    <span className="truncate text-stone-500">{e.title}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {!item.pricingStale && item.pricing_warnings.length ? (
              <ul className="mt-2 space-y-1 text-xs text-amber-900">
                {item.pricing_warnings.slice(0, 3).map((w) => (
                  <li key={w} className="flex gap-1.5">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-hidden /> {w}
                  </li>
                ))}
              </ul>
            ) : null}
            {!item.usedEvidence.length && item.foundListings > 0 ? (
              <Link href={`/sales/${item.sale_id}/items/${item.id}?from=review`} className="mt-2 inline-flex min-h-10 items-center text-sm font-medium text-brand-700 hover:underline" data-testid="review-found-listings">
                See the {item.foundListings} listing{item.foundListings === 1 ? "" : "s"} found and choose matches
              </Link>
            ) : null}
          </div>

          {item.specialist_review ? (
            <p className="flex gap-2 text-sm text-violet-800">
              <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden /> Specialist review recommended
            </p>
          ) : null}

          <ChecksList checks={approval.checks} acked={approval.acked} onToggle={approval.toggle} highlight={approval.highlight} idPrefix="ack" />

          <div>
            <label htmlFor="review-price" className="mb-1.5 block text-sm font-medium text-stone-700">
              {lot ? `Tag price for the whole set of ${item.quantity}` : "Tag price"}
            </label>
            <div className="flex gap-2">
              <div className="w-40">
                <MoneyInput
                  id="review-price"
                  ref={priceRef}
                  value={price}
                  onChange={(e) => {
                    const v = e.target.value.replace(/[^0-9.]/g, "");
                    setPrice(v);
                    onEdit({ price: v });
                    autosave.queue({ draft_price: v === "" ? null : Number(v) });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void approval.approve(true);
                    }
                  }}
                  className="h-12 text-xl font-semibold"
                />
              </div>
              {/* Desktop only; phones use the sticky action bar. Wrapped because Button sets its own display. */}
              <div className="hidden flex-1 sm:flex">
                <Button size="lg" className="w-full" onClick={() => approval.approve(true)} loading={approval.busy} icon={<CheckCircle2 className="size-5" aria-hidden />}>
                  Approve &amp; next
                </Button>
              </div>
            </div>
            {approval.error ? (
              <p className="mt-2 text-sm text-red-700" role="alert">
                {approval.error}
              </p>
            ) : null}
          </div>
        </div>
      </div>
      {viewer && photos.length ? (
        <PhotoViewer photos={photos.map((u, i) => ({ id: u, src: u, alt: `Photo ${i + 1}` }))} index={photo} onIndex={setPhoto} onClose={() => setViewer(false)} />
      ) : null}
    </Card>
  );
});

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-stone-700">{children}</kbd>;
}
