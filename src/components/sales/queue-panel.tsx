"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Pause, Play, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";

export interface QueueProgressView {
  queued: number;
  running: number;
  done: number;
  failed: number;
  total: number;
  paused: boolean;
}

export function QueuePanel({ saleId, progress, canManage }: { saleId: string; progress: QueueProgressView; canManage: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const active = progress.queued + progress.running;
  const finished = progress.done + progress.failed;
  const pct = progress.total ? Math.round((finished / progress.total) * 100) : 0;

  useEffect(() => {
    if (!active || progress.paused) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [active, progress.paused, router]);

  async function act(action: "pause" | "resume" | "cancel") {
    setBusy(action);
    try {
      const res = await api<{ message: string }>(`/api/sales/${saleId}/queue`, { method: "POST", json: { action } });
      toast(res.message);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Something went wrong.", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="p-4" data-testid="queue-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-stone-900">
            {active ? (progress.paused ? "Analysis paused" : "Analyzing photos in the background") : "Analysis finished"}
          </p>
          <p className="text-sm text-stone-600" aria-live="polite">
            {finished.toLocaleString()} of {progress.total.toLocaleString()} done
            {progress.running ? ` · ${progress.running} working now` : ""}
            {progress.queued ? ` · ${progress.queued.toLocaleString()} waiting` : ""}
            {progress.failed ? ` · ${progress.failed} failed (retry from the item)` : ""}
          </p>
        </div>
        {canManage && active ? (
          <div className="flex gap-2">
            {progress.paused ? (
              <Button size="sm" variant="secondary" icon={<Play className="size-4" aria-hidden />} loading={busy === "resume"} onClick={() => act("resume")}>
                Resume
              </Button>
            ) : (
              <Button size="sm" variant="secondary" icon={<Pause className="size-4" aria-hidden />} loading={busy === "pause"} onClick={() => act("pause")}>
                Pause
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={<XCircle className="size-4" aria-hidden />}
              loading={busy === "cancel"}
              onClick={() => {
                if (confirm(`Cancel ${progress.queued.toLocaleString()} waiting analyses? Items and photos stay; you can analyze them later.`)) void act("cancel");
              }}
            >
              Cancel waiting
            </Button>
          </div>
        ) : null}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-stone-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Analysis progress">
        <div className={progress.paused ? "h-full bg-amber-400" : "h-full bg-brand-600 transition-all"} style={{ width: `${pct}%` }} />
      </div>
    </Card>
  );
}
