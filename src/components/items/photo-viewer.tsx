"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/cn";

export interface ViewerPhoto {
  id: string;
  src: string;
  alt: string;
}

/**
 * Enlarged photo viewer for reading maker's marks and labels. Keyboard:
 * ←/→ previous/next, +/− zoom, Esc close. Zoomed photos scroll to pan.
 */
export function PhotoViewer({
  photos,
  index,
  onIndex,
  onClose,
  actions,
}: {
  photos: ViewerPhoto[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  actions?: (photo: ViewerPhoto, index: number) => ReactNode;
}) {
  const [zoom, setZoom] = useState(1);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<Element | null>(null);
  const photo = photos[index];

  useEffect(() => {
    returnFocus.current = document.activeElement;
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
      (returnFocus.current as HTMLElement | null)?.focus?.();
    };
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" && index < photos.length - 1) onIndex(index + 1);
      else if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      else if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(4, z + 1));
      else if (e.key === "-") setZoom((z) => Math.max(1, z - 1));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, photos.length, onIndex, onClose]);

  const [shownIndex, setShownIndex] = useState(index);
  if (shownIndex !== index) {
    setShownIndex(index);
    setZoom(1);
  }

  if (!photo) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label={`Photo ${index + 1} of ${photos.length}`} className="fixed inset-0 z-50 flex flex-col bg-stone-950/95 text-white">
      <div className="flex items-center justify-between gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <p className="text-sm tabular-nums">
          Photo {index + 1} of {photos.length}
        </p>
        <div className="flex items-center gap-1">
          <ViewerButton label="Zoom out" onClick={() => setZoom((z) => Math.max(1, z - 1))} disabled={zoom === 1}>
            <ZoomOut className="size-5" />
          </ViewerButton>
          <span className="w-10 text-center text-sm tabular-nums" aria-live="polite">
            {zoom}×
          </span>
          <ViewerButton label="Zoom in" onClick={() => setZoom((z) => Math.min(4, z + 1))} disabled={zoom === 4}>
            <ZoomIn className="size-5" />
          </ViewerButton>
          <button ref={closeRef} type="button" onClick={onClose} className="ml-2 grid size-11 place-items-center rounded-lg bg-white/10 hover:bg-white/20" aria-label="Close photo viewer">
            <X className="size-5" />
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div className={cn("absolute inset-0", zoom > 1 ? "overflow-auto" : "flex items-center justify-center overflow-hidden")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.src}
            alt={photo.alt}
            onClick={() => setZoom((z) => (z >= 3 ? 1 : z + 1))}
            className={cn("select-none", zoom === 1 ? "max-h-full max-w-full cursor-zoom-in object-contain" : "max-w-none cursor-zoom-out")}
            style={zoom > 1 ? { width: `${zoom * 100}%` } : undefined}
            draggable={false}
          />
        </div>
        {index > 0 ? (
          <button type="button" onClick={() => onIndex(index - 1)} aria-label="Previous photo" className="absolute left-2 top-1/2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-black/50 hover:bg-black/70">
            <ChevronLeft className="size-6" />
          </button>
        ) : null}
        {index < photos.length - 1 ? (
          <button type="button" onClick={() => onIndex(index + 1)} aria-label="Next photo" className="absolute right-2 top-1/2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-black/50 hover:bg-black/70">
            <ChevronRight className="size-6" />
          </button>
        ) : null}
      </div>

      {actions ? <div className="flex flex-wrap justify-center gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">{actions(photo, index)}</div> : null}
    </div>
  );
}

function ViewerButton({ label, children, ...props }: React.ComponentProps<"button"> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className="grid size-11 place-items-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30" {...props}>
      {children}
    </button>
  );
}

export function ViewerAction({ children, danger, ...props }: React.ComponentProps<"button"> & { danger?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-11 items-center gap-2 rounded-lg px-4 text-sm font-medium disabled:opacity-40",
        danger ? "bg-red-600 text-white hover:bg-red-700" : "bg-white/10 text-white hover:bg-white/20",
      )}
      {...props}
    >
      {children}
    </button>
  );
}
