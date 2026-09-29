import "server-only";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { brand } from "@/config/brand";
import { ESTIMATE_DISCLAIMER, methodologyText } from "../estimate-copy";
import { formatDateRange, formatMoney, saleLocation } from "../format";
import type { SaleEstimate } from "../services/estimates";

const s = StyleSheet.create({
  page: { padding: 44, fontSize: 10, fontFamily: "Helvetica", color: "#1c1917" },
  company: { fontSize: 11, color: "#2f6453", fontFamily: "Helvetica-Bold" },
  h1: { fontSize: 20, fontFamily: "Helvetica-Bold", marginTop: 4 },
  h2: { fontSize: 12, fontFamily: "Helvetica-Bold", marginTop: 18, marginBottom: 6 },
  muted: { color: "#57534e" },
  row: { flexDirection: "row", gap: 10, marginTop: 16 },
  box: { flexGrow: 1, flexBasis: 0, borderRadius: 4, padding: 10, backgroundColor: "#f5f5f4" },
  boxMain: { flexGrow: 1, flexBasis: 0, borderRadius: 4, padding: 10, backgroundColor: "#eef5f2" },
  label: { fontSize: 8, color: "#78716c", textTransform: "uppercase" },
  big: { fontSize: 16, fontFamily: "Helvetica-Bold", marginTop: 3 },
  line: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#e7e5e4", paddingVertical: 5 },
  footer: { position: "absolute", bottom: 22, left: 44, right: 44, fontSize: 8, color: "#78716c", flexDirection: "row", justifyContent: "space-between" },
});

export async function renderEstimatePdf(e: SaleEstimate) {
  const { sale, company, result: r } = e;
  const intro = sale.report_settings?.intro ?? company.settings.report_intro ?? null;
  const label = { low: "Conservative", expected: "Most likely", high: "Strong sale" } as const;
  const doc = (
    <Document title={`${sale.name} — Estimate`} author={company.name}>
      <Page size="LETTER" style={s.page}>
        <Text style={s.company}>{company.name}</Text>
        <Text style={s.h1}>Estate sale estimate{sale.client_name ? ` for ${sale.client_name}` : ""}</Text>
        <Text style={[s.muted, { marginTop: 3 }]}>{[sale.name, formatDateRange(sale.start_date, sale.end_date), saleLocation(sale)].filter(Boolean).join("  ·  ")}</Text>
        {sale.is_demo ? <Text style={{ marginTop: 4, color: "#6d28d9" }}>DEMO DATA — sample figures.</Text> : null}
        {intro ? <Text style={{ marginTop: 10, lineHeight: 1.4 }}>{intro}</Text> : null}
        <View style={s.row}>
          {(["low", "expected", "high"] as const).map((k) => (
            <View key={k} style={k === "expected" ? s.boxMain : s.box}>
              <Text style={s.label}>{label[k]}</Text>
              <Text style={s.big}>{formatMoney(r.gross[k])}</Text>
              <Text style={[s.muted, { marginTop: 3 }]}>You receive about {formatMoney(r.net[k])}</Text>
            </View>
          ))}
        </View>
        <Text style={[s.muted, { marginTop: 6, fontSize: 8 }]}>
          After our {r.commissionPct}% commission{r.fees ? ` and ${formatMoney(r.fees)} in fees` : ""}.
        </Text>
        <Text style={s.h2}>How the sale is expected to go</Text>
        {r.byDay.map((d) => (
          <View key={d.day} style={s.line}>
            <Text>
              Day {d.day} · {d.discount ? `${Math.round(d.discount * 100)}% off` : "full price"}
            </Text>
            <Text>{formatMoney(d.gross)}</Text>
          </View>
        ))}
        {e.highlights.length ? (
          <>
            <Text style={s.h2}>Notable items</Text>
            {e.highlights.slice(0, 10).map((h) => (
              <View key={h.item.id} style={s.line}>
                <Text>{h.item.title ?? h.item.quick_label}</Text>
                <Text>{formatMoney(h.price)}</Text>
              </View>
            ))}
          </>
        ) : null}
        <Text style={s.h2}>How we estimated this</Text>
        <Text style={{ lineHeight: 1.4 }}>{methodologyText(r, sale.report_settings?.methodology ?? company.settings.report_methodology)}</Text>
        {r.unpriced ? <Text style={{ marginTop: 4 }}>{r.unpriced} items weren&apos;t priced yet and aren&apos;t included.</Text> : null}
        <Text style={[s.muted, { marginTop: 10, fontSize: 8 }]}>{ESTIMATE_DISCLAIMER}</Text>
        <View style={s.footer} fixed>
          <Text>Prepared with {brand.name}</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
  return renderToBuffer(doc);
}
