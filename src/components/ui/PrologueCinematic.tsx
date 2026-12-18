import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { motion, AnimatePresence } from 'framer-motion';
import { useGameStore } from '../../store/useGameStore';
import { PALETTE } from '../../theme/palette';
import { evalComposingWavePoint, type ComposingWaveSample } from '../scenes/ComposingScene';

export interface PrologueSync {
  elapsed: number;
  camera: THREE.Camera | null;
}

interface FloatingStanzaSpec {
  id: string;
  lines: string[];
  side: 'left' | 'right';
  anchorX: number;
  enterTime: number;
  exitTime: number;
  startZ: number;
  driftSpeed: number;
}

interface PrologueGlyphNode {
  id: string;
  ch: string;
  stanzaIdx: number;
  lineIdx: number;
  charIdx: number;
  wx: number;
  localZOffset: number;
  enterTime: number;
  exitTime: number;
  startZ: number;
  driftSpeed: number;
  extraDelaySec: number;
  isVermilion: boolean;
}

export const PROLOGUE_BOAT_START_Z = 22.0;
export const PROLOGUE_BOAT_SPEED = 1.28;
export const PROLOGUE_SWOOP_START = 34.5;
export const PROLOGUE_SWOOP_END = 39.8;
export const PROLOGUE_HANDOFF_TIME = 40.0;

/** 30% of ComposingScene's water-surface wave heave & tangent-plane tilt */
const WAVE_AMPLITUDE_SCALE = 0.30;
const GLYPH_WORLD_UNIT = 1.06;
const LINE_Z_STEP = 1.65;
const SVG_LOCAL_UNIT = 38;
const CHAR_STAGGER_SEC = 0.11;
const LINE_STAGGER_SEC = 0.55;

const FLOATING_STANZAS: FloatingStanzaSpec[] = [
  {
    id: 'stanza-1',
    lines: ['吟游诗人空赶趟', '手稿散坠入蓝洋'],
    side: 'left',
    anchorX: -12.8,
    enterTime: 4.5,
    exitTime: 10.1,
    startZ: 13.4,
    driftSpeed: 0.52,
  },
  {
    id: 'stanza-2',
    lines: ['海水洗溶了纸书', '文字于归宿脱附'],
    side: 'right',
    anchorX: 12.8,
    enterTime: 10.3,
    exitTime: 15.9,
    startZ: 6.0,
    driftSpeed: 0.52,
  },
  {
    id: 'stanza-3',
    lines: ['笔画浅梦于深蓝', '语义深醉于浅靛'],
    side: 'left',
    anchorX: -12.8,
    enterTime: 16.1,
    exitTime: 21.7,
    startZ: -1.4,
    driftSpeed: 0.52,
  },
  {
    id: 'stanza-4',
    lines: ['大海以静谧剧变', '明日拨乱了从前'],
    side: 'right',
    anchorX: 12.8,
    enterTime: 21.9,
    exitTime: 27.5,
    startZ: -8.8,
    driftSpeed: 0.52,
  },
  {
    id: 'stanza-5-left',
    lines: ['渺沧海之一红帆'],
    side: 'left',
    anchorX: -12.2,
    enterTime: 27.7,
    exitTime: 35.0,
    startZ: -16.2,
    driftSpeed: 0.44,
  },
  {
    id: 'stanza-5-right',
    lines: ['以笔作桨渡诗岸'],
    side: 'right',
    anchorX: 12.2,
    enterTime: 29.0,
    exitTime: 35.2,
    startZ: -16.8,
    driftSpeed: 0.44,
  },
];

function buildPrologueGlyphs(): PrologueGlyphNode[] {
  const glyphs: PrologueGlyphNode[] = [];
  FLOATING_STANZAS.forEach((stanza, stanzaIdx) => {
    const lineCount = stanza.lines.length;
    stanza.lines.forEach((line, lineIdx) => {
      const chars = Array.from(line);
      const localZOffset = (lineIdx - (lineCount - 1) * 0.5) * LINE_Z_STEP;
      chars.forEach((ch, charIdx) => {
        const wx =
          stanza.side === 'left'
            ? stanza.anchorX + charIdx * GLYPH_WORLD_UNIT
            : stanza.anchorX - (chars.length - 1 - charIdx) * GLYPH_WORLD_UNIT;
        const isVermilion = stanza.id === 'stanza-5-left' && charIdx >= 5;
        const extraDelaySec = stanza.id === 'stanza-5-right' && charIdx >= 4 ? 1.15 : 0;
        glyphs.push({
          id: `${stanza.id}-${lineIdx}-${charIdx}`,
          ch,
          stanzaIdx,
          lineIdx,
          charIdx,
          wx,
          localZOffset,
          enterTime: stanza.enterTime,
          exitTime: stanza.exitTime,
          startZ: stanza.startZ,
          driftSpeed: stanza.driftSpeed,
          extraDelaySec,
          isVermilion,
        });
      });
    });
  });
  return glyphs;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Translucent painterly cloud veil suspended high above the sea during Act I
 * so the tiny red sailboat emerges from soft clouds at the bottom of the frame.
 */
export function createPrologueCloudMaterial(seed = 0.0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uSeed: { value: seed },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSeed;
      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = m * p * 2.02 + vec2(11.3, 5.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        if (uOpacity <= 0.004) discard;
        vec2 centered = (vUv - 0.5) * 2.0;
        float edgeMask = 1.0 - smoothstep(0.18, 0.96, length(centered * vec2(0.88, 1.05)));

        vec2 p = vUv * vec2(2.4, 1.8) + vec2(uTime * 0.032 + uSeed, -uTime * 0.015);
        float n = fbm(p);
        float n2 = fbm(p * 1.6 - vec2(uTime * 0.022, uSeed));
        float mist = smoothstep(0.28, 0.88, n * 0.68 + n2 * 0.34) * edgeMask;

        float alpha = mist * 0.44 * uOpacity;
        if (alpha <= 0.004) discard;

        vec3 tint = mix(vec3(0.86, 0.94, 1.0), vec3(0.99, 0.985, 0.96), smoothstep(0.30, 0.82, n));
        gl_FragColor = vec4(tint, alpha);
      }
    `,
  });
}

/**
 * Vector SVG overlay + subtle vignette & Space skip control layered directly
 * over SailingScene's single unified WebGL Canvas during the PROLOGUE phase.
 */
export function PrologueOverlayUI({
  syncRef,
  onSkip,
}: {
  syncRef: React.MutableRefObject<PrologueSync>;
  onSkip: () => void;
}) {
  const paused = useGameStore((s) => s.paused);
  const reducedMotion = useGameStore((s) => s.settings.reducedMotion);
  const auditMode = useGameStore((s) => s.auditMode);

  const [canSkip, setCanSkip] = useState(false);
  const glyphs = useMemo(() => buildPrologueGlyphs(), []);
  const groupRefs = useRef<Record<string, SVGGElement | null>>({});
  const textRefs = useRef<Record<string, SVGTextElement | null>>({});
  const inkBloomGroupRef = useRef<SVGGElement | null>(null);
  const inkBloomInnerRef = useRef<SVGGElement | null>(null);
  const onSkipRef = useRef(onSkip);
  onSkipRef.current = onSkip;

  useEffect(() => {
    if (reducedMotion || auditMode) return;
    const timer = window.setTimeout(() => setCanSkip(true), 2400);
    return () => window.clearTimeout(timer);
  }, [reducedMotion, auditMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (paused) return;
      if ((e.key === ' ' || e.code === 'Space' || e.key === 'Enter') && (canSkip || reducedMotion)) {
        e.preventDefault();
        onSkipRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paused, canSkip, reducedMotion]);

  useLayoutEffect(() => {
    if (reducedMotion || auditMode) return;

    const waveOut: ComposingWaveSample = { dispX: 0, dispY: 0, dispZ: 0, nx: 0, ny: 1, nz: 0 };
    const c3 = new THREE.Vector3();
    const u3 = new THREE.Vector3();
    const v3 = new THREE.Vector3();
    const n3 = new THREE.Vector3();
    const t3 = new THREE.Vector3(1, 0, 0);
    const pC = new THREE.Vector3();
    const pX = new THREE.Vector3();
    const pY = new THREE.Vector3();

    const stanza5Left = FLOATING_STANZAS.find((s) => s.id === 'stanza-5-left')!;
    const hongfanWx = stanza5Left.anchorX + 5.5 * GLYPH_WORLD_UNIT;
    const hongfanEnter = stanza5Left.enterTime + 5 * CHAR_STAGGER_SEC;

    let rafId = 0;
    const loop = () => {
      const { elapsed: t, camera } = syncRef.current;
      if (camera) {
        const preSwoopFade =
          1.0 - smoothstep(PROLOGUE_SWOOP_START - 0.6, PROLOGUE_SWOOP_START + 1.1, t);

        const bloomWrap = inkBloomGroupRef.current;
        const bloomInner = inkBloomInnerRef.current;
        if (bloomWrap && bloomInner) {
          const bloomIn = smoothstep(hongfanEnter - 0.1, hongfanEnter + 1.8, t);
          const bloomOut = 1.0 - smoothstep(stanza5Left.exitTime - 1.4, stanza5Left.exitTime, t);
          const bloomAlpha = bloomIn * bloomOut * preSwoopFade;
          if (bloomAlpha <= 0.004) {
            bloomWrap.style.display = 'none';
          } else {
            bloomWrap.style.display = '';
            const age5 = Math.max(0, t - stanza5Left.enterTime);
            const wz = stanza5Left.startZ + age5 * stanza5Left.driftSpeed;
            evalComposingWavePoint(hongfanWx, wz, 0, 0, t, waveOut);
            const dx = waveOut.dispX * WAVE_AMPLITUDE_SCALE;
            const dy = waveOut.dispY * WAVE_AMPLITUDE_SCALE;
            const dz = waveOut.dispZ * WAVE_AMPLITUDE_SCALE;
            n3.set(
              waveOut.nx * WAVE_AMPLITUDE_SCALE,
              THREE.MathUtils.lerp(1.0, waveOut.ny, WAVE_AMPLITUDE_SCALE),
              waveOut.nz * WAVE_AMPLITUDE_SCALE
            ).normalize();
            const tDotN = t3.dot(n3);
            u3.copy(t3).addScaledVector(n3, -tDotN).normalize();
            v3.crossVectors(u3, n3).normalize();

            c3.set(hongfanWx + dx, 0.06 + dy, wz + dz);
            pC.copy(c3).project(camera);
            pX.copy(c3).addScaledVector(u3, GLYPH_WORLD_UNIT).project(camera);
            pY.copy(c3).addScaledVector(v3, GLYPH_WORLD_UNIT * 1.18).project(camera);

            const cx = (pC.x * 0.5 + 0.5) * 1600;
            const cy = (-pC.y * 0.5 + 0.5) * 900;
            const px = (pX.x * 0.5 + 0.5) * 1600;
            const py = (-pX.y * 0.5 + 0.5) * 900;
            const qx = (pY.x * 0.5 + 0.5) * 1600;
            const qy = (-pY.y * 0.5 + 0.5) * 900;

            const a = (px - cx) / SVG_LOCAL_UNIT;
            const b = (py - cy) / SVG_LOCAL_UNIT;
            const c = (qx - cx) / SVG_LOCAL_UNIT;
            const d = (qy - cy) / SVG_LOCAL_UNIT;

            bloomWrap.setAttribute(
              'transform',
              `matrix(${a.toFixed(4)} ${b.toFixed(4)} ${c.toFixed(4)} ${d.toFixed(4)} ${cx.toFixed(2)} ${cy.toFixed(2)})`
            );

            const spread = 0.42 + 0.68 * smootherstep(hongfanEnter - 0.1, hongfanEnter + 2.6, t);
            bloomInner.setAttribute('transform', `scale(${spread.toFixed(3)})`);
            bloomInner.style.opacity = bloomAlpha.toFixed(3);
          }
        }

        for (let i = 0; i < glyphs.length; i++) {
          const g = glyphs[i];
          const wrapEl = groupRefs.current[g.id];
          const textEl = textRefs.current[g.id];
          if (!wrapEl || !textEl) continue;

          const charEnter =
            g.enterTime + g.lineIdx * LINE_STAGGER_SEC + g.charIdx * CHAR_STAGGER_SEC + g.extraDelaySec;
          const fadeIn = smoothstep(charEnter, charEnter + 1.15, t);
          const fadeOut = 1.0 - smoothstep(g.exitTime - 1.35, g.exitTime, t);
          const alpha = fadeIn * fadeOut * preSwoopFade;

          if (alpha <= 0.004) {
            wrapEl.style.display = 'none';
            continue;
          }
          wrapEl.style.display = '';

          const age = Math.max(0, t - g.enterTime);
          const wz = g.startZ + g.localZOffset + age * g.driftSpeed;
          evalComposingWavePoint(g.wx, wz, 0, 0, t, waveOut);

          const dx = waveOut.dispX * WAVE_AMPLITUDE_SCALE;
          const dy = waveOut.dispY * WAVE_AMPLITUDE_SCALE;
          const dz = waveOut.dispZ * WAVE_AMPLITUDE_SCALE;

          n3.set(
            waveOut.nx * WAVE_AMPLITUDE_SCALE,
            THREE.MathUtils.lerp(1.0, waveOut.ny, WAVE_AMPLITUDE_SCALE),
            waveOut.nz * WAVE_AMPLITUDE_SCALE
          ).normalize();

          const tDotN = t3.dot(n3);
          u3.copy(t3).addScaledVector(n3, -tDotN).normalize();
          v3.crossVectors(u3, n3).normalize();

          c3.set(g.wx + dx, 0.06 + dy, wz + dz);
          pC.copy(c3).project(camera);
          pX.copy(c3).addScaledVector(u3, GLYPH_WORLD_UNIT).project(camera);
          pY.copy(c3).addScaledVector(v3, GLYPH_WORLD_UNIT * 1.18).project(camera);

          const cx = (pC.x * 0.5 + 0.5) * 1600;
          const cy = (-pC.y * 0.5 + 0.5) * 900;
          const px = (pX.x * 0.5 + 0.5) * 1600;
          const py = (-pX.y * 0.5 + 0.5) * 900;
          const qx = (pY.x * 0.5 + 0.5) * 1600;
          const qy = (-pY.y * 0.5 + 0.5) * 900;

          const a = (px - cx) / SVG_LOCAL_UNIT;
          const b = (py - cy) / SVG_LOCAL_UNIT;
          const c = (qx - cx) / SVG_LOCAL_UNIT;
          const d = (qy - cy) / SVG_LOCAL_UNIT;

          wrapEl.setAttribute(
            'transform',
            `matrix(${a.toFixed(4)} ${b.toFixed(4)} ${c.toFixed(4)} ${d.toFixed(4)} ${cx.toFixed(2)} ${cy.toFixed(2)})`
          );

          const crestAlpha =
            0.94 + 0.06 * THREE.MathUtils.clamp((waveOut.dispY + 0.35) / 0.70, 0, 1);
          textEl.style.opacity = (alpha * crestAlpha).toFixed(3);
        }
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [glyphs, reducedMotion, auditMode, syncRef]);

  if (reducedMotion || auditMode) {
    return (
      <div
        data-testid="prologue-cinematic"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundColor: 'rgba(255, 255, 255, 0.92)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 35,
        }}
      >
        <div
          style={{
            width: '540px',
            backgroundColor: PALETTE.paper,
            border: `1.5px solid ${PALETTE.cobalt}`,
            padding: '34px 38px',
            boxShadow: `8px 8px 0 ${PALETTE.mist}`,
          }}
        >
          <div
            className="font-poem"
            style={{
              fontSize: '16px',
              lineHeight: 2.0,
              letterSpacing: '0.12em',
              color: PALETTE.ultramarine,
              margin: '0 0 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <p style={{ margin: 0 }}>吟游诗人空赶趟<br />手稿散坠入蓝洋</p>
            <p style={{ margin: 0 }}>海水洗溶了纸书<br />文字于归宿脱附</p>
            <p style={{ margin: 0 }}>笔画浅梦于深蓝<br />语义深醉于浅靛</p>
            <p style={{ margin: 0 }}>大海以静谧剧变<br />明日拨乱了从前</p>
            <p style={{ margin: 0 }}>渺沧海之一红帆<br />以笔作桨渡诗岸</p>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              data-testid="accept-chart-button"
              onClick={onSkip}
              style={{
                backgroundColor: PALETTE.vermilion,
                color: PALETTE.paper,
                border: 'none',
                padding: '10px 24px',
                fontSize: '14px',
                letterSpacing: '0.16em',
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              启航
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="prologue-cinematic"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 25,
      }}
    >
      <svg
        viewBox="0 0 1600 900"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          pointerEvents: 'none',
        }}
      >
        <defs>
          <filter id="prologue-ink-halo" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="2" stdDeviation="4.5" floodColor="#041844" floodOpacity="0.62" />
          </filter>
          <filter id="prologue-red-halo" x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow dx="0" dy="0" stdDeviation="5" floodColor="#FFF7F0" floodOpacity="0.68" />
          </filter>
          <filter id="prologue-ink-bloom" x="-60%" y="-60%" width="220%" height="220%">
            <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="11" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="24" xChannelSelector="R" yChannelSelector="G" result="warped" />
            <feGaussianBlur in="warped" stdDeviation="6.5" />
          </filter>
          <radialGradient id="vermilion-wash-outer" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#E32414" stopOpacity="0.52" />
            <stop offset="48%" stopColor="#C91D12" stopOpacity="0.28" />
            <stop offset="78%" stopColor="#8E1A2E" stopOpacity="0.10" />
            <stop offset="100%" stopColor="#E32414" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="vermilion-wash-core" cx="46%" cy="52%" r="48%">
            <stop offset="0%" stopColor="#FFF5EC" stopOpacity="0.34" />
            <stop offset="42%" stopColor="#E32414" stopOpacity="0.46" />
            <stop offset="100%" stopColor="#B51C12" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Wet-on-wet vermilion watercolor ink-bloom diffusing on the water beneath 「红帆」 */}
        <g ref={inkBloomGroupRef} style={{ display: 'none' }}>
          <g ref={inkBloomInnerRef} filter="url(#prologue-ink-bloom)">
            <ellipse cx="0" cy="4" rx="82" ry="44" fill="url(#vermilion-wash-outer)" />
            <ellipse cx="-16" cy="-6" rx="56" ry="30" fill="url(#vermilion-wash-core)" />
            <ellipse cx="22" cy="10" rx="48" ry="26" fill="url(#vermilion-wash-outer)" opacity="0.82" />
          </g>
        </g>

        <g>
          {glyphs.map((g) => (
            <g
              key={g.id}
              ref={(el) => {
                groupRefs.current[g.id] = el;
              }}
              style={{ display: 'none' }}
            >
              <text
                ref={(el) => {
                  textRefs.current[g.id] = el;
                }}
                x="0"
                y="0"
                textAnchor="middle"
                dominantBaseline="central"
                fill={g.isVermilion ? PALETTE.vermilion : '#FAF7F0'}
                fontSize={g.isVermilion ? '37' : '35'}
                fontWeight={g.isVermilion ? '700' : '600'}
                filter={g.isVermilion ? 'url(#prologue-red-halo)' : 'url(#prologue-ink-halo)'}
                className="font-poem"
              >
                {g.ch}
              </text>
            </g>
          ))}
        </g>
      </svg>

      {/* Subtle archival vignette during prologue */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          background:
            'radial-gradient(ellipse at center, rgba(250, 247, 240, 0) 58%, rgba(7, 37, 94, 0.16) 100%)',
        }}
      />

      {/* Ultra-discreet skip pill */}
      <AnimatePresence>
        {canSkip && (
          <motion.button
            type="button"
            data-testid="accept-chart-button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.36 }}
            exit={{ opacity: 0 }}
            whileHover={{ opacity: 0.88 }}
            transition={{ duration: 0.6 }}
            onClick={onSkip}
            style={{
              position: 'absolute',
              bottom: '22px',
              right: '26px',
              pointerEvents: 'auto',
              background: 'rgba(250, 247, 240, 0.72)',
              border: `1px solid ${PALETTE.cobalt}`,
              color: PALETTE.ultramarine,
              padding: '4px 10px',
              fontSize: '11px',
              letterSpacing: '0.14em',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            Space
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
