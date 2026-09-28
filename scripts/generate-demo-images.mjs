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

mkdirSync("public/demo", { recursive: true });
for (const [name, svg] of Object.entries(images)) writeFileSync(`public/demo/${name}.svg`, svg);
console.log(`wrote ${Object.keys(images).length} demo images`);
