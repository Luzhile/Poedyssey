import { useEffect, useRef } from 'react';
import { useGameStore } from '../../store/useGameStore';

interface PlungeBubble {
  x: number;
  y: number;
  r: number;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  alpha: number;
  isStreak: boolean;
}

const CANVAS_W = 1600;
const CANVAS_H = 900;

function seeded(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const PLUNGE_BUBBLES: PlungeBubble[] = Array.from({ length: 84 }, (_, i) => ({
  x: seeded(i * 3.1) * CANVAS_W,
  y: seeded(i * 5.7) * (CANVAS_H + 300),
  r: i % 4 === 0 ? 5.5 + seeded(i * 7.3) * 10.5 : 2.0 + seeded(i * 11.1) * 4.5,
  speedY: 420 + seeded(i * 13.7) * 680,
  swayAmp: 12 + seeded(i * 17.3) * 28,
  swayFreq: 2.0 + seeded(i * 19.9) * 3.2,
  phase: seeded(i * 23.1) * Math.PI * 2,
  alpha: 0.24 + seeded(i * 29.3) * 0.56,
  isStreak: i % 3 === 0,
}));

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Shared 60fps painterly waterline & bubble plunge curtain mounted above both
 * SailingScene and UnderwaterScene. Bridges the WebGL scene handoff with zero
 * white flash:
 * - 'submerging': waterline sweeps upward from bottom as camera plunges through surface
 * - 'emerging': once UnderwaterScene has rendered its first frame, bubbles rush upward
 *               and clear smoothly to reveal the submarine diving down into the reef.
 */
export function DivePlungeVeil() {
  const diveStage = useGameStore((s) => s.diveStage);
  const paused = useGameStore((s) => s.paused);
  const reducedMotion = useGameStore((s) => s.settings.reducedMotion);
  const setDiveStage = useGameStore((s) => s.setDiveStage);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef(diveStage);
  const stageElapsedRef = useRef(0);
  const globalElapsedRef = useRef(0);

  useEffect(() => {
    if (stageRef.current !== diveStage) {
      stageRef.current = diveStage;
      stageElapsedRef.current = 0;
      if (diveStage === 'submerging') {
        globalElapsedRef.current = 0;
      }
    }
  }, [diveStage]);

  useEffect(() => {
    if (diveStage === 'idle') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      const dt = paused ? 0 : Math.min((now - lastTs) * 0.001, 0.05);
      lastTs = now;

      stageElapsedRef.current += dt;
      globalElapsedRef.current += dt;
      const st = stageElapsedRef.current;
      const gt = globalElapsedRef.current;
      const stage = stageRef.current;

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      if (reducedMotion) {
        const alpha =
          stage === 'submerging'
            ? smoothstep(0.1, 0.45, st)
            : 1.0 - smoothstep(0.05, 0.45, st);
        if (alpha > 0.004) {
          ctx.fillStyle = `rgba(6, 37, 84, ${alpha.toFixed(3)})`;
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        }
        if (stage === 'emerging' && st >= 0.48) {
          setDiveStage('idle');
          return;
        }
        rafId = window.requestAnimationFrame(draw);
        return;
      }

      // Compute waterline height & overall curtain opacity
      let waterlineY = -160;
      let veilAlpha = 1.0;
      let bubbleBoost = 1.0;

      if (stage === 'submerging') {
        // 0.0 - 0.72s: clear view of 3D boat furling sails & submerging
        // 0.72 - 1.44s: choppy aerated waterline sweeps UPWARD past the plunging lens
        const riseP = smoothstep(0.72, 1.44, st);
        if (riseP <= 0.001) {
          rafId = window.requestAnimationFrame(draw);
          return;
        }
        waterlineY = CANVAS_H + 110 - riseP * (CANVAS_H + 290);
        veilAlpha = smoothstep(0.72, 0.88, st);
        bubbleBoost = 0.55 + 0.75 * riseP;
      } else if (stage === 'emerging') {
        // Waterline is already above frame; hold briefly then clear smoothly as bubbles rush up
        waterlineY = -180;
        const clearP = smoothstep(0.06, 0.88, st);
        veilAlpha = 1.0 - clearP;
        bubbleBoost = (1.0 - clearP) * 1.25;
        if (st >= 0.92) {
          setDiveStage('idle');
          return;
        }
      }

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, veilAlpha));

      // 1. Wavy underwater body below the rising waterline meniscus
      const wavePoints = 32;
      ctx.beginPath();
      ctx.moveTo(0, CANVAS_H + 40);
      for (let i = 0; i <= wavePoints; i++) {
        const fx = i / wavePoints;
        const x = fx * CANVAS_W;
        const waveOffset =
          Math.sin(fx * Math.PI * 5.0 + gt * 7.2) * 24 +
          Math.cos(fx * Math.PI * 9.5 - gt * 9.8) * 11;
        ctx.lineTo(x, waterlineY + waveOffset);
      }
      ctx.lineTo(CANVAS_W, CANVAS_H + 40);
      ctx.closePath();

      // Match UnderwaterEcosystem's exact sunlit-cerulean-to-abyssal-indigo depth gradient
      const waterGrad = ctx.createLinearGradient(0, Math.max(-100, waterlineY), 0, CANVAS_H);
      waterGrad.addColorStop(0.0, '#1C82CF');
      waterGrad.addColorStop(0.18, '#0D55A4');
      waterGrad.addColorStop(0.55, '#073174');
      waterGrad.addColorStop(1.0, '#041D4A');
      ctx.fillStyle = waterGrad;
      ctx.fill();

      // Clip interior effects to the water body
      ctx.save();
      ctx.clip();

      // 2. Vertical sunlit refracted god-ray streaks dancing inside the plunge rush
      for (let r = 0; r < 6; r++) {
        const rx = 180 + r * 255 + Math.sin(gt * 1.8 + r * 1.3) * 48;
        const rw = 85 + (r % 3) * 44;
        const rayGrad = ctx.createLinearGradient(rx, 0, rx - 90, CANVAS_H);
        rayGrad.addColorStop(0, 'rgba(146, 224, 255, 0.24)');
        rayGrad.addColorStop(0.55, 'rgba(78, 182, 240, 0.08)');
        rayGrad.addColorStop(1, 'rgba(78, 182, 240, 0)');
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(rx - rw * 0.5, -20);
        ctx.lineTo(rx + rw * 0.5, -20);
        ctx.lineTo(rx + rw * 0.8 - 110, CANVAS_H + 20);
        ctx.lineTo(rx - rw * 0.8 - 110, CANVAS_H + 20);
        ctx.closePath();
        ctx.fill();
      }

      // 3. Churning aerated foam band right along the waterline surface breakthrough
      if (waterlineY > -110 && waterlineY < CANVAS_H + 90) {
        const foamGrad = ctx.createLinearGradient(0, waterlineY - 40, 0, waterlineY + 135);
        foamGrad.addColorStop(0, 'rgba(250, 253, 255, 0.96)');
        foamGrad.addColorStop(0.32, 'rgba(176, 232, 255, 0.78)');
        foamGrad.addColorStop(0.75, 'rgba(68, 174, 236, 0.25)');
        foamGrad.addColorStop(1, 'rgba(13, 85, 164, 0)');
        ctx.fillStyle = foamGrad;
        ctx.fillRect(0, waterlineY - 45, CANVAS_W, 185);
      }

      // 4. Rushing-upward plunge bubbles & vertical water-slip streaks
      for (let i = 0; i < PLUNGE_BUBBLES.length; i++) {
        const b = PLUNGE_BUBBLES[i];
        const span = CANVAS_H + 260;
        const py = (((b.y - gt * b.speedY) % span) + span) % span - 120;
        const px = b.x + Math.sin(gt * b.swayFreq + b.phase) * b.swayAmp;
        const a = b.alpha * Math.min(1, bubbleBoost);
        if (a <= 0.01) continue;

        if (b.isStreak) {
          const streakLen = 28 + b.r * 5.2;
          const sg = ctx.createLinearGradient(px, py - streakLen, px, py + streakLen * 0.3);
          sg.addColorStop(0, 'rgba(220, 246, 255, 0)');
          sg.addColorStop(0.5, `rgba(220, 246, 255, ${(a * 0.55).toFixed(3)})`);
          sg.addColorStop(1, 'rgba(220, 246, 255, 0)');
          ctx.strokeStyle = sg;
          ctx.lineWidth = Math.max(1.2, b.r * 0.38);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(px, py - streakLen);
          ctx.lineTo(px, py + streakLen * 0.3);
          ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(218, 245, 255, ${(a * 0.42).toFixed(3)})`;
          ctx.strokeStyle = `rgba(248, 253, 255, ${(a * 0.85).toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(px, py, b.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      ctx.restore();
      ctx.restore();

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [diveStage, paused, reducedMotion, setDiveStage]);

  if (diveStage === 'idle') return null;

  return (
    <canvas
      ref={canvasRef}
      width={CANVAS_W}
      height={CANVAS_H}
      data-testid="dive-plunge-veil"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        display: 'block',
        pointerEvents: 'none',
        zIndex: 48,
      }}
    />
  );
}
