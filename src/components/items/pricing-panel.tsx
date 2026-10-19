"use client";

import type { AiProviderKind } from "@/lib/env";
import { useState } from "react";
import { AlertTriangle, History, Info, Plus, RefreshCw, Search } from "lucide-react";
import { EvidenceMeter } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { researchLinks } from "@/lib/comps/searchLinks";
import { formatMoney, formatRange, formatRelative } from "@/lib/format";
import { assessComparable, PRICING_ASSUMPTIONS } from "@/lib/pricing/engine";
import type { Comparable, Item, PricingRun } from "@/lib/types";
import { ComparableCard, ComparableForm } from "./comparables";

export function PricingPanel({
  item,
  comparables,
  latestRun,
  stale,
  staleChanges,
  externalSources,
  aiProvider,
  onItem,
  onComparables,
  beforePricing,
  locked,
  busy,
}: {
  item: Item;
  comparables: Comparable[];
  latestRun: PricingRun | null;
  stale: boolean;
  staleChanges: string[];
  externalSources: string[];
  aiProvider: AiProviderKind;
  onItem: (i: Item) => void;
  onComparables: (c: Comparable[]) => void;
  /** Save pending edits before pricing so the suggestion uses them. */
  beforePricing: () => Promise<boolean>;
  locked?: boolean;
  busy?: boolean;
}) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [searching, setSearching] = useState(false);
  const defaultQuery = item.search_terms[0] ?? item.title ?? item.quick_label ?? "";
  const [query, setQuery] = useState(defaultQuery);
  const [touchedQuery, setTouchedQuery] = useState(false);
  const [lastDefault, setLastDefault] = useState(defaultQuery);
  if (!touchedQuery && lastDefault !== defaultQuery) {
    setLastDefault(defaultQuery);
    setQuery(defaultQuery);
  }

  const assessed = comparables.map((c) => ({ c, a: assessComparable(c) }));
  const usable = assessed.filter((x) => x.a.usable);
  const soldCount = usable.filter((x) => x.a.kind === "sold").length;
  const selected = comparables.filter((c) => c.included);
  const candidates = comparables.filter((c) => !c.included);
  const hasSuggestion = item.suggested_tag_price != null;
  const priced = item.evidence_quality != null;
  const runUsage = !stale && latestRun ? new Map(latestRun.evidence.map((e) => [e.id, e])) : null;
  const differences = !stale ? (latestRun?.output?.important_differences ?? []) : [];

  async function runPricing() {
    setPricing(true);
    try {
      if (!(await beforePricing())) throw new Error("Your latest edits couldn't be saved. Retry saving, then update the suggestion.");
      const res = await api<{ item: Item }>(`/api/items/${item.id}/price`, { method: "POST" });
      onItem(res.item);
      toast(res.item.suggested_tag_price != null ? `Suggested price: ${formatMoney(res.item.suggested_tag_price)}` : "More comparable information is needed");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setPricing(false);
    }
  }

  const providerLabel =
    latestRun?.provider === "anthropic" ? "AI review of your comparables" : latestRun?.provider === "demo_fixture" ? "Demo fixture" : latestRun ? "Calculated from your comparables" : null;

  return (
    <Card>
      <CardHeader title="Pricing research" as="h2" description="Comparables and the suggestion they support." />
      <div className="space-y-5 p-4 sm:p-5">
        <section aria-label="Price suggestion" className="rounded-xl bg-stone-50 p-4 ring-1 ring-stone-200/70">
          {stale && priced ? (
            <div className="mb-3 flex items-start gap-2 rounded-lg bg-amber-100/70 px-3 py-2 text-sm text-amber-950" data-testid="suggestion-outdated">
              <History className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>
                <span className="font-semibold">Out of date.</span> {staleChanges.length ? `${staleChanges.join(", ")} changed` : "The item or its comparables changed"} since this suggestion
                was made. Update it, or set your own price.
              </p>
            </div>
          ) : null}
          {hasSuggestion ? (
            <div className={stale ? "opacity-60" : undefined}>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-stone-500">{stale ? "Previous suggestion" : "Suggested estate-sale price"}</p>
                  <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight text-stone-900" data-testid="suggested-price">
                    {formatMoney(item.suggested_tag_price)}
                  </p>
                  <p className="mt-0.5 text-sm text-stone-600">
                    Range <span className="font-medium tabular-nums">{formatRange(item.suggested_low, item.suggested_high)}</span>
                    {item.quantity > 1 ? ` · for the whole set of ${item.quantity}` : ""}
                  </p>
                </div>
                <EvidenceMeter quality={item.evidence_quality} />
              </div>
              {item.pricing_rationale ? (
                <div className="mt-3 border-t border-stone-200 pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Why</p>
                  <p className="mt-1 text-sm leading-relaxed text-stone-700">{item.pricing_rationale}</p>
                </div>
              ) : null}
              {differences.length ? (
                <div className="mt-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Differences considered</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-stone-700">
                    {differences.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : priced ? (
            <div data-testid="insufficient-evidence">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Price suggestion</p>
                <EvidenceMeter quality="insufficient" />
              </div>
              <p className="mt-2 text-[15px] font-medium text-stone-800">More comparable information is needed before a supported price recommendation can be made.</p>
              <p className="mt-1 text-sm text-stone-600">Add comparables below, or set your own price — research isn&apos;t required.</p>
            </div>
          ) : (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Price suggestion</p>
              <p className="mt-2 text-sm text-stone-600">
                {item.status === "analyzing" ? "A suggestion will appear after analysis." : "Add comparables for a suggestion, or set your own price."}
              </p>
            </div>
          )}

          {item.pricing_warnings.length && !stale ? (
            <ul className="mt-3 space-y-1.5" aria-label="Evidence warnings">
              {item.pricing_warnings.map((w) => (
                <li key={w} className="flex items-start gap-2 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                  {w}
                </li>
              ))}
            </ul>
          ) : null}

          {!locked ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                variant={stale || (!priced && usable.length) ? "primary" : "secondary"}
                size="sm"
                className="h-10"
                onClick={runPricing}
                loading={pricing}
                disabled={busy}
                icon={<RefreshCw className="size-4" aria-hidden />}
              >
                {priced ? "Update suggestion" : "Get suggestion"}
              </Button>
              {providerLabel && latestRun ? (
                <span className="text-xs text-stone-500">
                  {providerLabel} · {formatRelative(latestRun.created_at)}
                </span>
              ) : null}
            </div>
          ) : null}
          {pricing && (aiProvider === "anthropic" || aiProvider === "qwen") && usable.length ? <p className="mt-2 text-xs text-stone-500">Weighing your comparables — this can take up to a minute.</p> : null}
          <details className="mt-3 text-xs text-stone-600">
            <summary className="cursor-pointer font-medium text-stone-700">How this is calculated</summary>
            <p className="mt-1">These are prototype assumptions, not validated market data:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {PRICING_ASSUMPTIONS.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </details>
        </section>

        <section aria-labelledby="comps-heading">
          <div className="flex items-center justify-between gap-2">
            <h3 id="comps-heading" className="text-sm font-semibold text-stone-900">
              Comparables{" "}
              <span className="font-normal text-stone-500" data-testid="comp-counts">
                ({soldCount} sold · {usable.length - soldCount} asking used)
              </span>
            </h3>
            {!adding && !locked ? (
              <Button size="sm" variant="secondary" className="h-10" onClick={() => setAdding(true)} icon={<Plus className="size-4" aria-hidden />}>
                Add comparable
              </Button>
            ) : null}
          </div>
          {soldCount === 0 && usable.length > 0 ? (
            <p className="mt-2 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              No sold prices yet. Asking prices show what sellers hope to get, not what items sell for.
            </p>
          ) : null}

          {adding ? (
            <div className="mt-3">
              <ComparableForm itemId={item.id} defaultTitle={item.title ?? item.quick_label ?? ""} onSaved={(c) => onComparables([...comparables, c])} onCancel={() => setAdding(false)} />
            </div>
          ) : null}

          {selected.length ? (
            <ul className="mt-3 space-y-2" aria-label="Selected comparables">
              {selected.map((c) => (
                <ComparableCard
                  key={c.id}
                  comp={c}
                  itemId={item.id}
                  locked={locked}
                  usage={runUsage?.get(c.id) ?? null}
                  onChange={(u) => onComparables(comparables.map((x) => (x.id === u.id ? u : x)))}
                  onDelete={(id) => onComparables(comparables.filter((x) => x.id !== id))}
                />
              ))}
            </ul>
          ) : !adding ? (
            <p className="mt-2 text-sm text-stone-500">None selected yet.</p>
          ) : null}

          {candidates.length ? (
            <details className="mt-3" open={candidates.some((c) => c.source_type !== "manual")}>
              <summary className="flex min-h-10 cursor-pointer items-center text-sm font-medium text-stone-800">
                Candidates to check ({candidates.length}) — not used until you select them
              </summary>
              <p className="mb-2 text-xs text-stone-500">Compare model, condition, accessories and quantity before selecting. Search rank alone isn&apos;t a match.</p>
              <ul className="space-y-2" aria-label="Candidate comparables">
                {candidates.map((c) => (
                  <ComparableCard
                    key={c.id}
                    comp={c}
                    itemId={item.id}
                    locked={locked}
                    usage={null}
                    onChange={(u) => onComparables(comparables.map((x) => (x.id === u.id ? u : x)))}
                    onDelete={(id) => onComparables(comparables.filter((x) => x.id !== id))}
                  />
                ))}
              </ul>
            </details>
          ) : null}
        </section>

        {!locked ? (
          <section aria-labelledby="research-heading" className="rounded-lg border border-stone-200 p-3">
            <h3 id="research-heading" className="text-sm font-semibold text-stone-900">
              Research
            </h3>
            <label htmlFor="research-query" className="mt-2 block text-xs font-medium text-stone-600">
              Search for
            </label>
            <Input
              id="research-query"
              value={query}
              onChange={(e) => {
                setTouchedQuery(true);
                setQuery(e.target.value);
              }}
              placeholder="e.g. brass table lamp"
              className="mt-1 h-10"
            />
            {item.search_terms.length ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {item.search_terms.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setTouchedQuery(true);
                      setQuery(t);
                    }}
                    className="min-h-8 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-stone-700 ring-1 ring-inset ring-stone-300 hover:bg-stone-50"
                  >
                    {t}
                  </button>
                ))}
              </div>
            ) : null}
            {query.trim() ? (
              <>
                <p className="mt-2 text-xs text-stone-500">Opens in your browser. Add anything useful as a comparable.</p>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  {researchLinks(query).map((l) => (
                    <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer nofollow" className="flex min-h-11 flex-col justify-center rounded-md border border-stone-200 px-2.5 py-1.5 text-xs hover:bg-stone-50">
                      <span className="font-medium text-stone-800">{l.label} ↗</span>
                      <span className="text-stone-500">{l.note}</span>
                    </a>
                  ))}
                </div>
              </>
            ) : null}
            {externalSources.length ? (
              <Button
                size="sm"
                variant="secondary"
                className="mt-3 h-10"
                loading={searching}
                disabled={!query.trim() || busy}
                icon={<Search className="size-4" aria-hidden />}
                onClick={async () => {
                  setSearching(true);
                  try {
                    const res = await api<{ added: number; providers: { name: string; error: string | null }[] }>(`/api/items/${item.id}/comparables/search`, {
                      method: "POST",
                      json: { terms: [query.trim()] },
                    });
                    const errors = res.providers.filter((p) => p.error);
                    if (errors.length) toast(errors.map((e) => `${e.name}: ${e.error}`).join(" "), "error");
                    else toast(res.added ? `Found ${res.added} candidate${res.added === 1 ? "" : "s"} to check` : "No new listings found");
                    const fresh = await api<{ comparables: Comparable[] }>(`/api/items/${item.id}`);
                    onComparables(fresh.comparables);
                  } catch (e) {
                    toast((e as Error).message, "error");
                  } finally {
                    setSearching(false);
                  }
                }}
              >
                Search {externalSources.join(" & ")}
              </Button>
            ) : null}
          </section>
        ) : (
          <p className="text-xs text-stone-500">Approved items are locked. Reopen the item to change comparables or pricing.</p>
        )}
      </div>
    </Card>
  );
}
