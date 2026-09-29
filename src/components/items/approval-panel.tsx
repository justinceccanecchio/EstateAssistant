"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, BadgeCheck, ChevronRight, Printer, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MoneyInput } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { approvalChecks, blockingChecks, missingAcknowledgements, parsePrice, type ApprovalCheck } from "@/lib/approval";
import { api, ApiError } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { formatDate, formatMoney } from "@/lib/format";
import type { Item } from "@/lib/types";

/**
 * Approval state shared by the item page and its phone action bar. Uses the
 * same policy the server enforces (lib/approval.ts).
 */
export function useApproval({
  item,
  priceText,
  pricingStale,
  beforeApprove,
  onApproved,
}: {
  item: Item;
  priceText: string;
  pricingStale: boolean;
  /** Save pending edits first; resolve false to abort. */
  beforeApprove: () => Promise<boolean>;
  onApproved: (item: Item, opts: { next: boolean }) => void;
}) {
  const toast = useToast();
  const [acked, setAcked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(false);
  const price = parsePrice(priceText);
  const checks = approvalChecks(item, { price, pricingStale });
  const blocking = blockingChecks(checks);
  const needAck = missingAcknowledgements(checks, acked);

  function toggle(id: string, on: boolean) {
    setAcked((a) => (on ? [...a, id] : a.filter((x) => x !== id)));
    setError(null);
  }

  async function approve(next: boolean) {
    setError(null);
    if (blocking.length) {
      setError(blocking.map((b) => b.label).join(" "));
      setHighlight(true);
      return false;
    }
    if (needAck.length) {
      setError(`Confirm ${needAck.length === 1 ? "the check" : "the checks"} above to approve.`);
      setHighlight(true);
      document.getElementById(`ack-${needAck[0].id}`)?.focus();
      return false;
    }
    setBusy(true);
    try {
      if (!(await beforeApprove())) {
        setError("Your latest edits couldn't be saved, so the item wasn't approved. Retry saving first.");
        return false;
      }
      const res = await api<{ item: Item }>(`/api/items/${item.id}/approve`, {
        method: "POST",
        json: { approved_price: price, acknowledged: acked },
      });
      setAcked([]);
      setHighlight(false);
      toast(`Approved at ${formatMoney(price)}`);
      onApproved(res.item, { next });
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Approval failed. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { price, checks, blocking, needAck, acked, toggle, approve, busy, error, highlight };
}

export type Approval = ReturnType<typeof useApproval>;

export function ChecksList({ checks, acked, onToggle, highlight, idPrefix = "ack" }: { checks: ApprovalCheck[]; acked: string[]; onToggle: (id: string, on: boolean) => void; highlight?: boolean; idPrefix?: string }) {
  const visible = checks.filter((c) => c.kind === "ack");
  if (!visible.length) return null;
  return (
    <fieldset className={cn("space-y-2 rounded-lg border p-3", highlight && visible.some((c) => !acked.includes(c.id)) ? "border-amber-400 bg-amber-50" : "border-stone-200")}>
      <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Before approving</legend>
      {visible.map((c) => (
        <div key={c.id}>
          <p className="flex items-start gap-1.5 text-sm font-medium text-stone-800">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
            {c.label}
          </p>
          {c.detail?.length ? (
            <ul className="mt-1 list-disc space-y-0.5 pl-10 text-sm text-stone-600">
              {c.detail.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          ) : null}
          <label className="mt-1.5 flex min-h-11 items-center gap-2.5 pl-5 text-sm text-stone-700">
            <input id={`${idPrefix}-${c.id}`} type="checkbox" className="size-5 accent-brand-600" checked={acked.includes(c.id)} onChange={(e) => onToggle(c.id, e.target.checked)} />
            {c.ackLabel}
          </label>
        </div>
      ))}
    </fieldset>
  );
}

export function ApprovalPanel({
  item,
  approval,
  priceText,
  onPriceChange,
  suggestionUsable,
  saleId,
  onReopen,
  onNext,
  locked,
}: {
  item: Item;
  approval: Approval;
  priceText: string;
  onPriceChange: (v: string) => void;
  suggestionUsable: boolean;
  saleId: string;
  onReopen: () => Promise<void>;
  onNext?: () => void;
  locked?: boolean;
}) {
  const [reopening, setReopening] = useState(false);

  if (item.status === "approved") {
    const rec = item.approval_record;
    return (
      <Card className="border-emerald-200 bg-emerald-50/50 p-4 sm:p-5" data-testid="approved-panel">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800">
          <BadgeCheck className="size-5" aria-hidden /> Approved
        </p>
        <p className="mt-1 text-3xl font-semibold tabular-nums text-stone-900" data-testid="approved-price">
          {formatMoney(item.approved_price)}
        </p>
        <p className="mt-0.5 text-xs text-stone-600">
          {item.quantity > 1 ? `Price for the whole set of ${item.quantity} · ` : ""}
          {rec?.price_basis === "operator" ? "Operator-set price" : "Matches the suggestion"}
          {item.ai_price_at_approval != null && item.approved_price !== item.ai_price_at_approval ? ` · AI suggested ${formatMoney(item.ai_price_at_approval)}` : ""}
          {item.approved_at ? ` · ${formatDate(item.approved_at)}` : ""}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {onNext ? (
            <Button onClick={onNext}>
              Next item <ChevronRight className="size-4" aria-hidden />
            </Button>
          ) : null}
          <Link
            href={`/sales/${saleId}/tags?items=${item.id}`}
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 text-sm font-medium text-stone-800 shadow-sm hover:bg-stone-50"
          >
            <Printer className="size-4" aria-hidden /> Print tag
          </Link>
          <Button
            variant="ghost"
            loading={reopening}
            onClick={async () => {
              setReopening(true);
              await onReopen();
              setReopening(false);
            }}
            icon={<RotateCcw className="size-4" aria-hidden />}
          >
            Reopen to edit
          </Button>
        </div>
      </Card>
    );
  }

  const lot = item.quantity > 1;
  const differs = suggestionUsable && approval.price != null && approval.price !== item.suggested_tag_price;
  return (
    <Card className="p-4 sm:p-5" id="set-price">
      <h2 className="text-[15px] font-semibold text-stone-900">Set price</h2>
      <div className="mt-3">
        <label htmlFor="approved-price" className="mb-1.5 block text-sm font-medium text-stone-700">
          {lot ? `Tag price for the whole set of ${item.quantity}` : "Tag price"}
        </label>
        <MoneyInput
          id="approved-price"
          value={priceText}
          onChange={(e) => onPriceChange(e.target.value.replace(/[^0-9.]/g, ""))}
          className="h-14 text-2xl font-semibold"
          placeholder="0"
          disabled={locked}
          aria-describedby="price-help"
          aria-invalid={approval.blocking.some((b) => b.id === "price") && approval.highlight}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void approval.approve(true);
            }
          }}
        />
        <p id="price-help" className="mt-1 text-xs text-stone-600">
          {!suggestionUsable && approval.price != null
            ? "Your own price (no current suggestion). It's saved as you type."
            : differs
              ? `You changed the suggestion (${formatMoney(item.suggested_tag_price)}). Both are kept.`
              : suggestionUsable
                ? "Prefilled with the suggestion — change it if you like."
                : "Saved as you type. Research is optional."}
        </p>
      </div>
      <div className="mt-4">
        <ChecksList checks={approval.checks} acked={approval.acked} onToggle={approval.toggle} highlight={approval.highlight} />
      </div>
      {approval.error ? (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {approval.error}
        </p>
      ) : null}
      <div className="mt-4 flex flex-col gap-2">
        <Button size="lg" className="w-full" onClick={() => approval.approve(true)} loading={approval.busy} disabled={locked}>
          Approve &amp; next
        </Button>
        <Button variant="ghost" size="sm" onClick={() => approval.approve(false)} disabled={locked || approval.busy}>
          Approve and stay here
        </Button>
      </div>
      <p className="mt-2 text-xs text-stone-500">Approving confirms the title, description and price shown on this page.</p>
    </Card>
  );
}
