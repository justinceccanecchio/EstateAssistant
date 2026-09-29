"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, EyeOff, Layers, PencilLine, RotateCw, Sparkles } from "lucide-react";
import { PhotoManager, type PhotoManagerHandle, type UploadState } from "@/components/items/photo-manager";
import { useGuardedNavigation } from "@/components/navigation-guard";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, MoneyInput } from "@/components/ui/field";
import { SaveIndicator } from "@/components/ui/save-indicator";
import { StickyBar } from "@/components/ui/sticky-bar";
import { useToast } from "@/components/ui/toast";
import { parsePrice } from "@/lib/approval";
import { api, newRequestId } from "@/lib/client/api";
import { useAutosave } from "@/lib/client/use-autosave";
import { formatMoney, itemNumber } from "@/lib/format";
import type { Item, ItemPhoto, ItemStatus } from "@/lib/types";

interface RecentItem {
  id: string;
  item_number: number;
  status: ItemStatus;
  title: string | null;
  quick_label: string | null;
  suggested_tag_price: number | null;
}

type Busy = null | "creating" | "analyze" | "review" | "draft" | "manual";

const storageKey = (saleId: string) => `ea.capture.${saleId}`;
function readStored(saleId: string): { requestId: string; itemId: string | null } | null {
  try {
    return JSON.parse(localStorage.getItem(storageKey(saleId)) ?? "null");
  } catch {
    return null;
  }
}
function writeStored(saleId: string, value: { requestId: string; itemId: string | null } | null) {
  try {
    if (value) localStorage.setItem(storageKey(saleId), JSON.stringify(value));
    else localStorage.removeItem(storageKey(saleId));
  } catch {}
}

export function CaptureFlow({ saleId, saleName, recognition, rooms }: { saleId: string; saleName: string; recognition: boolean; rooms: string[] }) {
  const toast = useToast();
  const nav = useGuardedNavigation();
  const [requestId, setRequestId] = useState<string | null>(null);
  const [item, setItem] = useState<Item | null>(null);
  const [photos, setPhotos] = useState<ItemPhoto[]>([]);
  const [label, setLabel] = useState("");
  const [quantity, setQuantity] = useState("");
  const [location, setLocation] = useState("");
  const [manual, setManual] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualPrice, setManualPrice] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadState>({ uploading: 0, failed: 0 });
  const [busy, setBusy] = useState<Busy>(null);
  const [blocked, setBlocked] = useState(false);
  const [resumed, setResumed] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentItem[]>([]);
  const manager = useRef<PhotoManagerHandle>(null);
  const creating = useRef<Promise<string> | null>(null);
  const pendingAfterCreate = useRef<Record<string, unknown> | null>(null);
  const fieldsRef = useRef({ label, quantity, location });
  useEffect(() => {
    fieldsRef.current = { label, quantity, location };
  });

  const autosave = useAutosave<Record<string, unknown>, { item: Item }>({
    url: item ? `/api/items/${item.id}` : "/api/items/none",
    onSaved: (res) => setItem(res.item),
    label: "item details",
  });

  useEffect(() => {
    if (item && pendingAfterCreate.current) {
      autosave.queue(pendingAfterCreate.current);
      pendingAfterCreate.current = null;
    }
  }, [item, autosave]);

  const loadRecent = useCallback(async () => {
    try {
      const { items } = await api<{ items: RecentItem[] }>(`/api/sales/${saleId}/items?recent=1`);
      setRecent(items);
    } catch {
      /* the list is a convenience; ignore transient failures */
    }
  }, [saleId]);

  // Resume the in-progress item after a refresh (photos that finished uploading are saved on the server).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = readStored(saleId);
      if (stored?.itemId) {
        try {
          const res = await api<{ item: Item; photos: ItemPhoto[] }>(`/api/items/${stored.itemId}`);
          if (!cancelled && res.item.status === "draft" && res.item.sale_id === saleId) {
            setRequestId(stored.requestId);
            setItem(res.item);
            setPhotos(res.photos);
            setLabel(res.item.quick_label ?? "");
            setQuantity(res.item.quantity > 1 ? String(res.item.quantity) : "");
            setLocation(res.item.location ?? "");
            setResumed(`Resumed item ${itemNumber(res.item.item_number)} — ${res.photos.length} saved photo${res.photos.length === 1 ? "" : "s"}.`);
            void loadRecent();
            return;
          }
        } catch {
          /* item gone: start fresh */
        }
      }
      if (!cancelled) {
        const id = stored && !stored.itemId ? stored.requestId : newRequestId();
        setRequestId(id);
        writeStored(saleId, { requestId: id, itemId: null });
        void loadRecent();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [saleId, loadRecent]);

  // Create the item on first photo (or explicit save). Idempotent on the request id.
  const ensureItem = useCallback(() => {
    if (item) return Promise.resolve(item.id);
    if (!requestId) return Promise.reject(new Error("Still loading — try again."));
    const { label: l, quantity: q, location: loc } = fieldsRef.current;
    creating.current ??= api<{ item: Item }>(`/api/sales/${saleId}/items`, {
      method: "POST",
      json: { client_request_id: requestId, quick_label: l.trim() || null, quantity: Number(q) > 1 ? Number(q) : undefined, location: loc.trim() || null },
    })
      .then(({ item }) => {
        setItem(item);
        writeStored(saleId, { requestId, itemId: item.id });
        // Anything typed while the item was being created is saved now.
        const latest = fieldsRef.current;
        const patch: Record<string, unknown> = {};
        if ((latest.label.trim() || null) !== item.quick_label) patch.quick_label = latest.label.trim() || null;
        if ((latest.location.trim() || null) !== item.location) patch.location = latest.location.trim() || null;
        const q = Math.floor(Number(latest.quantity));
        if (q >= 1 && q !== item.quantity) patch.quantity = q;
        if (Object.keys(patch).length) pendingAfterCreate.current = patch;
        return item.id;
      })
      .catch((err) => {
        creating.current = null;
        throw err;
      });
    return creating.current;
  }, [item, requestId, saleId]);

  // Keep label/quantity/room saved once the item exists.
  function change(field: "label" | "quantity" | "location", value: string) {
    if (field === "label") setLabel(value);
    if (field === "quantity") setQuantity(value);
    if (field === "location") setLocation(value);
    if (!item) return;
    if (field === "label") autosave.queue({ quick_label: value.trim() || null });
    if (field === "location") autosave.queue({ location: value.trim() || null });
    if (field === "quantity") {
      const q = Math.floor(Number(value));
      if (q >= 1) autosave.queue({ quantity: q, is_group: q > 1 });
    }
  }

  // Poll the recent list while anything is analyzing.
  const analyzing = recent.some((r) => r.status === "analyzing");
  useEffect(() => {
    if (!analyzing) return;
    const t = setInterval(loadRecent, 2500);
    return () => clearInterval(t);
  }, [analyzing, loadRecent]);

  function startNext(message: string) {
    const id = newRequestId();
    writeStored(saleId, { requestId: id, itemId: null });
    setRequestId(id);
    setItem(null);
    setPhotos([]);
    setLabel("");
    setQuantity("");
    setManual(false);
    setManualTitle("");
    setManualPrice("");
    setResumed(null);
    setBlocked(false);
    creating.current = null;
    autosave.discard();
    toast(message);
    void loadRecent();
    window.scrollTo({ top: 0, behavior: "smooth" });
    // Room is kept: operators usually photograph several items in the same room.
  }

  async function finish(mode: "analyze" | "review" | "draft") {
    if (busy) return;
    if (uploads.failed > 0) {
      setBlocked(true);
      return;
    }
    if (uploads.uploading > 0) {
      toast("Photos are still uploading — one moment.", "error");
      return;
    }
    if (mode !== "draft" && photos.length === 0) {
      toast("Add at least one photo, or use Save draft / Enter details yourself.", "error");
      return;
    }
    setBusy(mode);
    try {
      const id = await ensureItem();
      if (!(await autosave.flush())) throw new Error("Couldn't save the item details. Check your connection and retry.");
      if (mode === "draft") {
        startNext(`Item saved as draft`);
        return;
      }
      await api(`/api/items/${id}/analyze`, { method: "POST" });
      if (mode === "review") {
        writeStored(saleId, null);
        await nav.push(`/sales/${saleId}/items/${id}`);
        return;
      }
      startNext(recognition ? "Analyzing — you can keep going" : "Item saved — keep going");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function saveManual() {
    if (busy) return;
    const price = parsePrice(manualPrice);
    const title = (manualTitle || label).trim();
    if (!title) return setManualError("Add a short title.");
    if (price == null) return setManualError("Enter the tag price.");
    if (uploads.failed > 0) return setBlocked(true);
    if (uploads.uploading > 0) return toast("Photos are still uploading — one moment.", "error");
    setManualError(null);
    setBusy("manual");
    try {
      const id = await ensureItem();
      await autosave.flush();
      await api(`/api/items/${id}`, { method: "PATCH", json: { title, draft_price: price } });
      await api(`/api/items/${id}/approve`, { method: "POST", json: { approved_price: price, acknowledged: [] } });
      startNext(`Approved at ${formatMoney(price)} (your price)`);
    } catch (err) {
      setManualError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const finishing = busy === "analyze" || busy === "review" || busy === "draft" || busy === "manual";
  const qty = Math.floor(Number(quantity));
  const lot = qty > 1;
  const ready = !busy && uploads.uploading === 0;
  const detailsState = item ? (
    <SaveIndicator status={autosave.status} error={autosave.error} onRetry={() => void autosave.retry()} />
  ) : label || quantity || location ? (
    <span className="text-xs text-stone-500">Not saved yet — add a photo or tap Save draft</span>
  ) : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 pb-28 sm:pb-0 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-4">
        {!recognition ? (
          <div className="flex items-start gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200" data-testid="recognition-off">
            <EyeOff className="mt-0.5 size-5 shrink-0 text-amber-700" aria-hidden />
            <p>
              <span className="font-semibold">Photo recognition is off in this setup.</span> Photos are saved, but nothing reads them automatically — add a short label so the draft
              is useful, or{" "}
              <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setManual(true)}>
                enter the details yourself
              </button>
              .{" "}
              <Link href="/settings" className="underline underline-offset-2">
                Details
              </Link>
            </p>
          </div>
        ) : null}
        {resumed ? (
          <p className="flex items-center gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-sky-200" role="status">
            <RotateCw className="size-4" aria-hidden /> {resumed}
          </p>
        ) : null}

        <Card className="p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-stone-900">{item ? `Item ${itemNumber(item.item_number)}` : "New item"}</h2>
            <span className="text-xs text-stone-500" data-testid="capture-state">
              {item ? `Saved · ${photos.length} photo${photos.length === 1 ? "" : "s"}` : "Not saved yet"}
              {uploads.uploading ? ` · uploading ${uploads.uploading}` : ""}
            </span>
          </div>

          {requestId ? (
            <PhotoManager
              key={requestId}
              ref={manager}
              itemId={item?.id ?? null}
              ensureItem={ensureItem}
              photos={photos}
              onPhotosChange={setPhotos}
              onUploadStateChange={setUploads}
              disabled={finishing}
            />
          ) : (
            <div className="h-48 animate-pulse rounded-xl bg-stone-100" />
          )}

          {blocked && uploads.failed > 0 ? (
            <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-900 ring-1 ring-red-200" role="alert" data-testid="failed-uploads">
              <p className="flex items-center gap-2 font-medium">
                <AlertTriangle className="size-4" aria-hidden />
                {uploads.failed} photo{uploads.failed === 1 ? "" : "s"} didn&apos;t upload.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => manager.current?.retryFailed()}>
                  Retry upload
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    manager.current?.discardFailed();
                    setBlocked(false);
                  }}
                >
                  Continue with {photos.length} saved photo{photos.length === 1 ? "" : "s"}
                </Button>
              </div>
            </div>
          ) : null}

          {/* Locked while an item is being finished, so nothing typed for the next item is lost when the form resets. */}
          <fieldset disabled={finishing} className="mt-5 grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-[1fr_96px_160px]">
            <legend className="sr-only">Item details</legend>
            <Field label="What is it?" htmlFor="quick-label" hint="Optional — a few words, e.g. “brass lamp”." className="col-span-2 sm:col-span-1">
              <Input id="quick-label" value={label} onChange={(e) => change("label", e.target.value)} placeholder="Optional" maxLength={120} autoComplete="off" />
            </Field>
            <Field label="Quantity" htmlFor="quantity" hint={lot ? `Priced as one lot of ${qty}` : "Pieces sold together"}>
              <Input id="quantity" type="number" min={1} inputMode="numeric" value={quantity} onChange={(e) => change("quantity", e.target.value)} placeholder="1" />
            </Field>
            <Field label="Room" htmlFor="location" hint="Optional — where it is">
              <Input id="location" value={location} onChange={(e) => change("location", e.target.value)} list="room-options" placeholder="e.g. Kitchen" maxLength={80} autoComplete="off" />
            </Field>
            <datalist id="room-options">
              {rooms.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </fieldset>
          <div className="mt-2 min-h-5">{detailsState}</div>

          {manual ? (
            <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50/40 p-4" data-testid="manual-entry">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-stone-900">Enter details yourself</h3>
                <button type="button" className="text-sm text-stone-600 underline" onClick={() => setManual(false)}>
                  Cancel
                </button>
              </div>
              <p className="mt-1 text-sm text-stone-600">For items you already know. Photos are optional. The price is recorded as your own (not researched).</p>
              <div className="mt-3 grid grid-cols-[1fr_140px] gap-3">
                <Field label="Title" htmlFor="manual-title">
                  <Input id="manual-title" value={manualTitle || label} onChange={(e) => setManualTitle(e.target.value)} maxLength={200} />
                </Field>
                <Field label={lot ? `Price for all ${qty}` : "Tag price"} htmlFor="manual-price">
                  <MoneyInput id="manual-price" value={manualPrice} onChange={(e) => setManualPrice(e.target.value)} />
                </Field>
              </div>
              {manualError ? (
                <p className="mt-2 text-sm text-red-700" role="alert">
                  {manualError}
                </p>
              ) : null}
              <Button className="mt-3 w-full sm:w-auto" size="lg" onClick={saveManual} loading={busy === "manual"} disabled={!ready && busy !== "manual"}>
                Approve &amp; next
              </Button>
            </div>
          ) : (
            <button type="button" className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline" onClick={() => setManual(true)}>
              <PencilLine className="size-4" aria-hidden /> I know what it is — enter details and price myself
            </button>
          )}

          {!manual ? (
            <div className="mt-6 hidden flex-wrap gap-2 sm:flex">
              <Button size="lg" onClick={() => finish("analyze")} disabled={!ready || photos.length === 0} loading={busy === "analyze"} icon={<Sparkles className="size-5" aria-hidden />}>
                {recognition ? "Analyze & add next" : "Save & add next"}
              </Button>
              <Button size="lg" variant="secondary" onClick={() => finish("review")} disabled={!ready || photos.length === 0} loading={busy === "review"}>
                Review item
              </Button>
              <Button size="lg" variant="ghost" onClick={() => finish("draft")} disabled={!ready || (!item && !label.trim())} loading={busy === "draft"}>
                Save draft
              </Button>
            </div>
          ) : null}
        </Card>
        <p className="flex items-start gap-2 text-xs text-stone-500">
          <Layers className="mt-0.5 size-4 shrink-0" aria-hidden />
          All photos here belong to one item. For a set sold together (like a table and chairs), photograph it as one item and set the quantity — the price will be for the whole set.
        </p>
      </div>

      <aside aria-labelledby="queue-heading">
        <h2 id="queue-heading" className="text-sm font-semibold text-stone-900">
          Recently added
        </h2>
        {recent.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Items you finish appear here while analysis runs. Keep photographing.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {recent.map((q) => (
              <li key={q.id}>
                <Link href={`/sales/${saleId}/items/${q.id}`} className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2.5 hover:bg-stone-50">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-stone-900">
                      <span className="font-mono text-stone-500">#{itemNumber(q.item_number)}</span> {q.title ?? q.quick_label ?? "Untitled item"}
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
        {recent.length ? (
          <Link href={`/sales/${saleId}/review`} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline">
            <CheckCircle2 className="size-4" aria-hidden /> Review items
          </Link>
        ) : null}
        <p className="mt-6 text-xs text-stone-500">Adding to {saleName}.</p>
      </aside>

      {!manual ? (
        <StickyBar label="Item actions">
          <div className="flex gap-2">
            <Button size="lg" variant="secondary" className="px-3" onClick={() => finish("draft")} disabled={!ready || (!item && !label.trim())} loading={busy === "draft"}>
              Save draft
            </Button>
            <Button size="lg" className="flex-1" onClick={() => finish("analyze")} disabled={!ready || photos.length === 0} loading={busy === "analyze"}>
              {uploads.uploading ? "Uploading…" : recognition ? "Analyze & next" : "Save & next"}
            </Button>
          </div>
          <button
            type="button"
            className="mt-2 w-full text-center text-sm font-medium text-brand-700 disabled:opacity-40"
            onClick={() => finish("review")}
            disabled={!ready || photos.length === 0}
          >
            Review this item now
          </button>
        </StickyBar>
      ) : null}
    </div>
  );
}
