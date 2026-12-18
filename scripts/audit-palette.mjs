import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const PALETTE_HEX = [
  '#FFFFFF', // paper
  '#8BC9F0', // mist
  '#1078D8', // cobalt
  '#093C96', // ultramarine
  '#041B47', // abyss
  '#082F6E', // abyss-light
  '#E32414', // vermilion
  '#B51C12', // vermilion-dark
];

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function srgbToLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function rgbToLab(r, g, b) {
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);

  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.0;
  const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;

  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const PALETTE_LAB = PALETTE_HEX.map((hex) => {
  const [r, g, b] = hexToRgb(hex);
  return { hex, lab: rgbToLab(r, g, b) };
});

function minDeltaE(r, g, b) {
  const [L, a, b2] = rgbToLab(r, g, b);
  let best = Infinity;
  for (const p of PALETTE_LAB) {
    const dL = L - p.lab[0];
    const da = a - p.lab[1];
    const db = b2 - p.lab[2];
    const de = Math.sqrt(dL * dL + da * da + db * db);
    if (de < best) best = de;
  }
  return best;
}

async function auditFile(filePath) {
  const { data, info } = await sharp(filePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const total = info.width * info.height;
  let pass8 = 0;
  let pass15 = 0;
  let sumDe = 0;

  // Sample every pixel (or stride 2 for huge files)
  const stride = total > 2_500_000 ? 2 : 1;
  let sampled = 0;

  for (let i = 0; i < total; i += stride) {
    const p = i * 4;
    const de = minDeltaE(data[p], data[p + 1], data[p + 2]);
    sumDe += de;
    if (de <= 8) pass8++;
    if (de <= 15) pass15++;
    sampled++;
  }

  const pct8 = ((pass8 / sampled) * 100).toFixed(2);
  const pct15 = ((pass15 / sampled) * 100).toFixed(2);
  const avg = (sumDe / sampled).toFixed(2);
  const ok = Number(pct8) >= 95 ? 'PASS' : 'FAIL';

  console.log(
    `[${ok}] ${path.basename(filePath)} (${info.width}x${info.height}): ` +
      `ΔE<=8: ${pct8}% | ΔE<=15: ${pct15}% | avg ΔE: ${avg}`
  );
  return Number(pct8) >= 95;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: node scripts/audit-palette.mjs <image1.png> [image2.png ...]');
    process.exit(1);
  }

  let allPass = true;
  for (const target of args) {
    const abs = path.resolve(target);
    if (!fs.existsSync(abs)) {
      console.error(`File not found: ${abs}`);
      allPass = false;
      continue;
    }
    const ok = await auditFile(abs);
    if (!ok) allPass = false;
  }
  process.exit(allPass ? 0 : 2);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
