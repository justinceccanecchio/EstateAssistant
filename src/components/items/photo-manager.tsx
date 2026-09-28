"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Camera, ImagePlus, RotateCw, Star, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { prepareImage, uploadWithProgress } from "@/lib/client/upload";
import { cn } from "@/lib/cn";
import { photoUrl } from "@/lib/photo-url";
import type { ItemPhoto } from "@/lib/types";

interface Pending {
  key: string;
  file: File;
  preview: string;
  progress: number;
  error: string | null;
}

const TIPS = ["Whole item", "Maker's mark", "Model number", "Label", "Damage / wear", "Detail"];
const MAX_PARALLEL = 2;

export function PhotoManager({
  itemId,
  ensureItem,
  photos,
  onPhotosChange,
  onBusyChange,
  disabled,
  compact,
}: {
  itemId: string | null;
  /** Create the item on first upload so photos are never orphaned. */
  ensureItem?: () => Promise<string>;
  photos: ItemPhoto[];
  onPhotosChange: (photos: ItemPhoto[]) => void;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const toast = useToast();
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const libraryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  const busy = pending.some((p) => !p.error);
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

  const uploadOne = useCallback(
    async (p: Pending, id: string) => {
      try {
        const blob = await prepareImage(p.file);
        const { photo } = await uploadWithProgress<{ photo: ItemPhoto }>(`/api/items/${id}/photos`, blob, p.file.name || "photo.jpg", (f) =>
          setPending((all) => all.map((x) => (x.key === p.key ? { ...x, progress: f } : x))),
        );
        photosRef.current = [...photosRef.current, photo];
        onPhotosChange(photosRef.current);
        setPending((all) => all.filter((x) => x.key !== p.key));
        URL.revokeObjectURL(p.preview);
      } catch (err) {
        setPending((all) => all.map((x) => (x.key === p.key ? { ...x, error: (err as Error).message, progress: 0 } : x)));
      }
    },
    [onPhotosChange],
  );

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
      if (!list.length) {
        toast("Only photos can be added.", "error");
        return;
      }
      const entries: Pending[] = list.map((file) => ({
        key: `${Date.now()}-${Math.random()}`,
        file,
        preview: URL.createObjectURL(file),
        progress: 0,
        error: null,
      }));
      setPending((all) => [...all, ...entries]);
      let id = itemId;
      try {
        if (!id && ensureItem) id = await ensureItem();
      } catch (err) {
        setPending((all) => all.map((x) => (entries.some((e) => e.key === x.key) ? { ...x, error: (err as Error).message } : x)));
        return;
      }
      if (!id) return;
      const queue = [...entries];
      const workers = Array.from({ length: Math.min(MAX_PARALLEL, queue.length) }, async () => {
        while (queue.length) await uploadOne(queue.shift()!, id!);
      });
      await Promise.all(workers);
    },
    [itemId, ensureItem, toast, uploadOne],
  );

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
  }

  async function remove(photo: ItemPhoto) {
    setConfirmDelete(null);
    const prev = photos;
    onPhotosChange(photos.filter((p) => p.id !== photo.id));
    try {
      await api(`/api/items/${itemId}/photos/${photo.id}`, { method: "DELETE" });
    } catch (err) {
      onPhotosChange(prev);
      toast((err as Error).message, "error");
    }
  }

  const empty = photos.length === 0 && pending.length === 0;

  return (
    <div>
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
          if (e.target.files?.length) void addFiles(e.target.files);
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
          if (e.target.files?.length) void addFiles(e.target.files);
          e.target.value = "";
        }}
      />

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
          void addFiles(e.dataTransfer.files);
        }}
        className={cn("rounded-xl transition-colors", dragOver && "bg-brand-50 ring-2 ring-brand-500 ring-offset-2")}
      >
        {empty ? (
          <div className="flex flex-col items-center rounded-xl border-2 border-dashed border-stone-300 bg-white px-4 py-8 text-center sm:py-12">
            <div className="grid size-14 place-items-center rounded-full bg-brand-50 text-brand-600">
              <ImagePlus className="size-7" aria-hidden />
            </div>
            <p className="mt-3 text-base font-semibold text-stone-900">Add photos of this item</p>
            <p className="mt-1 hidden text-sm text-stone-500 sm:block">Drag photos here, or choose them from your computer.</p>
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
            <ul className={cn("grid gap-2", compact ? "grid-cols-3" : "grid-cols-3 sm:grid-cols-4")} aria-label="Item photos">
              {photos.map((p, i) => (
                <li
                  key={p.id}
                  draggable={!disabled}
                  onDragStart={() => setDragIndex(i)}
                  onDragOver={(e) => {
                    if (dragIndex === null) return;
                    e.preventDefault();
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
                  className={cn("group relative overflow-hidden rounded-lg border border-stone-200 bg-stone-100", dragIndex === i && "opacity-40")}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photoUrl(p, "thumb")} alt={`Photo ${i + 1}${i === 0 ? " (primary)" : ""}`} className="aspect-square w-full object-cover" />
                  {i === 0 ? (
                    <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-brand-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                      <Star className="size-3 fill-current" aria-hidden /> Primary
                    </span>
                  ) : null}
                  {!disabled ? (
                    confirmDelete === p.id ? (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-stone-900/75 p-2">
                        <button type="button" onClick={() => remove(p)} className="w-full rounded-md bg-red-600 px-2 py-1.5 text-xs font-semibold text-white">
                          Delete photo
                        </button>
                        <button type="button" onClick={() => setConfirmDelete(null)} className="w-full rounded-md bg-white px-2 py-1.5 text-xs font-semibold text-stone-800">
                          Keep
                        </button>
                      </div>
                    ) : (
                      <div className="absolute inset-x-0 bottom-0 flex justify-between gap-0.5 bg-gradient-to-t from-stone-900/70 to-transparent p-1 pt-4 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                        <div className="flex gap-0.5">
                          <IconBtn label={`Move photo ${i + 1} earlier`} onClick={() => move(i, -1)} disabled={i === 0}>
                            <ArrowLeft className="size-3.5" />
                          </IconBtn>
                          <IconBtn label={`Move photo ${i + 1} later`} onClick={() => move(i, 1)} disabled={i === photos.length - 1}>
                            <ArrowRight className="size-3.5" />
                          </IconBtn>
                        </div>
                        <div className="flex gap-0.5">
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
                    )
                  ) : null}
                </li>
              ))}
              {pending.map((p) => (
                <li key={p.key} className="relative overflow-hidden rounded-lg border border-stone-200 bg-stone-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.preview} alt="Uploading photo" className={cn("aspect-square w-full object-cover", !p.error && "opacity-60")} />
                  {p.error ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-red-950/70 p-2 text-center">
                      <p className="line-clamp-3 text-[11px] leading-tight text-white">{p.error}</p>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded bg-white px-2 py-1 text-[11px] font-semibold text-stone-900"
                          onClick={() => {
                            setPending((all) => all.map((x) => (x.key === p.key ? { ...x, error: null } : x)));
                            void (async () => {
                              const id = itemId ?? (ensureItem ? await ensureItem() : null);
                              if (id) await uploadOne({ ...p, error: null }, id);
                            })();
                          }}
                        >
                          <RotateCw className="size-3" aria-hidden /> Retry
                        </button>
                        <button type="button" className="rounded bg-white/20 px-2 py-1 text-[11px] font-semibold text-white" onClick={() => setPending((all) => all.filter((x) => x.key !== p.key))}>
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
    </div>
  );
}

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
    <button type="button" aria-label={label} title={label} className="grid size-7 place-items-center rounded-md bg-white/90 text-stone-800 hover:bg-white disabled:opacity-30" {...props}>
      {children}
    </button>
  );
}
