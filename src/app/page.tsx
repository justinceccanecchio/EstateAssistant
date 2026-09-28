import Link from "next/link";
import { Camera, ClipboardCheck, FileSpreadsheet, ListChecks, Printer, Scale, ScanSearch, Tags } from "lucide-react";
import { brand } from "@/config/brand";
import { Logo } from "@/components/layout/app-header";
import { ButtonLink } from "@/components/ui/button";
import { EvidenceMeter } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";

const steps = [
  { icon: Camera, title: "Photograph", text: "Snap a few photos of each item — the whole piece, labels, maker's marks, any damage." },
  { icon: ScanSearch, title: "Review the AI draft", text: "Get a title, description, and identifying details, with anything uncertain clearly marked." },
  { icon: Scale, title: "Approve pricing", text: "See comparable prices and a suggested range with the evidence behind it. You set the final price." },
  { icon: Printer, title: "Print & export", text: "Print price tags, export the inventory to a spreadsheet, and save a sale report." },
];

const features = [
  { icon: ListChecks, title: "Organizes item photos", text: "Multiple photos per item, grouped lots, and a numbered inventory for the whole sale." },
  { icon: ClipboardCheck, title: "Drafts descriptions", text: "Plain-language drafts that say “appears to be” when something can't be confirmed." },
  { icon: Scale, title: "Researches comparables", text: "Uses comparable prices when available — and always keeps asking prices separate from sold prices." },
  { icon: ScanSearch, title: "Flags uncertainty", text: "Shows what's missing, when evidence is thin, and when an item deserves a specialist's eye." },
  { icon: Tags, title: "Generates tags", text: "Clean, printable price tags using only the prices you approved." },
  { icon: FileSpreadsheet, title: "Exports inventory", text: "CSV for spreadsheets and a printable report for your records or your client." },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-full flex-col bg-canvas">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <Link href="/dashboard" className="rounded-lg px-3 py-2 text-sm font-medium text-stone-700 hover:bg-white">
          Open app
        </Link>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-10 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:pt-16">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-brand-600">{brand.name}</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-stone-900 sm:text-5xl">{brand.tagline}</h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-stone-600">{brand.description}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/sales/new" size="lg">
                Start a Sale
              </ButtonLink>
              <ButtonLink href="#how-it-works" size="lg" variant="secondary">
                See How It Works
              </ButtonLink>
            </div>
            <p className="mt-6 text-sm text-stone-500">{brand.appraisalNote}</p>
          </div>

          {/* Static product preview */}
          <div aria-hidden className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xl shadow-stone-900/5">
            <div className="flex gap-4">
              <div className="grid size-28 shrink-0 place-items-center rounded-lg bg-[#f1ecea]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/demo/mixer-1.svg" alt="" className="size-full rounded-lg object-cover" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-stone-500">Item 003 · Small Appliances</p>
                <p className="mt-0.5 font-semibold text-stone-900">KitchenAid tilt-head stand mixer, red</p>
                <p className="mt-1 text-sm text-stone-600">Label appears to read “KitchenAid”. Operation not tested.</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge tone="neutral">3 photos</Badge>
                  <Badge tone="amber">Confirm it runs</Badge>
                </div>
              </div>
            </div>
            <div className="mt-4 rounded-xl bg-stone-50 p-4">
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Suggested estate-sale price</p>
                  <p className="mt-1 text-3xl font-semibold text-stone-900">$120</p>
                  <p className="text-sm text-stone-600">Range $100–$150</p>
                </div>
                <EvidenceMeter quality="moderate" />
              </div>
              <p className="mt-3 text-sm leading-relaxed text-stone-600">
                Two sold comparables at $140–$165 for the same model and one asking price at $180. Untested operation supports a mid-range tag.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-white p-2 ring-1 ring-stone-200">
                  <Badge tone="green">Sold</Badge> <span className="ml-1 font-semibold">$140</span>
                </div>
                <div className="rounded-lg bg-white p-2 ring-1 ring-stone-200">
                  <Badge tone="blue">Asking</Badge> <span className="ml-1 font-semibold">$180</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="border-y border-stone-200 bg-white py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="text-2xl font-semibold tracking-tight text-stone-900">How it works</h2>
            <p className="mt-2 text-stone-600">Built for walking through a house with a phone in your hand.</p>
            <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((s, i) => (
                <li key={s.title} className="rounded-xl border border-stone-200 bg-canvas p-5">
                  <div className="flex items-center gap-3">
                    <span className="grid size-9 place-items-center rounded-full bg-brand-600 text-sm font-semibold text-white">{i + 1}</span>
                    <s.icon className="size-5 text-brand-600" aria-hidden />
                  </div>
                  <h3 className="mt-4 font-semibold text-stone-900">{s.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-stone-600">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight text-stone-900">What {brand.name} does</h2>
          <div className="mt-8 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title} className="flex gap-3">
                <f.icon className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden />
                <div>
                  <h3 className="font-semibold text-stone-900">{f.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-stone-600">{f.text}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-14 rounded-2xl bg-brand-800 px-6 py-10 text-white sm:px-10">
            <h2 className="text-2xl font-semibold tracking-tight">You stay in charge of every price.</h2>
            <p className="mt-3 max-w-2xl leading-relaxed text-brand-100">
              {brand.name} drafts and researches; it never decides. Suggestions come with the evidence behind them, and when the evidence is thin, it says so
              instead of guessing. {brand.appraisalNote}
            </p>
            <ButtonLink href="/sales/new" size="lg" variant="secondary" className="mt-6">
              Start a Sale
            </ButtonLink>
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200 py-8 text-center text-xs text-stone-500">
        <p>{brand.disclaimer}</p>
      </footer>
    </div>
  );
}
