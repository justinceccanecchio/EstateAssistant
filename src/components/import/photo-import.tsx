"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, Merge, Scissors, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { exifTakenAt } from "@/lib/client/exif";
import { prepareImage, uploadWithProgress } from "@/lib/client/upload";
import { fileKey, groupByTime, mergeWithPrevious, splitAt, type ImportFile } from "@/lib/import-grouping";

interface Picked extends ImportFile {
  file: File;
  url: string;
}
type Phase = "pick" | "reading" | "review" | "uploading" | "done";
interface Failure {
  group: number;
  name: string;
  error: string;
}

const CONCURRENCY = 3;
const SHOW = 60;

export function PhotoImport({ saleId, canAnalyze }: { saleId: string; canAnalyze: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("pick");
  const [files, setFiles] = useState<Picked[]>([]);
  const [gap, setGap] = useState(20);
  const [groups, setGroups] = useState<Picked[][]>([]);
  const [room, setRoom] = useState("");
  const [read, setRead] = useState(0);
  const [shown, setShown] = useState(SHOW);
  const [progress, setProgress] = useState({ photos: 0, items: 0 });
  const [failures, setFailures] = useState<Failure[]>([]);
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const cancelled = useRef(false);

  // Free preview URLs when leaving.
  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), [files]);
  // Warn before closing the tab mid-upload.
  useEffect(() => {
    if (phase !== "uploading") return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [phase]);

  async function pick(list: FileList | null) {
    const chosen = [...(list ?? [])].filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|heic|webp)$/i.test(f.name));
    if (!chosen.length) return;
    setPhase("reading");
    setRead(0);
    const out: Picked[] = [];
    for (let i = 0; i < chosen.length; i++) {
      const f = chosen[i];
      const taken = await exifTakenAt(f);
      out.push({ key: fileKey(f), name: f.name, time: taken ?? f.lastModified ?? null, file: f, url: URL.createObjectURL(f) });
      if (i % 10 === 0) setRead(i + 1);
    }
    setFiles(out);
    setGroups(groupByTime(out, gap));
    setShown(SHOW);
    setPhase("review");
  }

  const photoCount = useMemo(() => groups.reduce((s, g) => s + g.length, 0), [groups]);

  async function run(onlyGroups?: number[]) {
    cancelled.current = false;
    setPhase("uploading");
    setFailures([]);
    const todo = onlyGroups ?? groups.map((_, i) => i);
    const ids: string[] = [...itemIds];
    const fails: Failure[] = [];
    let photosDone = 0;
    let itemsDone = 0;
    let next = 0;
    const worker = async () => {
      while (!cancelled.current && next < todo.length) {
        const gi = todo[next++];
        const g = groups[gi];
        try {
          // Idempotent: the same photos always map to the same item and uploads.
          const { item } = await api<{ item: { id: string } }>(`/api/sales/${saleId}/items`, {
            method: "POST",
            json: { client_request_id: `imp-${g[0].key}`, location: room || undefined },
          });
          if (!ids.includes(item.id)) ids.push(item.id);
          for (const [pi, p] of g.entries()) {
            let attempt = 0;
            for (;;) {
              try {
                const blob = await prepareImage(p.file);
                await uploadWithProgress(`/api/items/${item.id}/photos`, blob, p.name, { client_upload_id: `imp-${p.key}`, position: String(pi) }, () => {});
                break;
              } catch (err) {
                if (++attempt >= 3) throw Object.assign(err instanceof Error ? err : new Error("Upload failed"), { photo: p.name });
                await new Promise((r) => setTimeout(r, 800 * attempt));
              }
            }
            photosDone += 1;
            setProgress({ photos: photosDone, items: itemsDone });
          }
          itemsDone += 1;
          setProgress({ photos: photosDone, items: itemsDone });
        } catch (err) {
          fails.push({ group: gi, name: (err as { photo?: string }).photo ?? g[0].name, error: err instanceof Error ? err.message : "Failed" });
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    setItemIds(ids);
    setFailures(fails);
    setPhase("done");
    if (!fails.length) toast(`Imported ${itemsDone} items`);
  }

  async function analyzeAll() {
    setAnalyzing(true);
    try {
      const res = await api<{ message: string; skipped: unknown[] }>(`/api/sales/${saleId}/bulk`, { method: "POST", json: { ids: itemIds, action: "analyze" } });
      toast(res.message);
      router.push(`/sales/${saleId}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't start analysis.", "error");
      setAnalyzing(false);
    }
  }

  if (phase === "pick" || phase === "reading") {
    return (
      <Card className="p-6 text-center sm:p-10">
        <ImagePlus className="mx-auto size-10 text-brand-600" aria-hidden />
        <h2 className="mt-3 text-lg font-semibold text-stone-900">Choose photos from a walkthrough</h2>
        <p className="mx-auto mt-1 max-w-lg text-sm text-stone-600">Hundreds at a time are fine. Photos taken within a few seconds of each other become one item; you&apos;ll check the groups before anything is uploaded.</p>
        {phase === "reading" ? (
          <p className="mt-5 text-sm text-stone-700" aria-live="polite">
            Reading photo times… {read}
          </p>
        ) : (
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
              Choose photos
              <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => pick(e.target.files)} data-testid="import-input" />
            </label>
            <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 text-sm font-medium text-stone-800 hover:bg-stone-50">
              Choose a folder
              {/* @ts-expect-error -- non-standard but widely supported folder picker */}
              <input type="file" webkitdirectory="" multiple className="sr-only" onChange={(e) => pick(e.target.files)} />
            </label>
          </div>
        )}
      </Card>
    );
  }

  if (phase === "uploading" || phase === "done") {
    const pct = Math.round((progress.photos / Math.max(1, photoCount)) * 100);
    return (
      <Card className="space-y-4 p-5">
        <div>
          <p className="font-semibold text-stone-900">{phase === "uploading" ? "Uploading…" : failures.length ? "Finished with some problems" : "All photos imported"}</p>
          <p className="text-sm text-stone-600" aria-live="polite" data-testid="import-progress">
            {progress.photos.toLocaleString()} of {photoCount.toLocaleString()} photos · {progress.items.toLocaleString()} of {groups.length.toLocaleString()} items
          </p>
          <div className="mt-2 h-2.5 rounded-full bg-stone-100">
            <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
          </div>
          {phase === "uploading" ? <p className="mt-2 text-xs text-stone-500">Keep this tab open. If it closes, choose the same photos again—finished ones are skipped.</p> : null}
        </div>
        {phase === "uploading" ? (
          <Button variant="ghost" size="sm" onClick={() => (cancelled.current = true)}>
            Stop after current uploads
          </Button>
        ) : null}
        {failures.length ? (
          <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-medium">{failures.length} item{failures.length === 1 ? "" : "s"} didn&apos;t finish uploading.</p>
            <ul className="mt-1 max-h-32 overflow-y-auto text-xs">
              {failures.map((f) => (
                <li key={f.group}>
                  {f.name}: {f.error}
                </li>
              ))}
            </ul>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => run(failures.map((f) => f.group))}>
              Retry failed
            </Button>
          </div>
        ) : null}
        {phase === "done" ? (
          <div className="flex flex-wrap gap-2">
            {canAnalyze && itemIds.length ? (
              <Button onClick={analyzeAll} loading={analyzing} icon={<Sparkles className="size-4" aria-hidden />}>
                Analyze {itemIds.length.toLocaleString()} items
              </Button>
            ) : null}
            <Link href={`/sales/${saleId}`} className="inline-flex h-11 items-center rounded-lg px-4 text-sm font-medium text-stone-700 hover:bg-stone-100">
              Back to the sale
            </Link>
          </div>
        ) : null}
      </Card>
    );
  }

  return (
    <div className="space-y-4 pb-28">
      <Card className="flex flex-wrap items-end gap-4 p-4">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-stone-900" data-testid="import-summary">
            {photoCount.toLocaleString()} photos → {groups.length.toLocaleString()} items
          </p>
          <p className="text-sm text-stone-600">Check the groups. Merge photos of the same thing, or split where a new item starts.</p>
        </div>
        <label className="text-sm">
          <span className="mb-1 block font-medium text-stone-700">New item after a gap of {gap}s</span>
          <input
            type="range"
            min={3}
            max={120}
            value={gap}
            onChange={(e) => {
              const g = Number(e.target.value);
              setGap(g);
              setGroups(groupByTime(files, g));
            }}
            className="w-48 accent-brand-600"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium text-stone-700">Room (optional)</span>
          <Input value={room} onChange={(e) => setRoom(e.target.value)} placeholder="e.g. Kitchen" className="h-10 w-40!" />
        </label>
      </Card>

      <ol className="space-y-2" aria-label="Item groups">
        {groups.slice(0, shown).map((g, gi) => (
          <li key={`${g[0].key}-${gi}`} className="rounded-xl border border-stone-200 bg-white p-2.5">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium text-stone-900">
                Item {gi + 1} <span className="font-normal text-stone-500">· {g.length} photo{g.length === 1 ? "" : "s"}</span>
              </span>
              {gi > 0 ? (
                <button type="button" onClick={() => setGroups((x) => mergeWithPrevious(x, gi))} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-stone-600 hover:bg-stone-100">
                  <Merge className="size-4" aria-hidden /> Merge with previous
                </button>
              ) : null}
            </div>
            <div className="mt-2 flex gap-2 overflow-x-auto">
              {g.map((p, pi) => (
                <div key={p.key} className="relative shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.name} className="size-20 rounded-md object-cover" loading="lazy" />
                  {pi > 0 ? (
                    <button type="button" onClick={() => setGroups((x) => splitAt(x, gi, pi))} className="absolute bottom-1 left-1 grid size-7 place-items-center rounded-md bg-white/95 text-stone-700 shadow" aria-label={`Start a new item at ${p.name}`} title="Start a new item here">
                      <Scissors className="size-3.5" aria-hidden />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
      {groups.length > shown ? (
        <Button variant="secondary" onClick={() => setShown((s) => s + SHOW)}>
          Show more ({(groups.length - shown).toLocaleString()} left)
        </Button>
      ) : null}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" onClick={() => (setPhase("pick"), setFiles([]), setGroups([]))}>
            Start over
          </Button>
          <Button onClick={() => run()} data-testid="import-start">
            Create {groups.length.toLocaleString()} items and upload
          </Button>
        </div>
      </div>
    </div>
  );
}
