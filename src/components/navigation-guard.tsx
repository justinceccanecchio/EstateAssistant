"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface Guard {
  label: string;
  hasUnsaved: () => boolean;
  flush: () => Promise<boolean>;
  discard: () => void;
}

interface GuardContext {
  register: (g: Guard) => () => void;
  /** Navigate after saving pending edits (or asking what to do if saving fails). */
  navigate: (href: string) => Promise<void>;
  /** Save all pending edits. Resolves false (and shows the dialog) when something can't be saved. */
  flushAll: () => Promise<boolean>;
}

const Ctx = createContext<GuardContext | null>(null);

/**
 * App-wide protection against losing edits on in-app navigation. Any
 * component with unsaved changes registers a guard; clicks on internal links
 * wait for those changes to save. If saving fails the operator chooses:
 * retry, leave without saving, or stay.
 */
export function NavigationGuardProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const guards = useRef(new Set<Guard>());
  const [dialog, setDialog] = useState<{ href: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const register = useCallback((g: Guard) => {
    guards.current.add(g);
    return () => void guards.current.delete(g);
  }, []);

  const flushAll = useCallback(async () => {
    const active = [...guards.current].filter((g) => g.hasUnsaved());
    if (!active.length) return true;
    const results = await Promise.all(active.map((g) => g.flush()));
    return results.every(Boolean);
  }, []);

  const navigate = useCallback(
    async (href: string) => {
      setBusy(true);
      const ok = await flushAll();
      setBusy(false);
      if (ok) router.push(href);
      else setDialog({ href });
    },
    [flushAll, router],
  );

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
      if (![...guards.current].some((g) => g.hasUnsaved())) return;
      e.preventDefault();
      e.stopPropagation();
      void navigate(url.pathname + url.search + url.hash);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [navigate]);

  return (
    <Ctx.Provider value={{ register, navigate, flushAll }}>
      {children}
      {busy ? (
        <div className="no-print fixed inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-brand-600" role="status">
          <span className="sr-only">Saving changes…</span>
        </div>
      ) : null}
      {dialog ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/40 p-4 sm:items-center" role="presentation">
          <div role="alertdialog" aria-modal="true" aria-labelledby="guard-title" aria-describedby="guard-desc" className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" aria-hidden />
              <div>
                <h2 id="guard-title" className="font-semibold text-stone-900">
                  Your latest changes aren&apos;t saved
                </h2>
                <p id="guard-desc" className="mt-1 text-sm text-stone-600">
                  We couldn&apos;t reach the server. Try saving again, stay here, or leave and lose these edits.
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="ghost"
                onClick={() => {
                  for (const g of guards.current) g.discard();
                  const href = dialog.href;
                  setDialog(null);
                  if (href) router.push(href);
                }}
              >
                Leave without saving
              </Button>
              <Button variant="secondary" autoFocus onClick={() => setDialog(null)}>
                Stay
              </Button>
              <Button
                onClick={async () => {
                  const href = dialog.href;
                  setDialog(null);
                  if (href) await navigate(href);
                  else await flushAll();
                }}
              >
                Save and leave
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </Ctx.Provider>
  );
}

export function useRegisterGuard(guard: Guard) {
  const ctx = useContext(Ctx);
  const ref = useRef(guard);
  useEffect(() => {
    ref.current = guard;
  });
  useEffect(() => {
    if (!ctx) return;
    return ctx.register({
      get label() {
        return ref.current.label;
      },
      hasUnsaved: () => ref.current.hasUnsaved(),
      flush: () => ref.current.flush(),
      discard: () => ref.current.discard(),
    });
  }, [ctx]);
}

/** Programmatic navigation that saves pending edits first. */
export function useGuardedNavigation() {
  const ctx = useContext(Ctx);
  const router = useRouter();
  return {
    push: (href: string) => (ctx ? ctx.navigate(href) : Promise.resolve(router.push(href))),
    flushAll: () => (ctx ? ctx.flushAll() : Promise.resolve(true)),
  };
}
