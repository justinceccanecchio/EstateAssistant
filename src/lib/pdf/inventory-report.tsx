import "server-only";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import sharp from "sharp";
import { brand } from "@/config/brand";
import { getStorage } from "../db";
import { formatDateRange, formatMoney, itemNumber, saleLocation, CONDITION_LABELS } from "../format";
import { isDemoPath, readDemoAsset } from "../services/photos";
import type { Item, ItemPhoto, Sale } from "../types";

const s = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Helvetica", color: "#1c1917" },
  h1: { fontSize: 20, fontFamily: "Helvetica-Bold" },
  muted: { color: "#57534e" },
  summary: { flexDirection: "row", marginTop: 14, marginBottom: 16, gap: 10 },
  box: { flexGrow: 1, borderWidth: 1, borderColor: "#e7e5e4", borderRadius: 4, padding: 8 },
  boxLabel: { fontSize: 8, color: "#78716c", textTransform: "uppercase" },
  boxValue: { fontSize: 14, fontFamily: "Helvetica-Bold", marginTop: 2 },
  row: { flexDirection: "row", borderTopWidth: 1, borderColor: "#e7e5e4", paddingVertical: 10, gap: 12 },
  img: { width: 72, height: 72, objectFit: "cover", borderRadius: 3 },
  noImg: { width: 72, height: 72, backgroundColor: "#f5f5f4", borderRadius: 3 },
  title: { fontSize: 11, fontFamily: "Helvetica-Bold" },
  price: { fontSize: 13, fontFamily: "Helvetica-Bold", textAlign: "right", width: 70 },
  notes: { marginTop: 4, fontSize: 9, color: "#44403c", fontFamily: "Helvetica-Oblique" },
  footer: { position: "absolute", bottom: 20, left: 40, right: 40, fontSize: 8, color: "#78716c", flexDirection: "row", justifyContent: "space-between" },
});

async function thumbFor(photo: ItemPhoto | undefined): Promise<Buffer | null> {
  if (!photo) return null;
  try {
    const raw = isDemoPath(photo.storage_path) ? await readDemoAsset(photo.storage_path) : await getStorage().get(photo.thumb_path ?? photo.storage_path);
    if (!raw) return null;
    return await sharp(raw).resize(240, 240, { fit: "cover" }).jpeg({ quality: 75 }).toBuffer();
  } catch {
    return null;
  }
}

export async function renderInventoryPdf(sale: Sale, items: Item[], photos: ItemPhoto[], opts: { includeNotes: boolean }) {
  const primary = new Map<string, ItemPhoto>();
  for (const p of photos) if (!primary.has(p.item_id) || p.position < primary.get(p.item_id)!.position) primary.set(p.item_id, p);
  const approved = items.filter((i) => i.status === "approved" && i.approved_price != null).sort((a, b) => a.item_number - b.item_number);
  const images = await Promise.all(approved.map((i) => thumbFor(primary.get(i.id))));
  const total = approved.reduce((sum, i) => sum + (i.approved_price ?? 0), 0);
  const generated = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

  const doc = (
    <Document title={`${sale.name} — Inventory`} author={brand.name}>
      <Page size="LETTER" style={s.page} wrap>
        <Text style={s.h1}>{sale.name}</Text>
        <Text style={[s.muted, { marginTop: 3 }]}>
          {[formatDateRange(sale.start_date, sale.end_date), saleLocation(sale)].filter(Boolean).join("  ·  ")}
        </Text>
        {sale.is_demo ? <Text style={{ marginTop: 4, color: "#6d28d9" }}>DEMO DATA — sample sale, not real inventory.</Text> : null}
        <View style={s.summary}>
          <View style={s.box}>
            <Text style={s.boxLabel}>Approved items</Text>
            <Text style={s.boxValue}>{approved.length}</Text>
          </View>
          <View style={s.box}>
            <Text style={s.boxLabel}>Total approved value</Text>
            <Text style={s.boxValue}>{formatMoney(total)}</Text>
          </View>
          <View style={s.box}>
            <Text style={s.boxLabel}>Not yet approved</Text>
            <Text style={s.boxValue}>{items.length - approved.length}</Text>
          </View>
        </View>
        {approved.map((i, idx) => (
          <View key={i.id} style={s.row} wrap={false}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image, not an HTML img */}
            {images[idx] ? <Image src={{ data: images[idx]!, format: "jpg" }} style={s.img} /> : <View style={s.noImg} />}
            <View style={{ flex: 1 }}>
              <Text style={s.title}>
                #{itemNumber(i.item_number)}  {i.title ?? i.quick_label ?? "Untitled item"}
              </Text>
              <Text style={[s.muted, { marginTop: 2 }]}>
                {[i.category, i.brand, i.model, i.condition !== "unknown" ? CONDITION_LABELS[i.condition] : null, i.quantity > 1 ? `Qty ${i.quantity}` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
              {i.description ? <Text style={{ marginTop: 4 }}>{i.description}</Text> : null}
              {opts.includeNotes && i.operator_notes ? <Text style={s.notes}>Internal note: {i.operator_notes}</Text> : null}
            </View>
            <Text style={s.price}>{formatMoney(i.approved_price)}</Text>
          </View>
        ))}
        <View style={s.footer} fixed>
          <Text>
            {brand.name} · generated {generated} · {brand.appraisalNote}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
  return renderToBuffer(doc);
}
