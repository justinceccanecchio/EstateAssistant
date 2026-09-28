"use client";

import { useState } from "react";
import { BadgeCheck, Check, ChevronRight, Circle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MoneyInput } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { formatDate, formatMoney } from "@/lib/format";
import type { Item } from "@/lib/types";

export function useApproval(item: Item, beforeApprove: () => Promise<Item | null>, onItem: (i: Item) => void, onApproved?: (i: Item) => void) {
  const toast = useToast();
  const initial = item.approved_price ?? item.suggested_tag_price;
  const [price, setPrice] = useState(initial != null ? String(initial) : "");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);

  // Prefill with the suggestion once one arrives, unless the operator typed something.
  const [seenSuggestion, setSeenSuggestion] = useState(item.suggested_tag_price);
  if (seenSuggestion !== item.suggested_tag_price) {
    setSeenSuggestion(item.suggested_tag_price);
    if (item.status !== "approved" && (price === "" || Number(price) === seenSuggestion) && item.suggested_tag_price != null) {
      setPrice(String(item.suggested_tag_price));
    }
  }

  const needsAck = item.missing_information.length > 0;
  const priceValue = price.trim() === "" ? NaN : Number(price);
  const valid = Number.isFinite(priceValue) && priceValue >= 0;

  async function approve() {
    if (!valid) {
      toast("Enter the price you want on the tag.", "error");
      return;
    }
    setBusy(true);
    try {
      await beforeApprove();
      const res = await api<{ item: Item }>(`/api/items/${item.id}/approve`, {
        method: "POST",
        json: { approved_price: priceValue, acknowledged_missing_info: needsAck ? ack : undefined },
      });
      onItem(res.item);
      toast(`Approved at ${formatMoney(priceValue)}`);
      onApproved?.(res.item);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function reopen() {
    setBusy(true);
    try {
      const res = await api<{ item: Item }>(`/api/items/${item.id}/reopen`, { method: "POST" });
      onItem(res.item);
      toast("Reopened for editing");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return { price, setPrice, ack, setAck, busy, approve, reopen, needsAck, valid, priceValue };
}

export function ApprovalPanel({ item, approval, disabled, onNext }: { item: Item; approval: ReturnType<typeof useApproval>; disabled?: boolean; onNext?: () => void }) {
  const { price, setPrice, ack, setAck, busy, approve, reopen, needsAck, valid, priceValue } = approval;

  if (item.status === "approved") {
    const changed = item.ai_price_at_approval != null && item.approved_price !== item.ai_price_at_approval;
    return (
      <Card className="border-emerald-200 bg-emerald-50/50 p-4 sm:p-5" data-testid="approved-panel">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800">
              <BadgeCheck className="size-5" aria-hidden /> Approved
            </p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-stone-900" data-testid="approved-price">
              {formatMoney(item.approved_price)}
            </p>
            <p className="mt-0.5 text-xs text-stone-600">
              {item.approved_at ? `on ${formatDate(item.approved_at)}` : null}
              {changed ? ` · AI suggested ${formatMoney(item.ai_price_at_approval)}` : item.ai_price_at_approval != null ? " · matches AI suggestion" : ""}
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={reopen} loading={busy} icon={<RotateCcw className="size-4" aria-hidden />}>
            Reopen
          </Button>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="text-xs text-stone-600">Ready for a price tag. Reopen to make changes.</p>
          {onNext ? (
            <Button size="sm" onClick={onNext} className="hidden sm:inline-flex">
              Next item <ChevronRight className="size-4" aria-hidden />
            </Button>
          ) : null}
        </div>
      </Card>
    );
  }

  const checks = [
    { label: "Item identified", done: Boolean(item.title?.trim() || item.quick_label?.trim()) },
    { label: "Description reviewed", done: !Object.values(item.field_sources).includes("ai") || item.ai_draft == null },
    { label: "Price set", done: valid },
  ];
  const changed = item.suggested_tag_price != null && valid && priceValue !== item.suggested_tag_price;

  return (
    <Card className="p-4 sm:p-5">
      <h2 className="text-[15px] font-semibold text-stone-900">Approve item</h2>
      <div className="mt-3">
        <label htmlFor="approved-price" className="mb-1.5 block text-sm font-medium text-stone-700">
          Tag price
        </label>
        <MoneyInput
          id="approved-price"
          value={price}
          onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))}
          className="h-14 text-2xl font-semibold"
          placeholder="0"
          disabled={disabled}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void approve();
            }
          }}
        />
        {changed ? <p className="mt-1 text-xs text-stone-600">Your price differs from the suggestion ({formatMoney(item.suggested_tag_price)}). Both are saved.</p> : null}
      </div>
      <ul className="mt-4 space-y-1.5 text-sm" aria-label="Review checklist">
        {checks.map((c) => (
          <li key={c.label} className={cn("flex items-center gap-2", c.done ? "text-stone-700" : "text-stone-500")}>
            {c.done ? <Check className="size-4 text-emerald-600" aria-hidden /> : <Circle className="size-4 text-stone-300" aria-hidden />}
            {c.label}
            <span className="sr-only">{c.done ? "(done)" : "(not yet)"}</span>
          </li>
        ))}
        {needsAck ? (
          <li>
            <label className="flex items-start gap-2 text-stone-700">
              <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              <span>
                Missing information acknowledged <span className="text-stone-500">({item.missing_information.length} item{item.missing_information.length === 1 ? "" : "s"})</span>
              </span>
            </label>
          </li>
        ) : null}
      </ul>
      <Button size="lg" className="mt-4 w-full" onClick={approve} loading={busy} disabled={disabled || !valid}>
        Approve Item
      </Button>
    </Card>
  );
}
