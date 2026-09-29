"use client";

import Link from "next/link";
import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { api } from "@/lib/client/api";
import { formatMoney } from "@/lib/format";

interface Preview {
  preview: { line: number; title: string; category: string | null; location: string | null; quantity: number; price: number | null }[];
  count: number;
  errors: { line: number; error: string }[];
}

export function CsvImport({ saleId }: { saleId: string }) {
  const [csv, setCsv] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<{ created: number; errors: Preview["errors"] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Card>
      <CardHeader title={<span className="inline-flex items-center gap-2"><FileSpreadsheet className="size-4 text-stone-500" aria-hidden /> Import from a spreadsheet</span>} description="CSV with a Title column; optional Category, Room, Quantity, Price, Notes. Prices come in as drafts for review." />
      <div className="space-y-3 p-4 sm:p-5">
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label="Choose a CSV file"
          data-testid="csv-input"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setError(null);
            setResult(null);
            const text = await f.text();
            setCsv(text);
            setBusy(true);
            try {
              setPreview(await api<Preview>(`/api/sales/${saleId}/import-csv`, { method: "POST", json: { csv: text, dry_run: true } }));
            } catch (err) {
              setPreview(null);
              setError(err instanceof Error ? err.message : "Couldn't read that file.");
            } finally {
              setBusy(false);
            }
          }}
          className="block w-full max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-stone-100 file:px-3 file:py-2 file:text-sm file:font-medium"
        />
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {preview && !result ? (
          <div className="space-y-2">
            <p className="text-sm text-stone-700">
              {preview.count.toLocaleString()} rows ready{preview.errors.length ? ` · ${preview.errors.length} skipped` : ""}
            </p>
            <ul className="max-h-48 overflow-y-auto rounded-lg border border-stone-200 text-sm">
              {preview.preview.map((r) => (
                <li key={r.line} className="flex justify-between gap-2 border-b border-stone-100 px-3 py-1.5 last:border-0">
                  <span className="truncate">
                    {r.quantity > 1 ? `${r.quantity} × ` : ""}
                    {r.title}
                    <span className="text-stone-500">{[r.category, r.location].filter(Boolean).length ? ` · ${[r.category, r.location].filter(Boolean).join(" · ")}` : ""}</span>
                  </span>
                  <span className="tabular-nums">{r.price != null ? formatMoney(r.price) : "—"}</span>
                </li>
              ))}
            </ul>
            {preview.errors.length ? (
              <ul className="max-h-24 overflow-y-auto text-xs text-amber-800">
                {preview.errors.slice(0, 50).map((e) => (
                  <li key={e.line}>
                    Row {e.line}: {e.error}
                  </li>
                ))}
              </ul>
            ) : null}
            <Button
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  setResult(await api(`/api/sales/${saleId}/import-csv`, { method: "POST", json: { csv } }));
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Import failed.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Import {preview.count.toLocaleString()} items
            </Button>
          </div>
        ) : null}
        {result ? (
          <p className="text-sm text-emerald-800" role="status">
            Imported {result.created.toLocaleString()} items.{" "}
            <Link href={`/sales/${saleId}`} className="font-medium underline">
              Back to the project
            </Link>
          </p>
        ) : null}
      </div>
    </Card>
  );
}
