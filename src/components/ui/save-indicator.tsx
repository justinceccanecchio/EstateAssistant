"use client";

import { AlertTriangle, Check, CloudUpload } from "lucide-react";
import type { SaveStatus } from "@/lib/client/use-autosave";
import { cn } from "@/lib/cn";

/** Honest save state: pending edits are never labeled "Saved". */
export function SaveIndicator({ status, error, onRetry, className }: { status: SaveStatus; error?: string | null; onRetry?: () => void; className?: string }) {
  if (status === "idle") return null;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs", className)} role="status" aria-live="polite">
      {status === "pending" || status === "saving" ? (
        <>
          <CloudUpload className="size-3.5 text-stone-500" aria-hidden />
          <span className="text-stone-600">Saving…</span>
        </>
      ) : status === "saved" ? (
        <>
          <Check className="size-3.5 text-emerald-600" aria-hidden />
          <span className="text-stone-600">Saved</span>
        </>
      ) : (
        <>
          <AlertTriangle className="size-3.5 text-red-600" aria-hidden />
          <span className="text-red-700" title={error ?? undefined}>
            Couldn&apos;t save
          </span>
          {onRetry ? (
            <button type="button" onClick={onRetry} className="font-semibold text-red-700 underline underline-offset-2">
              Retry
            </button>
          ) : null}
        </>
      )}
    </span>
  );
}
