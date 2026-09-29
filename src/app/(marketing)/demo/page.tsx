import Link from "next/link";
import { AlertTriangle, CheckCircle2, Search } from "lucide-react";
import { DEFAULT_ASSUMPTIONS, DEFAULT_COMMISSION_PCT } from "@/config/estimates";
import { OVERAGE, PLANS, PUBLIC_PLANS, TRIAL_DAYS } from "@/config/plans";
import { CostCalculator } from "@/components/marketing/cost-calculator";
import { TryDemoButton } from "@/components/marketing/try-demo";
import { ButtonLink } from "@/components/ui/button";
import { isDemoMode } from "@/lib/env";
import { computeEstimate, resolveAssumptions, type EstimateItem } from "@/lib/estimates";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "See how it works", description: "A step-by-step look at EstateAssistant, with a cost calculator." };

/** Sample items for the illustrated walkthrough (demo pictures; prices are illustrative). */
const SAMPLE: { img: string; title: string; category: string; price: number; count?: number }[] = [
  { img: "table-1", title: "Oak dining table", category: "Furniture", price: 220 },
  { img: "chairs-1", title: "Set of 6 dining chairs", category: "Furniture", price: 160 },
  { img: "painting-1", title: "Framed oil painting", category: "Art & Decor", price: 180 },
  { img: "mixer-1", title: "Stand mixer", category: "Small Appliances", price: 120 },
  { img: "lamp-1", title: "Brass table lamp", category: "Lighting", price: 45 },
  { img: "drill-1", title: "Cordless drill", category: "Tools & Hardware", price: 45 },
  { img: "ceramics-1", title: "Porcelain vase", category: "Glassware & Ceramics", price: 35 },
  { img: "utensils-1", title: "Kitchen utensils (about 40 pieces)", category: "Kitchen & Dining", price: 3, count: 40 },
];

function sampleEstimate() {
  const items: EstimateItem[] = SAMPLE.map((s, i) => ({
    id: String(i),
    category: s.category,
    location: null,
    status: "approved",
    approved_price: s.price,
    draft_price: null,
    suggested_tag_price: s.price,
    represents_count: s.count ?? 1,
    sell_status: "available",
  }));
  return computeEstimate({
    items,
    rough: [{ category: "Collectibles", count: 150, low_each: 2, high_each: 8 }],
    assumptions: resolveAssumptions(DEFAULT_ASSUMPTIONS),
    commissionPct: DEFAULT_COMMISSION_PCT,
    fees: [{ label: "Advertising", amount: 150 }],
  });
}

export default function DemoPage() {
  const demo = isDemoMode();
  const est = sampleEstimate();
  const max = est.gross.high || 1;

  return (
    <div className="pb-16">
      <section className="mx-auto w-full max-w-6xl px-4 pb-10 pt-14 sm:px-6">
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-700">See how it works</p>
        <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight text-stone-900 sm:text-5xl">From a house full of things to a settled sale</h1>
        <p className="mt-4 max-w-2xl text-lg text-stone-600">Six steps, shown below with sample screens. Then work out what it would cost your company.</p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-start">
          {demo ? <TryDemoButton label="Try the live demo company" /> : <ButtonLink href="/signup" size="lg">Start a {TRIAL_DAYS}-day free trial</ButtonLink>}
          <ButtonLink href="#cost" size="lg" variant="secondary">
            What will it cost?
          </ButtonLink>
        </div>
        {demo ? <p className="mt-3 text-sm text-stone-500">The demo company has a finished sale, a 2,000-item sale and a walkthrough estimate to click around in. It&apos;s all sample data.</p> : null}
        <nav aria-label="Steps" className="mt-8 flex flex-wrap gap-2 text-sm">
          {["Import", "AI drafts", "Bulk review", "Estimate", "Sale day", "Settle up"].map((s, i) => (
            <a key={s} href={`#step-${i + 1}`} className="rounded-full border border-stone-300 bg-white px-3 py-1.5 text-stone-700 hover:border-brand-500">
              {i + 1}. {s}
            </a>
          ))}
        </nav>
      </section>

      <Step n={1} title="Photograph the house—or import a whole folder" text="Walk through with a phone, or drop in hundreds of photos from a camera. Photos taken seconds apart are grouped into one item automatically, and you can merge or split groups before anything is analyzed.">
        <Screen label="Import photos">
          <p className="text-xs font-medium text-stone-500">312 photos · grouped into 118 items by time taken</p>
          <div className="mt-3 space-y-3">
            {[
              { imgs: ["table-1", "table-2"], t: "10:02:14–10:02:31", n: "Item 1" },
              { imgs: ["chairs-1", "chairs-2"], t: "10:03:05–10:03:12", n: "Item 2" },
              { imgs: ["mixer-1", "mixer-2", "mixer-3"], t: "10:05:40–10:06:02", n: "Item 3" },
            ].map((g, gi) => (
              <div key={g.n} className={`rounded-lg border-2 p-2 ${["border-brand-200", "border-amber-200", "border-sky-200"][gi]}`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-stone-800">{g.n}</span>
                  <span className="text-stone-500">{g.t}</span>
                </div>
                <div className="mt-1.5 flex gap-1.5">
                  {g.imgs.map((i) => (
                    <Img key={i} name={i} className="size-16 rounded-md" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Screen>
      </Step>

      <Step n={2} flip title="AI drafts every item, with its evidence" text="Each item gets a title, category, condition notes and a suggested price range backed by comparable sales—including what sold at your own past sales. When there isn't enough evidence, it says so instead of guessing.">
        <Screen label="Item #0042">
          <div className="flex gap-4">
            <Img name="lamp-1" className="size-32 shrink-0 rounded-lg" />
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-stone-900">Brass table lamp with pleated shade</p>
              <p className="text-xs text-stone-500">Lighting · Living Room · good condition</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-stone-900">$45</p>
              <p className="text-xs text-stone-600">Suggested range $35–$50</p>
              <p className="mt-1 inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-800">Moderate evidence · 3 sold, 1 from your past sales</p>
            </div>
          </div>
          <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
            <AlertTriangle className="size-3.5" aria-hidden /> 1 thing to check: does it turn on?
          </p>
        </Screen>
      </Step>

      <Step n={3} title="Review hundreds of items at once" text="Filter by room or category, apply pricing rules (round to tag-friendly prices, adjust by a percentage) and approve in bulk. Anything with an open question or a specialist flag is set aside for a person to look at.">
        <Screen label="Whitmore Manor · 2,000 items">
          <div className="space-y-1.5 text-sm">
            {SAMPLE.slice(0, 5).map((s, i) => (
              <div key={s.img} className="flex items-center gap-2 rounded-md border border-stone-100 px-2 py-1.5">
                <input type="checkbox" readOnly checked={i !== 3} className="size-4 accent-brand-600" aria-label={`Select ${s.title}`} tabIndex={-1} />
                <Img name={s.img} className="size-8 rounded" />
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                <span className="tabular-nums text-stone-700">{formatMoney(s.price)}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-stone-900 px-3 py-2 text-xs text-white">
            <span>212 selected</span>
            <span className="rounded bg-white/15 px-2 py-1">Approved 198 · 14 need a closer look</span>
          </div>
        </Screen>
      </Step>

      <Step n={4} flip title="Show the family what the sale could bring in" text={`Estimates are ranges, built from sell-through by category and day-by-day discounts. Your commission (${DEFAULT_COMMISSION_PCT}% here) and fees come off to show the client's net. Hand them a printable report with the assumptions spelled out.`}>
        <Screen label="Sale estimate (sample)">
          <div className="space-y-2 text-sm">
            {(["low", "expected", "high"] as const).map((k) => (
              <div key={k}>
                <div className="flex justify-between text-xs text-stone-600">
                  <span className="capitalize">{k}</span>
                  <span className="font-semibold tabular-nums text-stone-900">{formatMoney(est.gross[k])}</span>
                </div>
                <div className="mt-1 h-2.5 rounded-full bg-stone-100">
                  <div className={`h-full rounded-full ${k === "expected" ? "bg-brand-600" : "bg-brand-200"}`} style={{ width: `${(est.gross[k] / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg bg-stone-50 p-2">
              <dt className="text-stone-500">Expected sales</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-stone-900">{formatMoney(est.gross.expected)}</dd>
            </div>
            <div className="rounded-lg bg-stone-50 p-2">
              <dt className="text-stone-500">Commission + fees</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-stone-900">{formatMoney(est.commission.expected + est.fees)}</dd>
            </div>
            <div className="rounded-lg bg-brand-50 p-2">
              <dt className="text-brand-800">Client&apos;s net</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-stone-900">{formatMoney(est.net.expected)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[11px] leading-snug text-stone-500">
            Sample: the {SAMPLE.length} items pictured here plus a walkthrough guess of about 150 collectibles at $2–$8 each. Day 1 full price, day 2 {Math.round(est.assumptions.day_discounts[1] * 100)}% off, day 3 {Math.round(est.assumptions.day_discounts[2] * 100)}% off. Not a guarantee.
          </p>
        </Screen>
      </Step>

      <Step n={5} title="Sell on sale day from any phone" text="Type the tag number or search, mark it sold at the day's discount, take cash or card, sell part of a set, or put something on hold. Everyone's sales add up live.">
        <div className="mx-auto w-64 rounded-[2rem] border-8 border-stone-800 bg-white p-3 shadow-xl">
          <div className="flex items-center gap-2 rounded-lg border border-stone-300 px-2 py-1.5 text-sm text-stone-500">
            <Search className="size-4" aria-hidden /> 0042
          </div>
          <Img name="lamp-1" className="mt-3 aspect-[4/3] w-full rounded-lg" />
          <p className="mt-2 text-sm font-semibold text-stone-900">#0042 Brass table lamp</p>
          <p className="text-xs text-stone-500">Tag $45 · Day 2 · 25% off</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-stone-900">$33.75</p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <span className="rounded-lg bg-stone-100 py-2 text-center">Cash</span>
            <span className="rounded-lg bg-brand-600 py-2 text-center text-white">Card</span>
          </div>
          <span className="mt-2 flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 py-2.5 text-sm font-semibold text-white">
            <CheckCircle2 className="size-4" aria-hidden /> Mark sold
          </span>
          <p className="mt-3 text-center text-[11px] text-stone-500">Today: 184 sold · $6,420</p>
        </div>
      </Step>

      <Step n={6} flip title="Clear the leftovers and settle up" text="Group what didn't sell into bulk lots, a buyout, donations or consignment. The settlement report shows every sale, discounts, your commission, fees and the client's check—ready to print or export.">
        <Screen label="Settlement · Birchwood Lane">
          <dl className="space-y-1.5 text-sm">
            {[
              ["Item sales (131 items)", 9870],
              ["Leftovers buyout", 400],
              ["Commission (35%)", -3594.5],
              ["Advertising", -150],
            ].map(([k, v]) => (
              <div key={k as string} className="flex justify-between">
                <dt className="text-stone-600">{k}</dt>
                <dd className="tabular-nums">{formatMoney(v as number)}</dd>
              </div>
            ))}
            <div className="flex justify-between border-t border-stone-200 pt-2 font-semibold">
              <dt>Due to the client</dt>
              <dd className="tabular-nums">{formatMoney(9870 + 400 - 3594.5 - 150)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[11px] text-stone-500">Sample numbers.</p>
        </Screen>
      </Step>

      <section id="cost" aria-labelledby="cost-title" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 pt-16 sm:px-6">
        <h2 id="cost-title" className="text-3xl font-semibold tracking-tight text-stone-900">What will it cost?</h2>
        <p className="mt-2 max-w-2xl text-stone-600">
          Plans are ${PLANS.professional.priceMonthly}–${PLANS.business.priceMonthly} a month. Only AI photo analysis is metered; pricing by hand, estimates, selling and settlement are unlimited. Past your allowance it&apos;s ${OVERAGE.priceUsd} per {OVERAGE.perItems} items, and only if the owner turns that on.
        </p>
        <div className="mt-6">
          <CostCalculator />
        </div>
        <ul className="mt-6 grid gap-3 text-sm sm:grid-cols-3">
          {PUBLIC_PLANS.map((id) => (
            <li key={id} className="rounded-xl border border-stone-200 bg-white p-4">
              <p className="font-semibold text-stone-900">
                {PLANS[id].name} · {PLANS[id].priceMonthly != null ? `$${PLANS[id].priceMonthly}/mo` : "Custom"}
              </p>
              <p className="mt-1 text-stone-600">
                {PLANS[id].seats} team members · {PLANS[id].itemsPerPeriod.toLocaleString()} analyzed items/month
              </p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm">
          <Link href="/pricing" className="font-medium text-brand-700 hover:underline">
            Full pricing details
          </Link>
        </p>
      </section>

      <section className="mx-auto mt-16 w-full max-w-6xl px-4 sm:px-6">
        <div className="flex flex-col items-start gap-4 rounded-2xl bg-brand-600 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <h2 className="text-2xl font-semibold text-white">Ready to try it on a real house?</h2>
            <p className="mt-1 text-brand-50">{TRIAL_DAYS} days free, {PLANS.trial.itemsPerPeriod} analyzed items, no card.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/signup" size="lg" variant="secondary">
              Start free trial
            </ButtonLink>
            <ButtonLink href="/contact" size="lg" variant="ghost" className="text-white hover:bg-white/10">
              Book a demo
            </ButtonLink>
          </div>
        </div>
      </section>
    </div>
  );
}

function Step({ n, title, text, children, flip }: { n: number; title: string; text: string; children: React.ReactNode; flip?: boolean }) {
  return (
    <section id={`step-${n}`} aria-labelledby={`step-${n}-title`} className="scroll-mt-20 border-t border-stone-200 py-12">
      <div className="mx-auto grid w-full max-w-6xl items-center gap-8 px-4 sm:px-6 lg:grid-cols-2">
        <div className={flip ? "lg:order-2" : undefined}>
          <span className="grid size-9 place-items-center rounded-full bg-brand-600 text-sm font-semibold text-white" aria-hidden>
            {n}
          </span>
          <h2 id={`step-${n}-title`} className="mt-3 text-2xl font-semibold tracking-tight text-stone-900">
            {title}
          </h2>
          <p className="mt-2 leading-relaxed text-stone-600">{text}</p>
        </div>
        <div className={flip ? "lg:order-1" : undefined}>{children}</div>
      </div>
    </section>
  );
}

function Screen({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <figure className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-lg">
      <div className="flex items-center gap-1.5 border-b border-stone-100 bg-stone-50 px-3 py-2">
        <span className="size-2.5 rounded-full bg-stone-300" aria-hidden />
        <span className="size-2.5 rounded-full bg-stone-300" aria-hidden />
        <span className="size-2.5 rounded-full bg-stone-300" aria-hidden />
        <figcaption className="ml-2 truncate text-xs font-medium text-stone-600">{label}</figcaption>
      </div>
      <div className="p-4">{children}</div>
    </figure>
  );
}

function Img({ name, className }: { name: string; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- static demo illustrations
  return <img src={`/demo/${name}.svg`} alt="" className={`bg-stone-100 object-cover ${className ?? ""}`} />;
}
