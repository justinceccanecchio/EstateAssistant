// Generates the simple SVG illustrations used by the seeded demo sale.
// These are deliberately illustrations (not photos) so demo data is never
// mistaken for real items. Run: node scripts/generate-demo-images.mjs
import { writeFileSync, mkdirSync } from "node:fs";

const W = 800, H = 600;
const frame = (bg, body, caption) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="${bg}"/>
<rect x="0" y="470" width="${W}" height="130" fill="#000" opacity="0.05"/>
${body}
<g font-family="Helvetica, Arial, sans-serif">
<rect x="24" y="24" rx="6" width="132" height="30" fill="#1c1917" opacity="0.78"/>
<text x="90" y="44" fill="#fff" font-size="15" font-weight="700" text-anchor="middle" letter-spacing="1.5">DEMO IMAGE</text>
<text x="${W / 2}" y="568" fill="#57534e" font-size="20" text-anchor="middle">${caption}</text>
</g></svg>`;

const label = (text, sub) => frame("#efe9df", `
<rect x="170" y="150" width="460" height="260" rx="14" fill="#fafaf9" stroke="#a8a29e" stroke-width="3"/>
<rect x="170" y="150" width="460" height="56" rx="14" fill="#44403c"/>
<rect x="170" y="186" width="460" height="20" fill="#44403c"/>
<text x="400" y="188" fill="#fafaf9" font-family="Helvetica, Arial" font-size="26" font-weight="700" text-anchor="middle">${text}</text>
<g font-family="Courier New, monospace" fill="#292524" font-size="24">${sub.map((s, i) => `<text x="200" y="${262 + i * 40}">${s}</text>`).join("")}</g>`, "Label close-up");

const images = {
  "drill-1": frame("#e7ecef", `
<rect x="250" y="190" width="300" height="110" rx="30" fill="#e5a50a"/>
<rect x="520" y="222" width="90" height="46" rx="8" fill="#3f3f46"/>
<rect x="600" y="236" width="80" height="18" rx="4" fill="#a1a1aa"/>
<path d="M300 290 L360 290 L380 420 L300 420 Z" fill="#27272a"/>
<rect x="270" y="410" width="150" height="70" rx="10" fill="#3f3f46"/>
<rect x="282" y="422" width="126" height="16" rx="4" fill="#e5a50a"/>
<rect x="265" y="205" width="120" height="30" rx="10" fill="#27272a" opacity="0.8"/>`, "Cordless drill with battery"),
  "drill-2": label("MODEL DCD771", ["20V MAX", "Type 1", "Serial: 2016xx-??"]),
  "lamp-1": frame("#f3ede4", `
<path d="M300 140 L500 140 L560 300 L240 300 Z" fill="#ede3cf" stroke="#c8b99b" stroke-width="3"/>
<rect x="392" y="300" width="16" height="140" fill="#b8892d"/>
<ellipse cx="400" cy="380" rx="60" ry="80" fill="#c99a3b"/>
<ellipse cx="385" cy="360" rx="18" ry="40" fill="#e8c46f" opacity="0.6"/>
<rect x="330" y="450" width="140" height="26" rx="6" fill="#a8792a"/>`, "Brass table lamp, linen shade"),
  "lamp-2": frame("#f3ede4", `
<rect x="250" y="180" width="300" height="220" rx="10" fill="#e8c46f"/>
<path d="M270 200 C330 260, 380 180, 530 300" stroke="#8a6420" stroke-width="5" fill="none"/>
<path d="M280 330 L340 380" stroke="#6b4e1a" stroke-width="3"/>
<circle cx="450" cy="250" r="14" fill="#8a6420" opacity="0.5"/>`, "Detail: tarnish and wear on base"),
  "mixer-1": frame("#f1ecea", `
<rect x="270" y="410" width="300" height="50" rx="16" fill="#b91c1c"/>
<rect x="480" y="210" width="70" height="220" rx="24" fill="#b91c1c"/>
<path d="M270 170 Q270 140 310 140 L540 140 Q580 140 580 180 L580 240 L270 240 Z" fill="#dc2626"/>
<path d="M300 270 L460 270 L440 400 L320 400 Z" fill="#d6d3d1" stroke="#a8a29e" stroke-width="3"/>
<rect x="355" y="240" width="40" height="40" fill="#78716c"/>
<circle cx="560" cy="190" r="10" fill="#fef2f2"/>`, "Tilt-head stand mixer"),
  "mixer-2": label("KitchenAid", ["K45SS  (?)", "250 WATTS", "120V AC 60Hz"]),
  "mixer-3": frame("#f1ecea", `
<path d="M300 200 L460 200 L440 400 L320 400 Z" fill="#d6d3d1" stroke="#a8a29e" stroke-width="3"/>
<path d="M500 200 l30 0 l10 170 l-50 0 z" fill="#e7e5e4" stroke="#a8a29e" stroke-width="3"/>
<path d="M600 210 q20 60 0 150 q-20 -60 0 -150" fill="#e7e5e4" stroke="#a8a29e" stroke-width="3"/>`, "Included: bowl, flat beater, dough hook"),
  "chairs-1": frame("#eee8df", [0, 1, 2].map((i) => {
    const x = 170 + i * 170;
    return `<rect x="${x}" y="140" width="12" height="320" fill="#a16207"/><rect x="${x + 108}" y="140" width="12" height="320" fill="#a16207"/>
<rect x="${x}" y="170" width="120" height="12" fill="#b45309"/><rect x="${x}" y="210" width="120" height="12" fill="#b45309"/><rect x="${x}" y="250" width="120" height="12" fill="#b45309"/>
<rect x="${x - 6}" y="300" width="132" height="22" rx="4" fill="#92400e"/>`;
  }).join("") + `<text x="400" y="120" font-family="Helvetica" font-size="22" fill="#57534e" text-anchor="middle">(3 of 6 shown)</text>`, "Set of six ladder-back chairs"),
  "chairs-2": frame("#eee8df", `<rect x="220" y="200" width="360" height="40" rx="6" fill="#92400e"/>
<path d="M260 220 L330 226" stroke="#fef3c7" stroke-width="4"/><path d="M420 214 L470 232" stroke="#fef3c7" stroke-width="3"/>`, "Detail: scratches on one seat edge"),
  "table-1": frame("#efe9e1", `
<rect x="230" y="200" width="340" height="36" rx="6" fill="#6b3f1d"/>
<rect x="260" y="236" width="280" height="60" fill="#7c4a24"/>
<rect x="370" y="256" width="60" height="10" rx="4" fill="#d4a373"/>
<path d="M270 296 L240 460" stroke="#6b3f1d" stroke-width="14" stroke-linecap="round"/>
<path d="M530 296 L560 460" stroke="#6b3f1d" stroke-width="14" stroke-linecap="round"/>
<path d="M300 296 L290 450" stroke="#5b3417" stroke-width="10" stroke-linecap="round"/>
<path d="M500 296 L510 450" stroke="#5b3417" stroke-width="10" stroke-linecap="round"/>`, "Side table with drawer, tapered legs"),
  "table-2": frame("#efe9e1", `<rect x="200" y="160" width="400" height="260" rx="8" fill="#7c4a24"/>
<rect x="200" y="160" width="400" height="260" rx="8" fill="none" stroke="#5b3417" stroke-width="4"/>
<text x="400" y="300" font-family="Helvetica" font-size="22" fill="#e7d3bd" text-anchor="middle">no visible maker's mark</text>`, "Underside of drawer"),
  "ceramics-1": frame("#eef0ec", `
<ellipse cx="300" cy="360" rx="150" ry="42" fill="#fafaf9" stroke="#a8a29e" stroke-width="3"/>
<ellipse cx="300" cy="352" rx="100" ry="24" fill="none" stroke="#86a397" stroke-width="4" stroke-dasharray="10 8"/>
<path d="M470 250 Q470 380 540 380 Q610 380 610 250 Z" fill="#fafaf9" stroke="#a8a29e" stroke-width="3"/>
<path d="M490 290 q50 30 100 0" stroke="#86a397" stroke-width="4" fill="none"/>
<circle cx="515" cy="320" r="8" fill="#e8a0a0"/><circle cx="560" cy="330" r="8" fill="#e8a0a0"/>
<ellipse cx="300" cy="260" rx="110" ry="30" fill="#fafaf9" stroke="#a8a29e" stroke-width="3"/>
<circle cx="260" cy="258" r="7" fill="#e8a0a0"/><circle cx="330" cy="262" r="7" fill="#e8a0a0"/>`, "Floral ceramic serving pieces (12)"),
  "painting-1": frame("#ece9e4", `
<rect x="210" y="120" width="380" height="300" fill="#8b6b3d"/>
<rect x="232" y="142" width="336" height="256" fill="#bcd4e6"/>
<path d="M232 320 Q320 250 400 300 T568 280 L568 398 L232 398 Z" fill="#6b8e5a"/>
<path d="M232 360 Q340 330 450 360 T568 350 L568 398 L232 398 Z" fill="#4d6b3f"/>
<circle cx="500" cy="190" r="22" fill="#f4e3a1"/>
<text x="540" y="390" font-family="Brush Script MT, cursive" font-size="20" fill="#2d2a26">J. M??</text>`, "Framed landscape oil painting"),
  "painting-2": label("GALLERY LABEL", ["Title illegible", "Stamp: '...Framing Co.'", "No date visible"]),
  "utensils-1": frame("#eceae6", `
<rect x="180" y="250" width="440" height="200" rx="10" fill="#c2a07a"/>
<path d="M260 250 L250 120" stroke="#a8a29e" stroke-width="10" stroke-linecap="round"/>
<ellipse cx="248" cy="112" rx="22" ry="30" fill="#a8a29e"/>
<path d="M340 250 L360 110" stroke="#57534e" stroke-width="10" stroke-linecap="round"/>
<path d="M420 250 L420 130" stroke="#d6d3d1" stroke-width="8"/>
<path d="M410 130 L410 100 M420 130 L420 96 M430 130 L430 100" stroke="#d6d3d1" stroke-width="5"/>
<path d="M500 250 L530 120" stroke="#78716c" stroke-width="12" stroke-linecap="round"/>`, "Box lot: kitchen utensils"),
};


// Catalog illustrations for the larger demo sales (one per kind of item, plus close-ups).
const wood = "#7c4a24", dark = "#5b3417", brass = "#c99a3b", steel = "#a1a1aa", ink = "#3f3f46";
const leg = (x1, y1, x2, y2, c = dark, w = 12) => `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
Object.assign(images, {
  "dining-table": frame("#efe9e1", `<rect x="150" y="230" width="500" height="34" rx="6" fill="${wood}"/><rect x="180" y="264" width="440" height="30" fill="${dark}"/>
${leg(200, 294, 190, 460)}${leg(600, 294, 610, 460)}${leg(330, 294, 330, 440, dark, 9)}${leg(470, 294, 470, 440, dark, 9)}
<path d="M360 232 L360 262 M440 232 L440 262" stroke="#4a2a12" stroke-width="3"/>`, "Oak dining table with two leaves"),
  "china-cabinet": frame("#ede7de", `<rect x="260" y="80" width="280" height="200" rx="6" fill="${wood}"/><rect x="280" y="100" width="110" height="160" fill="#dbe7ec" opacity="0.85"/><rect x="410" y="100" width="110" height="160" fill="#dbe7ec" opacity="0.85"/>
<path d="M280 150 H390 M410 150 H520 M280 205 H390 M410 205 H520" stroke="${dark}" stroke-width="3"/>
<circle cx="310" cy="135" r="10" fill="#f5f5f4"/><circle cx="345" cy="135" r="10" fill="#f5f5f4"/><circle cx="450" cy="190" r="10" fill="#f5f5f4"/>
<rect x="245" y="280" width="310" height="160" rx="6" fill="${dark}"/><rect x="265" y="300" width="130" height="120" rx="4" fill="${wood}"/><rect x="405" y="300" width="130" height="120" rx="4" fill="${wood}"/>
<circle cx="385" cy="360" r="6" fill="${brass}"/><circle cx="415" cy="360" r="6" fill="${brass}"/>${leg(262, 440, 262, 470, dark, 10)}${leg(538, 440, 538, 470, dark, 10)}`, "Mahogany china cabinet"),
  "wingback": frame("#efeae4", `<path d="M280 120 Q400 90 520 120 L530 330 L270 330 Z" fill="#6d8a74"/><path d="M230 170 Q250 150 290 170 L290 360 L240 360 Z" fill="#5c7862"/><path d="M570 170 Q550 150 510 170 L510 360 L560 360 Z" fill="#5c7862"/>
<rect x="280" y="300" width="240" height="70" rx="14" fill="#7d9a84"/>${leg(260, 370, 250, 450, dark, 10)}${leg(540, 370, 550, 450, dark, 10)}`, "Upholstered wingback chair"),
  "sofa": frame("#eeeae5", `<rect x="140" y="170" width="520" height="150" rx="30" fill="#8b7765"/><rect x="110" y="230" width="80" height="170" rx="28" fill="#7a6757"/><rect x="610" y="230" width="80" height="170" rx="28" fill="#7a6757"/>
<rect x="185" y="280" width="140" height="80" rx="12" fill="#a08c79"/><rect x="330" y="280" width="140" height="80" rx="12" fill="#a08c79"/><rect x="475" y="280" width="140" height="80" rx="12" fill="#a08c79"/>
<rect x="160" y="360" width="480" height="40" rx="8" fill="#6a5849"/>${leg(180, 400, 180, 440, dark, 10)}${leg(620, 400, 620, 440, dark, 10)}`, "Three-cushion sofa"),
  "floor-lamp": frame("#f2ede4", `<path d="M330 90 L470 90 L510 190 L290 190 Z" fill="#efe5cf" stroke="#c8b99b" stroke-width="3"/><rect x="394" y="190" width="12" height="250" fill="${brass}"/>
<ellipse cx="400" cy="450" rx="70" ry="16" fill="#a8792a"/><circle cx="400" cy="300" r="10" fill="#a8792a"/>`, "Brass floor lamp"),
  "table-lamps": frame("#f1ede6", [300, 500].map((x) => `<path d="M${x - 60} 150 L${x + 60} 150 L${x + 80} 250 L${x - 80} 250 Z" fill="#f5f0e6" stroke="#c8b99b" stroke-width="3"/><rect x="${x - 6}" y="250" width="12" height="40" fill="${brass}"/>
<path d="M${x - 45} 290 Q${x - 70} 380 ${x - 30} 430 L${x + 30} 430 Q${x + 70} 380 ${x + 45} 290 Z" fill="#8fb2c9"/><path d="M${x - 30} 340 q30 20 60 0" stroke="#f8fafc" stroke-width="4" fill="none"/>`).join(""), "Pair of ceramic table lamps"),
  "print-framed": frame("#ebe8e2", `<rect x="220" y="130" width="360" height="280" fill="#1c1917"/><rect x="245" y="155" width="310" height="230" fill="#f5f5f4"/><rect x="270" y="180" width="260" height="180" fill="#dce8e0"/>
<path d="M270 320 Q350 250 420 300 T530 290 L530 360 L270 360 Z" fill="#8aa889"/><circle cx="470" cy="220" r="18" fill="#f4d98a"/>`, "Framed landscape print"),
  "mirror": frame("#ece7df", `<ellipse cx="400" cy="270" rx="150" ry="190" fill="#c9a44c"/><ellipse cx="400" cy="270" rx="125" ry="165" fill="#dfe8ee"/>
<path d="M330 170 L380 130 M340 220 L420 150" stroke="#ffffff" stroke-width="8" opacity="0.7"/><circle cx="400" cy="85" r="18" fill="#b8892d"/><circle cx="400" cy="455" r="14" fill="#b8892d"/>`, "Wall mirror, gilt frame"),
  "dinnerware": frame("#eef0ec", `${[0, 1, 2, 3].map((i) => `<ellipse cx="400" cy="${420 - i * 22}" rx="160" ry="30" fill="#e7e1d6" stroke="#8c7d6a" stroke-width="3"/>`).join("")}
<ellipse cx="400" cy="340" rx="110" ry="18" fill="none" stroke="#6f8fa6" stroke-width="4"/><path d="M560 230 q40 0 40 60 l-30 0 q0 -40 -10 -60" fill="#e7e1d6" stroke="#8c7d6a" stroke-width="3"/>
<rect x="510" y="230" width="60" height="70" rx="10" fill="#e7e1d6" stroke="#8c7d6a" stroke-width="3"/>`, "Stoneware dinnerware set"),
  "skillet": frame("#eceae6", `<circle cx="360" cy="300" r="140" fill="#27272a"/><circle cx="360" cy="300" r="110" fill="#3f3f46"/><rect x="490" y="280" width="200" height="40" rx="14" fill="#27272a"/><circle cx="665" cy="300" r="9" fill="#eceae6"/>`, "Cast iron skillet, 10 inch"),
  "stemware": frame("#eef2f4", [220, 320, 420, 520].map((x) => `<path d="M${x} 150 Q${x} 260 ${x + 40} 270 Q${x + 80} 260 ${x + 80} 150 Z" fill="#e0f2fe" stroke="#94a3b8" stroke-width="3" opacity="0.9"/><rect x="${x + 37}" y="270" width="6" height="120" fill="#cbd5e1"/><ellipse cx="${x + 40}" cy="395" rx="36" ry="9" fill="#e0f2fe" stroke="#94a3b8" stroke-width="3"/>`).join(""), "Crystal stemware (4 of 8 shown)"),
  "glass-bowl": frame("#f0f2ee", `<path d="M220 240 Q400 470 580 240 Z" fill="#d9f0e6" stroke="#8fb5a2" stroke-width="4"/><ellipse cx="400" cy="240" rx="180" ry="30" fill="#e6f5ee" stroke="#8fb5a2" stroke-width="4"/>
${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${270 + i * 45} 260 L${300 + i * 35} 360" stroke="#a7cbb9" stroke-width="3"/>`).join("")}`, "Pressed glass serving bowl"),
  "vase": frame("#eef0ec", `<path d="M360 120 L440 120 L440 160 Q540 230 480 420 L320 420 Q260 230 360 160 Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="3"/>
<path d="M330 260 q70 -40 140 0 M320 320 q80 40 160 0" stroke="#3b6ea5" stroke-width="5" fill="none"/><circle cx="400" cy="290" r="16" fill="#3b6ea5"/>`, "Hand-painted porcelain vase"),
  "tool-chest": frame("#e9ecef", `<rect x="250" y="110" width="300" height="80" rx="8" fill="#b91c1c"/><rect x="240" y="190" width="320" height="230" rx="8" fill="#991b1b"/>
${[0, 1, 2, 3, 4].map((i) => `<rect x="260" y="${205 + i * 42}" width="280" height="32" rx="4" fill="#b91c1c"/><rect x="370" y="${216 + i * 42}" width="60" height="8" rx="3" fill="${steel}"/>`).join("")}
<circle cx="275" cy="440" r="18" fill="#27272a"/><circle cx="525" cy="440" r="18" fill="#27272a"/>`, "Rolling tool chest"),
  "circular-saw": frame("#e7ecef", `<circle cx="360" cy="320" r="120" fill="#d4d4d8" stroke="#71717a" stroke-width="4"/><circle cx="360" cy="320" r="20" fill="#71717a"/>
<path d="M240 250 Q360 150 480 250 L480 300 L240 300 Z" fill="#e5a50a"/><rect x="430" y="170" width="160" height="60" rx="26" fill="#27272a"/>`, "Circular saw"),
  "hand-tools": frame("#eceae6", `<rect x="160" y="300" width="480" height="150" rx="10" fill="#c2a07a"/>${leg(230, 300, 270, 140, "#b91c1c", 16)}<rect x="250" y="120" width="60" height="30" rx="4" fill="#52525b"/>
${leg(340, 300, 370, 150, "#1d4ed8", 12)}${leg(420, 300, 420, 130, steel, 10)}<path d="M405 130 L435 130 L420 110 Z" fill="${steel}"/>${leg(500, 300, 540, 160, "#ca8a04", 14)}<circle cx="545" cy="150" r="20" fill="none" stroke="${steel}" stroke-width="8"/>`, "Box lot: hand tools"),
  "mower": frame("#e8efe6", `<rect x="250" y="310" width="300" height="100" rx="20" fill="#dc2626"/><rect x="330" y="270" width="140" height="50" rx="10" fill="#27272a"/>
<circle cx="280" cy="420" r="32" fill="#27272a"/><circle cx="520" cy="420" r="32" fill="#27272a"/>${leg(470, 310, 620, 130, ink, 10)}${leg(600, 130, 660, 130, ink, 10)}`, "Push lawn mower"),
  "patio-set": frame("#e9eee8", `<ellipse cx="400" cy="250" rx="170" ry="40" fill="#e7e5e4" stroke="#78716c" stroke-width="4"/>${leg(400, 290, 400, 440, "#57534e", 12)}<ellipse cx="400" cy="445" rx="60" ry="12" fill="#57534e"/>
${[150, 650].map((x) => `<rect x="${x - 45}" y="220" width="90" height="100" rx="8" fill="#d6d3d1" stroke="#78716c" stroke-width="3"/><rect x="${x - 50}" y="320" width="100" height="20" rx="4" fill="#a8a29e"/>${leg(x - 40, 340, x - 45, 440, "#57534e", 8)}${leg(x + 40, 340, x + 45, 440, "#57534e", 8)}`).join("")}`, "Patio table and chairs"),
  "planters": frame("#efebe4", [230, 400, 560].map((x, i) => `<path d="M${x - 60 + i * 10} 260 L${x + 60 - i * 10} 260 L${x + 45 - i * 10} 430 L${x - 45 + i * 10} 430 Z" fill="#c2653a"/><rect x="${x - 66 + i * 10}" y="245" width="${132 - i * 20}" height="24" rx="4" fill="#a8532f"/>`).join(""), "Terracotta planters, set of 3"),
  "receiver": frame("#e9ebee", `<rect x="130" y="210" width="540" height="150" rx="8" fill="#d4d4d8" stroke="#71717a" stroke-width="3"/><rect x="160" y="235" width="250" height="40" rx="4" fill="#1f2937"/><text x="285" y="262" font-family="Courier New" font-size="22" fill="#86efac" text-anchor="middle">FM 101.5</text>
<circle cx="590" cy="285" r="42" fill="#a1a1aa" stroke="#52525b" stroke-width="3"/>${[0, 1, 2, 3, 4].map((i) => `<circle cx="${180 + i * 45}" cy="320" r="12" fill="#52525b"/>`).join("")}`, "Stereo receiver"),
  "turntable": frame("#eceae7", `<rect x="160" y="170" width="480" height="260" rx="10" fill="${wood}"/><circle cx="360" cy="300" r="110" fill="#18181b"/><circle cx="360" cy="300" r="34" fill="#dc2626"/><circle cx="360" cy="300" r="5" fill="#e4e4e7"/>
${leg(560, 200, 520, 340, steel, 8)}<circle cx="560" cy="200" r="18" fill="#52525b"/>`, "Turntable"),
  "tv": frame("#eceef0", `<rect x="160" y="130" width="480" height="280" rx="8" fill="#18181b"/><rect x="175" y="145" width="450" height="250" fill="#334155"/><path d="M175 145 L420 145 L260 395 L175 395 Z" fill="#475569" opacity="0.5"/>
<rect x="370" y="410" width="60" height="30" fill="#27272a"/><rect x="310" y="440" width="180" height="14" rx="5" fill="#27272a"/>`, "Flat-screen TV, 40 inch"),
  "books": frame("#efeae3", ["#7f1d1d", "#1e3a8a", "#365314", "#78350f", "#4c1d95", "#0f766e", "#9a3412", "#1f2937"].map((c, i) => `<rect x="${170 + i * 58}" y="${170 + (i % 3) * 12}" width="50" height="${270 - (i % 3) * 12}" rx="3" fill="${c}"/><rect x="${178 + i * 58}" y="${200 + (i % 3) * 12}" width="34" height="8" fill="#e7d3a1" opacity="0.8"/>`).join(""), "Hardcover book lot"),
  "records": frame("#eceae6", `${[0, 1, 2].map((i) => `<rect x="${190 + i * 40}" y="${140 + i * 20}" width="280" height="280" fill="${["#1e3a8a", "#b45309", "#831843"][i]}"/>`).join("")}<circle cx="560" cy="330" r="130" fill="#18181b"/><circle cx="560" cy="330" r="40" fill="#fde68a"/>`, "Vinyl record lot, 30 albums"),
  "quilt": frame("#efe9e2", `${Array.from({ length: 20 }, (_, i) => `<rect x="${200 + (i % 5) * 80}" y="${130 + Math.floor(i / 5) * 80}" width="80" height="80" fill="${["#b45309", "#1d4ed8", "#be185d", "#15803d", "#fef3c7"][(i * 3) % 5]}" stroke="#f5f5f4" stroke-width="4"/>`).join("")}`, "Quilt, hand-stitched"),
  "rug": frame("#ece7df", `<rect x="150" y="150" width="500" height="300" rx="6" fill="#9f1239"/><rect x="180" y="180" width="440" height="240" fill="none" stroke="#fde68a" stroke-width="10"/>
<path d="M400 220 L480 300 L400 380 L320 300 Z" fill="#1e3a8a"/><path d="M400 250 L450 300 L400 350 L350 300 Z" fill="#fde68a"/>
${Array.from({ length: 12 }, (_, i) => `<path d="M${160 + i * 42} 450 v20" stroke="#e7e5e4" stroke-width="4"/>`).join("")}`, "Wool area rug, 5x8"),
  "linens": frame("#eef0f2", `${["#f8fafc", "#dbeafe", "#fce7f3", "#ecfccb"].map((c, i) => `<rect x="${230 - i * 10}" y="${360 - i * 50}" width="${340 + i * 20}" height="46" rx="10" fill="${c}" stroke="#94a3b8" stroke-width="3"/>`).join("")}`, "Bed linens lot"),
  "jewelry": frame("#efeae6", `<rect x="180" y="180" width="440" height="240" rx="12" fill="#1f2937"/><rect x="195" y="195" width="410" height="210" rx="8" fill="#7f1d1d"/>
<circle cx="280" cy="270" r="28" fill="none" stroke="${brass}" stroke-width="7"/><circle cx="280" cy="242" r="8" fill="#60a5fa"/>
<path d="M360 240 Q420 330 480 240" stroke="#e5e7eb" stroke-width="6" fill="none" stroke-dasharray="2 10" stroke-linecap="round"/><circle cx="540" cy="320" r="18" fill="#22c55e"/><circle cx="300" cy="350" r="14" fill="#f472b6"/>`, "Costume jewelry lot"),
  "watch": frame("#eeeeec", `<rect x="360" y="90" width="80" height="120" rx="10" fill="#57534e"/><rect x="360" y="390" width="80" height="120" rx="10" fill="#57534e"/>
<circle cx="400" cy="300" r="110" fill="#d4d4d8" stroke="#71717a" stroke-width="6"/><circle cx="400" cy="300" r="92" fill="#fafaf9"/>${leg(400, 300, 400, 230, "#1c1917", 6)}${leg(400, 300, 450, 320, "#1c1917", 5)}`, "Men's wristwatch, quartz"),
  "coat": frame("#ecebe8", `<path d="M320 110 L480 110 L560 180 L600 470 L200 470 L240 180 Z" fill="#4b5563"/><path d="M400 110 L360 200 L400 470 M400 110 L440 200 L400 470" stroke="#374151" stroke-width="5" fill="none"/>
${[250, 300, 350, 400].map((y) => `<circle cx="420" cy="${y}" r="7" fill="#1f2937"/>`).join("")}<path d="M320 110 Q400 160 480 110" stroke="#9ca3af" stroke-width="6" fill="none"/>`, "Wool overcoat"),
  "handbag": frame("#efe9e3", `<path d="M300 220 Q400 90 500 220" stroke="#78350f" stroke-width="16" fill="none"/><rect x="220" y="220" width="360" height="220" rx="24" fill="#92400e"/><rect x="220" y="220" width="360" height="70" rx="24" fill="#a3500f"/><rect x="385" y="270" width="30" height="24" rx="4" fill="${brass}"/>`, "Leather handbag"),
  "diecast": frame("#eceae6", `${[0, 1, 2].map((i) => `<g transform="translate(${160 + i * 170} ${250 + (i % 2) * 70})"><path d="M0 50 L20 20 L90 15 L120 40 L140 50 L140 75 L0 75 Z" fill="${["#dc2626", "#2563eb", "#16a34a"][i]}"/><circle cx="30" cy="78" r="15" fill="#18181b"/><circle cx="110" cy="78" r="15" fill="#18181b"/><rect x="35" y="25" width="45" height="20" rx="3" fill="#bfdbfe"/></g>`).join("")}`, "Die-cast car collection"),
  "memorabilia": frame("#ecebe7", `<circle cx="280" cy="300" r="80" fill="#fafaf9" stroke="#a8a29e" stroke-width="3"/><path d="M225 245 Q260 300 225 355 M335 245 Q300 300 335 355" stroke="#dc2626" stroke-width="4" fill="none" stroke-dasharray="6 6"/>
<rect x="430" y="170" width="170" height="240" rx="6" fill="#1e3a8a"/><rect x="445" y="185" width="140" height="150" fill="#dbeafe"/><text x="515" y="380" font-family="Helvetica" font-size="22" fill="#fafaf9" text-anchor="middle">1987</text>`, "Sports memorabilia lot"),
  "dresser": frame("#eee8e0", `<rect x="220" y="140" width="360" height="290" rx="6" fill="${wood}"/>${[0, 1, 2, 3].map((i) => `<rect x="240" y="${160 + i * 66}" width="320" height="56" rx="4" fill="${dark}"/><circle cx="330" cy="${188 + i * 66}" r="7" fill="${brass}"/><circle cx="470" cy="${188 + i * 66}" r="7" fill="${brass}"/>`).join("")}
${leg(240, 430, 240, 460)}${leg(560, 430, 560, 460)}`, "Four-drawer dresser"),
  "bed": frame("#eeebe6", `<rect x="160" y="140" width="480" height="200" rx="16" fill="${wood}"/><rect x="190" y="170" width="420" height="140" rx="10" fill="${dark}"/>
<rect x="160" y="330" width="480" height="60" rx="6" fill="${wood}"/>${leg(175, 390, 175, 450)}${leg(625, 390, 625, 450)}<rect x="200" y="300" width="400" height="40" rx="10" fill="#f5f5f4"/>`, "Queen bed frame with headboard"),
  "freezer": frame("#eceff1", `<rect x="170" y="200" width="460" height="240" rx="14" fill="#f8fafc" stroke="#94a3b8" stroke-width="4"/><rect x="170" y="200" width="460" height="50" rx="14" fill="#e2e8f0" stroke="#94a3b8" stroke-width="4"/><rect x="360" y="225" width="80" height="16" rx="6" fill="#94a3b8"/>`, "Chest freezer"),
  "sewing-machine": frame("#efebe5", `<rect x="200" y="360" width="400" height="90" rx="6" fill="${wood}"/><path d="M250 360 L250 200 Q250 170 280 170 L540 170 Q570 170 570 200 L570 250 L470 250 L470 360 Z" fill="#1f2937"/>
<text x="400" y="215" font-family="Georgia" font-size="26" fill="${brass}" text-anchor="middle">SINGER</text><rect x="500" y="250" width="20" height="80" fill="${steel}"/><circle cx="560" cy="210" r="30" fill="#374151" stroke="${brass}" stroke-width="3"/>`, "Sewing machine in cabinet"),
  "detail-wear": frame("#efe9e1", `<rect x="160" y="170" width="480" height="260" rx="8" fill="${wood}"/><path d="M220 250 L360 280 M400 230 L480 300 M250 360 L330 350" stroke="#e7d3bd" stroke-width="4"/><circle cx="520" cy="360" r="26" fill="#4a2a12" opacity="0.5"/>`, "Detail: wear and small scratches"),
  "detail-underside": frame("#eee8df", `<rect x="160" y="160" width="480" height="280" rx="8" fill="#a07850"/><text x="400" y="290" font-family="Helvetica" font-size="24" fill="#f5ecdd" text-anchor="middle">pencil mark: "No. 12"</text><text x="400" y="330" font-family="Helvetica" font-size="20" fill="#f5ecdd" text-anchor="middle">no maker's label</text>`, "Underside / back"),
  "detail-signature": frame("#ece9e4", `<rect x="160" y="170" width="480" height="260" fill="#bcd4e6"/><path d="M160 340 Q320 280 460 330 T640 310 L640 430 L160 430 Z" fill="#6b8e5a"/><text x="520" y="410" font-family="Brush Script MT, cursive" font-size="38" fill="#2d2a26">R. Hale</text>`, "Close-up: signature (partly legible)"),
  "detail-fabric-tag": label("CARE TAG", ["100% WOOL", "DRY CLEAN ONLY", "Made in USA"]),
  "detail-back-panel": label("SERIAL / RATING", ["MODEL: see panel", "120V ~ 60Hz", "Serial: partly worn"]),
});

mkdirSync("public/demo", { recursive: true });
for (const [name, svg] of Object.entries(images)) writeFileSync(`public/demo/${name}.svg`, svg);
console.log(`wrote ${Object.keys(images).length} demo images`);
