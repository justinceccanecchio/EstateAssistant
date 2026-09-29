"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { api } from "@/lib/client/api";

/** Open the separate demo company as a sample owner, pricer or staff member. */
export function DemoCompanyEntry() {
  const router = useRouter();
  const [role, setRole] = useState<"owner" | "pricer" | "staff">("owner");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label htmlFor="demo-role" className="text-sm font-medium text-stone-700">
          Look around as
        </label>
        <Select id="demo-role" value={role} onChange={(e) => setRole(e.target.value as typeof role)} className="sm:w-48!">
          <option value="owner">the owner</option>
          <option value="pricer">a pricer</option>
          <option value="staff">sale-day staff</option>
        </Select>
        <Button
          size="lg"
          loading={busy}
          data-testid="open-demo-company"
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const res = await api<{ redirect: string }>("/api/auth/demo", { method: "POST", json: { role } });
              router.push(res.redirect);
              router.refresh();
            } catch (err) {
              setError(err instanceof Error ? err.message : "Couldn't open the demo company. Try again.");
              setBusy(false);
            }
          }}
        >
          {busy ? "Opening…" : "Open the demo company"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
