"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import type { InventoryFilters } from "@/lib/inventory-filters";

export type BulkTarget = { ids: string[]; count: number } | { filter: InventoryFilters; count: number };

type Action = "" | "approve" | "analyze" | "pricing_rule" | "set_category" | "set_room" | "assign";

interface BulkResult {
  affected: number;
  skipped: { item_number: number; reason: string }[];
  message: string;
}

export function BulkBar({
  saleId,
  target,
  categories,
  rooms,
  members,
  onDone,
  onRefresh,
  onClear,
}: {
  saleId: string;
  target: BulkTarget;
  categories: string[];
  rooms: string[];
  members: { id: string; name: string }[];
  onDone: () => void;
  onRefresh: () => void;
  onClear: () => void;
}) {
  const toast = useToast();
  const [action, setAction] = useState<Action>("");
  const [value, setValue] = useState("");
  const [rule, setRule] = useState<"accept_suggested" | "adjust_pct" | "round">("accept_suggested");
  const [pct, setPct] = useState("-10");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function apply() {
    if (!action) return;
    if (target.count > 50 && !confirm(`Apply to ${target.count.toLocaleString()} items?`)) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const body = {
        ...("ids" in target ? { ids: target.ids } : { filter: target.filter }),
        action,
        value: action === "assign" ? value || null : value,
        rule: action === "pricing_rule" ? { kind: rule, pct: Number(pct) } : undefined,
      };
      const res = await api<BulkResult>(`/api/sales/${saleId}/bulk`, { method: "POST", json: body });
      setResult(res);
      toast(res.message);
      // Keep the bar open when something was skipped, so the reasons stay visible.
      if (!res.skipped.length) {
        setAction("");
        onDone();
      } else onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur" data-testid="bulk-bar">
      <div className="mx-auto flex max-w-7xl flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-stone-900">{target.count.toLocaleString()} selected</span>
          <label htmlFor="bulk-action" className="sr-only">
            Bulk action
          </label>
          <Select id="bulk-action" value={action} onChange={(e) => (setAction(e.target.value as Action), setValue(""), setResult(null))} className="h-10 w-auto! min-w-44 text-sm">
            <option value="">Choose an action…</option>
            <option value="approve">Approve (items that pass checks)</option>
            <option value="pricing_rule">Apply a pricing rule</option>
            <option value="analyze">Analyze photos</option>
            <option value="set_category">Set category</option>
            <option value="set_room">Set room</option>
            <option value="assign">Assign to…</option>
          </Select>
          {action === "set_category" ? (
            <>
              <Input list="bulk-categories" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Category" aria-label="Category" className="h-10 w-48! text-sm" />
              <datalist id="bulk-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </>
          ) : null}
          {action === "set_room" ? (
            <>
              <Input list="bulk-rooms" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Room" aria-label="Room" className="h-10 w-40! text-sm" />
              <datalist id="bulk-rooms">
                {rooms.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </>
          ) : null}
          {action === "assign" ? (
            <Select value={value} onChange={(e) => setValue(e.target.value)} aria-label="Team member" className="h-10 w-auto! text-sm">
              <option value="">Nobody (unassign)</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          ) : null}
          {action === "pricing_rule" ? (
            <>
              <Select value={rule} onChange={(e) => setRule(e.target.value as typeof rule)} aria-label="Pricing rule" className="h-10 w-auto! text-sm">
                <option value="accept_suggested">Use the current suggestion as the draft price</option>
                <option value="adjust_pct">Adjust draft/suggested price by %</option>
                <option value="round">Round draft prices to tag-friendly amounts</option>
              </Select>
              {rule === "adjust_pct" ? <Input type="number" value={pct} onChange={(e) => setPct(e.target.value)} aria-label="Percent change" className="h-10 w-24! text-sm" /> : null}
            </>
          ) : null}
          <Button size="sm" onClick={apply} loading={busy} disabled={!action || ((action === "set_category" || action === "set_room") && !value.trim())}>
            Apply
          </Button>
          <button type="button" onClick={onClear} className="ml-auto grid size-9 place-items-center rounded-lg text-stone-500 hover:bg-stone-100" aria-label="Clear selection">
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {action === "approve" ? (
          <p className="text-xs text-stone-600">Only items with a price and nothing to confirm are approved. Items with open checks, specialist flags or outdated suggestions are skipped so someone can look at them.</p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {result?.skipped.length ? (
          <details className="text-sm text-stone-700" data-testid="bulk-skipped">
            <summary className="cursor-pointer">
              {result.skipped.length} skipped — see why
            </summary>
            <ul className="mt-1 max-h-32 overflow-y-auto text-xs">
              {result.skipped.slice(0, 200).map((s) => (
                <li key={s.item_number}>
                  #{String(s.item_number).padStart(3, "0")}: {s.reason}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </div>
  );
}
