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
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const layout = parseLayout(str("layout"));
  const showQr = str("qr") === "1";
  const showSale = str("sale") !== "0";
  const showRoom = str("room") === "1";
  const chosen = str("items") ? str("items").split(",").filter(Boolean) : null;

  const sale = await requireSale(saleId);
  const repo = await getRepo();
  const all = await repo.listItems(sale.id);
  const approved = taggableItems(all);
  const items = chosen ? approved.filter((i) => chosen.includes(i.id)) : approved;
  const skipped = all.length - approved.length;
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
        <Link href={`/sales/${sale.id}`} className="mb-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> {sale.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Price tags</h1>
        <p className="mt-1 text-sm text-stone-600">Tags use approved prices only.</p>
        {approved.length ? (
          <PrintControls
            saleId={sale.id}
            layout={layout}
            qr={showQr}
            showSale={showSale}
            showRoom={showRoom}
            approved={approved.map((i) => ({ id: i.id, number: i.item_number, title: i.title ?? i.quick_label ?? "Untitled item", price: i.approved_price!, location: i.location }))}
            selectedIds={items.map((i) => i.id)}
            explicitSelection={Boolean(chosen)}
            pageCount={pages.length}
            skipped={skipped}
          />
        ) : null}
      </div>

      {approved.length === 0 ? (
        <div className="mt-6">
          <EmptyState icon={<Tags className="size-6" aria-hidden />} title="No approved items yet" action={<ButtonLink href={`/sales/${sale.id}/review`}>Start batch review</ButtonLink>}>
            Tags are printed only for approved items, using the price you approved.
          </EmptyState>
        </div>
      ) : items.length === 0 ? (
        <p className="no-print mt-8 text-center text-sm text-stone-500">No tags selected. Choose at least one item above.</p>
      ) : (
        <div className="print-plain mt-6 overflow-x-auto print:mt-0 print:overflow-visible" data-testid="tag-sheet">
          {pages.map((page, pi) => (
            <section key={pi} className="tag-page" aria-label={`Tag page ${pi + 1} of ${pages.length}`} style={{ gridTemplateColumns: `repeat(${cfg.cols}, 1fr)`, gridTemplateRows: `repeat(${cfg.rows}, 1fr)` }}>
              {page.map((i) => (
                <article key={i.id} className="tag" data-testid="price-tag">
                  <div className="flex items-start justify-between gap-2" style={{ fontSize: big ? "2.4cqw" : "1.9cqw" }}>
                    <span className="font-mono font-semibold">#{itemNumber(i.item_number)}</span>
                    <span className="min-w-0 truncate text-right text-stone-500">{[showRoom ? i.location : null, showSale ? sale.name : null].filter(Boolean).join(" · ")}</span>
                  </div>
                  <p className="mt-[2cqw] line-clamp-3 break-words font-semibold leading-tight" style={{ fontSize: big ? "3.6cqw" : "2.6cqw" }}>
                    {shortTitle(i.title ?? i.quick_label, big ? 70 : 52)}
                  </p>
                  <div className="mt-auto flex items-end justify-between gap-2">
                    <div>
                      <p className="font-bold tabular-nums leading-none tracking-tight" style={{ fontSize: big ? "10cqw" : "7.5cqw" }} data-testid="tag-price">
                        {tagPrice(i.approved_price!)}
                      </p>
                      {i.quantity > 1 ? (
                        <p className="mt-[1cqw] font-semibold text-stone-700" style={{ fontSize: big ? "2.4cqw" : "1.9cqw" }} data-testid="tag-lot">
                          for the set of {i.quantity}
                        </p>
                      ) : null}
                    </div>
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
