"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";

/** Heartbeat while this item is open; warn if a teammate has it open too. */
export function PresenceNotice({ itemId }: { itemId: string }) {
  const [other, setOther] = useState<{ name: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const beat = async () => {
      try {
        const res = await fetch(`/api/items/${itemId}/presence`, { method: "POST" });
        const body = (await res.json()) as { other: { name: string } | null };
        if (alive) setOther(body.other);
      } catch {}
    };
    void beat();
    const t = setInterval(beat, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
      void fetch(`/api/items/${itemId}/presence`, { method: "DELETE", keepalive: true }).catch(() => undefined);
    };
  }, [itemId]);
  if (!other) return null;
  return (
    <p role="status" className="mb-3 flex items-center gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900" data-testid="presence-notice">
      <Users className="size-4" aria-hidden /> {other.name} also has this item open. Your changes still save, but check with them to avoid pricing it twice.
    </p>
  );
}
