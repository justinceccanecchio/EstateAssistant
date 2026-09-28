import Link from "next/link";
import QRCode from "qrcode";
import { ArrowLeft, Tags } from "lucide-react";
import { PrintControls } from "@/components/tags/print-controls";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { getRepo } from "@/lib/db";
import { env } from "@/lib/env";
import { itemNumber } from "@/lib/format";
import { requireSale } from "@/lib/queries";
import { paginate, parseLayout, shortTitle, TAG_LAYOUTS, taggableItems, tagPrice } from "@/lib/tags";

export const dynamic = "force-dynamic";
export const metadata = { title: "Price tags" };

export default async function TagsPage({ params, searchParams }: PageProps<"/sales/[saleId]/tags">) {
  const { saleId } = await params;
  const sp = await searchParams;
  const layout = parseLayout(typeof sp.layout === "string" ? sp.layout : null);
  const showQr = sp.qr === "1";
  const showSale = sp.sale !== "0";
  const sale = await requireSale(saleId);
  const repo = await getRepo();
  const all = await repo.listItems(sale.id);
  const items = taggableItems(all);
  const waiting = all.length - items.length;
  const cfg = TAG_LAYOUTS[layout];

  const qr: Record<string, string> = {};
  if (showQr) {
    for (const i of items) {
      const svg = await QRCode.toString(`${env.appUrl}/sales/${sale.id}/items/${i.id}`, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
      qr[i.id] = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
    }
  }
  const pages = paginate(items, cfg.perPage);
  const big = layout === 4;

  return (
    <div>
      <div className="no-print">
        <Link href={`/sales/${sale.id}`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> {sale.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Price tags</h1>
        <p className="mt-1 text-sm text-stone-600">
          {items.length} approved item{items.length === 1 ? "" : "s"} · letter paper · tags use approved prices only
          {waiting > 0 ? ` · ${waiting} item${waiting === 1 ? "" : "s"} not yet approved` : ""}
        </p>
        {items.length ? <PrintControls saleId={sale.id} layout={layout} qr={showQr} showSale={showSale} count={items.length} /> : null}
      </div>

      {items.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<Tags className="size-6" aria-hidden />}
            title="No approved items yet"
            action={<ButtonLink href={`/sales/${sale.id}/review`}>Start batch review</ButtonLink>}
          >
            Tags are printed only for approved items, using the price you approved.
          </EmptyState>
        </div>
      ) : (
        <div className="print-plain mt-6 overflow-x-auto print:mt-0 print:overflow-visible" data-testid="tag-sheet">
          {pages.map((page, pi) => (
            <section key={pi} className="tag-page" aria-label={`Tag page ${pi + 1}`} style={{ gridTemplateColumns: `repeat(${cfg.cols}, 1fr)`, gridTemplateRows: `repeat(${cfg.rows}, 1fr)` }}>
              {page.map((i) => (
                <article key={i.id} className="tag" data-testid="price-tag">
                  <div className="flex items-start justify-between gap-2" style={{ fontSize: big ? "2.4cqw" : "1.9cqw" }}>
                    <span className="font-mono font-semibold">#{itemNumber(i.item_number)}</span>
                    {showSale ? <span className="truncate text-right text-stone-500">{sale.name}</span> : null}
                  </div>
                  <p className="mt-[2cqw] font-semibold leading-tight" style={{ fontSize: big ? "3.6cqw" : "2.6cqw" }}>
                    {shortTitle(i.title ?? i.quick_label, big ? 60 : 44)}
                    {i.quantity > 1 && !(i.title ?? "").includes(String(i.quantity)) ? <span className="font-normal text-stone-600"> · set of {i.quantity}</span> : null}
                  </p>
                  <div className="mt-auto flex items-end justify-between gap-2">
                    <p className="font-bold tabular-nums leading-none tracking-tight" style={{ fontSize: big ? "10cqw" : "7.5cqw" }} data-testid="tag-price">
                      {tagPrice(i.approved_price!)}
                    </p>
                    {showQr && qr[i.id] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={qr[i.id]} alt={`QR code for item ${itemNumber(i.item_number)}`} style={{ width: big ? "11cqw" : "8cqw", height: "auto" }} />
                    ) : null}
                  </div>
                </article>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
