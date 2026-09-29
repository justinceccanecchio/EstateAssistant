import Link from "next/link";
import { DemoCompanyEntry } from "@/components/marketing/try-demo";
import { ButtonLink } from "@/components/ui/button";
import { getSessionContext } from "@/lib/auth/context";
import { isDemoCompanyAvailable } from "@/lib/env";
import { isDemoCompanyId } from "@/lib/services/accounts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Demo company", description: "Explore a sample estate sale company with realistic sample data." };

export default async function DemoCompanyPage() {
  const available = isDemoCompanyAvailable();
  const ctx = await getSessionContext();
  const inDemo = ctx ? await isDemoCompanyId(ctx.workspaceId) : false;
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-14 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">Demo company</h1>
      <p className="mt-3 text-lg text-stone-600">
        Heritage Estate Services is a pretend company filled with realistic sample activity: a finished sale with sold history, a 2,000-item house, and a walkthrough estimate. Click around the way your team would.
      </p>
      <ul className="mt-5 list-disc space-y-1 pl-5 text-stone-700">
        <li>Everything inside is sample data and is marked that way on every screen.</li>
        <li>It&apos;s a separate company: nothing you do there appears in, or counts toward, a real company.</li>
        <li>If you&apos;re signed in to your own company, you&apos;ll come straight back to it when you choose <strong>Exit demo</strong>.</li>
      </ul>
      <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-6">
        {inDemo ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-stone-700">You&apos;re already in the demo company.</p>
            <ButtonLink href="/dashboard">Go to its sales</ButtonLink>
          </div>
        ) : available ? (
          <DemoCompanyEntry />
        ) : (
          <div className="space-y-3" data-testid="demo-unavailable">
            <p className="font-medium text-stone-900">The interactive demo company isn&apos;t open on this site.</p>
            <p className="text-stone-600">We only run it where sample data can&apos;t mix with real companies. We&apos;ll happily walk you through it live, or you can see each step with pictures.</p>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/contact">Book a demo</ButtonLink>
              <ButtonLink href="/demo" variant="secondary">
                How it works
              </ButtonLink>
            </div>
          </div>
        )}
      </div>
      <p className="mt-4 text-sm text-stone-500">
        Ready to use it for real?{" "}
        <Link href="/signup" className="font-medium text-brand-700 hover:underline">
          Start a free trial
        </Link>
        .
      </p>
    </div>
  );
}
