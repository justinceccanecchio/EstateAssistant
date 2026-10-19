"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";

export function CheckButton({ target }: { target: "anthropic" | "qwen" | "supabase" | "ebay" }) {
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            setState(await api<{ ok: boolean; message: string }>("/api/settings/check", { method: "POST", json: { target } }));
          } catch (e) {
            setState({ ok: false, message: (e as Error).message });
          } finally {
            setBusy(false);
          }
        }}
      >
        Test connection
      </Button>
      {state ? (
        <span className={`inline-flex items-center gap-1 text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`} role="status">
          {state.ok ? <CheckCircle2 className="size-4" aria-hidden /> : <XCircle className="size-4" aria-hidden />}
          {state.message}
        </span>
      ) : null}
    </div>
  );
}

export function SimulateFailures({ current }: { current: number }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function set(n: number) {
    setBusy(true);
    try {
      await api("/api/settings", { method: "POST", json: { simulate_ai_failures: n } });
      toast(n ? `The next ${n === 1 ? "analysis" : `${n} analyses`} will fail on purpose` : "Failure simulation off");
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-stone-700">
        {current ? (
          <>
            Next <strong>{current}</strong> AI {current === 1 ? "analysis" : "analyses"} will fail.
          </>
        ) : (
          "Off"
        )}
      </span>
      <Button size="sm" variant="secondary" onClick={() => set(1)} disabled={busy}>
        Fail next analysis
      </Button>
      {current ? (
        <Button size="sm" variant="ghost" onClick={() => set(0)} disabled={busy}>
          Turn off
        </Button>
      ) : null}
    </div>
  );
}
