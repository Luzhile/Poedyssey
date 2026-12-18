import { PALETTE } from '../theme/palette';

interface ExportPoemOptions {
  title: string;
  lines: string[];
  lawName: string;
  canvasSelector?: string;
  svgSelector?: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function serializeWakeSvg(svgEl: SVGSVGElement): string {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', '1600');
  clone.setAttribute('height', '900');

  let defs = clone.querySelector('defs');
  if (!defs) {
    defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    clone.insertBefore(defs, clone.firstChild);
  }
  const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.textContent =
    '.font-poem { font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", serif; }';
  defs.appendChild(styleEl);

  return new XMLSerializer().serializeToString(clone);
}

/**
 * Exports a 1600x900 PNG poem card:
 * - From ComposingScene: composites the live WebGL S-wake ocean + serialized SVG curved poem & stamps.
 * - From ChartScene: renders a dedicated silkscreen S-wake postcard retaining the wave-poem look.
 */
export async function exportPoemCardPng({
  title,
  lines,
  lawName,
  canvasSelector = '#poedyssey-stage canvas',
  svgSelector = '#wake-poem-svg',
}: ExportPoemOptions): Promise<void> {
  const width = 1600;
  const height = 900;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(0, 0, width, height);

  const glCanvas = document.querySelector(canvasSelector) as HTMLCanvasElement | null;
  const wakeSvg = document.querySelector(svgSelector) as SVGSVGElement | null;

  if (glCanvas && glCanvas.width > 0 && glCanvas.height > 0 && wakeSvg) {
    ctx.drawImage(glCanvas, 0, 0, width, height);
    try {
      const svgXml = serializeWakeSvg(wakeSvg);
      const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgXml)}`;
      const svgImg = await loadImage(dataUrl);
      ctx.drawImage(svgImg, 0, 0, width, height);
    } catch {
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(92, 560, 620, 230);
      ctx.strokeStyle = PALETTE.cobalt;
      ctx.lineWidth = 3;
      ctx.strokeRect(92, 560, 620, 230);
      ctx.fillStyle = PALETTE.ultramarine;
      ctx.font = '32px "Noto Serif SC", "Source Han Serif SC", serif';
      lines.forEach((line, idx) => {
        ctx.fillText(line, 128, 650 + idx * 54);
      });
    }

    // Discreet bottom-left colophon strip (keeps the S-wake unobstructed)
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(54, 796, 470, 56);
    ctx.strokeStyle = PALETTE.cobalt;
    ctx.lineWidth = 2;
    ctx.strokeRect(54, 796, 470, 56);
    ctx.fillStyle = PALETTE.ultramarine;
    ctx.font = '21px "Noto Serif SC", "Source Han Serif SC", serif';
    ctx.fillText(`红帆诗航 · 《${title}》 · ${lawName}`, 76, 832);
  } else if (glCanvas && glCanvas.width > 0 && glCanvas.height > 0) {
    // Composite live 55° Kelvin-wake WebGL ocean + 6-line Songti wake poem with diagonal vermilion stamps
    ctx.drawImage(glCanvas, 0, 0, width, height);

    const indents = [195, 290, 235, 180, 280, 385];
    const startY = 390;
    const lineStep = 56;
    const stampWords = ['林立', '折返', '惯性'];

    ctx.font = '700 34px "Noto Serif SC", "Source Han Serif SC", "Songti SC", serif';
    lines.forEach((line, idx) => {
      const baseX = indents[idx] ?? 220;
      const baseY = startY + idx * lineStep;
      const matched = stampWords.find((w) => line.includes(w));
      if (!matched) {
        ctx.fillStyle = '#062963';
        ctx.fillText(line, baseX, baseY);
      } else {
        const splitAt = line.indexOf(matched);
        const before = line.slice(0, splitAt);
        const after = line.slice(splitAt + matched.length);
        let cursorX = baseX;
        if (before) {
          ctx.fillStyle = '#062963';
          ctx.fillText(before, cursorX, baseY);
          cursorX += ctx.measureText(before).width + 6;
        }
        const stampW = ctx.measureText(matched).width + 22;
        ctx.fillStyle = PALETTE.vermilion;
        ctx.fillRect(cursorX, baseY - 31, stampW, 40);
        ctx.fillStyle = PALETTE.paper;
        ctx.fillText(matched, cursorX + 11, baseY);
        cursorX += stampW + 8;
        if (after) {
          ctx.fillStyle = '#062963';
          ctx.fillText(after, cursorX, baseY);
        }
      }
    });

    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(54, 796, 470, 56);
    ctx.strokeStyle = PALETTE.cobalt;
    ctx.lineWidth = 2;
    ctx.strokeRect(54, 796, 470, 56);
    ctx.fillStyle = PALETTE.ultramarine;
    ctx.font = '21px "Noto Serif SC", "Source Han Serif SC", serif';
    ctx.fillText(`红帆诗航 · 《${title}》 · ${lawName}`, 76, 832);
  } else {
    // Dedicated silkscreen S-wake postcard when exported from ChartScene
    ctx.fillStyle = PALETTE.cobalt;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = PALETTE.mist;
    ctx.lineWidth = 8;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.arc(280, 220, 140 + i * 68, 0, Math.PI * 1.6);
      ctx.stroke();
    }
    ctx.strokeStyle = PALETTE.ultramarine;
    ctx.lineWidth = 10;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(1240, 740, 150 + i * 74, Math.PI * 0.8, Math.PI * 2.1);
      ctx.stroke();
    }

    ctx.strokeStyle = PALETTE.paper;
    ctx.lineCap = 'round';
    ctx.lineWidth = 132;
    ctx.beginPath();
    ctx.moveTo(-40, 480);
    ctx.bezierCurveTo(420, 390, 780, 470, 1310, 295);
    ctx.stroke();

    ctx.lineWidth = 110;
    ctx.beginPath();
    ctx.moveTo(280, 645);
    ctx.bezierCurveTo(600, 690, 900, 645, 1180, 565);
    ctx.stroke();

    ctx.save();
    ctx.translate(1330, 165);
    ctx.fillStyle = PALETTE.vermilion;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(44, 108);
    ctx.lineTo(-10, 102);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.vermilionDark;
    ctx.beginPath();
    ctx.moveTo(-6, 12);
    ctx.lineTo(-42, 98);
    ctx.lineTo(-6, 98);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.vermilion;
    ctx.beginPath();
    ctx.moveTo(-48, 104);
    ctx.lineTo(54, 104);
    ctx.lineTo(36, 128);
    ctx.lineTo(-32, 128);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = PALETTE.ultramarine;
    ctx.font = '600 42px "Noto Serif SC", "Source Han Serif SC", serif';
    ctx.fillText(lines[0] ?? '', 215, 442);
    ctx.fillText(lines[1] ?? '', 445, 650);

    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(60, 58, 460, 96);
    ctx.strokeStyle = PALETTE.cobalt;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(60, 58, 460, 96);
    ctx.fillStyle = PALETTE.vermilion;
    ctx.font = '18px "Noto Serif SC", "Source Han Serif SC", serif';
    ctx.fillText(`红帆诗航 · ${lawName}`, 84, 96);
    ctx.fillStyle = PALETTE.ultramarine;
    ctx.font = 'bold 28px "Noto Serif SC", "Source Han Serif SC", serif';
    ctx.fillText(`《${title}》`, 84, 134);
  }

  const link = document.createElement('a');
  link.download = `poedyssey-${title}.png`;
  link.href = outCanvas.toDataURL('image/png');
  link.click();
}
