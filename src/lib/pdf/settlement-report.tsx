import "server-only";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { brand } from "@/config/brand";
import { formatDateRange, formatMoney, itemNumber, saleLocation } from "../format";
import { DISPOSITION_LABELS, type Settlement } from "../services/settlement";

const s = StyleSheet.create({
  page: { padding: 44, fontSize: 9.5, fontFamily: "Helvetica", color: "#1c1917" },
  company: { fontSize: 11, color: "#2f6453", fontFamily: "Helvetica-Bold" },
  h1: { fontSize: 18, fontFamily: "Helvetica-Bold", marginTop: 4 },
  h2: { fontSize: 11.5, fontFamily: "Helvetica-Bold", marginTop: 16, marginBottom: 4 },
  muted: { color: "#57534e" },
  line: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#e7e5e4", paddingVertical: 4 },
  total: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 2, borderColor: "#1c1917", paddingVertical: 5, fontFamily: "Helvetica-Bold", fontSize: 11 },
  cell: { flexGrow: 1 },
  footer: { position: "absolute", bottom: 22, left: 44, right: 44, fontSize: 8, color: "#78716c", flexDirection: "row", justifyContent: "space-between" },
});

export async function renderSettlementPdf(st: Settlement) {
  const { sale, company } = st;
  const doc = (
    <Document title={`${sale.name} — Settlement`} author={company.name}>
      <Page size="LETTER" style={s.page} wrap>
        <Text style={s.company}>{company.name}</Text>
        <Text style={s.h1}>Sale settlement{sale.client_name ? ` for ${sale.client_name}` : ""}</Text>
        <Text style={[s.muted, { marginTop: 3 }]}>{[sale.name, formatDateRange(sale.start_date, sale.end_date), saleLocation(sale)].filter(Boolean).join("  ·  ")}</Text>
        {sale.is_demo ? <Text style={{ marginTop: 4, color: "#6d28d9" }}>DEMO DATA — sample figures.</Text> : null}
        <Text style={s.h2}>Summary</Text>
        <View style={s.line}><Text>Item sales ({st.records.length} transactions)</Text><Text>{formatMoney(st.itemSalesTotal)}</Text></View>
        {st.lotsTotal ? <View style={s.line}><Text>Leftover lots and buyouts</Text><Text>{formatMoney(st.lotsTotal)}</Text></View> : null}
        <View style={s.line}><Text>Gross sales</Text><Text>{formatMoney(st.gross)}</Text></View>
        <View style={s.line}><Text>Commission ({st.commissionPct}%)</Text><Text>-{formatMoney(st.commission)}</Text></View>
        {st.fees.map((f) => (
          <View key={f.label} style={s.line}><Text>{f.label}</Text><Text>-{formatMoney(f.amount)}</Text></View>
        ))}
        <View style={s.total}><Text>Due to client</Text><Text>{formatMoney(st.net)}</Text></View>
        <Text style={[s.muted, { marginTop: 4, fontSize: 8 }]}>Discounts given at the sale: {formatMoney(st.discountsGiven)} off tag prices.</Text>
        <Text style={s.h2}>By sale day</Text>
        {st.byDay.map((d) => (
          <View key={d.day} style={s.line}><Text>Day {d.day} · {d.count} items</Text><Text>{formatMoney(d.total)}</Text></View>
        ))}
        {st.lots.length ? <Text style={s.h2}>Leftovers</Text> : null}
        {st.lots.map((l) => (
          <View key={l.id} style={s.line}>
            <Text>{DISPOSITION_LABELS[l.disposition]}: {l.name} ({l.itemCount} items){l.buyer ? ` — ${l.buyer}` : ""}{l.status === "open" ? " (open)" : ""}</Text>
            <Text>{l.amount != null ? formatMoney(l.amount) : "—"}</Text>
          </View>
        ))}
        <Text style={s.h2} break={st.records.length > 25}>Item sales</Text>
        {st.records.map((r) => (
          <View key={r.id} style={s.line} wrap={false}>
            <Text style={{ width: 40 }}>#{itemNumber(r.item_number)}</Text>
            <Text style={s.cell}>{r.quantity > 1 ? `${r.quantity} × ` : ""}{r.title}</Text>
            <Text style={{ width: 70 }}>Day {r.sale_day} · {r.payment_method}</Text>
            <Text style={{ width: 60, textAlign: "right" }}>{formatMoney(r.sold_price)}</Text>
          </View>
        ))}
        <View style={s.footer} fixed>
          <Text>Prepared with {brand.name}</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
  return renderToBuffer(doc);
}
