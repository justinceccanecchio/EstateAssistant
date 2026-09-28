"use client";

import { useState } from "react";
import { AlertTriangle, Info, Plus, RefreshCw, Search } from "lucide-react";
import { EvidenceMeter } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { researchLinks } from "@/lib/comps/searchLinks";
import { formatMoney, formatRange, formatRelative } from "@/lib/format";
import type { Comparable, Item, PricingRun } from "@/lib/types";
import { AddComparableForm, ComparableCard } from "./comparables";

export function PricingPanel({
  item,
  comparables,
  latestRun,
  externalSources,
  aiProvider,
  onItem,
  onComparables,
  disabled,
}: {
  item: Item;
  comparables: Comparable[];
  latestRun: PricingRun | null;
  externalSources: string[];
  aiProvider: "anthropic" | "mock";
  onItem: (i: Item) => void;
  onComparables: (c: Comparable[]) => void;
  disabled?: boolean;
}) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [stale, setStale] = useState(false);
  const [researchTerm, setResearchTerm] = useState<string | null>(null);

  const usable = comparables.filter((c) => c.included && c.price != null && c.price_type !== "unknown");
  const sold = usable.filter((c) => c.price_type === "sold");
  const asking = usable.filter((c) => c.price_type === "asking");
  const terms = item.search_terms.length ? item.search_terms : item.title ? [item.title] : [];
  const activeTerm = researchTerm ?? terms[0] ?? null;
  const hasSuggestion = item.suggested_tag_price != null;
  const priced = item.evidence_quality != null;

  async function runPricing() {
    setPricing(true);
    try {
      const res = await api<{ item: Item }>(`/api/items/${item.id}/price`, { method: "POST" });
      onItem(res.item);
      setStale(false);
      toast(res.item.suggested_tag_price != null ? `Suggested price: ${formatMoney(res.item.suggested_tag_price)}` : "More comparable information is needed");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setPricing(false);
    }
  }

  const changeComps = (next: Comparable[]) => {
    onComparables(next);
    setStale(true);
  };

  const providerLabel =
    latestRun?.provider === "anthropic" ? "AI analysis of your comparables" : latestRun?.provider === "demo_fixture" ? "Demo fixture" : latestRun ? "Calculated from your comparables" : null;

  return (
    <Card>
      <CardHeader title="Pricing & evidence" as="h2" />
      <div className="space-y-5 p-4 sm:p-5">
        {/* Recommendation */}
        <section aria-label="Price suggestion" className="rounded-xl bg-stone-50 p-4 ring-1 ring-stone-200/70">
          {hasSuggestion ? (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Suggested estate-sale price</p>
                  <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight text-stone-900" data-testid="suggested-price">
                    {formatMoney(item.suggested_tag_price)}
                  </p>
                  <p className="mt-0.5 text-sm text-stone-600">
                    Suggested range <span className="font-medium tabular-nums">{formatRange(item.suggested_low, item.suggested_high)}</span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-stone-500">Evidence quality</p>
                  <EvidenceMeter quality={item.evidence_quality} />
                </div>
              </div>
              {item.pricing_rationale ? (
                <div className="mt-3 border-t border-stone-200 pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Why</p>
                  <p className="mt-1 text-sm leading-relaxed text-stone-700">{item.pricing_rationale}</p>
                </div>
              ) : null}
            </>
          ) : priced ? (
            <div data-testid="insufficient-evidence">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Price suggestion</p>
                <EvidenceMeter quality="insufficient" />
              </div>
              <p className="mt-2 text-[15px] font-medium text-stone-800">More comparable information is needed before a supported price recommendation can be made.</p>
              <p className="mt-1 text-sm text-stone-600">Add a few comparables below, or set your own price when you approve.</p>
            </div>
          ) : (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Price suggestion</p>
              <p className="mt-2 text-sm text-stone-600">
                {item.status === "analyzing" ? "A suggestion will appear after analysis." : "Add comparables, then get a suggestion — or set your own price."}
              </p>
            </div>
          )}

          {item.pricing_warnings.length ? (
            <ul className="mt-3 space-y-1.5" aria-label="Evidence warnings">
              {item.pricing_warnings.map((w) => (
                <li key={w} className="flex items-start gap-2 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                  {w}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              variant={stale || (!priced && usable.length) ? "primary" : "secondary"}
              size="sm"
              onClick={runPricing}
              loading={pricing}
              disabled={disabled}
              icon={<RefreshCw className="size-4" aria-hidden />}
            >
              {priced ? "Update suggestion" : "Get price suggestion"}
            </Button>
            {stale ? <span className="text-xs font-medium text-amber-700">Comparables changed</span> : null}
            {providerLabel && latestRun ? (
              <span className="text-xs text-stone-500">
                {providerLabel} · {formatRelative(latestRun.created_at)}
              </span>
            ) : null}
          </div>
          {pricing && aiProvider === "anthropic" && usable.length ? <p className="mt-2 text-xs text-stone-500">Weighing your comparables — this can take up to a minute.</p> : null}
        </section>

        {/* Comparables */}
        <section aria-labelledby="comps-heading">
          <div className="flex items-center justify-between gap-2">
            <h3 id="comps-heading" className="text-sm font-semibold text-stone-900">
              Comparables{" "}
              <span className="font-normal text-stone-500">
                ({sold.length} sold · {asking.length} asking{comparables.length - usable.length ? ` · ${comparables.length - usable.length} not used` : ""})
              </span>
            </h3>
            {!adding ? (
              <Button size="sm" variant="secondary" onClick={() => setAdding(true)} disabled={disabled} icon={<Plus className="size-4" aria-hidden />}>
                Add Comparable
              </Button>
            ) : null}
          </div>
          {sold.length === 0 && usable.length > 0 ? (
            <p className="mt-2 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              No verified sold prices yet. Asking prices show what sellers hope to get, not what items sell for.
            </p>
          ) : null}

          {adding ? (
            <div className="mt-3">
              <AddComparableForm itemId={item.id} defaultTitle={item.title ?? ""} onAdded={(c) => changeComps([...comparables, c])} onCancel={() => setAdding(false)} />
            </div>
          ) : null}

          {comparables.length ? (
            <ul className="mt-3 space-y-2">
              {comparables.map((c) => (
                <ComparableCard
                  key={c.id}
                  comp={c}
                  itemId={item.id}
                  disabled={disabled}
                  onChange={(u) => changeComps(comparables.map((x) => (x.id === u.id ? u : x)))}
                  onDelete={(id) => changeComps(comparables.filter((x) => x.id !== id))}
                />
              ))}
            </ul>
          ) : !adding ? (
            <p className="mt-2 text-sm text-stone-500">No comparables yet. Research below, then add what you find.</p>
          ) : null}
        </section>

        {/* Research helpers */}
        <section aria-labelledby="research-heading" className="rounded-lg border border-stone-200 p-3">
          <h3 id="research-heading" className="text-sm font-semibold text-stone-900">
            Research
          </h3>
          {terms.length ? (
            <>
              <p className="mt-1 text-xs text-stone-500">Suggested searches — opens in your browser. Add anything useful as a comparable.</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {terms.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setResearchTerm(t)}
                    aria-pressed={t === activeTerm}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${t === activeTerm ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-stone-700 ring-stone-300 hover:bg-stone-50"}`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {activeTerm ? (
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {researchLinks(activeTerm).map((l) => (
                    <a
                      key={l.label}
                      href={l.href}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="flex flex-col rounded-md border border-stone-200 px-2.5 py-2 text-xs hover:bg-stone-50"
                    >
                      <span className="font-medium text-stone-800">{l.label} ↗</span>
                      <span className="text-stone-500">{l.note}</span>
                    </a>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <p className="mt-1 text-xs text-stone-500">Search suggestions appear after analysis.</p>
          )}
          {externalSources.length ? (
            <Button
              size="sm"
              variant="secondary"
              className="mt-3"
              loading={searching}
              disabled={disabled}
              icon={<Search className="size-4" aria-hidden />}
              onClick={async () => {
                setSearching(true);
                try {
                  const res = await api<{ added: number; providers: { name: string; error: string | null }[] }>(`/api/items/${item.id}/comparables/search`, {
                    method: "POST",
                    json: { terms: activeTerm ? [activeTerm] : undefined },
                  });
                  const errors = res.providers.filter((p) => p.error);
                  if (errors.length) toast(errors.map((e) => `${e.name}: ${e.error}`).join(" "), "error");
                  else toast(res.added ? `Found ${res.added} new comparable${res.added === 1 ? "" : "s"}` : "No new comparables found");
                  const fresh = await api<{ comparables: Comparable[] }>(`/api/items/${item.id}`);
                  changeComps(fresh.comparables);
                } catch (e) {
                  toast((e as Error).message, "error");
                } finally {
                  setSearching(false);
                }
              }}
            >
              Search {externalSources.join(" & ")}
            </Button>
          ) : (
            <p className="mt-3 text-xs text-stone-500">Automatic marketplace search isn&apos;t connected. See Settings for what&apos;s available.</p>
          )}
        </section>
      </div>
    </Card>
  );
}
