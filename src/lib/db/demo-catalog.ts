import type { ApprovalRecord, Condition, Item } from "../types";
import type { NewComparable, NewItem, NewPhoto } from "./repository";

/**
 * Catalog for the larger demo sales. Every entry is DEMO data: pictures are
 * illustrations (stamped "DEMO IMAGE"), comparables are labeled fixtures,
 * and prices are illustrative — never market evidence.
 */
export interface CatalogEntry {
  title: string;
  category: string;
  room: string;
  low: number;
  high: number;
  /** Illustration names in public/demo (main first, then close-ups). */
  photos: string[];
  description: string;
  condition: Condition;
  conditionNotes: string;
  brand?: string;
  model?: string;
  material?: string;
  /** What a pricer should confirm before approving. */
  checks: string[];
  /** Reason to get a specialist's opinion (art, jewelry, collectibles). */
  specialist?: string;
}

export const CATALOG: CatalogEntry[] = [
  { title: "Oak dining table with two leaves", category: "Furniture", room: "Dining Room", low: 120, high: 260, photos: ["dining-table", "detail-wear"], description: "Solid oak rectangular dining table on four turned legs; two matching leaves extend it to seat eight.", condition: "good", conditionNotes: "Light surface scratches and a water ring near one end; joints tight.", material: "Oak", checks: ["Confirm both leaves are present", "Measure extended length"] },
  { title: "Set of 6 ladder-back dining chairs", category: "Furniture", room: "Dining Room", low: 90, high: 220, photos: ["chairs-1", "chairs-2"], description: "Six matching ladder-back side chairs with woven-look seats; sold as a set.", condition: "good", conditionNotes: "One seat edge scratched; all six are sturdy.", material: "Maple", checks: ["Check every chair for loose rungs"] },
  { title: "Mahogany china cabinet", category: "Furniture", room: "Dining Room", low: 150, high: 400, photos: ["china-cabinet", "detail-underside"], description: "Two-piece lighted china cabinet: glass-front upper hutch with two shelves over a two-door base.", condition: "good", conditionNotes: "Minor finish wear on the base doors; glass intact.", material: "Mahogany veneer", checks: ["Does the cabinet light work?", "Confirm the two pieces separate for moving"] },
  { title: "Upholstered wingback chair", category: "Furniture", room: "Living Room", low: 60, high: 140, photos: ["wingback", "detail-fabric-tag"], description: "Traditional wingback armchair in sage green fabric on wood legs.", condition: "fair", conditionNotes: "Fabric faded on one arm; cushion firm; no odors noted.", checks: ["Check for pet hair or odor", "Look for stains on the cushion underside"] },
  { title: "Three-cushion sofa", category: "Furniture", room: "Living Room", low: 80, high: 250, photos: ["sofa", "detail-fabric-tag"], description: "Three-seat sofa in taupe fabric with rolled arms and removable seat cushions.", condition: "good", conditionNotes: "Clean; slight sag in the middle cushion.", checks: ["Measure length for doorways", "Check under cushions for damage"] },
  { title: "Brass floor lamp", category: "Lighting", room: "Living Room", low: 25, high: 70, photos: ["floor-lamp"], description: "Brass-finish floor lamp with a tapered fabric shade and weighted base.", condition: "good", conditionNotes: "Light tarnish on the base; shade clean.", material: "Brass-plated metal", checks: ["Does it turn on?", "Check the cord for fraying"] },
  { title: "Pair of ceramic table lamps", category: "Lighting", room: "Bedroom", low: 20, high: 60, photos: ["table-lamps"], description: "Matching pair of blue ceramic ginger-jar style table lamps with cream shades.", condition: "good", conditionNotes: "No chips seen; one shade slightly dented.", material: "Ceramic", checks: ["Do both lamps work?"] },
  { title: "Framed landscape print", category: "Art & Decor", room: "Living Room", low: 15, high: 60, photos: ["print-framed"], description: "Offset print of a rolling landscape in a black frame with white mat.", condition: "good", conditionNotes: "Frame corners lightly rubbed; glass clean.", checks: ["Confirm it's a print, not an original"] },
  { title: "Oil painting, landscape, signed", category: "Art & Decor", room: "Den", low: 40, high: 180, photos: ["painting-1", "detail-signature", "painting-2"], description: "Framed oil on canvas landscape; signature lower right, partly legible.", condition: "good", conditionNotes: "Light surface dirt; no tears or flaking seen.", material: "Oil on canvas", checks: ["Research the signature", "Check the back for gallery labels"], specialist: "Signed original artwork can be worth far more than typical comparables; an art specialist should look before pricing." },
  { title: "Wall mirror, gilt frame", category: "Art & Decor", room: "Hallway", low: 35, high: 110, photos: ["mirror", "detail-underside"], description: "Oval wall mirror in a carved gilt-finish frame.", condition: "good", conditionNotes: "Small gilt losses on the lower edge; glass not desilvered.", checks: ["Check hanging wire", "Measure height"] },
  { title: "Stoneware dinnerware set, 40 pieces", category: "Kitchen & Dining", room: "Kitchen", low: 40, high: 120, photos: ["dinnerware", "detail-back-panel"], description: "Service for eight: dinner plates, salad plates, bowls, mugs and serving pieces in cream with a blue rim.", condition: "good", conditionNotes: "Two mugs have small rim chips.", brand: "Pfaltzgraff", checks: ["Count pieces against 40", "Confirm pattern name on backstamp"] },
  { title: "Cast iron skillet, 10 inch", category: "Kitchen & Dining", room: "Kitchen", low: 15, high: 40, photos: ["skillet"], description: "10-inch cast iron skillet, seasoned, with a pour spout.", condition: "good", conditionNotes: "Even seasoning; no cracks or warping seen.", material: "Cast iron", checks: ["Look for a maker's mark on the bottom"] },
  { title: "Stand mixer, 5 quart", category: "Small Appliances", room: "Kitchen", low: 60, high: 160, photos: ["mixer-1", "mixer-2", "mixer-3"], description: "Tilt-head stand mixer with 5-quart bowl, flat beater and dough hook.", condition: "good", conditionNotes: "Cosmetic scuffs; attachments included.", brand: "KitchenAid", checks: ["Does it run at all speeds?", "Is the whisk included?"] },
  { title: "Box lot of kitchen utensils", category: "Kitchen & Dining", room: "Kitchen", low: 5, high: 20, photos: ["utensils-1"], description: "Box of assorted kitchen utensils: ladles, spatulas, whisks and serving spoons.", condition: "fair", conditionNotes: "Mixed wear; everyday items.", checks: [] },
  { title: "Crystal stemware, set of 8", category: "Glassware & Ceramics", room: "Dining Room", low: 30, high: 90, photos: ["stemware"], description: "Eight cut-crystal wine glasses on tall stems.", condition: "excellent", conditionNotes: "No chips found on rims or feet.", material: "Lead crystal", checks: ["Check for an acid-etched maker's mark"] },
  { title: "Pressed glass serving bowl", category: "Glassware & Ceramics", room: "Dining Room", low: 8, high: 25, photos: ["glass-bowl"], description: "Large pressed glass serving bowl with a diamond pattern.", condition: "good", conditionNotes: "No chips seen.", material: "Pressed glass", checks: [] },
  { title: "Hand-painted porcelain vase", category: "Glassware & Ceramics", room: "Living Room", low: 20, high: 80, photos: ["vase", "detail-underside"], description: "Blue and white hand-painted porcelain vase with floral decoration.", condition: "good", conditionNotes: "No cracks under light; base unglazed.", material: "Porcelain", checks: ["Check the base for marks", "Hold to light for hairline cracks"] },
  { title: "Cordless drill with battery", category: "Tools & Hardware", room: "Garage", low: 30, high: 60, photos: ["drill-1", "drill-2"], description: "20V cordless drill/driver with one battery.", condition: "good", conditionNotes: "Light scuffs from use.", brand: "DeWalt", model: "DCD771", checks: ["Does the battery hold a charge?", "Is a charger included?"] },
  { title: "Rolling tool chest", category: "Tools & Hardware", room: "Garage", low: 80, high: 200, photos: ["tool-chest"], description: "Red two-piece rolling tool chest with five drawers and a lift-top.", condition: "good", conditionNotes: "Drawers slide smoothly; paint chips on corners.", material: "Steel", checks: ["Are the keys present?", "Check drawer slides"] },
  { title: "Circular saw", category: "Tools & Hardware", room: "Garage", low: 25, high: 60, photos: ["circular-saw", "detail-back-panel"], description: "Corded 7-1/4 inch circular saw with blade guard.", condition: "good", conditionNotes: "Blade shows use; guard springs back.", checks: ["Does it run?", "Check the cord"] },
  { title: "Box lot of hand tools", category: "Tools & Hardware", room: "Garage", low: 15, high: 45, photos: ["hand-tools"], description: "Assorted hand tools: hammers, screwdrivers, wrenches and pliers.", condition: "fair", conditionNotes: "Surface rust on some pieces.", checks: [] },
  { title: "Push lawn mower", category: "Outdoor & Garden", room: "Garage", low: 60, high: 150, photos: ["mower"], description: "Gas push mower with rear bag.", condition: "fair", conditionNotes: "Deck dirty; wheels turn freely.", checks: ["Does it start?", "Is the bag included?"] },
  { title: "Patio table and four chairs", category: "Outdoor & Garden", room: "Patio", low: 80, high: 220, photos: ["patio-set"], description: "Round metal patio table with four matching chairs.", condition: "fair", conditionNotes: "Weathered finish; frames solid.", checks: ["Confirm all four chairs"] },
  { title: "Terracotta planters, set of 3", category: "Outdoor & Garden", room: "Patio", low: 10, high: 35, photos: ["planters"], description: "Three graduated terracotta planters.", condition: "good", conditionNotes: "Mineral staining typical of use.", checks: [] },
  { title: "Stereo receiver", category: "Electronics", room: "Den", low: 40, high: 150, photos: ["receiver", "detail-back-panel"], description: "Silver-face AM/FM stereo receiver with tuning knob.", condition: "good", conditionNotes: "Faceplate clean; knobs present.", checks: ["Does it power on and play?", "Read model from the back panel"] },
  { title: "Turntable", category: "Electronics", room: "Den", low: 50, high: 180, photos: ["turntable", "detail-back-panel"], description: "Belt-drive turntable on a wood plinth with dust cover.", condition: "good", conditionNotes: "Dust cover has light scratches.", checks: ["Does the platter spin at speed?", "Is a cartridge/stylus fitted?"] },
  { title: "Flat-screen TV, 40 inch", category: "Electronics", room: "Den", low: 60, high: 140, photos: ["tv", "detail-back-panel"], description: "40-inch LED television on its stand.", condition: "good", conditionNotes: "Screen unscratched.", checks: ["Does it power on?", "Is the remote included?"] },
  { title: "Hardcover book lot", category: "Books & Media", room: "Den", low: 10, high: 30, photos: ["books"], description: "Shelf of assorted hardcover fiction and history titles.", condition: "good", conditionNotes: "Some jackets worn.", checks: ["Pull any first editions or signed copies"] },
  { title: "Vinyl record lot, 30 albums", category: "Books & Media", room: "Den", low: 30, high: 120, photos: ["records"], description: "About 30 LPs, mostly 1960s–70s pop and rock.", condition: "good", conditionNotes: "Sleeves show wear; spot-checked records play-grade.", checks: ["Look for valuable pressings before lotting"], specialist: "Record values vary widely by pressing; a quick look by someone who knows records can change the price a lot." },
  { title: "Quilt, hand-stitched", category: "Linens & Textiles", room: "Bedroom", low: 30, high: 120, photos: ["quilt"], description: "Full-size patchwork quilt, hand-quilted.", condition: "good", conditionNotes: "Light fading; no holes found.", checks: ["Check for stains or repairs"] },
  { title: "Wool area rug, 5x8", category: "Linens & Textiles", room: "Living Room", low: 60, high: 250, photos: ["rug"], description: "5x8 wool area rug in red, navy and gold with a medallion design.", condition: "good", conditionNotes: "Even wear; fringe intact.", material: "Wool", checks: ["Hand-knotted or machine-made? Check the back"] },
  { title: "Bed linens lot", category: "Linens & Textiles", room: "Bedroom", low: 5, high: 20, photos: ["linens"], description: "Folded sheets, pillowcases and blankets.", condition: "good", conditionNotes: "Clean.", checks: [] },
  { title: "Costume jewelry lot", category: "Jewelry & Watches", room: "Bedroom", low: 20, high: 60, photos: ["jewelry"], description: "Box of costume jewelry: brooches, necklaces and clip earrings.", condition: "good", conditionNotes: "Some missing stones.", checks: ["Test for any gold or sterling pieces"], specialist: "Lots sometimes hide precious metal or signed pieces; sort before pricing as costume." },
  { title: "Men's wristwatch, quartz", category: "Jewelry & Watches", room: "Bedroom", low: 25, high: 90, photos: ["watch"], description: "Men's quartz wristwatch with steel case and leather band.", condition: "good", conditionNotes: "Crystal clear; band worn.", checks: ["Is it running?", "Read the brand on the dial"] },
  { title: "Wool overcoat", category: "Clothing & Accessories", room: "Bedroom", low: 20, high: 60, photos: ["coat", "detail-fabric-tag"], description: "Charcoal wool overcoat, knee length.", condition: "good", conditionNotes: "No moth holes found.", material: "Wool", checks: ["Note the size from the tag"] },
  { title: "Leather handbag", category: "Clothing & Accessories", room: "Bedroom", low: 15, high: 60, photos: ["handbag"], description: "Brown leather shoulder bag with brass clasp.", condition: "good", conditionNotes: "Corners lightly scuffed.", material: "Leather", checks: ["Check inside for a maker's label"] },
  { title: "Die-cast car collection", category: "Collectibles", room: "Basement", low: 30, high: 120, photos: ["diecast"], description: "Group of die-cast model cars, loose (no boxes).", condition: "good", conditionNotes: "Play wear on some.", checks: ["Count the cars", "Look for rare models"] },
  { title: "Sports memorabilia lot", category: "Collectibles", room: "Basement", low: 20, high: 90, photos: ["memorabilia"], description: "Baseball, framed team photo and assorted cards.", condition: "good", conditionNotes: "Ball signature faded.", checks: ["Is the signature authenticated?"], specialist: "Autographed items need authentication before they can be priced as signed." },
  { title: "Four-drawer dresser", category: "Furniture", room: "Bedroom", low: 70, high: 200, photos: ["dresser", "detail-wear"], description: "Four-drawer wood dresser with brass pulls.", condition: "good", conditionNotes: "Top has light scratches; drawers slide well.", material: "Pine", checks: ["Check drawer bottoms"] },
  { title: "Queen bed frame with headboard", category: "Furniture", room: "Bedroom", low: 60, high: 180, photos: ["bed"], description: "Wood queen bed frame with panel headboard and footboard; rails included.", condition: "good", conditionNotes: "Minor scuffs.", checks: ["Are all rails and hardware present?"] },
  { title: "Chest freezer", category: "Small Appliances", room: "Basement", low: 80, high: 180, photos: ["freezer", "detail-back-panel"], description: "7 cubic foot chest freezer.", condition: "good", conditionNotes: "Clean inside.", checks: ["Does it get cold?", "Read the capacity label"] },
  { title: "Sewing machine in cabinet", category: "Small Appliances", room: "Basement", low: 40, high: 120, photos: ["sewing-machine"], description: "Electric sewing machine set in a wood cabinet with drawers.", condition: "good", conditionNotes: "Cabinet finish worn on top.", brand: "Singer", checks: ["Is the foot pedal present?", "Does the motor run?"] },
];

const round = (n: number) => (n >= 20 ? Math.round(n / 5) * 5 : Math.max(1, Math.round(n)));

export type DemoStatus = "approved" | "ready" | "needs_review" | "draft";

/** Item fields for a catalog entry at a given review stage. */
export function catalogFields(e: CatalogEntry, r: () => number, status: DemoStatus, when: string): { fields: NewItem["fields"]; tag: number } {
  const tag = round(e.low + (e.high - e.low) * (0.35 + r() * 0.4));
  const base: NewItem["fields"] = { location: e.room };
  if (status === "draft") return { fields: base, tag };
  const aiFields = ["title", "category", "description", "condition", "condition_notes", ...(e.brand ? ["brand"] : []), ...(e.material ? ["material"] : [])];
  const fields: NewItem["fields"] = {
    ...base,
    status,
    ai_status: "succeeded",
    ai_completed_at: when,
    title: e.title,
    category: e.category,
    description: e.description,
    condition: e.condition,
    condition_notes: e.conditionNotes,
    brand: e.brand ?? null,
    model: e.model ?? null,
    material: e.material ?? null,
    functional_status: "untested",
    identification_evidence: [{ statement: `DEMO: ${e.description.split(";")[0]}.`, basis: "observed" }],
    visible_identifiers: e.brand ? [{ kind: "brand_mark", text: e.brand.toUpperCase() }] : [],
    field_sources: Object.fromEntries(aiFields.map((f) => [f, status === "approved" ? "ai_accepted" : "ai"])),
    search_terms: [e.title.toLowerCase()],
    suggested_low: round(tag * 0.8),
    suggested_high: round(tag * 1.2),
    suggested_tag_price: tag,
    evidence_quality: e.specialist ? "weak" : "moderate",
    pricing_rationale: `DEMO: three illustrative comparables for ${/^[aeiou]/i.test(e.title) ? "an" : "a"} ${e.title.toLowerCase()} (two sold, one asking) put it around $${tag}. These are sample numbers, not market evidence.`,
    pricing_warnings: e.specialist ? ["Values for this kind of item vary widely."] : [],
    // Items still in review keep their open checks; approved/ready ones were resolved.
    missing_information: status === "needs_review" ? e.checks.slice(0, 2) : [],
    specialist_review: status === "needs_review" && !!e.specialist,
    specialist_review_reason: status === "needs_review" ? (e.specialist ?? null) : null,
  };
  if (status === "approved") {
    const record: ApprovalRecord = {
      approved_at: when,
      price: tag,
      price_basis: "suggestion",
      suggestion_outdated: false,
      acknowledged: [],
      pricing_run_id: null,
      snapshot: { title: e.title, description: e.description, condition: e.condition, functional_status: "untested", quantity: 1, used_comparable_ids: [] },
    };
    Object.assign(fields, { approved_price: tag, approved_at: when, ai_price_at_approval: tag, price_changed_by_operator: false, approval_record: record });
  }
  return { fields, tag };
}

/** Photos for an item: the main illustration, plus close-ups for some items. */
export function catalogPhotos(e: CatalogEntry, item: Pick<Item, "id" | "sale_id">, withDetails: boolean): NewPhoto[] {
  return (withDetails ? e.photos : e.photos.slice(0, 1)).map((name, position) => ({
    item_id: item.id,
    sale_id: item.sale_id,
    storage_path: `demo/${name}.svg`,
    thumb_path: null,
    content_type: "image/svg+xml",
    width: 800,
    height: 600,
    size_bytes: null,
    original_filename: `${name}.svg`,
    position,
  }));
}

const SOURCES = ["eBay (DEMO)", "Local auction (DEMO)", "Facebook Marketplace (DEMO)"];

/** Two sold and one asking demo comparable around the tag price. */
export function catalogComps(e: CatalogEntry, itemId: string, tag: number, r: () => number): NewComparable[] {
  const around = (f: number) => round(tag * f * (0.92 + r() * 0.16));
  return [
    { price_type: "sold" as const, price: around(1.05), source: SOURCES[0], title: `DEMO: ${e.title}` },
    { price_type: "sold" as const, price: around(0.9), source: SOURCES[1], title: `DEMO: similar ${e.title.toLowerCase()}` },
    { price_type: "asking" as const, price: around(1.35), source: SOURCES[2], title: `DEMO: ${e.title} (listed)` },
  ].map((c) => ({
    item_id: itemId,
    source_name: c.source,
    source_type: "demo_fixture" as const,
    retrieval_method: "demo_fixture" as const,
    title: c.title,
    url: null,
    image_url: null,
    price_type: c.price_type,
    price: c.price,
    currency: "USD",
    shipping: null,
    buyer_premium: null,
    location: null,
    sale_date: null,
    condition: "Used",
    notes: "Demo fixture — not a real listing.",
    verified: false,
    match_score: null,
    included: c.price_type === "sold",
    external_id: null,
  }));
}
