import { Camera, FolderPlus, ListChecks, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";

export const metadata = { title: "How it works", description: "Create a project, upload and group photos, get AI-assisted descriptions and prices, then review, save and export." };

const STEPS = [
  { icon: FolderPlus, title: "Create a project", text: "Give it a name, like the house or family you're working for. Everything else is optional." },
  { icon: Camera, title: "Upload and group photos", text: "Choose photos or a whole folder, drag them in, or take them on your phone. Several photos can belong to one item; you check the groups before anything is analyzed." },
  { icon: Sparkles, title: "Get AI-assisted descriptions and pricing", text: "Each item gets a name, a description, identifying details and a suggested estate-sale price with a short explanation. When the evidence is thin, it says so." },
  { icon: ListChecks, title: "Review, save and export", text: "Edit anything, approve your final prices, and come back any time. Export a spreadsheet or report, or print price tags." },
];

export default function HowItWorksPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-14 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">How it works</h1>
      <ol className="mt-8 space-y-4" data-testid="how-steps">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-4 rounded-xl border border-stone-200 bg-white p-5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-600 text-sm font-semibold text-white" aria-hidden>
              {i + 1}
            </span>
            <div>
              <h2 className="flex items-center gap-2 font-semibold text-stone-900">
                <s.icon className="size-4 text-brand-600" aria-hidden />
                {s.title}
              </h2>
              <p className="mt-1 leading-relaxed text-stone-600">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-6 text-sm text-stone-500">Suggested prices are decision support, not appraisals. You make the final call on every price.</p>
      <div className="mt-8">
        <ButtonLink href="/projects/new" size="lg">
          Start a project
        </ButtonLink>
      </div>
    </div>
  );
}
