"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, Layers, Sparkles } from "lucide-react";
import { PhotoManager } from "@/components/items/photo-manager";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, newRequestId } from "@/lib/client/api";
import { formatMoney, itemNumber } from "@/lib/format";
import type { Item, ItemPhoto, ItemStatus } from "@/lib/types";

interface QueueEntry {
  id: string;
  item_number: number;
  label: string;
  status: ItemStatus;
  suggested_tag_price: number | null;
  ai_error: string | null;
}

export function CaptureFlow({ saleId, saleName }: { saleId: string; saleName: string }) {
  const router = useRouter();
  const toast = useToast();
  const [requestId, setRequestId] = useState(newRequestId);
  const [item, setItem] = useState<Item | null>(null);
  const [photos, setPhotos] = useState<ItemPhoto[]>([]);
  const [label, setLabel] = useState("");
  const [quantity, setQuantity] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState<"next" | "review" | "draft" | null>(null);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const creating = useRef<Promise<string> | null>(null);
  const labelRef = useRef(label);
  const quantityRef = useRef(quantity);
  useEffect(() => {
    labelRef.current = label;
    quantityRef.current = quantity;
  }, [label, quantity]);

  // Items are created as soon as the first photo is chosen, so photos are
  // always attached to a saved item. The request id makes this idempotent.
  const ensureItem = useCallback(() => {
    if (item) return Promise.resolve(item.id);
    creating.current ??= api<{ item: Item }>(`/api/sales/${saleId}/items`, {
      method: "POST",
      json: {
        client_request_id: requestId,
        quick_label: labelRef.current.trim() || null,
        quantity: Number(quantityRef.current) > 1 ? Number(quantityRef.current) : undefined,
      },
    })
      .then(({ item }) => {
        setItem(item);
        return item.id;
      })
      .catch((err) => {
        creating.current = null;
        throw err;
      });
    return creating.current;
  }, [item, requestId, saleId]);

  // Warn before leaving with uploads in flight.
  useEffect(() => {
    if (!uploading) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [uploading]);

  // Poll the session queue while anything is still analyzing.
  const pendingIds = queue.filter((q) => q.status === "analyzing").map((q) => q.id);
  const pendingKey = pendingIds.join(",");
  useEffect(() => {
    if (!pendingKey) return;
    const t = setInterval(async () => {
      try {
        const { items } = await api<{ items: (QueueEntry & { title: string | null; quick_label: string | null })[] }>(
          `/api/sales/${saleId}/items?ids=${pendingKey}`,
        );
        setQueue((q) =>
          q.map((entry) => {
            const u = items.find((i) => i.id === entry.id);
            return u ? { ...entry, status: u.status, label: u.title ?? u.quick_label ?? entry.label, suggested_tag_price: u.suggested_tag_price, ai_error: u.ai_error } : entry;
          }),
        );
      } catch {
        /* transient; keep polling */
      }
    }, 2500);
    return () => clearInterval(t);
  }, [pendingKey, saleId]);

  function resetForNext() {
    setRequestId(newRequestId());
    setItem(null);
    setPhotos([]);
    setLabel("");
    setQuantity("");
    creating.current = null;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function finish(mode: "next" | "review" | "draft") {
    if (!item) return;
    setSubmitting(mode);
    try {
      const patch: Record<string, unknown> = {};
      if ((item.quick_label ?? "") !== label.trim()) patch.quick_label = label.trim() || null;
      const q = Number(quantity);
      if (q >= 1 && q !== item.quantity) patch.quantity = q;
      if (Object.keys(patch).length) await api(`/api/items/${item.id}`, { method: "PATCH", json: patch });

      let status: ItemStatus = "draft";
      if (mode !== "draft") {
        const res = await api<{ item: Item }>(`/api/items/${item.id}/analyze`, { method: "POST" });
        status = res.item.status;
      }
      if (mode === "review") {
        router.push(`/sales/${saleId}/items/${item.id}`);
        return;
      }
      setQueue((q) => [
        { id: item.id, item_number: item.item_number, label: label.trim() || `Item ${itemNumber(item.item_number)}`, status, suggested_tag_price: null, ai_error: null },
        ...q,
      ]);
      toast(mode === "draft" ? `Item ${itemNumber(item.item_number)} saved as draft` : `Item ${itemNumber(item.item_number)} is being analyzed`);
      resetForNext();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setSubmitting(null);
    }
  }

  const canFinish = Boolean(item) && photos.length > 0 && !uploading;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div>
        <Card className="p-4 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-stone-900">{item ? `Item ${itemNumber(item.item_number)}` : "New item"}</h2>
            {item ? <span className="text-xs text-stone-500">Saved · {photos.length} photo{photos.length === 1 ? "" : "s"}</span> : null}
          </div>

          <PhotoManager itemId={item?.id ?? null} ensureItem={ensureItem} photos={photos} onPhotosChange={setPhotos} onBusyChange={setUploading} />

          <div className="mt-5 grid grid-cols-[1fr_96px] gap-3">
            <Field label="What is it?" htmlFor="quick-label" hint="Optional — a few words helps the AI (e.g. “brass lamp”).">
              <Input id="quick-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Optional" maxLength={120} autoComplete="off" />
            </Field>
            <Field label="Qty" htmlFor="quantity" hint="Lots">
              <Input id="quantity" type="number" min={1} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="1" />
            </Field>
          </div>

          <div className="mt-6 hidden gap-2 sm:flex">
            <Button size="lg" onClick={() => finish("next")} disabled={!canFinish} loading={submitting === "next"} icon={<Sparkles className="size-5" aria-hidden />}>
              Analyze &amp; add next item
            </Button>
            <Button size="lg" variant="secondary" onClick={() => finish("review")} disabled={!canFinish} loading={submitting === "review"}>
              Analyze &amp; review
            </Button>
            <Button size="lg" variant="ghost" onClick={() => finish("draft")} disabled={!canFinish} loading={submitting === "draft"}>
              Save draft
            </Button>
          </div>
          {!photos.length ? <p className="mt-3 hidden text-sm text-stone-500 sm:block">Add at least one photo to continue.</p> : null}
        </Card>
        <p className="mt-3 flex items-start gap-2 text-xs text-stone-500">
          <Layers className="mt-0.5 size-4 shrink-0" aria-hidden />
          All photos you add here belong to one item. For a group sold together (like a table and chairs), photograph them as one item and set the quantity.
        </p>
      </div>

      <aside aria-labelledby="queue-heading" className="lg:pt-0">
        <h2 id="queue-heading" className="text-sm font-semibold text-stone-900">
          This session
        </h2>
        {queue.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Items you finish will appear here while the AI works. You can keep photographing.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {queue.map((q) => (
              <li key={q.id}>
                <Link href={`/sales/${saleId}/items/${q.id}`} className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2.5 hover:bg-stone-50">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-stone-900">
                      <span className="font-mono text-stone-500">#{itemNumber(q.item_number)}</span> {q.label}
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <StatusBadge status={q.status} />
                      {q.suggested_tag_price != null ? <span className="text-xs font-semibold tabular-nums">{formatMoney(q.suggested_tag_price)}</span> : null}
                    </div>
                  </div>
                  <ArrowRight className="size-4 shrink-0 text-stone-400" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {queue.length ? (
          <Link href={`/sales/${saleId}/review`} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline">
            <CheckCircle2 className="size-4" aria-hidden /> Review finished items
          </Link>
        ) : null}
        <p className="mt-6 text-xs text-stone-500">Adding to {saleName}.</p>
      </aside>

      {/* Sticky mobile actions */}
      <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 p-3 backdrop-blur sm:hidden">
        <div className="flex gap-2">
          <Button size="lg" className="flex-1" onClick={() => finish("next")} disabled={!canFinish} loading={submitting === "next"}>
            {uploading ? "Uploading…" : "Analyze & next"}
          </Button>
          <Button size="lg" variant="secondary" onClick={() => finish("review")} disabled={!canFinish} loading={submitting === "review"}>
            Review
          </Button>
        </div>
      </div>
    </div>
  );
}
