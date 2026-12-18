import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useGameStore } from '../../store/useGameStore';
import { audioEngine } from '../../audio/AudioEngine';

export interface SurfacingPoemCinematicProps {
  onComplete: () => void;
}

const UPPER_CHARS = Array.from('他们依旧试图');
const LOWER_CHARS = Array.from('求解风的轨迹方程');
const CANVAS_W = 1600;
const CANVAS_H = 900;

interface WatercolorLobe {
  dx: number;
  dy: number;
  rx: number;
  ry: number;
  rot: number;
  alpha: number;
}

interface GouacheWashSpec {
  bx: number;
  by: number;
  driftX: number;
  driftY: number;
  speed: number;
  phase: number;
  rgb: [number, number, number];
  rimRgb: [number, number, number];
  lobes: WatercolorLobe[];
}

const GOUACHE_WASHES: GouacheWashSpec[] = [
  // Deep cobalt pool anchoring lower-left sea corner
  {
    bx: 210,
    by: 780,
    driftX: 34,
    driftY: -18,
    speed: 0.24,
    phase: 0.4,
    rgb: [19, 98, 198],
    rimRgb: [11, 62, 141],
    lobes: [
      { dx: -40, dy: 20, rx: 340, ry: 210, rot: -0.22, alpha: 0.16 },
      { dx: 130, dy: -30, rx: 240, ry: 155, rot: -0.35, alpha: 0.12 },
      { dx: -140, dy: -60, rx: 190, ry: 130, rot: 0.12, alpha: 0.11 },
    ],
  },
  // Luminous Mediterranean cerulean wash drifting upper-right
  {
    bx: 1360,
    by: 175,
    driftX: 28,
    driftY: 16,
    speed: 0.21,
    phase: 1.7,
    rgb: [70, 170, 234],
    rimRgb: [22, 116, 208],
    lobes: [
      { dx: 0, dy: 0, rx: 370, ry: 205, rot: -0.28, alpha: 0.18 },
      { dx: -170, dy: 55, rx: 250, ry: 135, rot: -0.18, alpha: 0.12 },
      { dx: 120, dy: 80, rx: 210, ry: 120, rot: 0.15, alpha: 0.10 },
    ],
  },
  // Soft pale-ice sunbeam veil slanting from upper-right edge
  {
    bx: 1120,
    by: 240,
    driftX: -22,
    driftY: 14,
    speed: 0.19,
    phase: 2.9,
    rgb: [130, 204, 245],
    rimRgb: [70, 170, 234],
    lobes: [
      { dx: 0, dy: 0, rx: 320, ry: 125, rot: -0.44, alpha: 0.13 },
      { dx: -150, dy: 90, rx: 220, ry: 95, rot: -0.44, alpha: 0.09 },
    ],
  },
  // Whisper sea-mist wash grazing upper-left margin
  {
    bx: 185,
    by: 160,
    driftX: 24,
    driftY: -10,
    speed: 0.27,
    phase: 4.1,
    rgb: [122, 198, 242],
    rimRgb: [56, 152, 224],
    lobes: [
      { dx: 0, dy: 0, rx: 280, ry: 165, rot: 0.24, alpha: 0.13 },
      { dx: 120, dy: 45, rx: 195, ry: 110, rot: -0.1, alpha: 0.09 },
    ],
  },
  // Subtle lower-right horizon cerulean bloom
  {
    bx: 1380,
    by: 760,
    driftX: -26,
    driftY: -16,
    speed: 0.22,
    phase: 5.2,
    rgb: [62, 158, 230],
    rimRgb: [22, 116, 208],
    lobes: [
      { dx: 0, dy: 0, rx: 330, ry: 175, rot: -0.18, alpha: 0.14 },
      { dx: -120, dy: 30, rx: 220, ry: 115, rot: -0.32, alpha: 0.09 },
    ],
  },
];

interface DryBrushRibbon {
  x0: number;
  y0: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
  x1: number;
  y1: number;
  bristles: number;
  spread: number;
  alpha: number;
  rgb: [number, number, number];
  phase: number;
}

const DRY_BRUSH_RIBBONS: DryBrushRibbon[] = [
  {
    x0: -40,
    y0: 760,
    cx1: 210,
    cy1: 710,
    cx2: 430,
    cy2: 650,
    x1: 690,
    y1: 595,
    bristles: 9,
    spread: 26,
    alpha: 0.14,
    rgb: [22, 116, 208],
    phase: 0.3,
  },
  {
    x0: 960,
    y0: 295,
    cx1: 1160,
    cy1: 230,
    cx2: 1370,
    cy2: 175,
    x1: 1640,
    y1: 125,
    bristles: 8,
    spread: 22,
    alpha: 0.13,
    rgb: [70, 170, 234],
    phase: 1.8,
  },
  {
    x0: 1120,
    y0: 790,
    cx1: 1280,
    cy1: 735,
    cx2: 1450,
    cy2: 680,
    x1: 1630,
    y1: 630,
    bristles: 7,
    spread: 18,
    alpha: 0.11,
    rgb: [22, 116, 208],
    phase: 3.1,
  },
];

interface DriftingMote {
  bx: number;
  by: number;
  r: number;
  speedY: number;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  alpha: number;
  kind: 'foam' | 'vermilion';
}

const DRIFTING_MOTES: DriftingMote[] = Array.from({ length: 26 }, (_, idx) => ({
  bx: 90 + ((idx * 137) % 1420),
  by: 120 + ((idx * 89) % 720),
  r: 1.8 + (idx % 4) * 1.15,
  speedY: 10 + (idx % 5) * 4.5,
  swayAmp: 12 + (idx % 4) * 5,
  swaySpeed: 0.5 + (idx % 3) * 0.25,
  phase: idx * 0.65,
  alpha: 0.18 + (idx % 3) * 0.08,
  kind: idx % 7 === 0 ? 'vermilion' : 'foam',
}));

function buildColdPressPaperTile(): HTMLCanvasElement {
  const size = 512;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext('2d');
  if (!ctx) return tile;

  ctx.fillStyle = '#FAF7F0';
  ctx.fillRect(0, 0, size, size);

  // Deterministic PRNG for organic archival paper tooth & mineral flecks
  let seed = 194713;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Soft cloudy cotton pulp mottling
  for (let i = 0; i < 65; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 24 + rand() * 58;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const warm = rand() > 0.45;
    g.addColorStop(0, warm ? 'rgba(232, 223, 206, 0.16)' : 'rgba(255, 255, 255, 0.24)');
    g.addColorStop(1, 'rgba(250, 247, 240, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine cold-press cotton fibers
  ctx.lineCap = 'round';
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 11;
    const ang = rand() * Math.PI * 2;
    ctx.strokeStyle =
      rand() > 0.5 ? 'rgba(182, 198, 218, 0.08)' : 'rgba(214, 203, 184, 0.10)';
    ctx.lineWidth = 0.6 + rand() * 0.7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Subtle mineral paper flecks
  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle =
      rand() > 0.65 ? 'rgba(148, 174, 205, 0.11)' : 'rgba(186, 176, 158, 0.12)';
    ctx.fillRect(x, y, 1.2, 1.2);
  }

  return tile;
}

function drawWatercolorCloud(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rgb: [number, number, number],
  rimRgb: [number, number, number],
  lobes: WatercolorLobe[],
  alphaScale: number
) {
  if (alphaScale <= 0.005) return;
  for (let i = 0; i < lobes.length; i++) {
    const l = lobes[i];
    const lx = cx + l.dx;
    const ly = cy + l.dy;
    const a = l.alpha * alphaScale;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(l.rot);
    ctx.scale(1, l.ry / l.rx);

    const grad = ctx.createRadialGradient(0, 0, l.rx * 0.08, 0, 0, l.rx);
    grad.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(a * 0.82).toFixed(4)})`);
    grad.addColorStop(0.68, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(a * 0.92).toFixed(4)})`);
    grad.addColorStop(0.86, `rgba(${rimRgb[0]}, ${rimRgb[1]}, ${rimRgb[2]}, ${(a * 0.56).toFixed(4)})`);
    grad.addColorStop(1, `rgba(${rimRgb[0]}, ${rimRgb[1]}, ${rimRgb[2]}, 0)`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, l.rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Painterly GRIS/Dordogne/Tengami-inspired surfacing sequence for the core poetic climax:
 * 「他们依旧试图 求解风的轨迹方程」
 */
export function SurfacingPoemCinematic({ onComplete }: SurfacingPoemCinematicProps) {
  const paused = useGameStore((s) => s.paused);
  const reducedMotion = useGameStore((s) => s.settings.reducedMotion);
  const auditMode = useGameStore((s) => s.auditMode);

  const [canSkip, setCanSkip] = useState(auditMode || reducedMotion);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const completedRef = useRef(false);
  const soundPlayedRef = useRef(false);
  const elapsedMsRef = useRef(auditMode || reducedMotion ? 4800 : 0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const finish = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current();
  }, []);

  // Living 60fps watercolor-on-cold-press-paper backdrop + pause-aware master clock
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const paperTile = buildColdPressPaperTile();
    const paperPattern = ctx.createPattern(paperTile, 'repeat');

    const instant = auditMode || reducedMotion;
    const totalMs = reducedMotion ? 2200 : 6000;
    const soundAtMs = reducedMotion ? 350 : 2450;
    let lastTs = performance.now();
    let rafId = 0;

    const paintFrame = (elapsedMs: number) => {
      const t = elapsedMs * 0.001;

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      // 1. Archival cold-press cotton paper base + delicate cerulean corner framing vignette
      if (paperPattern) {
        ctx.fillStyle = paperPattern;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      } else {
        ctx.fillStyle = '#FAF7F0';
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      }

      const vignette = ctx.createRadialGradient(
        CANVAS_W * 0.52,
        CANVAS_H * 0.48,
        CANVAS_W * 0.24,
        CANVAS_W * 0.5,
        CANVAS_H * 0.5,
        CANVAS_W * 0.68
      );
      vignette.addColorStop(0, 'rgba(250, 247, 240, 0)');
      vignette.addColorStop(0.68, 'rgba(218, 238, 253, 0.22)');
      vignette.addColorStop(1, 'rgba(176, 217, 248, 0.42)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // 2. Wet-on-wet Mediterranean watercolor washes breathing across the diagonal
      for (let i = 0; i < GOUACHE_WASHES.length; i++) {
        const w = GOUACHE_WASHES[i];
        const wave = instant ? 0 : Math.sin(t * w.speed + w.phase);
        const cx = w.bx + wave * w.driftX;
        const cy = w.by + Math.cos(t * w.speed * 0.85 + w.phase) * w.driftY;
        const fadeIn = instant ? 1 : Math.min(1, t / 1.1);
        drawWatercolorCloud(ctx, cx, cy, w.rgb, w.rimRgb, w.lobes, fadeIn);
      }

      // 3. Tapered dry-brush gouache wind ribbons along lower-left & upper-right margins
      for (let i = 0; i < DRY_BRUSH_RIBBONS.length; i++) {
        const r = DRY_BRUSH_RIBBONS[i];
        const sway = instant ? 0 : Math.sin(t * 0.45 + r.phase) * 14;
        const revealAlpha = instant ? 1 : Math.min(1, Math.max(0, (t - 0.35) / 1.1));
        if (revealAlpha <= 0.01) continue;

        ctx.save();
        for (let b = 0; b < r.bristles; b++) {
          const normB = b / Math.max(1, r.bristles - 1) - 0.5;
          const offY = normB * r.spread;
          const bristleFade = 1 - Math.abs(normB) * 0.72;

          const grad = ctx.createLinearGradient(r.x0, r.y0 + offY, r.x1, r.y1 + offY);
          const colA = `rgba(${r.rgb[0]}, ${r.rgb[1]}, ${r.rgb[2]}, ${(r.alpha * bristleFade * revealAlpha).toFixed(4)})`;
          grad.addColorStop(0, 'rgba(70, 170, 234, 0)');
          grad.addColorStop(0.24, colA);
          grad.addColorStop(0.76, colA);
          grad.addColorStop(1, 'rgba(70, 170, 234, 0)');

          ctx.strokeStyle = grad;
          ctx.lineWidth = 2.0 + (b % 3) * 1.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(r.x0, r.y0 + offY + sway * 0.4);
          ctx.bezierCurveTo(
            r.cx1,
            r.cy1 + offY - sway * 0.5,
            r.cx2,
            r.cy2 + offY + sway * 0.6,
            r.x1,
            r.y1 + offY - sway * 0.3
          );
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4. Rising backlit sea-spray & sunlit pigment flecks
      if (!instant) {
        for (let i = 0; i < DRIFTING_MOTES.length; i++) {
          const m = DRIFTING_MOTES[i];
          const py = ((m.by - t * m.speedY) % (CANVAS_H + 80) + (CANVAS_H + 80)) % (CANVAS_H + 80) - 40;
          const px = m.bx + Math.sin(t * m.swaySpeed + m.phase) * m.swayAmp;
          const fadeY = Math.sin(Math.min(1, Math.max(0, py / CANVAS_H)) * Math.PI);
          const a = m.alpha * fadeY * Math.min(1, t / 0.8);
          if (a <= 0.01) continue;

          ctx.fillStyle =
            m.kind === 'vermilion'
              ? `rgba(227, 36, 20, ${(a * 0.62).toFixed(4)})`
              : `rgba(70, 170, 234, ${a.toFixed(4)})`;
          ctx.beginPath();
          ctx.arc(px, py, m.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 5. Opening abyss-to-surface receding water tide wash (0.0s -> 1.45s)
      if (!instant && t < 1.55) {
        const tideProgress = Math.min(1, t / 1.45);
        const tideEase = 1 - Math.pow(1 - tideProgress, 2.4);
        const tideBottomY = CANVAS_H * (1.05 - tideEase * 1.28);
        const tideAlpha = (1 - tideEase) * 0.88;

        const tideGrad = ctx.createLinearGradient(0, 0, 0, Math.max(80, tideBottomY + 260));
        tideGrad.addColorStop(0, `rgba(7, 37, 94, ${tideAlpha.toFixed(4)})`);
        tideGrad.addColorStop(0.55, `rgba(22, 116, 208, ${(tideAlpha * 0.78).toFixed(4)})`);
        tideGrad.addColorStop(0.84, `rgba(107, 193, 240, ${(tideAlpha * 0.36).toFixed(4)})`);
        tideGrad.addColorStop(1, 'rgba(250, 247, 240, 0)');

        ctx.fillStyle = tideGrad;
        ctx.fillRect(0, 0, CANVAS_W, Math.max(0, tideBottomY + 260));
      }
    };

    paintFrame(elapsedMsRef.current);

    if (auditMode) {
      return;
    }

    const step = (now: number) => {
      const dt = Math.min(now - lastTs, 100);
      lastTs = now;

      if (!paused && !completedRef.current) {
        elapsedMsRef.current += dt;
        const elapsed = elapsedMsRef.current;

        if (!soundPlayedRef.current && elapsed >= soundAtMs) {
          soundPlayedRef.current = true;
          audioEngine.playSfx('line');
        }
        if (elapsed >= 1400) {
          setCanSkip(true);
        }
        paintFrame(elapsed);

        if (elapsed >= totalMs) {
          finish();
          return;
        }
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [paused, reducedMotion, auditMode, finish]);

  // Allow keyboard skip (Space / Enter) after the initial opening breath
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (paused) return;
      if ((e.key === ' ' || e.code === 'Space' || e.key === 'Enter') && canSkip) {
        e.preventDefault();
        finish();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paused, canSkip, finish]);

  const instant = auditMode || reducedMotion;

  return (
    <div
      data-testid="surfacing-cinematic"
      onClick={() => {
        if (!paused && canSkip) {
          finish();
        }
      }}
      style={{
        position: 'absolute',
        inset: 0,
        backgroundColor: '#FAF7F0',
        zIndex: 45,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: canSkip ? 'pointer' : 'default',
        userSelect: 'none',
      }}
    >
      {/* 60fps Painterly Watercolor-on-Cold-Press-Paper Canvas Backdrop */}
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      {/* Asymmetric Monumental Editorial Poetic Typography */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          width: 'min(940px, 88vw)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {/* Upper Phrase: 他们依旧试图 */}
        <div
          style={{
            alignSelf: 'flex-start',
            marginLeft: 'clamp(16px, 7vw, 118px)',
            marginBottom: 'clamp(28px, 4.2vh, 44px)',
            display: 'flex',
            alignItems: 'baseline',
            gap: 'clamp(2px, 0.4vw, 6px)',
          }}
        >
          {UPPER_CHARS.map((ch, idx) => (
            <motion.span
              key={idx}
              className="font-poem"
              initial={
                instant
                  ? { opacity: 1, y: 0, filter: 'blur(0px)', scale: 1 }
                  : { opacity: 0, y: 16, filter: 'blur(10px)', scale: 0.96 }
              }
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)', scale: 1 }}
              transition={{
                duration: instant ? 0.15 : 0.85,
                delay: instant ? 0 : 0.95 + idx * 0.145,
                ease: [0.19, 1, 0.22, 1],
              }}
              style={{
                display: 'inline-block',
                color: '#062963',
                fontSize: 'clamp(28px, 3.0cqw, 46px)',
                fontWeight: 700,
                letterSpacing: '0.26em',
              }}
            >
              {ch}
            </motion.span>
          ))}
        </div>

        {/* Lower Climax Phrase: 「求解风的轨迹方程」 in unified deep ultramarine calligraphy */}
        <div
          style={{
            alignSelf: 'flex-end',
            marginRight: 'clamp(10px, 4vw, 68px)',
            display: 'flex',
            alignItems: 'baseline',
            flexWrap: 'nowrap',
          }}
        >
          {LOWER_CHARS.map((ch, idx) => (
            <motion.span
              key={idx}
              className="font-poem"
              initial={
                instant
                  ? { opacity: 1, y: 0, filter: 'blur(0px)' }
                  : { opacity: 0, y: 18, filter: 'blur(10px)' }
              }
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{
                duration: instant ? 0.15 : 0.82,
                delay: instant ? 0 : 2.45 + idx * 0.135,
                ease: [0.19, 1, 0.22, 1],
              }}
              style={{
                display: 'inline-block',
                color: '#062963',
                fontSize: 'clamp(32px, 3.8cqw, 56px)',
                fontWeight: 700,
                letterSpacing: '0.22em',
                whiteSpace: 'nowrap',
              }}
            >
              {ch}
            </motion.span>
          ))}
        </div>

        {/* Printmaker's Colophon with Hand-Carved Vermilion Chop Seal */}
        <motion.div
          initial={instant ? { opacity: 0.78 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 0.78, y: 0 }}
          transition={{ duration: 0.7, delay: instant ? 0 : 4.2 }}
          style={{
            marginTop: '54px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '12px',
            letterSpacing: '0.32em',
            color: '#0D4394',
          }}
        >
          <span>I · 风之岛</span>
          <span
            className="font-poem"
            style={{
              width: '18px',
              height: '18px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: '#D62314',
              color: '#FAF7F0',
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: 0,
              borderRadius: '2px',
            }}
          >
            风
          </span>
        </motion.div>
      </div>

    </div>
  );
}
