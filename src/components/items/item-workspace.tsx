"use client";

import type { AiProviderKind } from "@/lib/env";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, ChevronDown, Clock, ImageIcon, Loader2, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { useGuardedNavigation } from "@/components/navigation-guard";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MoneyInput } from "@/components/ui/field";
import { SaveIndicator } from "@/components/ui/save-indicator";
import { StickyBar } from "@/components/ui/sticky-bar";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { useAutosave } from "@/lib/client/use-autosave";
import { itemNumber } from "@/lib/format";
import { photoUrl } from "@/lib/photo-url";
import { describePricingChanges, isPricingStale } from "@/lib/pricing/fingerprint";
import { analysisTiming } from "@/lib/status";
import type { Comparable, Item, ItemPhoto, PricingRun } from "@/lib/types";
import { ApprovalPanel, ChecksList, useApproval } from "./approval-panel";
import { AttentionCard, draftFromItem, EssentialsCard, fieldPatch, mergeServer, MoreDetails, WhatTheAiSaw, type Draft } from "./item-fields";
import { PhotoManager, type UploadState } from "./photo-manager";
import { PhotoViewer } from "./photo-viewer";
import { PricingPanel } from "./pricing-panel";

export interface ItemWorkspaceProps {
  sale: { id: string; name: string; is_demo: boolean };
  item: Item;
  photos: ItemPhoto[];
  comparables: Comparable[];
  latestRun: PricingRun | null;
  nav: { prev: string | null; next: string | null; nextNeedingReview: string | null; position: number; total: number };
  externalSources: string[];
  aiProvider: AiProviderKind;
  staleMs: number;
  maxAnalysisPhotos: number;
  fromReview: boolean;
  history: React.ReactNode;
}

const STAGE_TEXT: Record<string, string> = {
  queued: "Starting analysis…",
  reading_photos: "Reading the photos…",
  finding_comparables: "Looking for comparable listings…",
  pricing: "Working out a price suggestion…",
};

export function ItemWorkspace(props: ItemWorkspaceProps) {
  const router = useRouter();
  const toast = useToast();
  const nav = useGuardedNavigation();
  const { sale } = props;
  const [item, setItem] = useState(props.item);
  const [photos, setPhotos] = useState(props.photos);
  const [comparables, setComparables] = useState(props.comparables);
  const [draft, setDraft] = useState<Draft>(() => draftFromItem(props.item));
  const [priceText, setPriceText] = useState(() => initialPrice(props.item, props.comparables));
  const [priceIsOperator, setPriceIsOperator] = useState(props.item.draft_price != null);
  const [selected, setSelected] = useState(0);
  const [viewer, setViewer] = useState<number | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [uploads, setUploads] = useState<UploadState>({ uploading: 0, failed: 0 });
  const [detailsOpen, setDetailsOpen] = useState(() => (["brand", "model", "material"] as const).some((f) => props.item.field_basis[f] === "inferred" && props.item.field_sources[f] === "ai"));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const autosave = useAutosave<Record<string, unknown>, { item: Item }>({
    url: `/api/items/${item.id}`,
    label: "item",
    onSaved: (res, { stillPending }) => {
      setItem(res.item);
      if (!stillPending) router.refresh();
    },
  });

  // Accept fresh server data (e.g. analysis finished) without clobbering edits in progress.
  const [serverStamp, setServerStamp] = useState(props.item.updated_at);
  if (serverStamp !== props.item.updated_at) {
    setServerStamp(props.item.updated_at);
    setItem(props.item);
    setPhotos(props.photos);
    setComparables(props.comparables);
    setDraft((d) => mergeServer(d, draftFromItem(props.item)));
  }

  const stale = isPricingStale(item, comparables);
  const staleChanges = stale ? describePricingChanges(item.pricing_inputs, item, comparables) : [];
  const suggestionUsable = item.suggested_tag_price != null && !stale;

  // Prefill the price with a current suggestion — but never replace a price the operator typed.
  const suggestionKey = `${item.suggested_tag_price}|${stale}`;
  const [seenSuggestion, setSeenSuggestion] = useState(suggestionKey);
  if (seenSuggestion !== suggestionKey) {
    setSeenSuggestion(suggestionKey);
    if (!priceIsOperator) setPriceText(suggestionUsable ? String(item.suggested_tag_price) : "");
  }

  const set = useCallback(
    <K extends keyof Draft>(k: K, v: Draft[K]) => {
      setDraft((d) => ({ ...d, [k]: v }));
      const patch = fieldPatch(k, v);
      if (Object.keys(patch).length) autosave.queue(patch);
    },
    [autosave],
  );

  function changePrice(v: string) {
    setPriceText(v);
    setPriceIsOperator(true);
    const n = v.trim() === "" ? null : Number(v);
    if (n === null || Number.isFinite(n)) autosave.queue({ draft_price: n });
  }

  const goNext = useCallback(() => {
    const target = props.nav.nextNeedingReview ?? props.nav.next;
    void nav.push(props.fromReview ? `/sales/${sale.id}/review` : target ? `/sales/${sale.id}/items/${target}` : `/sales/${sale.id}`);
  }, [nav, props.nav, props.fromReview, sale.id]);

  const approval = useApproval({
    item,
    priceText,
    pricingStale: stale,
    beforeApprove: () => autosave.flush(),
    onApproved: (updated, { next }) => {
      setItem(updated);
      if (next) goNext();
      else router.refresh();
    },
  });

  const timing = analysisTiming(item, now, props.staleMs);
  const analyzing = item.status === "analyzing";
  useEffect(() => {
    if (!analyzing) return;
    const t = setInterval(() => {
      setNow(Date.now());
      router.refresh();
    }, 2500);
    return () => clearInterval(t);
  }, [analyzing, router]);

  async function analyze() {
    if (uploads.uploading) return toast("Wait for photos to finish uploading.", "error");
    setRetrying(true);
    try {
      if (!(await autosave.flush())) throw new Error("Your latest edits couldn't be saved. Retry saving first.");
      const res = await api<{ item: Item; alreadyRunning: boolean }>(`/api/items/${item.id}/analyze`, { method: "POST" });
      if (res.alreadyRunning) toast("Analysis is already running for this item.");
      setItem(res.item);
      setNow(Date.now());
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setRetrying(false);
    }
  }

  async function reopen() {
    try {
      const res = await api<{ item: Item }>(`/api/items/${item.id}/reopen`, { method: "POST" });
      setItem(res.item);
      setPriceIsOperator(true);
      setPriceText(res.item.draft_price != null ? String(res.item.draft_price) : "");
      toast("Reopened — changes are allowed again");
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function setAnalysisPhotos(ids: string[]) {
    const prev = item;
    setItem({ ...item, analysis_photo_ids: ids });
    try {
      const res = await api<{ item: Item }>(`/api/items/${item.id}/analysis-photos`, { method: "PUT", json: { photo_ids: ids } });
      setItem(res.item);
    } catch (e) {
      setItem(prev);
      toast((e as Error).message, "error");
    }
  }

  function openDetails(fieldId: string) {
    setDetailsOpen(true);
    requestAnimationFrame(() => document.getElementById(fieldId)?.focus());
  }

  const locked = item.status === "approved";
  const current = photos[Math.min(selected, Math.max(photos.length - 1, 0))];
  const selectedForAi = (item.analysis_photo_ids?.length ? photos.filter((p) => item.analysis_photo_ids!.includes(p.id)) : photos).slice(0, props.maxAnalysisPhotos).map((p) => p.id);
  const photosChanged =
    Boolean(item.ai_draft) &&
    item.analyzed_photo_ids.length > 0 && // unknown for older records: don't guess
    !analyzing &&
    !locked &&
    (selectedForAi.length !== item.analyzed_photo_ids.length || selectedForAi.some((id) => !item.analyzed_photo_ids.includes(id)));
  const backHref = props.fromReview ? `/sales/${sale.id}/review?item=${item.id}` : `/sales/${sale.id}`;

  return (
    <div className="pb-36 sm:pb-0">
      {/* Header */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Link href={backHref} className="inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
            <ArrowLeft className="size-4" aria-hidden /> {props.fromReview ? "Back to batch review" : sale.name}
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
              <span className="font-mono text-stone-500">#{itemNumber(item.item_number)}</span> {draft.title || "Untitled item"}
            </h1>
            <StatusBadge status={item.status} />
            {item.is_demo ? <Badge tone="violet">Demo data</Badge> : null}
          </div>
          <div className="mt-1 min-h-5">
            <SaveIndicator status={autosave.status} error={autosave.error} onRetry={() => void autosave.retry()} />
          </div>
        </div>
        <nav aria-label="Item navigation" className="flex items-center gap-1.5">
          <ButtonLink href={props.nav.prev ? `/sales/${sale.id}/items/${props.nav.prev}` : "#"} variant="secondary" size="sm" aria-disabled={!props.nav.prev} className={`size-11 p-0 ${!props.nav.prev ? "pointer-events-none opacity-40" : ""}`}>
            <ChevronLeft className="size-5" aria-hidden />
            <span className="sr-only">Previous item</span>
          </ButtonLink>
          <span className="px-1 text-sm tabular-nums text-stone-500">
            {props.nav.position} of {props.nav.total}
          </span>
          <ButtonLink href={props.nav.next ? `/sales/${sale.id}/items/${props.nav.next}` : "#"} variant="secondary" size="sm" aria-disabled={!props.nav.next} className={`size-11 p-0 ${!props.nav.next ? "pointer-events-none opacity-40" : ""}`}>
            <ChevronRight className="size-5" aria-hidden />
            <span className="sr-only">Next item</span>
          </ButtonLink>
          {props.nav.nextNeedingReview ? (
            <ButtonLink href={`/sales/${sale.id}/items/${props.nav.nextNeedingReview}`} variant="subtle" size="sm" className="ml-1 h-11">
              Next to review <ChevronRight className="size-4" aria-hidden />
            </ButtonLink>
          ) : null}
        </nav>
      </div>

      {/* State banners */}
      <div className="mb-5 space-y-3" aria-live="polite">
        {analyzing ? (
          timing === "stalled" ? (
            <div className="flex flex-col gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200 sm:flex-row sm:items-center sm:justify-between" data-testid="analysis-stalled">
              <p className="flex items-start gap-2">
                <Clock className="mt-0.5 size-5 shrink-0" aria-hidden />
                <span>
                  <span className="font-semibold">Analysis is taking much longer than usual.</span> It may have been interrupted. Your photos and details are saved — retry to start it
                  again on this same item.
                </span>
              </p>
              <Button variant="secondary" onClick={analyze} loading={retrying} className="shrink-0" icon={<RefreshCw className="size-4" aria-hidden />}>
                Retry analysis
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-900 ring-1 ring-sky-200" data-testid="analysis-running">
              <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden />
              <p>
                <span className="font-semibold">{STAGE_TEXT[item.ai_stage ?? "queued"]}</span>{" "}
                {timing === "slow" ? "This is taking a little longer than usual. " : ""}You can move on — this page updates when it&apos;s done.
              </p>
            </div>
          )
        ) : null}
        {item.status === "error" ? (
          <div className="flex flex-col gap-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-900 ring-1 ring-red-200 sm:flex-row sm:items-center sm:justify-between" data-testid="analysis-error">
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
              <span>
                <span className="font-semibold">We saved your photos, but analysis failed.</span> {item.ai_error} You can also fill in the details and price yourself.
              </span>
            </p>
            <Button variant="secondary" onClick={analyze} loading={retrying} className="shrink-0" disabled={uploads.uploading > 0}>
              Retry analysis
            </Button>
          </div>
        ) : null}
        {item.status === "draft" && photos.length > 0 ? (
          <div className="flex flex-col gap-3 rounded-xl bg-white px-4 py-3 text-sm ring-1 ring-stone-200 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-stone-700">Not analyzed yet. Analyze the photos for a draft, or fill in the details and price yourself.</p>
            <Button onClick={analyze} loading={retrying} disabled={uploads.uploading > 0} icon={<Sparkles className="size-4" aria-hidden />} className="shrink-0">
              Analyze photos
            </Button>
          </div>
        ) : null}
        {photosChanged ? (
          <div className="flex flex-col gap-2 rounded-xl bg-white px-4 py-3 text-sm ring-1 ring-stone-200 sm:flex-row sm:items-center sm:justify-between" data-testid="photos-changed">
            <p className="flex items-center gap-2 text-stone-700">
              <ImageIcon className="size-4 text-stone-500" aria-hidden /> The photos changed since the last analysis.
            </p>
            <Button variant="secondary" size="sm" className="h-10" onClick={analyze} loading={retrying} disabled={uploads.uploading > 0}>
              Re-analyze
            </Button>
          </div>
        ) : null}
        {props.aiProvider === "mock" && item.ai_draft && !item.is_demo ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
            Photo recognition is off in this setup, so this draft was built from your label — not from the photos. Check every field.
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] lg:items-start lg:gap-6">
        {/* Left column on desktop; on phones its children interleave with the price panel via `order`. */}
        <div className="contents lg:block lg:space-y-4">
          <Card className="order-1 overflow-hidden">
            {current ? (
              <button type="button" className="block w-full" onClick={() => setViewer(Math.min(selected, photos.length - 1))} aria-label="Enlarge photo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoUrl(current)} alt={`${draft.title || "Item"} — photo ${selected + 1}`} className="aspect-[4/3] w-full cursor-zoom-in bg-stone-100 object-contain lg:max-h-[440px]" />
              </button>
            ) : (
              <div className="grid aspect-[4/3] place-items-center bg-stone-100 text-sm text-stone-500">No photos yet</div>
            )}
            {photos.length > 1 ? (
              <div className="flex gap-1.5 overflow-x-auto p-2" role="tablist" aria-label="Choose photo to view">
                {photos.map((p, i) => (
                  <button key={p.id} role="tab" aria-selected={i === selected} onClick={() => setSelected(i)} className={`shrink-0 overflow-hidden rounded-md ring-2 ${i === selected ? "ring-brand-600" : "ring-transparent"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photoUrl(p, "thumb")} alt={`Photo ${i + 1}`} className="size-14 object-cover" />
                  </button>
                ))}
              </div>
            ) : null}
            <details className="group border-t border-stone-100" open={photos.length === 0}>
              <summary className="flex min-h-12 cursor-pointer items-center justify-between px-4 text-sm font-semibold text-stone-800">
                Manage photos ({photos.length})
                <ChevronDown className="size-4 text-stone-400 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div className="p-3 pt-0">
                <PhotoManager
                  key={item.id}
                  itemId={item.id}
                  photos={photos}
                  onPhotosChange={setPhotos}
                  onUploadStateChange={setUploads}
                  disabled={locked || analyzing}
                  compact
                  analysis={{ selectedIds: selectedForAi, analyzedIds: item.analyzed_photo_ids, max: props.maxAnalysisPhotos, onChange: setAnalysisPhotos }}
                />
                {locked ? <p className="mt-2 text-xs text-stone-500">Reopen the item to change photos.</p> : null}
              </div>
            </details>
          </Card>

          <div className="order-2">
            <AttentionCard
              item={item}
              locked={locked}
              staleChanges={stale ? staleChanges : null}
              onOpenDetails={openDetails}
              onResolve={(m) => {
                const next = item.missing_information.filter((x) => x !== m);
                setItem({ ...item, missing_information: next });
                autosave.queue({ missing_information: next });
              }}
            />
          </div>

          <div className="order-3">
            <EssentialsCard item={item} draft={draft} set={set} locked={locked || analyzing} />
          </div>

          <div className="order-5 space-y-4">
            <MoreDetails item={item} draft={draft} set={set} locked={locked || analyzing} open={detailsOpen} onToggle={setDetailsOpen} />
            <WhatTheAiSaw item={item} />
            {props.history}
            <div className="flex justify-end">
              {confirmDelete ? (
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-stone-700">Delete this item and its photos?</span>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={async () => {
                      try {
                        autosave.discard();
                        await api(`/api/items/${item.id}`, { method: "DELETE" });
                        toast("Item deleted");
                        router.push(`/sales/${sale.id}`);
                      } catch (e) {
                        toast((e as Error).message, "error");
                      }
                    }}
                  >
                    Delete
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button variant="ghost" size="sm" className="text-stone-500" onClick={() => setConfirmDelete(true)} icon={<Trash2 className="size-4" aria-hidden />}>
                  Delete item
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Price & approval: right column on desktop, right after the essentials on phones. */}
        <div className="order-4 space-y-4 lg:col-start-2 lg:row-start-1">
          <ApprovalPanel
            item={item}
            approval={approval}
            priceText={priceText}
            onPriceChange={changePrice}
            suggestionUsable={suggestionUsable}
            saleId={sale.id}
            onReopen={reopen}
            onNext={props.nav.nextNeedingReview || props.nav.next || props.fromReview ? goNext : undefined}
            locked={analyzing}
          />
          <PricingPanel
            item={item}
            comparables={comparables}
            latestRun={props.latestRun?.id === item.latest_pricing_run_id ? props.latestRun : null}
            stale={stale}
            staleChanges={staleChanges}
            externalSources={props.externalSources}
            aiProvider={props.aiProvider}
            onItem={(i) => {
              setItem(i);
              router.refresh();
            }}
            onComparables={setComparables}
            beforePricing={() => autosave.flush()}
            locked={locked}
            busy={analyzing}
          />
        </div>
      </div>

      {viewer !== null && photos[viewer] ? (
        <PhotoViewer photos={photos.map((p, i) => ({ id: p.id, src: photoUrl(p), alt: `Photo ${i + 1}` }))} index={viewer} onIndex={setViewer} onClose={() => setViewer(null)} />
      ) : null}

      {/* Phone action bar */}
      <StickyBar label="Price and approval">
        {item.status === "approved" ? (
          <Button size="lg" className="w-full" onClick={goNext}>
            Next item <ChevronRight className="size-5" aria-hidden />
          </Button>
        ) : (
          <>
            {approval.needAck.length ? (
              <div className="mb-2 max-h-[40vh] overflow-y-auto">
                <ChecksList checks={approval.checks} acked={approval.acked} onToggle={approval.toggle} highlight idPrefix="m-ack" />
              </div>
            ) : null}
            <div className="flex gap-2">
              <div className="w-32">
                <label htmlFor="mobile-price" className="sr-only">
                  {item.quantity > 1 ? `Tag price for the whole set of ${item.quantity}` : "Tag price"}
                </label>
                <MoneyInput id="mobile-price" value={priceText} onChange={(e) => changePrice(e.target.value.replace(/[^0-9.]/g, ""))} className="h-12 text-lg font-semibold" disabled={analyzing} />
              </div>
              <Button size="lg" className="flex-1" onClick={() => approval.approve(true)} loading={approval.busy} disabled={analyzing}>
                Approve &amp; next
              </Button>
            </div>
          </>
        )}
        {approval.error ? (
          <p className="mt-1.5 text-xs text-red-700" role="alert">
            {approval.error}
          </p>
        ) : null}
      </StickyBar>
    </div>
  );
}

function initialPrice(item: Item, comps: Comparable[]) {
  if (item.draft_price != null) return String(item.draft_price);
  if (item.suggested_tag_price != null && !isPricingStale(item, comps)) return String(item.suggested_tag_price);
  return "";
}
