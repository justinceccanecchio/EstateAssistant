import { ItemHistory } from "@/components/items/item-history";
import { ItemWorkspace } from "@/components/items/item-workspace";
import { PresenceNotice } from "@/components/presence/presence-notice";
import { configuredProviders } from "@/lib/comps";
import { currentPricingWarnings } from "@/lib/pricing/engine";
import { activeAiProvider, env } from "@/lib/env";
import { itemNumber } from "@/lib/format";
import { getItemPage } from "@/lib/queries";
import { MAX_ANALYSIS_PHOTOS } from "@/lib/services/photos";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/sales/[saleId]/items/[itemId]">) {
  const { saleId, itemId } = await params;
  try {
    const { item } = await getItemPage(saleId, itemId);
    return { title: `#${itemNumber(item.item_number)} ${item.title ?? item.quick_label ?? "Item"}` };
  } catch {
    return { title: "Item" };
  }
}

export default async function ItemPage({ params, searchParams }: PageProps<"/sales/[saleId]/items/[itemId]">) {
  const { saleId, itemId } = await params;
  const sp = await searchParams;
  const data = await getItemPage(saleId, itemId);
  return (
    <>
    <PresenceNotice itemId={data.item.id} />
    <ItemWorkspace
      key={data.item.id}
      sale={{ id: data.sale.id, name: data.sale.name, is_demo: data.sale.is_demo }}
      item={{ ...data.item, pricing_warnings: currentPricingWarnings(data.item.pricing_warnings, data.comparables) }}
      photos={data.photos}
      comparables={data.comparables}
      latestRun={data.latestPricingRun}
      nav={data.nav}
      externalSources={configuredProviders().map((p) => p.status().name)}
      aiProvider={activeAiProvider()}
      staleMs={env.analysisStaleMs}
      maxAnalysisPhotos={MAX_ANALYSIS_PHOTOS}
      fromReview={sp.from === "review"}
      history={<ItemHistory activity={data.activity} runs={data.analysisRuns} />}
    />
    </>
  );
}
