import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const INPUT_PATH = path.join(ROOT, '参考图', '4《风之岛》奇观与岛民立绘.png');
const REF2_PATH = path.join(ROOT, '参考图', '2主角双形态对照图.png');
const OUTPUT_DIR = path.join(ROOT, 'public', 'assets', 'wind_island', 'sprites');

const REF2_REGIONS = [
  { name: 'boat_ref2', box: [0.0, 0.0, 0.49, 1.0] },
  { name: 'sub_ref2', box: [0.5, 0.0, 1.0, 1.0] },
];

/**
 * Normalized bounding regions [x0, y0, x1, y1] tuned to the 6 assets on Ref 4.
 * Each region is extracted after border flood-fill and trimmed to tight alpha bounds.
 */
const REGIONS = [
  { name: 'keeper_left', box: [0.01, 0.02, 0.195, 0.98] },
  { name: 'keeper_right', box: [0.198, 0.02, 0.345, 0.98] },
  { name: 'cypress', box: [0.348, 0.02, 0.522, 0.98] },
  { name: 'windmill', box: [0.515, 0.01, 0.775, 0.57] },
  {
    name: 'bell_tower',
    box: [0.778, 0.02, 0.99, 0.57],
    extraSeeds: [
      [0.58, 0.72],
      [0.48, 0.65],
    ],
  },
  { name: 'clothesline', box: [0.568, 0.625, 0.97, 0.98] },
];

const WHITE_THRESHOLD = 236;

function isNearWhite(r, g, b) {
  return r >= WHITE_THRESHOLD && g >= WHITE_THRESHOLD && b >= WHITE_THRESHOLD;
}

/**
 * Flood-fill exterior white background starting from all perimeter pixels of the region,
 * preserving interior white robes, walls, and white fabrics.
 */
function floodFillExteriorAlpha(buf, w, h, extraSeeds = []) {
  const visited = new Uint8Array(w * h);
  const transparent = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryPush = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const idx = y * w + x;
    if (visited[idx]) return;
    const p = idx * 4;
    if (isNearWhite(buf[p], buf[p + 1], buf[p + 2])) {
      visited[idx] = 1;
      transparent[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    tryPush(x, 0);
    tryPush(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    tryPush(0, y);
    tryPush(w - 1, y);
  }
  for (const [sx, sy] of extraSeeds) {
    tryPush(Math.floor(sx * w), Math.floor(sy * h));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    tryPush(x + 1, y);
    tryPush(x - 1, y);
    tryPush(x, y + 1);
    tryPush(x, y - 1);
  }

  // Apply transparency + 1px soft anti-alias edge for pixels bordering transparent space
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      if (transparent[idx]) {
        buf[p + 3] = 0;
        continue;
      }
      const touchesBg =
        (x > 0 && transparent[idx - 1]) ||
        (x < w - 1 && transparent[idx + 1]) ||
        (y > 0 && transparent[idx - w]) ||
        (y < h - 1 && transparent[idx + w]);

      if (touchesBg) {
        const lum = (buf[p] + buf[p + 1] + buf[p + 2]) / 3;
        if (lum > 215) {
          const t = Math.max(0, Math.min(1, (255 - lum) / 40));
          buf[p + 3] = Math.round(t * 255);
        }
      }
    }
  }
}

async function sliceSheet(inputPath, label, regions) {
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Missing reference image: ${inputPath}`);
  }
  const img = sharp(inputPath);
  const meta = await img.metadata();
  const width = meta.width;
  const height = meta.height;
  console.log(`Loaded ${label}: ${width}x${height}`);

  for (const region of regions) {
    const left = Math.max(0, Math.floor(region.box[0] * width));
    const top = Math.max(0, Math.floor(region.box[1] * height));
    const extractW = Math.min(width - left, Math.floor((region.box[2] - region.box[0]) * width));
    const extractH = Math.min(height - top, Math.floor((region.box[3] - region.box[1]) * height));

    const { data, info } = await sharp(inputPath)
      .extract({ left, top, width: extractW, height: extractH })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const pixels = Uint8ClampedArray.from(data);
    floodFillExteriorAlpha(pixels, info.width, info.height, region.extraSeeds);

    // Find tight non-transparent bounding box
    let minX = info.width;
    let minY = info.height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        const a = pixels[(y * info.width + x) * 4 + 3];
        if (a > 12) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      console.warn(`Warning: ${region.name} produced empty sprite`);
      continue;
    }

    const pad = 6;
    const cLeft = Math.max(0, minX - pad);
    const cTop = Math.max(0, minY - pad);
    const cW = Math.min(info.width - cLeft, maxX - minX + 1 + pad * 2);
    const cH = Math.min(info.height - cTop, maxY - minY + 1 + pad * 2);

    const outPath = path.join(OUTPUT_DIR, `${region.name}.png`);
    await sharp(Buffer.from(pixels), {
      raw: { width: info.width, height: info.height, channels: 4 },
    })
      .extract({ left: cLeft, top: cTop, width: cW, height: cH })
      .png({ compressionLevel: 9 })
      .toFile(outPath);

    console.log(`Saved ${region.name}.png (${cW}x${cH})`);
  }
}

async function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  await sliceSheet(INPUT_PATH, 'Ref 4', REGIONS);
  await sliceSheet(REF2_PATH, 'Ref 2', REF2_REGIONS);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
