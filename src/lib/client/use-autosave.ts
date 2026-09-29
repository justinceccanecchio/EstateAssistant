"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRegisterGuard } from "@/components/navigation-guard";
import { api } from "./api";

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

/**
 * Debounced, serialized autosave. Only one request is in flight at a time,
 * so a slow response can never overwrite newer edits; edits made while a
 * request is in flight are merged and sent next. Pending edits are flushed
 * before in-app navigation (via NavigationGuard) and sent with `keepalive`
 * when the page is hidden or the component unmounts (browser back, reload).
 */
export function useAutosave<TPatch extends Record<string, unknown>, TResponse>({
  url,
  onSaved,
  delay = 700,
  label = "changes",
}: {
  url: string;
  onSaved?: (response: TResponse, meta: { stillPending: boolean }) => void;
  delay?: number;
  label?: string;
}) {
  const pending = useRef<Partial<TPatch>>({});
  const inFlight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const urlRef = useRef(url);
  const onSavedRef = useRef(onSaved);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    urlRef.current = url;
    onSavedRef.current = onSaved;
  });

  const hasPending = () => Object.keys(pending.current).length > 0;

  const send = useCallback(async (): Promise<boolean> => {
    while (inFlight.current) await inFlight.current;
    if (!hasPending()) return true;
    const body = pending.current;
    pending.current = {};
    setStatus("saving");
    const run = (async () => {
      try {
        const res = await api<TResponse>(urlRef.current, { method: "PATCH", json: body });
        const stillPending = hasPending();
        setError(null);
        setStatus(stillPending ? "pending" : "saved");
        onSavedRef.current?.(res, { stillPending });
        return true;
      } catch (e) {
        // Keep the unsaved edits (newer edits win over the failed ones).
        pending.current = { ...body, ...pending.current };
        setError((e as Error).message);
        setStatus("error");
        return false;
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = run;
    return run;
  }, []);

  const scheduleRef = useRef<() => void>(() => {});
  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void send().then((ok) => {
        // Edits typed while the request was in flight go out next.
        if (ok && hasPending()) scheduleRef.current();
      });
    }, delay);
  }, [delay, send]);
  useEffect(() => {
    scheduleRef.current = schedule;
  }, [schedule]);

  const queue = useCallback(
    (patch: Partial<TPatch>) => {
      pending.current = { ...pending.current, ...patch };
      setStatus("pending");
      schedule();
    },
    [schedule],
  );

  /** Save everything now. Resolves true when nothing is left unsaved. */
  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (inFlight.current) await inFlight.current;
    if (!hasPending()) return true;
    const ok = await send();
    return ok && !hasPending();
  }, [send]);

  const discard = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = {};
    setStatus("idle");
    setError(null);
  }, []);

  const unsaved = useCallback(() => hasPending() || inFlight.current !== null, []);

  useRegisterGuard({ label, hasUnsaved: unsaved, flush, discard });

  // Last-chance delivery when leaving (back button, reload, tab close, unmount).
  useEffect(() => {
    const sendBeacon = () => {
      if (!hasPending()) return;
      const body = JSON.stringify(pending.current);
      pending.current = {};
      void fetch(urlRef.current, { method: "PATCH", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasPending() || inFlight.current) e.preventDefault();
    };
    window.addEventListener("pagehide", sendBeacon);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("pagehide", sendBeacon);
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (timer.current) clearTimeout(timer.current);
      sendBeacon();
    };
  }, []);

  return { queue, flush, discard, status, error, retry: send, unsaved };
}
