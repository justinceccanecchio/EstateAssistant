"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, Eye, Lightbulb, Loader2, Sparkles, Trash2 } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { MoneyInput } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { itemNumber } from "@/lib/format";
import { photoUrl } from "@/lib/photo-url";
import type { Comparable, Item, ItemPhoto, PricingRun } from "@/lib/types";
import { ApprovalPanel, useApproval } from "./approval-panel";
import { ItemDetailsForm, type ItemDetailsHandle } from "./item-details-form";
import { PhotoManager } from "./photo-manager";
import { PricingPanel } from "./pricing-panel";

export interface ItemWorkspaceProps {
  sale: { id: string; name: string; is_demo: boolean };
  item: Item;
  photos: ItemPhoto[];
  comparables: Comparable[];
  latestRun: PricingRun | null;
  nav: { prev: string | null; next: string | null; nextNeedingReview: string | null; position: number; total: number };
  externalSources: string[];
  aiProvider: "anthropic" | "mock";
  history: React.ReactNode;
}

export function ItemWorkspace(props: ItemWorkspaceProps) {
  const router = useRouter();
  const toast = useToast();
  const { sale, nav } = props;
  const [item, setItem] = useState(props.item);
  const [photos, setPhotos] = useState(props.photos);
  const [comparables, setComparables] = useState(props.comparables);
  const [selected, setSelected] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const details = useRef<ItemDetailsHandle>(null);

  // Take fresh server data after router.refresh() (e.g. analysis finished).
  const [serverStamp, setServerStamp] = useState(props.item.updated_at);
  if (serverStamp !== props.item.updated_at) {
    setServerStamp(props.item.updated_at);
    setItem(props.item);
    setPhotos(props.photos);
    setComparables(props.comparables);
  }

  const onItem = useCallback(
    (i: Item) => {
      setItem(i);
      router.refresh();
    },
    [router],
  );

  const goNext = useCallback(() => {
    const target = nav.nextNeedingReview ?? nav.next;
    router.push(target ? `/sales/${sale.id}/items/${target}` : `/sales/${sale.id}`);
  }, [nav, router, sale.id]);

  const approval = useApproval(item, () => details.current?.saveIfDirty() ?? Promise.resolve(null), onItem);

  const analyzing = item.status === "analyzing";
  useEffect(() => {
    if (!analyzing) return;
    const t = setInterval(() => router.refresh(), 2500);
    return () => clearInterval(t);
  }, [analyzing, router]);

  async function analyze() {
    setRetrying(true);
    try {
      const res = await api<{ item: Item }>(`/api/items/${item.id}/analyze`, { method: "POST" });
      setItem(res.item);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setRetrying(false);
    }
  }

  const locked = item.status === "approved";
  const current = photos[Math.min(selected, photos.length - 1)];

  return (
    <div className="pb-28 sm:pb-0">
      {/* Header */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Link href={`/sales/${sale.id}`} className="inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
            <ArrowLeft className="size-4" aria-hidden /> {sale.name}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
              <span className="font-mono text-stone-500">#{itemNumber(item.item_number)}</span> {item.title ?? item.quick_label ?? "Untitled item"}
            </h1>
            <StatusBadge status={item.status} />
            {item.is_demo ? <Badge tone="violet">Demo data</Badge> : null}
          </div>
        </div>
        <nav aria-label="Item navigation" className="flex items-center gap-1.5">
          <ButtonLink href={nav.prev ? `/sales/${sale.id}/items/${nav.prev}` : "#"} variant="secondary" size="sm" aria-disabled={!nav.prev} className={!nav.prev ? "pointer-events-none opacity-40" : ""}>
            <ChevronLeft className="size-4" aria-hidden />
            <span className="sr-only">Previous item</span>
          </ButtonLink>
          <span className="px-1 text-sm tabular-nums text-stone-500">
            {nav.position} of {nav.total}
          </span>
          <ButtonLink href={nav.next ? `/sales/${sale.id}/items/${nav.next}` : "#"} variant="secondary" size="sm" aria-disabled={!nav.next} className={!nav.next ? "pointer-events-none opacity-40" : ""}>
            <ChevronRight className="size-4" aria-hidden />
            <span className="sr-only">Next item</span>
          </ButtonLink>
          {nav.nextNeedingReview ? (
            <ButtonLink href={`/sales/${sale.id}/items/${nav.nextNeedingReview}`} variant="subtle" size="sm" className="ml-1">
              Next to review <ChevronRight className="size-4" aria-hidden />
            </ButtonLink>
          ) : null}
        </nav>
      </div>

      {/* State banners */}
      <div className="mb-5 space-y-3" aria-live="polite">
        {analyzing ? (
          <div className="flex items-center gap-3 rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-900 ring-1 ring-sky-200">
            <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden />
            <p>
              <span className="font-semibold">Analyzing {photos.length} photo{photos.length === 1 ? "" : "s"}…</span> You can move to another item — this page updates when the draft is ready.
            </p>
          </div>
        ) : null}
        {item.status === "error" ? (
          <div className="flex flex-col gap-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-900 ring-1 ring-red-200 sm:flex-row sm:items-center sm:justify-between" data-testid="analysis-error">
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
              <span>
                <span className="font-semibold">We saved your photos, but analysis failed.</span> {item.ai_error}
              </span>
            </p>
            <Button variant="secondary" onClick={analyze} loading={retrying} className="shrink-0">
              Retry analysis
            </Button>
          </div>
        ) : null}
        {item.status === "draft" && photos.length > 0 ? (
          <div className="flex flex-col gap-3 rounded-xl bg-white px-4 py-3 text-sm ring-1 ring-stone-200 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-stone-700">This item hasn&apos;t been analyzed. Run AI analysis for a draft, or fill in the details yourself.</p>
            <Button onClick={analyze} loading={retrying} icon={<Sparkles className="size-4" aria-hidden />} className="shrink-0">
              Analyze photos
            </Button>
          </div>
        ) : null}
        {item.specialist_review ? (
          <div className="flex items-start gap-2 rounded-xl bg-violet-50 px-4 py-3 text-sm text-violet-900 ring-1 ring-violet-200">
            <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              <span className="font-semibold">Specialist review recommended.</span> {item.specialist_review_reason ?? "Ordinary comparable analysis may not be sufficient for this item."}
            </p>
          </div>
        ) : null}
        {props.aiProvider === "mock" && item.ai_draft && !item.is_demo ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
            This draft came from the offline demo analyzer (no AI key configured), which doesn&apos;t look at the photos. Add ANTHROPIC_API_KEY for real analysis.
          </p>
        ) : null}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)_minmax(0,400px)] xl:grid-rows-[auto_1fr]">
        {/* LEFT: photos */}
        <div className="space-y-4 lg:row-span-3 xl:row-span-2">
          <Card className="overflow-hidden">
            {current ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl(current)} alt={`${item.title ?? "Item"} — photo ${selected + 1}`} className="aspect-square w-full bg-stone-100 object-contain" />
            ) : (
              <div className="grid aspect-square place-items-center bg-stone-100 text-sm text-stone-500">No photos yet</div>
            )}
            {photos.length > 1 ? (
              <div className="flex gap-1.5 overflow-x-auto p-2" role="tablist" aria-label="Choose photo to view">
                {photos.map((p, i) => (
                  <button key={p.id} role="tab" aria-selected={i === selected} onClick={() => setSelected(i)} className={`shrink-0 overflow-hidden rounded-md ring-2 ${i === selected ? "ring-brand-600" : "ring-transparent"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photoUrl(p, "thumb")} alt={`Photo ${i + 1}`} className="size-12 object-cover" />
                  </button>
                ))}
              </div>
            ) : null}
          </Card>
          <details className="rounded-xl border border-stone-200 bg-white" open={photos.length === 0}>
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-stone-800">Manage photos ({photos.length})</summary>
            <div className="border-t border-stone-100 p-3">
              <PhotoManager itemId={item.id} photos={photos} onPhotosChange={setPhotos} disabled={locked || analyzing} compact />
              {item.ai_draft && !locked ? (
                <Button variant="ghost" size="sm" className="mt-2" onClick={analyze} loading={retrying} disabled={analyzing} icon={<Sparkles className="size-4" aria-hidden />}>
                  Re-analyze with current photos
                </Button>
              ) : null}
              {locked ? <p className="mt-2 text-xs text-stone-500">Reopen the item to change photos.</p> : null}
            </div>
          </details>
          <EvidenceCard item={item} />
        </div>

        {/* CENTER: item information */}
        <div className="space-y-4">
          <ItemDetailsForm ref={details} item={item} onSaved={onItem} disabled={locked || analyzing} />
        </div>

        {/* RIGHT (xl) / below info (smaller screens): approval, pricing & evidence */}
        <div className="space-y-4 xl:col-start-3 xl:row-span-2 xl:row-start-1">
          <ApprovalPanel item={item} approval={approval} disabled={analyzing} onNext={nav.nextNeedingReview || nav.next ? goNext : undefined} />
          <PricingPanel
            item={item}
            comparables={comparables}
            latestRun={props.latestRun}
            externalSources={props.externalSources}
            aiProvider={props.aiProvider}
            onItem={onItem}
            onComparables={setComparables}
            disabled={analyzing}
          />
        </div>

        <div className="space-y-4 xl:col-start-2">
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

      {/* Sticky mobile approve bar */}
      <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 p-3 backdrop-blur sm:hidden">
        {item.status === "approved" ? (
          <Button size="lg" className="w-full" onClick={goNext}>
            Next item <ChevronRight className="size-5" aria-hidden />
          </Button>
        ) : (
          <div className="flex gap-2">
            <div className="w-32">
              <label htmlFor="mobile-price" className="sr-only">
                Tag price
              </label>
              <MoneyInput id="mobile-price" value={approval.price} onChange={(e) => approval.setPrice(e.target.value.replace(/[^0-9.]/g, ""))} className="h-13 text-lg font-semibold" disabled={analyzing} />
            </div>
            <Button size="lg" className="flex-1" onClick={approval.approve} loading={approval.busy} disabled={analyzing || !approval.valid}>
              Approve
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function EvidenceCard({ item }: { item: Item }) {
  const hasAny = item.identification_evidence.length || item.visible_identifiers.length || item.missing_information.length || item.ai_notes;
  if (!hasAny) return null;
  return (
    <Card>
      <CardHeader title="What the AI saw" as="h2" />
      <div className="space-y-4 p-4 text-sm">
        {item.visible_identifiers.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Visible markings</h3>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {item.visible_identifiers.map((v, i) => (
                <li key={i} className="rounded-md bg-stone-100 px-2 py-1 font-mono text-xs text-stone-800">
                  {v.text}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {item.identification_evidence.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Identification</h3>
            <ul className="mt-1.5 space-y-1.5">
              {item.identification_evidence.map((e, i) => (
                <li key={i} className="flex items-start gap-2 text-stone-700">
                  {e.basis === "observed" ? (
                    <Eye className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Observed" />
                  ) : (
                    <Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-600" aria-label="Inferred" />
                  )}
                  <span>
                    {e.statement} <span className="text-xs text-stone-500">({e.basis})</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {item.ai_notes ? <p className="text-stone-600">{item.ai_notes}</p> : null}
        {item.missing_information.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">To check</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-stone-700">
              {item.missing_information.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
