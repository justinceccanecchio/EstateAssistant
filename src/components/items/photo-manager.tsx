"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Camera, Check, ImagePlus, Maximize2, RotateCw, Sparkles, Star, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, newRequestId } from "@/lib/client/api";
import { prepareImage, uploadWithProgress } from "@/lib/client/upload";
import { cn } from "@/lib/cn";
import { photoUrl } from "@/lib/photo-url";
import type { ItemPhoto } from "@/lib/types";
import { PhotoViewer, ViewerAction } from "./photo-viewer";

interface Pending {
  key: string;
  clientUploadId: string;
  /** The item this upload belongs to, fixed once known. Never changes to another item. */
  itemId: string | null;
  file: File;
  preview: string;
  progress: number;
  position: number;
  error: string | null;
}

export interface UploadState {
  uploading: number;
  failed: number;
}

export interface PhotoManagerHandle {
  retryFailed: () => void;
  discardFailed: () => void;
}

const TIPS = ["Whole item", "Maker's mark", "Model number", "Label", "Damage / wear"];
const MAX_PARALLEL = 2;

export interface AnalysisSelection {
  /** Photos the AI will analyze (effective selection). */
  selectedIds: string[];
  /** Photos used in the last completed analysis. */
  analyzedIds: string[];
  max: number;
  onChange: (ids: string[]) => void;
}

/**
 * Photos for ONE item. Uploads are bound to that item's id: the parent must
 * remount this component (via `key`) for a different item, so a failed upload
 * can never be retried onto another item.
 */
export const PhotoManager = forwardRef<
  PhotoManagerHandle,
  {
    itemId: string | null;
    ensureItem?: () => Promise<string>;
    photos: ItemPhoto[];
    onPhotosChange: (photos: ItemPhoto[]) => void;
    onUploadStateChange?: (s: UploadState) => void;
    disabled?: boolean;
    compact?: boolean;
    analysis?: AnalysisSelection;
  }
>(function PhotoManager({ itemId, ensureItem, photos, onPhotosChange, onUploadStateChange, disabled, compact, analysis }, ref) {
  const toast = useToast();
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [viewer, setViewer] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const libraryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const photosRef = useRef(photos);
  const pendingRef = useRef(pending);
  const boundItem = useRef<string | null>(itemId);
  useEffect(() => {
    photosRef.current = photos;
    pendingRef.current = pending;
    if (itemId) boundItem.current = itemId;
  });

  const uploading = pending.filter((p) => !p.error).length;
  const failed = pending.filter((p) => p.error).length;
  useEffect(() => onUploadStateChange?.({ uploading, failed }), [uploading, failed, onUploadStateChange]);

  // Release object URLs when the component goes away.
  useEffect(() => () => pendingRef.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const resolveItem = useCallback(async () => {
    if (boundItem.current) return boundItem.current;
    if (!ensureItem) throw new Error("Save the item first.");
    const id = await ensureItem();
    boundItem.current = id;
    return id;
  }, [ensureItem]);

  const uploadOne = useCallback(
    async (p: Pending) => {
      let id: string;
      try {
        id = p.itemId ?? (await resolveItem());
      } catch (err) {
        setPending((all) => all.map((x) => (x.key === p.key ? { ...x, error: (err as Error).message || "Couldn't save the item. Retry." } : x)));
        return;
      }
      setPending((all) => all.map((x) => (x.key === p.key ? { ...x, itemId: id, error: null } : x)));
      try {
        const blob = await prepareImage(p.file);
        const { photo } = await uploadWithProgress<{ photo: ItemPhoto }>(
          `/api/items/${id}/photos`,
          blob,
          p.file.name || "photo.jpg",
          { client_upload_id: p.clientUploadId, position: String(p.position) },
          (f) => setPending((all) => all.map((x) => (x.key === p.key ? { ...x, progress: f } : x))),
        );
        const next = [...photosRef.current.filter((x) => x.id !== photo.id), photo].sort((a, b) => a.position - b.position);
        photosRef.current = next;
        onPhotosChange(next);
        setPending((all) => all.filter((x) => x.key !== p.key));
        URL.revokeObjectURL(p.preview);
      } catch (err) {
        setPending((all) => all.map((x) => (x.key === p.key ? { ...x, error: (err as Error).message, progress: 0 } : x)));
      }
    },
    [onPhotosChange, resolveItem],
  );

  const runQueue = useCallback(
    async (entries: Pending[]) => {
      const queue = [...entries];
      await Promise.all(
        Array.from({ length: Math.min(MAX_PARALLEL, queue.length) }, async () => {
          while (queue.length) await uploadOne(queue.shift()!);
        }),
      );
    },
    [uploadOne],
  );

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
      if (!list.length) {
        toast("Only photos can be added.", "error");
        return;
      }
      // Order follows the operator's selection, not upload completion.
      const base = Date.now() * 100;
      const entries: Pending[] = list.map((file, i) => ({
        key: newRequestId(),
        clientUploadId: newRequestId(),
        itemId: boundItem.current,
        file,
        preview: URL.createObjectURL(file),
        progress: 0,
        position: base + i,
        error: null,
      }));
      setPending((all) => [...all, ...entries]);
      void runQueue(entries);
    },
    [toast, runQueue],
  );

  useImperativeHandle(ref, () => ({
    retryFailed: () => {
      const failedEntries = pendingRef.current.filter((p) => p.error);
      setPending((all) => all.map((x) => (x.error ? { ...x, error: null, progress: 0 } : x)));
      void runQueue(failedEntries.map((p) => ({ ...p, error: null })));
    },
    discardFailed: () => {
      pendingRef.current.filter((p) => p.error).forEach((p) => URL.revokeObjectURL(p.preview));
      setPending((all) => all.filter((x) => !x.error));
    },
  }));

  async function persistOrder(next: ItemPhoto[]) {
    const prev = photos;
    onPhotosChange(next);
    try {
      const res = await api<{ photos: ItemPhoto[] }>(`/api/items/${itemId}/photos`, { method: "PATCH", json: { order: next.map((p) => p.id) } });
      onPhotosChange(res.photos);
    } catch (err) {
      onPhotosChange(prev);
      toast((err as Error).message, "error");
    }
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= photos.length) return;
    const next = [...photos];
    [next[index], next[target]] = [next[target], next[index]];
    void persistOrder(next);
    if (viewer !== null) setViewer(target);
  }

  async function remove(photo: ItemPhoto) {
    setConfirmDelete(null);
    const prev = photos;
    const next = photos.filter((p) => p.id !== photo.id);
    onPhotosChange(next);
    if (viewer !== null) setViewer(next.length ? Math.min(viewer, next.length - 1) : null);
    try {
      await api(`/api/items/${itemId}/photos/${photo.id}`, { method: "DELETE" });
    } catch (err) {
      onPhotosChange(prev);
      toast((err as Error).message, "error");
    }
  }

  function toggleAnalysis(id: string) {
    if (!analysis) return;
    const on = analysis.selectedIds.includes(id);
    if (!on && analysis.selectedIds.length >= analysis.max) {
      toast(`The AI can look at up to ${analysis.max} photos. Turn one off first.`, "error");
      return;
    }
    const next = on ? analysis.selectedIds.filter((x) => x !== id) : [...analysis.selectedIds, id];
    if (!next.length) {
      toast("Keep at least one photo for analysis.", "error");
      return;
    }
    analysis.onChange(photos.filter((p) => next.includes(p.id)).map((p) => p.id));
  }

  const empty = photos.length === 0 && pending.length === 0;
  const fileInputs = (
    <>
      <input
        ref={libraryInput}
        type="file"
        accept="image/*,.heic,.heif"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="photo-input"
        onChange={(e) => {
          if (e.target.files?.length) addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          if (e.target.files?.length) addFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );

  return (
    <div>
      {fileInputs}
      <div
        onDragOver={(e) => {
          if (disabled || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          if (disabled || !e.dataTransfer.files.length) return;
          e.preventDefault();
          setDragOver(false);
          addFiles(e.dataTransfer.files);
        }}
        className={cn("rounded-xl transition-colors", dragOver && "bg-brand-50 ring-2 ring-brand-500 ring-offset-2")}
      >
        {empty ? (
          <div className="flex flex-col items-center rounded-xl border-2 border-dashed border-stone-300 bg-white px-4 py-7 text-center sm:py-10">
            <div className="grid size-14 place-items-center rounded-full bg-brand-50 text-brand-600">
              <ImagePlus className="size-7" aria-hidden />
            </div>
            <p className="mt-3 text-base font-semibold text-stone-900">Add photos of this item</p>
            <p className="mt-1 text-sm text-stone-500">
              <span className="sm:hidden">Take several photos — they all belong to this one item.</span>
              <span className="hidden sm:inline">Drag photos here, or choose several at once. They all belong to this one item.</span>
            </p>
            <div className="mt-5 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <Button size="lg" className="w-full sm:hidden" onClick={() => cameraInput.current?.click()} disabled={disabled} icon={<Camera className="size-5" aria-hidden />}>
                Take photo
              </Button>
              <Button
                size="lg"
                variant="secondary"
                className="w-full sm:w-auto sm:bg-brand-600 sm:text-white sm:hover:bg-brand-700"
                onClick={() => libraryInput.current?.click()}
                disabled={disabled}
                icon={<Upload className="size-5" aria-hidden />}
              >
                Choose photos
              </Button>
            </div>
            <PhotoTips />
          </div>
        ) : (
          <div>
            {analysis && photos.length > analysis.max ? (
              <p className="mb-2 flex items-start gap-1.5 text-xs text-stone-600">
                <Sparkles className="mt-0.5 size-3.5 shrink-0 text-brand-600" aria-hidden />
                The AI looks at {analysis.selectedIds.length} of {photos.length} photos (up to {analysis.max}). Open a photo to change which ones.
              </p>
            ) : null}
            <ul className={cn("grid gap-2", compact ? "grid-cols-3" : "grid-cols-3 sm:grid-cols-4")} aria-label="Item photos">
              {photos.map((p, i) => {
                const forAi = analysis?.selectedIds.includes(p.id);
                return (
                  <li
                    key={p.id}
                    draggable={!disabled}
                    onDragStart={() => setDragIndex(i)}
                    onDragOver={(e) => {
                      if (dragIndex !== null) e.preventDefault();
                    }}
                    onDrop={(e) => {
                      if (dragIndex === null || dragIndex === i) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const next = [...photos];
                      const [moved] = next.splice(dragIndex, 1);
                      next.splice(i, 0, moved);
                      setDragIndex(null);
                      void persistOrder(next);
                    }}
                    onDragEnd={() => setDragIndex(null)}
                    className={cn("group relative overflow-hidden rounded-lg border bg-stone-100", i === 0 ? "border-brand-600 ring-1 ring-brand-600" : "border-stone-200", dragIndex === i && "opacity-40")}
                  >
                    <button type="button" onClick={() => setViewer(i)} className="block w-full" aria-label={`Open photo ${i + 1}${i === 0 ? " (primary)" : ""}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photoUrl(p, "thumb")} alt={`Photo ${i + 1}${i === 0 ? " (primary)" : ""}`} className="aspect-square w-full object-cover" />
                    </button>
                    {i === 0 ? (
                      <span className="pointer-events-none absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-brand-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                        <Star className="size-3 fill-current" aria-hidden /> Primary
                      </span>
                    ) : null}
                    {analysis && photos.length > 1 ? (
                      <span
                        className={cn(
                          "pointer-events-none absolute right-1.5 top-1.5 inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-semibold",
                          forAi ? "bg-white/95 text-brand-700" : "bg-stone-900/70 text-white",
                        )}
                      >
                        {forAi ? <Check className="size-3" aria-hidden /> : <X className="size-3" aria-hidden />}
                        AI
                        <span className="sr-only">{forAi ? " (analyzed)" : " (not analyzed)"}</span>
                      </span>
                    ) : null}
                    {!disabled ? (
                      <div className="absolute inset-x-0 bottom-0 hidden justify-between gap-0.5 bg-gradient-to-t from-stone-900/70 to-transparent p-1 pt-4 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 sm:flex">
                        <div className="flex gap-0.5">
                          <IconBtn label={`Move photo ${i + 1} earlier`} onClick={() => move(i, -1)} disabled={i === 0}>
                            <ArrowLeft className="size-3.5" />
                          </IconBtn>
                          <IconBtn label={`Move photo ${i + 1} later`} onClick={() => move(i, 1)} disabled={i === photos.length - 1}>
                            <ArrowRight className="size-3.5" />
                          </IconBtn>
                        </div>
                        <div className="flex gap-0.5">
                          <IconBtn label={`Enlarge photo ${i + 1}`} onClick={() => setViewer(i)}>
                            <Maximize2 className="size-3.5" />
                          </IconBtn>
                          {i !== 0 ? (
                            <IconBtn label={`Make photo ${i + 1} the primary photo`} onClick={() => persistOrder([p, ...photos.filter((x) => x.id !== p.id)])}>
                              <Star className="size-3.5" />
                            </IconBtn>
                          ) : null}
                          <IconBtn label={`Delete photo ${i + 1}`} onClick={() => setConfirmDelete(p.id)}>
                            <Trash2 className="size-3.5" />
                          </IconBtn>
                        </div>
                      </div>
                    ) : null}
                    {confirmDelete === p.id ? (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-stone-900/80 p-2">
                        <button type="button" onClick={() => remove(p)} className="h-9 w-full rounded-md bg-red-600 px-2 text-xs font-semibold text-white">
                          Delete photo
                        </button>
                        <button type="button" onClick={() => setConfirmDelete(null)} className="h-9 w-full rounded-md bg-white px-2 text-xs font-semibold text-stone-800">
                          Keep
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
              {pending.map((p) => (
                <li key={p.key} className="relative overflow-hidden rounded-lg border border-stone-200 bg-stone-100" data-testid={p.error ? "failed-upload" : "pending-upload"}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.preview} alt={p.error ? "Photo that failed to upload" : "Uploading photo"} className={cn("aspect-square w-full object-cover", !p.error && "opacity-60")} />
                  {p.error ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-red-950/75 p-2 text-center">
                      <p className="line-clamp-4 text-[11px] leading-tight text-white" title={p.error}>
                        {p.error}
                      </p>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className="inline-flex h-8 items-center gap-1 rounded bg-white px-2 text-xs font-semibold text-stone-900"
                          onClick={() => {
                            setPending((all) => all.map((x) => (x.key === p.key ? { ...x, error: null } : x)));
                            void uploadOne({ ...p, error: null });
                          }}
                        >
                          <RotateCw className="size-3" aria-hidden /> Retry
                        </button>
                        <button
                          type="button"
                          className="h-8 rounded bg-white/20 px-2 text-xs font-semibold text-white"
                          onClick={() => {
                            URL.revokeObjectURL(p.preview);
                            setPending((all) => all.filter((x) => x.key !== p.key));
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="absolute inset-x-2 bottom-2">
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/70" role="progressbar" aria-label="Upload progress" aria-valuenow={Math.round(p.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                        <div className="h-full bg-brand-600 transition-[width]" style={{ width: `${Math.max(6, p.progress * 100)}%` }} />
                      </div>
                    </div>
                  )}
                </li>
              ))}
              {!disabled ? (
                <li className="flex aspect-square flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => cameraInput.current?.click()}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-stone-300 bg-white text-xs font-semibold text-stone-700 hover:border-brand-500 hover:text-brand-700 sm:hidden"
                  >
                    <Camera className="size-4" aria-hidden /> Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => libraryInput.current?.click()}
                    className="flex flex-1 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-stone-300 bg-white text-xs font-semibold text-stone-700 hover:border-brand-500 hover:text-brand-700"
                  >
                    <ImagePlus className="size-5" aria-hidden />
                    Add photos
                  </button>
                </li>
              ) : null}
            </ul>
            {!compact ? <PhotoTips className="justify-start" /> : null}
          </div>
        )}
      </div>

      {viewer !== null && photos[viewer] ? (
        <PhotoViewer
          photos={photos.map((p, i) => ({ id: p.id, src: photoUrl(p), alt: `Photo ${i + 1}${i === 0 ? " (primary)" : ""}` }))}
          index={viewer}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
          actions={
            disabled
              ? undefined
              : (vp, vi) => (
                  <>
                    {vi !== 0 ? (
                      <ViewerAction onClick={() => void persistOrder([photos[vi], ...photos.filter((x) => x.id !== vp.id)]).then(() => setViewer(0))}>
                        <Star className="size-4" aria-hidden /> Make primary
                      </ViewerAction>
                    ) : (
                      <ViewerAction disabled>
                        <Star className="size-4 fill-current" aria-hidden /> Primary photo
                      </ViewerAction>
                    )}
                    <ViewerAction onClick={() => move(vi, -1)} disabled={vi === 0} aria-label="Move earlier">
                      <ArrowLeft className="size-4" aria-hidden /> Earlier
                    </ViewerAction>
                    <ViewerAction onClick={() => move(vi, 1)} disabled={vi === photos.length - 1} aria-label="Move later">
                      Later <ArrowRight className="size-4" aria-hidden />
                    </ViewerAction>
                    {analysis && photos.length > 1 ? (
                      <ViewerAction onClick={() => toggleAnalysis(vp.id)} aria-pressed={analysis.selectedIds.includes(vp.id)}>
                        <Sparkles className="size-4" aria-hidden />
                        {analysis.selectedIds.includes(vp.id) ? "AI uses this photo" : "AI skips this photo"}
                      </ViewerAction>
                    ) : null}
                    <ViewerAction danger onClick={() => (confirmDelete === vp.id ? remove(photos[vi]) : setConfirmDelete(vp.id))}>
                      <Trash2 className="size-4" aria-hidden /> {confirmDelete === vp.id ? "Tap again to delete" : "Delete"}
                    </ViewerAction>
                  </>
                )
          }
        />
      ) : null}
    </div>
  );
});

function PhotoTips({ className }: { className?: string }) {
  return (
    <div className={cn("mt-4 flex flex-wrap justify-center gap-1.5 text-xs text-stone-500", className)}>
      <span className="font-medium">Helpful shots:</span>
      {TIPS.map((t) => (
        <span key={t} className="rounded-full bg-stone-100 px-2 py-0.5">
          {t}
        </span>
      ))}
    </div>
  );
}

function IconBtn({ label, children, ...props }: React.ComponentProps<"button"> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className="grid size-8 place-items-center rounded-md bg-white/90 text-stone-800 hover:bg-white disabled:opacity-30" {...props}>
      {children}
    </button>
  );
}
