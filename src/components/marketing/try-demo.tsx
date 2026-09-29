"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";

/** Local demo mode only: sign in to the sample company in one click. */
export function TryDemoButton({ label = "Open the demo company", variant = "primary" as "primary" | "secondary" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <Button
        size="lg"
        variant={variant}
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const res = await api<{ redirect: string }>("/api/auth/demo", { method: "POST", json: { role: "owner" } });
            router.push(res.redirect);
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't open the demo.");
            setBusy(false);
          }
        }}
      >
        {label}
      </Button>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
