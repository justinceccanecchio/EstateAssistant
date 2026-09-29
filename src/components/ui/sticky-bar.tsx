"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Phone-only sticky action bar. Respects the safe-area inset and hides while
 * the on-screen keyboard is editing a field elsewhere on the page, so it
 * never covers the field being typed into.
 */
export function StickyBar({ children, className, label }: { children: ReactNode; className?: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    const update = () => {
      const keyboard = vv ? window.innerHeight - vv.height > 140 : false;
      const active = document.activeElement as HTMLElement | null;
      const editing = !!active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && !ref.current?.contains(active);
      setHidden(keyboard && editing);
    };
    vv?.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      vv?.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);
  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      className={cn(
        "no-print fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 px-3 pt-3 backdrop-blur sm:hidden",
        "pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        hidden && "hidden",
        className,
      )}
    >
      {children}
    </div>
  );
}
