"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Camera, CheckCircle2, FolderOpen, ImagePlus, Loader2, Merge, RotateCcw, Scissors, Sparkles, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { exifTakenAt } from "@/lib/client/exif";
import { prepareImage, uploadWithProgress } from "@/lib/client/upload";
import { fileKey, folderOf, groupByFolder, groupByTime, mergeWithPrevious, splitAt, suggestedFolders, type ImportFile } from "@/lib/import-grouping";

interface Picked extends ImportFile {
  file: File;
  url: string;
}
type Phase = "pick" | "reading" | "review" | "uploading" | "done";
type GroupState = { state: "waiting" | "uploading" | "done" | "failed"; photosDone: number; error?: string; itemId?: string };

const CONCURRENCY = 3;
const SHOW = 60;
const MAX_BYTES = 25 * 1024 * 1024;
const PHOTO_TYPES = /^image\/(jpeg|png|webp|heic|heif|avif|gif)$/i;
const PHOTO_EXT = /\.(jpe?g|png|webp|heic|heif|avif|gif)$/i;

/** Walk a dropped folder (Chrome, Edge, Safari, Firefox) and keep each file's relative path. */
async function filesFromDrop(items: DataTransferItemList): Promise<{ file: File; path: string }[]> {
  const out: { file: File; path: string }[] = [];
  const walk = async (entry: FileSystemEntry | null, prefix: string): Promise<void> => {
    if (!entry) return;
    if (entry.isFile) {
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      out.push({ file, path: `${prefix}${file.name}` });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e, `${prefix}${entry.name}/`);
      }
    }
  };
  const entries = [...items].map((i) => (typeof i.webkitGetAsEntry === "function" ? i.webkitGetAsEntry() : null));
  if (entries.some(Boolean)) {
    for (const e of entries) await walk(e, "");
  } else {
    for (const i of [...items]) {
      const f = i.getAsFile();
      if (f) out.push({ file: f, path: f.name });
    }
  }
  return out;
}

export function PhotoImport({ saleId, canAnalyze }: { saleId: string; canAnalyze: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("pick");
  const [files, setFiles] = useState<Picked[]>([]);
  const [gap, setGap] = useState(20);
  const [byFolder, setByFolder] = useState(false);
  const [groups, setGroups] = useState<Picked[][]>([]);
  const [room, setRoom] = useState("");
  const [read, setRead] = useState(0);
  const [shown, setShown] = useState(SHOW);
  const [skipped, setSkipped] = useState<{ name: string; reason: string }[]>([]);
  const [status, setStatus] = useState<GroupState[]>([]);
  const [dragging, setDragging] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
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

  const regroup = (list: Picked[], folderMode: boolean, g = gap) => setGroups(folderMode ? groupByFolder(list, g) : groupByTime(list, g));

  async function take(chosen: { file: File; path: string }[]) {
    const bad: { name: string; reason: string }[] = [];
    const ok = chosen.filter(({ file }) => {
      if (file.name.startsWith(".")) return false; // hidden system files in folders
      if (!PHOTO_TYPES.test(file.type) && !PHOTO_EXT.test(file.name)) {
        bad.push({ name: file.name, reason: "not a photo" });
        return false;
      }
      if (file.size > MAX_BYTES) {
        bad.push({ name: file.name, reason: "larger than 25 MB" });
        return false;
      }
      if (file.size === 0) {
        bad.push({ name: file.name, reason: "empty file" });
        return false;
      }
      return true;
    });
    setSkipped(bad);
    if (!ok.length) return;
    setPhase("reading");
    setRead(0);
    const out: Picked[] = [];
    for (let i = 0; i < ok.length; i++) {
      const { file, path } = ok[i];
      const taken = await exifTakenAt(file);
      out.push({ key: fileKey(file), name: file.name, time: taken ?? file.lastModified ?? null, folder: folderOf(path), file, url: URL.createObjectURL(file) });
      if (i % 10 === 0) setRead(i + 1);
    }
    const all = [...files, ...out.filter((o) => !files.some((f) => f.key === o.key))];
    const folderMode = suggestedFolders(all).length > 0;
    setFiles(all);
    setByFolder(folderMode);
    regroup(all, folderMode);
    setShown(SHOW);
    setPhase("review");
  }

  const fromInput = (list: FileList | null) => take([...(list ?? [])].map((file) => ({ file, path: file.webkitRelativePath || file.name })));

  const photoCount = useMemo(() => groups.reduce((s, g) => s + g.length, 0), [groups]);
  const folders = useMemo(() => suggestedFolders(files), [files]);
  const done = status.filter((s) => s.state === "done").length;
  const failed = status.map((s, i) => ({ ...s, i })).filter((s) => s.state === "failed");
  const photosDone = status.reduce((n, s) => n + s.photosDone, 0);
  const itemIds = status.filter((s) => s.state === "done" && s.itemId).map((s) => s.itemId!);

  async function run(only?: number[]) {
    cancelled.current = false;
    setPhase("uploading");
    setAnalyzeError(null);
    const todo = only ?? groups.map((_, i) => i);
    if (!only) setStatus(groups.map(() => ({ state: "waiting", photosDone: 0 })));
    else setStatus((st) => st.map((s, i) => (todo.includes(i) ? { ...s, state: "waiting", error: undefined } : s)));
    const patch = (gi: number, p: Partial<GroupState>) => setStatus((st) => st.map((s, i) => (i === gi ? { ...s, ...p } : s)));
    let next = 0;
    const worker = async () => {
      while (!cancelled.current && next < todo.length) {
        const gi = todo[next++];
        const g = groups[gi];
        patch(gi, { state: "uploading", photosDone: 0 });
        try {
          // Idempotent: the same photos always map to the same item and uploads, so retries never duplicate.
          const { item } = await api<{ item: { id: string } }>(`/api/sales/${saleId}/items`, {
            method: "POST",
            json: { client_request_id: `imp-${g[0].key}`, location: room || undefined },
          });
          patch(gi, { itemId: item.id });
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
            patch(gi, { photosDone: pi + 1 });
          }
          patch(gi, { state: "done", photosDone: g.length });
        } catch (err) {
          const photo = (err as { photo?: string }).photo;
          patch(gi, { state: "failed", error: `${photo ? `${photo}: ` : ""}${err instanceof Error ? err.message : "Upload failed"}` });
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    setPhase("done");
  }

  async function analyzeAll() {
    setAnalyzing(true);
    setAnalyzeError(null);
    try {
      const res = await api<{ message: string }>(`/api/sales/${saleId}/bulk`, { method: "POST", json: { ids: itemIds, action: "analyze" } });
      toast(res.message);
      router.push(`/sales/${saleId}`);
    } catch (err) {
      // e.g. AI not set up on the server: say so plainly; photos are already saved.
      setAnalyzeError(err instanceof Error ? err.message : "Couldn't start analysis.");
      setAnalyzing(false);
    }
  }

  const pickers = (
    <div className="flex flex-wrap justify-center gap-2">
      <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-600">
        <ImagePlus className="size-4" aria-hidden /> Choose photos
        <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => fromInput(e.target.files)} data-testid="import-input" />
      </label>
      <label className="hidden h-11 cursor-pointer items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 text-sm font-medium text-stone-800 hover:bg-stone-50 focus-within:outline-2 focus-within:outline-brand-600 sm:inline-flex">
        <FolderOpen className="size-4" aria-hidden /> Choose a folder
        {/* @ts-expect-error -- non-standard but widely supported folder picker */}
        <input type="file" webkitdirectory="" multiple className="sr-only" onChange={(e) => fromInput(e.target.files)} data-testid="folder-input" />
      </label>
      <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 text-sm font-medium text-stone-800 hover:bg-stone-50 focus-within:outline-2 focus-within:outline-brand-600 sm:hidden">
        <Camera className="size-4" aria-hidden /> Take photos
        <input type="file" accept="image/*" capture="environment" multiple className="sr-only" onChange={(e) => fromInput(e.target.files)} data-testid="camera-input" />
      </label>
    </div>
  );

  const skippedNote = skipped.length ? (
    <div className="rounded-lg bg-amber-50 px-3 py-2 text-left text-sm text-amber-900" role="status" data-testid="skipped-files">
      Skipped {skipped.length} file{skipped.length === 1 ? "" : "s"}: {skipped.slice(0, 5).map((s) => `${s.name} (${s.reason})`).join(", ")}
      {skipped.length > 5 ? `, and ${skipped.length - 5} more` : ""}.
    </div>
  ) : null;

  if (phase === "pick" || phase === "reading") {
    return (
      <Card
        className={cn("p-6 text-center transition-colors sm:p-10", dragging && "border-brand-500 bg-brand-50")}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setDragging(false);
          await take(await filesFromDrop(e.dataTransfer.items));
        }}
        data-testid="drop-zone"
      >
        <UploadCloud className="mx-auto size-10 text-brand-600" aria-hidden />
        <h2 className="mt-3 text-lg font-semibold text-stone-900">Add your item photos</h2>
        <p className="mx-auto mt-1 max-w-lg text-sm text-stone-600">
          <span className="hidden sm:inline">Drag photos or folders here, or choose them below. </span>Several photos can belong to one item—you&apos;ll check how they&apos;re grouped before anything is analyzed.
        </p>
        {phase === "reading" ? (
          <p className="mt-5 flex items-center justify-center gap-2 text-sm text-stone-700" aria-live="polite">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Reading photos… {read}
          </p>
        ) : (
          <div className="mt-5 space-y-3">
            {pickers}
            <p className="text-xs text-stone-500">
              <span className="hidden sm:inline">Choosing a folder imports the photos inside it (JPG, PNG, WebP, HEIC); other files are skipped, and subfolders become suggested items. If folders aren&apos;t supported in your browser, choose the photos instead. </span>
              Up to 25 MB per photo.
            </p>
            {skippedNote}
          </div>
        )}
      </Card>
    );
  }

  if (phase === "uploading" || phase === "done") {
    const pct = Math.round((photosDone / Math.max(1, photoCount)) * 100);
    return (
      <Card className="space-y-4 p-5">
        <div>
          <p className="font-semibold text-stone-900">{phase === "uploading" ? "Uploading…" : failed.length ? "Some items didn't finish uploading" : "All photos uploaded"}</p>
          <p className="text-sm text-stone-600" aria-live="polite" data-testid="import-progress">
            {photosDone.toLocaleString()} of {photoCount.toLocaleString()} photos · {done.toLocaleString()} of {groups.length.toLocaleString()} items
          </p>
          <div className="mt-2 h-2.5 rounded-full bg-stone-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
            <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
          </div>
          {phase === "uploading" ? <p className="mt-2 text-xs text-stone-500">Keep this tab open. Finished photos are saved even if something else fails.</p> : null}
        </div>
        {phase === "uploading" ? (
          <Button variant="ghost" size="sm" onClick={() => (cancelled.current = true)}>
            Stop after current uploads
          </Button>
        ) : null}
        {failed.length ? (
          <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" data-testid="upload-failures">
            <p className="font-medium">
              {failed.length} item{failed.length === 1 ? "" : "s"} need{failed.length === 1 ? "s" : ""} another try. Everything else is saved.
            </p>
            <ul className="mt-2 space-y-1.5">
              {failed.map((f) => (
                <li key={f.i} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 text-xs">
                    Item {f.i + 1}: {f.error}
                  </span>
                  <Button size="sm" variant="secondary" disabled={phase === "uploading"} icon={<RotateCcw className="size-3.5" aria-hidden />} onClick={() => run([f.i])}>
                    Retry
                  </Button>
                </li>
              ))}
            </ul>
            {failed.length > 1 ? (
              <Button size="sm" variant="ghost" className="mt-2" disabled={phase === "uploading"} onClick={() => run(failed.map((f) => f.i))}>
                Retry all
              </Button>
            ) : null}
          </div>
        ) : null}
        {phase === "done" ? (
          <div className="space-y-3">
            {analyzeError ? (
              <p role="alert" className="flex gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900" data-testid="analyze-error">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {analyzeError}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {canAnalyze && itemIds.length ? (
                <Button onClick={analyzeAll} loading={analyzing} icon={<Sparkles className="size-4" aria-hidden />}>
                  Analyze {itemIds.length.toLocaleString()} item{itemIds.length === 1 ? "" : "s"}
                </Button>
              ) : null}
              <Link href={`/sales/${saleId}`} className="inline-flex h-11 items-center rounded-lg px-4 text-sm font-medium text-stone-700 hover:bg-stone-100">
                Back to the project
              </Link>
            </div>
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
          <p className="text-sm text-stone-600">
            {byFolder ? "Each subfolder is suggested as one item. " : "Photos taken close together are grouped as one item. "}
            Combine photos of the same thing, or split where a new item starts.
          </p>
        </div>
        {folders.length ? (
          <fieldset className="text-sm">
            <legend className="mb-1 font-medium text-stone-700">Suggest items by</legend>
            <div className="flex gap-3">
              {[
                [true, "Subfolder"],
                [false, "Time taken"],
              ].map(([v, label]) => (
                <label key={String(v)} className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="group-mode"
                    checked={byFolder === v}
                    onChange={() => {
                      setByFolder(v as boolean);
                      regroup(files, v as boolean);
                    }}
                    className="accent-brand-600"
                  />
                  {label as string}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        {!byFolder ? (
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
                regroup(files, false, g);
              }}
              className="w-48 accent-brand-600"
            />
          </label>
        ) : null}
        <label className="text-sm">
          <span className="mb-1 block font-medium text-stone-700">Room (optional)</span>
          <Input value={room} onChange={(e) => setRoom(e.target.value)} placeholder="e.g. Kitchen" className="h-10 w-40!" />
        </label>
      </Card>
      {skippedNote}

      <ol className="space-y-2" aria-label="Item groups">
        {groups.slice(0, shown).map((g, gi) => (
          <li key={`${g[0].key}-${gi}`} className="rounded-xl border border-stone-200 bg-white p-2.5">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate font-medium text-stone-900">
                Item {gi + 1}{" "}
                <span className="font-normal text-stone-500">
                  · {g.length} photo{g.length === 1 ? "" : "s"}
                  {byFolder && g[0].folder ? ` · ${g[0].folder.split("/").pop()}` : ""}
                </span>
              </span>
              {gi > 0 ? (
                <button type="button" onClick={() => setGroups((x) => mergeWithPrevious(x, gi))} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-stone-600 hover:bg-stone-100">
                  <Merge className="size-4" aria-hidden /> Combine with item {gi}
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
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => (setPhase("pick"), setFiles([]), setGroups([]), setSkipped([]))}>
              Start over
            </Button>
            <label className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-stone-700 hover:bg-stone-100">
              <ImagePlus className="size-4" aria-hidden /> Add more
              <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => fromInput(e.target.files)} />
            </label>
          </div>
          <Button onClick={() => run()} data-testid="import-start" icon={<CheckCircle2 className="size-4" aria-hidden />}>
            Upload {groups.length.toLocaleString()} item{groups.length === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
    </div>
  );
}
