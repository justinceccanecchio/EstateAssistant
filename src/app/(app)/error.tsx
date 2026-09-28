"use client";

import { AlertTriangle } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/** Shown if a page fails to load (e.g. the database is temporarily unavailable). */
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <EmptyState
      icon={<AlertTriangle className="size-6" aria-hidden />}
      title="We couldn't load this page"
      action={
        <div className="flex gap-2">
          <Button onClick={reset}>Try again</Button>
          <ButtonLink href="/dashboard" variant="secondary">
            Go to sales
          </ButtonLink>
        </div>
      }
    >
      This is usually temporary — for example, the database may be briefly unavailable. Your saved items and photos are safe.
    </EmptyState>
  );
}
