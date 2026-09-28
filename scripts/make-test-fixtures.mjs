// Creates small JPEG fixtures used by the Playwright tests.
import sharp from "sharp";
import { mkdirSync } from "node:fs";

mkdirSync("tests/fixtures", { recursive: true });
const shots = {
  "lamp-full": `<rect width="900" height="700" fill="#e9e4da"/><path d="M330 150 L570 150 L630 330 L270 330 Z" fill="#f4ecd8"/><rect x="440" y="330" width="20" height="170" fill="#b8892d"/><ellipse cx="450" cy="450" rx="80" ry="100" fill="#c99a3b"/><rect x="360" y="560" width="180" height="30" rx="6" fill="#a8792a"/>`,
  "lamp-label": `<rect width="900" height="700" fill="#d9d2c5"/><rect x="220" y="220" width="460" height="240" rx="12" fill="#fafaf9"/><text x="450" y="320" font-size="44" text-anchor="middle" font-family="Helvetica">UL LISTED</text><text x="450" y="390" font-size="30" text-anchor="middle" font-family="Courier">120V 60W MAX</text>`,
  "lamp-damage": `<rect width="900" height="700" fill="#c99a3b"/><path d="M200 200 C300 300, 500 180, 700 400" stroke="#6b4e1a" stroke-width="8" fill="none"/><circle cx="600" cy="250" r="30" fill="#6b4e1a" opacity="0.5"/>`,
};
for (const [name, body] of Object.entries(shots)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="700">${body}</svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toFile(`tests/fixtures/${name}.jpg`);
}
console.log("fixtures written");
