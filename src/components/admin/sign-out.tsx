"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/api";

export function AdminSignOut() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await api("/api/auth/signout", { method: "POST" }).catch(() => undefined);
        router.push("/admin/signin?signedout=1");
        router.refresh();
      }}
      className="whitespace-nowrap rounded-lg px-3 py-2 text-stone-700 hover:bg-stone-100 disabled:opacity-60"
      data-testid="admin-sign-out"
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}
