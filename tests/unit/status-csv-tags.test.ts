import { describe, expect, it } from "vitest";
import { buildInventoryCsv, csvCell, INVENTORY_COLUMNS } from "@/lib/csv";
import { canTransition, isAnalysisInFlight, reviewStatusFor, STALE_ANALYSIS_MS } from "@/lib/status";
import { paginate, parseLayout, shortTitle, taggableItems, tagPrice } from "@/lib/tags";
import { saleStats } from "@/lib/stats";
import { makeComp, makeItem } from "./factories";

describe("item status transitions", () => {
  it("allows the normal lifecycle", () => {
    expect(canTransition("draft", "analyzing")).toBe(true);
    expect(canTransition("analyzing", "needs_review")).toBe(true);
    expect(canTransition("analyzing", "error")).toBe(true);
    expect(canTransition("error", "analyzing")).toBe(true); // retry
    expect(canTransition("ready", "approved")).toBe(true);
    expect(canTransition("approved", "needs_review")).toBe(true); // reopen
  });
  it("blocks invalid jumps", () => {
    expect(canTransition("approved", "analyzing")).toBe(false);
    expect(canTransition("analyzing", "approved")).toBe(false);
    expect(canTransition("approved", "error")).toBe(false);
  });
  it("treats stale in-flight analyses as retryable", () => {
    const now = Date.now();
    expect(isAnalysisInFlight({ ai_status: "running", analysis_started_at: new Date(now - 1000).toISOString() }, now)).toBe(true);
    expect(isAnalysisInFlight({ ai_status: "running", analysis_started_at: new Date(now - STALE_ANALYSIS_MS - 1).toISOString() }, now)).toBe(false);
    expect(isAnalysisInFlight({ ai_status: "failed", analysis_started_at: new Date(now).toISOString() }, now)).toBe(false);
  });
  it("only marks items ready with a supported price and no specialist flag", () => {
    expect(reviewStatusFor({ specialist_review: false, suggested_tag_price: 40 }, "moderate")).toBe("ready");
    expect(reviewStatusFor({ specialist_review: false, suggested_tag_price: 40 }, "weak")).toBe("needs_review");
    expect(reviewStatusFor({ specialist_review: true, suggested_tag_price: 40 }, "strong")).toBe("needs_review");
    expect(reviewStatusFor({ specialist_review: false, suggested_tag_price: null }, "insufficient")).toBe("needs_review");
  });
});

describe("CSV export", () => {
  it("escapes quotes, commas and newlines and neutralizes formulas", () => {
    expect(csvCell('Lamp, "brass"')).toBe('"Lamp, ""brass"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell(45)).toBe("45");
    expect(csvCell(null)).toBe("");
  });

  it("includes required columns, both AI and approved prices, and labels asking vs sold", () => {
    const item = makeItem({ status: "approved", suggested_tag_price: 45, approved_price: 40, price_changed_by_operator: true, operator_notes: "Chip on base" });
    const csv = buildInventoryCsv({ name: "Test" }, [item], [makeComp({ price_type: "asking", price: 60 }), makeComp({ price_type: "sold", price: 50, included: false })]);
    const [header, row] = csv.replace(/^﻿/, "").trim().split("\r\n");
    for (const col of ["Item Number", "Title", "Category", "Description", "Brand", "Model", "Condition", "Suggested Low", "Suggested High", "AI Suggested Price", "Approved Price", "Status", "Operator Notes"]) {
      expect(header).toContain(col);
    }
    expect(header.split(",")).toHaveLength(INVENTORY_COLUMNS.length);
    expect(row.startsWith("001,Brass table lamp")).toBe(true);
    expect(row).toContain(",45,40,Yes,");
    expect(row).toContain("ASKING | $60");
    expect(row).not.toContain("SOLD | $50"); // excluded comps are not reported as used
  });
});

describe("price tags", () => {
  it("uses only approved items with an approved price", () => {
    const items = [
      makeItem({ id: "a", item_number: 2, status: "approved", approved_price: 30 }),
      makeItem({ id: "b", item_number: 1, status: "ready", suggested_tag_price: 99 }),
      makeItem({ id: "c", item_number: 3, status: "approved", approved_price: null }),
      makeItem({ id: "d", item_number: 0, status: "approved", approved_price: 5 }),
    ];
    expect(taggableItems(items).map((i) => i.id)).toEqual(["d", "a"]);
  });
  it("paginates by layout and formats prices", () => {
    expect(paginate([1, 2, 3, 4, 5, 6, 7, 8, 9], 8).map((p) => p.length)).toEqual([8, 1]);
    expect(parseLayout("4")).toBe(4);
    expect(parseLayout("garbage")).toBe(8);
    expect(tagPrice(45)).toBe("$45");
    expect(tagPrice(1250)).toBe("$1,250");
    expect(tagPrice(4.5)).toBe("$4.50");
  });
  it("shortens titles on word boundaries", () => {
    expect(shortTitle("Set of six oak ladder-back dining chairs with rush seats", 30)).toBe("Set of six oak ladder-back…");
    expect(shortTitle("Lamp", 30)).toBe("Lamp");
  });
});

describe("sale stats", () => {
  it("only reports metrics backed by stored data", () => {
    const s = saleStats([
      makeItem({ status: "approved", approved_price: 40, price_changed_by_operator: true, ai_completed_at: "2026-01-01T10:00:00Z", approved_at: "2026-01-01T10:30:00Z" }),
      makeItem({ status: "approved", approved_price: 20, price_changed_by_operator: null }),
      makeItem({ status: "needs_review", suggested_tag_price: 15 }),
      makeItem({ status: "error" }),
    ]);
    expect(s.approved).toBe(2);
    expect(s.approvedValue).toBe(60);
    expect(s.averageApprovedPrice).toBe(30);
    expect(s.needsReview).toBe(2);
    expect(s.aiPriceCompared).toBe(1);
    expect(s.aiPriceChanged).toBe(1);
    expect(s.medianReviewMinutes).toBe(30);
    expect(s.pendingSuggestedValue).toBe(15);
  });
});
