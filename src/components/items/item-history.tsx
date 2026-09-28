import { History } from "lucide-react";
import { formatMoney, formatRelative } from "@/lib/format";
import type { ActivityEntry, AnalysisRun } from "@/lib/types";

export function ItemHistory({ activity, runs }: { activity: ActivityEntry[]; runs: AnalysisRun[] }) {
  return (
    <details className="group rounded-xl border border-stone-200 bg-white">
      <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-semibold text-stone-800">
        <History className="size-4 text-stone-500" aria-hidden />
        History
        <span className="font-normal text-stone-500">({activity.length})</span>
      </summary>
      <div className="border-t border-stone-100 px-4 py-3">
        {activity.length ? (
          <ol className="space-y-2">
            {activity.map((a) => (
              <li key={a.id} className="flex justify-between gap-3 text-sm">
                <span className="text-stone-700">{a.message}</span>
                <time className="shrink-0 text-xs text-stone-500" dateTime={a.created_at}>
                  {formatRelative(a.created_at)}
                </time>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-stone-500">No activity yet.</p>
        )}
        {runs.length ? (
          <div className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">AI runs</h3>
            <ul className="mt-2 space-y-1.5 text-xs text-stone-600">
              {runs.map((r) => (
                <li key={r.id} className="rounded-md bg-stone-50 px-2.5 py-1.5">
                  <span className={r.status === "failed" ? "font-medium text-red-700" : r.status === "running" ? "text-sky-700" : "text-stone-800"}>{r.status}</span>
                  {" · "}
                  {r.provider}/{r.model}
                  {r.latency_ms != null ? ` · ${(r.latency_ms / 1000).toFixed(1)}s` : ""}
                  {r.input_tokens != null ? ` · ${r.input_tokens.toLocaleString()} in / ${r.output_tokens?.toLocaleString()} out tokens` : ""}
                  {r.estimated_cost_usd != null ? ` · ~${formatMoney(r.estimated_cost_usd, { cents: true })}` : ""}
                  {" · "}
                  {formatRelative(r.started_at)}
                  {r.error ? <span className="block text-red-700">{r.error}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  );
}
