"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Keyboard, PartyPopper, PencilLine, Sparkles } from "lucide-react";
import { EvidenceMeter, StatusBadge } from "@/components/status-badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, MoneyInput } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { CONDITION_LABELS, formatMoney, formatRange, itemNumber } from "@/lib/format";
import type { Item } from "@/lib/types";

export type ReviewItem = Item & { photoUrls: string[] };

export function BatchReview({ saleId, initial }: { saleId: string; initial: ReviewItem[] }) {
  const router = useRouter();
  const toast = useToast();
  const [queue, setQueue] = useState(initial);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<{ id: string; price: number }[]>([]);
  const item = queue[index];
  const [price, setPrice] = useState("");
  const [title, setTitle] = useState("");
  const [photo, setPhoto] = useState(0);
  const [busy, setBusy] = useState(false);
  const priceRef = useRef<HTMLInputElement>(null);

  // Reset the editable fields whenever the current item changes.
  const [shownId, setShownId] = useState<string | null>(null);
  if (item && shownId !== item.id) {
    setShownId(item.id);
    setPrice(item.suggested_tag_price != null ? String(item.suggested_tag_price) : "");
    setTitle(item.title ?? item.quick_label ?? "");
    setPhoto(0);
  }

  const go = useCallback((delta: number) => setIndex((i) => Math.min(Math.max(i + delta, 0), Math.max(queue.length - 1, 0))), [queue.length]);

  const approve = useCallback(async () => {
    if (!item || busy) return;
    const value = Number(price);
    if (price.trim() === "" || !Number.isFinite(value) || value < 0) {
      toast("Enter a tag price first.", "error");
      priceRef.current?.focus();
      return;
    }
    if (item.status === "analyzing") {
      toast("This item is still being analyzed.", "error");
      return;
    }
    setBusy(true);
    try {
      if (title.trim() && title.trim() !== (item.title ?? item.quick_label ?? "")) {
        await api(`/api/items/${item.id}`, { method: "PATCH", json: { title: title.trim() } });
      }
      await api(`/api/items/${item.id}/approve`, { method: "POST", json: { approved_price: value } });
      setDone((d) => [...d, { id: item.id, price: value }]);
      setQueue((q) => q.filter((x) => x.id !== item.id));
      setIndex((i) => Math.min(i, Math.max(queue.length - 2, 0)));
      toast(`#${itemNumber(item.item_number)} approved at ${formatMoney(value)}`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }, [item, busy, price, title, toast, router, queue.length]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const typing = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT";
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (typing) {
        if (e.key === "Enter" && target.id === "review-price") {
          e.preventDefault();
          void approve();
        }
        if (e.key === "Escape") (target as HTMLInputElement).blur();
        return;
      }
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key.toLowerCase() === "a") void approve();
      else if (e.key.toLowerCase() === "e" && item) router.push(`/sales/${saleId}/items/${item.id}`);
      else if (e.key.toLowerCase() === "p") {
        e.preventDefault();
        priceRef.current?.focus();
        priceRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [approve, go, item, router, saleId]);

  if (!item) {
    return (
      <div className="mt-6">
        <EmptyState
          icon={done.length ? <PartyPopper className="size-6" aria-hidden /> : <CheckCircle2 className="size-6" aria-hidden />}
          title={done.length ? `${done.length} item${done.length === 1 ? "" : "s"} approved` : "Nothing waiting for review"}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <ButtonLink href={`/sales/${saleId}/tags`}>Print tags</ButtonLink>
              <ButtonLink href={`/sales/${saleId}`} variant="secondary">
                Back to inventory
              </ButtonLink>
            </div>
          }
        >
          {done.length ? `Total approved in this session: ${formatMoney(done.reduce((s, d) => s + d.price, 0))}.` : "Every item in this sale is approved."}
        </EmptyState>
      </div>
    );
  }

  const photos = item.photoUrls;
  return (
    <div className="mt-5 pb-28 sm:pb-0">
      <div className="mb-3 flex items-center justify-between gap-3 text-sm">
        <span className="text-stone-600">
          <span className="font-semibold tabular-nums text-stone-900">{index + 1}</span> of {queue.length} to review
          {done.length ? <span className="ml-2 text-emerald-700">· {done.length} approved</span> : null}
        </span>
        <span className="hidden items-center gap-1.5 text-xs text-stone-500 md:flex">
          <Keyboard className="size-4" aria-hidden /> <Kbd>A</Kbd> approve <Kbd>←</Kbd>
          <Kbd>→</Kbd> move <Kbd>P</Kbd> price <Kbd>E</Kbd> edit
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-stone-200" aria-hidden>
        <div className="h-full bg-brand-600 transition-all" style={{ width: `${(done.length / (done.length + queue.length)) * 100}%` }} />
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="bg-stone-100">
            {photos.length ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photos[photo]} alt={`${item.title ?? "Item"} photo ${photo + 1}`} className="aspect-[4/3] w-full object-contain md:aspect-auto md:h-[min(60vh,520px)]" />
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

          <div className="flex flex-col gap-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold text-stone-500">#{itemNumber(item.item_number)}</span>
              <StatusBadge status={item.status} />
            </div>
            <div>
              <label htmlFor="review-title" className="sr-only">
                Title
              </label>
              <Input id="review-title" value={title} onChange={(e) => setTitle(e.target.value)} className="h-12 border-transparent px-2 text-xl font-semibold shadow-none hover:border-stone-300 focus:border-brand-500" />
              <p className="mt-1 px-2 text-sm text-stone-600">
                {[item.category, item.brand, item.model, item.condition !== "unknown" ? CONDITION_LABELS[item.condition] : null].filter(Boolean).join(" · ")}
              </p>
              {item.description ? <p className="mt-2 line-clamp-4 px-2 text-sm leading-relaxed text-stone-700">{item.description}</p> : null}
            </div>

            <div className="rounded-xl bg-stone-50 p-3 ring-1 ring-stone-200/70">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-stone-500">AI suggested</p>
                  <p className="text-2xl font-semibold tabular-nums text-stone-900">{formatMoney(item.suggested_tag_price)}</p>
                  {item.suggested_low != null ? <p className="text-xs text-stone-600">Range {formatRange(item.suggested_low, item.suggested_high)}</p> : null}
                </div>
                <EvidenceMeter quality={item.evidence_quality} />
              </div>
              {item.pricing_rationale ? <p className="mt-2 text-sm text-stone-600">{item.pricing_rationale}</p> : null}
            </div>

            {item.specialist_review || item.pricing_warnings.length || item.status === "error" ? (
              <ul className="space-y-1 text-sm">
                {item.status === "error" ? (
                  <li className="flex gap-2 text-red-800">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> Analysis failed — open the item to retry.
                  </li>
                ) : null}
                {item.specialist_review ? (
                  <li className="flex gap-2 text-violet-800">
                    <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden /> Specialist review recommended
                  </li>
                ) : null}
                {item.pricing_warnings.slice(0, 3).map((w) => (
                  <li key={w} className="flex gap-2 text-amber-900">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden /> {w}
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="mt-auto hidden gap-2 sm:flex sm:items-end">
              <div className="w-40">
                <label htmlFor="review-price" className="mb-1.5 block text-sm font-medium text-stone-700">
                  Tag price
                </label>
                <MoneyInput id="review-price" ref={priceRef} value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))} className="h-13 text-xl font-semibold" />
              </div>
              <Button size="lg" className="flex-1" onClick={approve} loading={busy} icon={<CheckCircle2 className="size-5" aria-hidden />}>
                Approve
              </Button>
            </div>
            <div className="hidden items-center justify-between sm:flex">
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => go(-1)} disabled={index === 0}>
                  <ChevronLeft className="size-4" aria-hidden /> Previous
                </Button>
                <Button variant="ghost" size="sm" onClick={() => go(1)} disabled={index >= queue.length - 1}>
                  Skip <ChevronRight className="size-4" aria-hidden />
                </Button>
              </div>
              <Link href={`/sales/${saleId}/items/${item.id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline">
                <PencilLine className="size-4" aria-hidden /> Full edit
              </Link>
            </div>
          </div>
        </div>
      </Card>

      {/* Mobile sticky bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 p-3 backdrop-blur sm:hidden">
        <div className="flex gap-2">
          <Button variant="secondary" size="lg" onClick={() => go(1)} disabled={index >= queue.length - 1} aria-label="Skip">
            <ChevronRight className="size-5" aria-hidden />
          </Button>
          <div className="w-28">
            <label htmlFor="review-price-m" className="sr-only">
              Tag price
            </label>
            <MoneyInput id="review-price-m" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))} className="h-13 text-lg font-semibold" />
          </div>
          <Button size="lg" className="flex-1" onClick={approve} loading={busy}>
            Approve
          </Button>
        </div>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-stone-700">{children}</kbd>;
}
