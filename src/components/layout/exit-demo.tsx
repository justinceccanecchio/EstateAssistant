"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";

/** Leave the demo company (restores your own session if you had one). */
export function ExitDemoButton({ className, children = "Exit demo" }: { className?: string; children?: React.ReactNode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const res = await api<{ redirect: string }>("/api/auth/demo/exit", { method: "POST" });
            router.push(res.redirect);
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't leave the demo. Try again.");
            setBusy(false);
          }
        }}
        className={cn("font-semibold underline underline-offset-2 disabled:opacity-60", className)}
        data-testid="exit-demo"
      >
        {busy ? "Leaving…" : children}
      </button>
      {error ? (
        <span role="alert" className="ml-2">
          {error}
        </span>
      ) : null}
    </>
  );
}
