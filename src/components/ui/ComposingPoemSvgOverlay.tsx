import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { motion, AnimatePresence } from 'framer-motion';
import * as THREE from 'three';
import windIslandData from '../../data/windIsland.json';
import { useGameStore } from '../../store/useGameStore';
import { audioEngine, type SfxId } from '../../audio/AudioEngine';
import { PALETTE } from '../../theme/palette';
import { exportPoemCardPng } from '../../utils/exportPoemCard';
import {
  evalBoatCurve,
  evalBoatTangent,
  evalComposingWavePoint,
  smoothstepJS,
  WAKE_LINE_U_RANGES,
  WAKE_LINE_W_OFFSETS,
} from '../scenes/ComposingScene';
import type { ComposingWaveSample, ComposingWaveSync } from '../scenes/ComposingScene';
import type { ChapterConfig, KeywordId } from '../../types/chapter';

const chapter = windIslandData as ChapterConfig;

export const COMPOSING_PLAIN_LINES = [
  '风林立于岸边',
  '不透明地参天',
  '目光于边缘折返',
  '惯性困缚住时间',
  '他们依旧试图求解',
  '风的轨迹方程',
];

const BOAT_SETTLE_TRIGGER_U = 0.67;
const LINE_STAGGER_MS = 1200;
const CHAR_STAGGER_MS = 145;
const WORD_BANK_DELAY_MS = 7200;
const GLYPH_WORLD_UNIT = 0.90;
const SVG_LOCAL_UNIT = 40;
const SLOT_WIDTH_UNITS = 2.55;

const SEAL_SFX: Record<KeywordId, SfxId> = {
  linli: 'seal_d',
  shuzhi: 'seal_a',
  pingtang: 'seal_e',
};

const WORD_LABELS: Record<KeywordId, string> = {
  linli: '林立',
  shuzhi: '折返',
  pingtang: '惯性',
};

const WORD_ORDER: KeywordId[] = ['shuzhi', 'pingtang', 'linli'];

const POEM_LINE_DEFS: Array<{
  pathIdx: number;
  parts: Array<{ text?: string; keyword?: KeywordId }>;
}> = [
  { pathIdx: 0, parts: [{ text: '风' }, { keyword: 'linli' }, { text: '于岸边' }] },
  { pathIdx: 1, parts: [{ text: '不透明地参天' }] },
  { pathIdx: 2, parts: [{ text: '目光于边缘' }, { keyword: 'shuzhi' }] },
  { pathIdx: 3, parts: [{ keyword: 'pingtang' }, { text: '困缚住时间' }] },
  { pathIdx: 4, parts: [{ text: '他们依旧试图求解' }] },
  { pathIdx: 5, parts: [{ text: '风的轨迹方程' }] },
];

const FLASHBACK_CONTENT: Record<KeywordId, { title: string; detail: string }> = {
  linli: {
    title: '冲天竖立的海风',
    detail: '气体的重力偏转了九十度，吹到岸边的风不再平铺，而是竖直参天。',
  },
  shuzhi: {
    title: '白幕边缘的折返',
    detail: '浓密上升的气流把远海挡成一片白雾，视线在岸边折返。',
  },
  pingtang: {
    title: '水下横移的气流',
    detail: '水底的气泡同样失去了上浮的方向，沿着水平水层向岛外横移。',
  },
};

interface GlyphNode {
  id: string;
  ch: string;
  lineIdx: number;
  charIdx: number;
  wx: number;
  wz: number;
  tanX: number;
  tanZ: number;
}

interface SlotNode {
  keyword: KeywordId;
  label: string;
  lineIdx: number;
  charIdx: number;
  wx: number;
  wz: number;
  tanX: number;
  tanZ: number;
}

function buildWakePoemLayout(): {
  glyphs: GlyphNode[];
  slots: SlotNode[];
} {
  const glyphs: GlyphNode[] = [];
  const slots: SlotNode[] = [];
  const ptCurve = new THREE.Vector2();
  const tanCurve = new THREE.Vector2();
  const SEGMENTS = 32;

  for (let lineIdx = 0; lineIdx < POEM_LINE_DEFS.length; lineIdx++) {
    const def = POEM_LINE_DEFS[lineIdx];
    const wLine = WAKE_LINE_W_OFFSETS[lineIdx];
    const [uStart, uEnd] = WAKE_LINE_U_RANGES[lineIdx];

    // Sample 3D wake arc for cumulative arc-length parameterization
    const samples: Array<{ x: number; z: number; cumLen: number }> = [];
    let totalLen = 0;
    for (let j = 0; j <= SEGMENTS; j++) {
      const f = j / SEGMENTS;
      const u = THREE.MathUtils.lerp(uStart, uEnd, f);
      evalBoatCurve(u, ptCurve);
      evalBoatTangent(u, tanCurve);
      const rightX = -tanCurve.y;
      const rightZ = tanCurve.x;

      const sBehind = (1.0 - u) * 26.0;
      const halfW = 0.44 + 0.28 * sBehind + 1.15 * smoothstepJS(2.0, 14.0, sBehind);
      const maxW = 0.78 * halfW;
      const clampedW = THREE.MathUtils.clamp(wLine, -maxW, maxW);

      const wx = ptCurve.x + rightX * clampedW;
      const wz = ptCurve.y + rightZ * clampedW;

      if (j > 0) {
        const prev = samples[j - 1];
        totalLen += Math.hypot(wx - prev.x, wz - prev.z);
      }
      samples.push({ x: wx, z: wz, cumLen: totalLen });
    }

    const evalAtArc = (sRaw: number): { wx: number; wz: number; tanX: number; tanZ: number } => {
      const s = THREE.MathUtils.clamp(sRaw, 0, totalLen);
      let idx = 0;
      while (idx < SEGMENTS - 1 && samples[idx + 1].cumLen < s) {
        idx += 1;
      }
      const a = samples[idx];
      const b = samples[idx + 1];
      const segLen = Math.max(0.0001, b.cumLen - a.cumLen);
      const t = THREE.MathUtils.clamp((s - a.cumLen) / segLen, 0, 1);
      return {
        wx: THREE.MathUtils.lerp(a.x, b.x, t),
        wz: THREE.MathUtils.lerp(a.z, b.z, t),
        tanX: (b.x - a.x) / segLen,
        tanZ: (b.z - a.z) / segLen,
      };
    };

    const items: Array<
      | { kind: 'char'; ch: string; widthUnits: number; charIdx: number }
      | { kind: 'slot'; keyword: KeywordId; label: string; widthUnits: number; charIdx: number }
    > = [];
    let charIdx = 0;
    let totalUnits = 0;

    for (const part of def.parts) {
      if (part.text) {
        for (const ch of part.text) {
          items.push({ kind: 'char', ch, widthUnits: 1.0, charIdx });
          totalUnits += 1.0;
          charIdx += 1;
        }
      } else if (part.keyword) {
        items.push({
          kind: 'slot',
          keyword: part.keyword,
          label: WORD_LABELS[part.keyword],
          widthUnits: SLOT_WIDTH_UNITS,
          charIdx,
        });
        totalUnits += SLOT_WIDTH_UNITS;
        charIdx += 1;
      }
    }

    const spanWorld = totalUnits * GLYPH_WORLD_UNIT;
    const startS = Math.max(0, (totalLen - spanWorld) * 0.5);
    let cursorUnits = 0;

    for (const item of items) {
      const centerUnits = cursorUnits + item.widthUnits * 0.5;
      const pose = evalAtArc(startS + centerUnits * GLYPH_WORLD_UNIT);
      if (item.kind === 'char') {
        glyphs.push({
          id: `g-${lineIdx}-${item.charIdx}`,
          ch: item.ch,
          lineIdx,
          charIdx: item.charIdx,
          wx: pose.wx,
          wz: pose.wz,
          tanX: pose.tanX,
          tanZ: pose.tanZ,
        });
      } else {
        slots.push({
          keyword: item.keyword,
          label: item.label,
          lineIdx,
          charIdx: item.charIdx,
          wx: pose.wx,
          wz: pose.wz,
          tanX: pose.tanX,
          tanZ: pose.tanZ,
        });
      }
      cursorUnits += item.widthUnits;
    }
  }

  return { glyphs, slots };
}

export interface ComposingPoemSvgOverlayProps {
  waveSyncRef: React.MutableRefObject<ComposingWaveSync>;
  onPlaceStamp: (kw: KeywordId, wx: number, wz: number) => void;
}

export function ComposingPoemSvgOverlay({
  waveSyncRef,
  onPlaceStamp,
}: ComposingPoemSvgOverlayProps) {
  const paused = useGameStore((s) => s.paused);
  const stampedKeywords = useGameStore((s) => s.stampedKeywords);
  const settings = useGameStore((s) => s.settings);
  const auditMode = useGameStore((s) => s.auditMode);
  const stampKeyword = useGameStore((s) => s.stampKeyword);
  const archivePoem = useGameStore((s) => s.archivePoem);

  const svgRef = useRef<SVGSVGElement>(null);
  const glyphTransformRefs = useRef<Record<string, SVGGElement | null>>({});
  const glyphCrestRefs = useRef<Record<string, SVGTextElement | null>>({});
  const slotTransformRefs = useRef<Record<string, SVGGElement | null>>({});
  const slotSvgPosRef = useRef<Record<string, { x: number; y: number }>>({});
  const stampGroupRefs = useRef<Record<string, SVGGElement | null>>({});
  const hintTimerRef = useRef<number | null>(null);
  const poemStartAtRef = useRef<number | null>(
    auditMode || settings.reducedMotion ? 0 : null
  );

  const { glyphs, slots } = useMemo(() => buildWakePoemLayout(), []);
  const [poemElapsedMs, setPoemElapsedMs] = useState(
    auditMode || settings.reducedMotion ? 9999 : 0
  );
  const [wordBankReady, setWordBankReady] = useState(auditMode || settings.reducedMotion);
  const [selectedKw, setSelectedKw] = useState<KeywordId | null>(null);
  const [dragState, setDragState] = useState<{
    kw: KeywordId;
    x: number;
    y: number;
    startX: number;
    startY: number;
    moved: boolean;
    hoverSlotKw: KeywordId | null;
  } | null>(null);
  const [mismatchHint, setMismatchHint] = useState<string | null>(null);
  const [flashbackKw, setFlashbackKw] = useState<KeywordId | null>(null);

  const allStamped = stampedKeywords.length >= WORD_ORDER.length;

  // Delayed line-by-line emergence: wait until boat nearly settles (u >= 0.90), then reveal Line 0..5 sequentially
  useEffect(() => {
    if (auditMode || settings.reducedMotion) {
      setPoemElapsedMs(9999);
      setWordBankReady(true);
      return;
    }

    let rafId = 0;
    let lastEmit = 0;
    let bankShown = false;

    const tick = (now: number) => {
      const u = waveSyncRef.current.boatProgress;
      if (poemStartAtRef.current === null) {
        if (u >= BOAT_SETTLE_TRIGGER_U) {
          poemStartAtRef.current = now;
          lastEmit = now;
          setPoemElapsedMs(1);
        }
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      const elapsed = Math.max(1, now - poemStartAtRef.current);
      if (!bankShown && elapsed >= WORD_BANK_DELAY_MS) {
        bankShown = true;
        setWordBankReady(true);
      }

      if (now - lastEmit >= 32) {
        lastEmit = now;
        setPoemElapsedMs(elapsed);
        if (elapsed > 8600 && bankShown) {
          return;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [auditMode, settings.reducedMotion, waveSyncRef]);

  // 60fps 3D water-surface tangent-plane projection per character & per slot
  useLayoutEffect(() => {
    const waveOut: ComposingWaveSample = { dispX: 0, dispY: 0, dispZ: 0, nx: 0, ny: 1, nz: 0 };
    const c3 = new THREE.Vector3();
    const u3 = new THREE.Vector3();
    const v3 = new THREE.Vector3();
    const pC = new THREE.Vector3();
    const pX = new THREE.Vector3();
    const pY = new THREE.Vector3();
    const n3 = new THREE.Vector3();
    const t3 = new THREE.Vector3();

    const projectNodeMatrix = (
      wx: number,
      wz: number,
      tanX: number,
      tanZ: number,
      sync: ComposingWaveSync,
      freezeWaves: boolean
    ): { matrix: string; cx: number; cy: number; dispY: number } | null => {
      const cam = sync.camera;
      if (!cam) return null;

      if (freezeWaves) {
        waveOut.dispX = 0;
        waveOut.dispY = 0;
        waveOut.dispZ = 0;
        waveOut.nx = 0;
        waveOut.ny = 1;
        waveOut.nz = 0;
      } else {
        evalComposingWavePoint(wx, wz, sync.flowOffsetX, sync.flowOffsetZ, sync.time, waveOut);
      }

      n3.set(waveOut.nx, waveOut.ny, waveOut.nz);
      t3.set(tanX, 0, tanZ);
      const tDotN = t3.dot(n3);
      u3.copy(t3).addScaledVector(n3, -tDotN).normalize();
      // cross(U, N): for U=(+1,0,0), N=(0,1,0) -> (0,0,+1) pointing downward toward camera
      v3.crossVectors(u3, n3).normalize();

      c3.set(wx + waveOut.dispX, 0.06 + waveOut.dispY, wz + waveOut.dispZ);
      pC.copy(c3).project(cam);
      pX.copy(c3).addScaledVector(u3, GLYPH_WORLD_UNIT).project(cam);
      pY.copy(c3).addScaledVector(v3, GLYPH_WORLD_UNIT).project(cam);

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

      return {
        matrix: `matrix(${a.toFixed(4)} ${b.toFixed(4)} ${c.toFixed(4)} ${d.toFixed(4)} ${cx.toFixed(2)} ${cy.toFixed(2)})`,
        cx,
        cy,
        dispY: waveOut.dispY,
      };
    };

    const freeze = auditMode || settings.reducedMotion;
    const syncOnce = () => {
      const sync = waveSyncRef.current;
      if (!sync.camera) return;

      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i];
        const wrapEl = glyphTransformRefs.current[g.id];
        if (!wrapEl) continue;
        const proj = projectNodeMatrix(g.wx, g.wz, g.tanX, g.tanZ, sync, freeze);
        if (!proj) continue;
        wrapEl.setAttribute('transform', proj.matrix);

        const textEl = glyphCrestRefs.current[g.id];
        if (textEl) {
          const crestAlpha = freeze
            ? 1
            : 0.85 + 0.15 * THREE.MathUtils.clamp((proj.dispY + 0.35) / 0.70, 0, 1);
          textEl.style.opacity = crestAlpha.toFixed(3);
        }
      }

      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        const slotEl = slotTransformRefs.current[s.keyword];
        const proj = projectNodeMatrix(s.wx, s.wz, s.tanX, s.tanZ, sync, freeze);
        if (!proj) continue;
        slotSvgPosRef.current[s.keyword] = { x: proj.cx, y: proj.cy };
        if (slotEl) {
          slotEl.setAttribute('transform', proj.matrix);
        }
      }
    };

    syncOnce();
    if (freeze) {
      const rafOnce = window.requestAnimationFrame(syncOnce);
      return () => window.cancelAnimationFrame(rafOnce);
    }

    let rafId = 0;
    const loop = () => {
      syncOnce();
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [auditMode, settings.reducedMotion, waveSyncRef, glyphs, slots]);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    };
  }, []);

  // Convert SVG viewBox coordinate (x, y) into live viewport client pixels via getScreenCTM()
  const anchorToClient = useCallback((ax: number, ay: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    return {
      x: ctm.a * ax + ctm.c * ay + ctm.e,
      y: ctm.b * ax + ctm.d * ay + ctm.f,
    };
  }, []);

  const findNearestEmptySlot = useCallback(
    (clientX: number, clientY: number): KeywordId | null => {
      let bestKw: KeywordId | null = null;
      let bestDist = 88;
      for (const s of slots) {
        if (stampedKeywords.includes(s.keyword)) continue;
        const svgPos = slotSvgPosRef.current[s.keyword];
        if (!svgPos) continue;
        const pt = anchorToClient(svgPos.x, svgPos.y);
        if (!pt) continue;
        const d = Math.hypot(clientX - pt.x, clientY - pt.y);
        if (d < bestDist) {
          bestDist = d;
          bestKw = s.keyword;
        }
      }
      return bestKw;
    },
    [slots, stampedKeywords, anchorToClient]
  );

  const commitStamp = useCallback(
    (kw: KeywordId) => {
      if (paused || stampedKeywords.includes(kw)) return;

      const slotObj = slots.find((s) => s.keyword === kw);
      const isFinalStamp = stampedKeywords.length + 1 >= WORD_ORDER.length;
      stampKeyword(kw);
      audioEngine.playSfx(SEAL_SFX[kw]);
      if (isFinalStamp) {
        audioEngine.playSfx('complete', { delaySec: 0.46 });
      }
      onPlaceStamp(kw, slotObj?.wx ?? 0, slotObj?.wz ?? 0);
      setSelectedKw(null);
      setMismatchHint(null);

      // GSAP woodblock slam directly onto the curved SVG seal slot
      window.requestAnimationFrame(() => {
        const gEl = stampGroupRefs.current[kw];
        if (gEl && !settings.reducedMotion) {
          gsap.fromTo(
            gEl,
            { scale: 1.55, opacity: 0 },
            { scale: 1.0, opacity: 1, duration: 0.38, ease: 'power4.out' }
          );
        }
      });

      setFlashbackKw(kw);
    },
    [paused, stampedKeywords, slots, stampKeyword, onPlaceStamp, settings.reducedMotion]
  );

  const showMismatch = useCallback((kw: KeywordId) => {
    audioEngine.playSfx('return');
    setMismatchHint(`「${WORD_LABELS[kw]}」似乎更契合另一处浪花留白`);
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => {
      hintTimerRef.current = null;
      setMismatchHint(null);
    }, 1500);
  }, []);

  // Global pointer drag-and-drop listeners while dragging a tile from top word bank
  useEffect(() => {
    if (!dragState) return;

    const onPointerMove = (e: PointerEvent) => {
      const moved =
        dragState.moved || Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) > 6;
      const hoverSlotKw = findNearestEmptySlot(e.clientX, e.clientY);
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              x: e.clientX,
              y: e.clientY,
              moved,
              hoverSlotKw,
            }
          : null
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      const targetKw = findNearestEmptySlot(e.clientX, e.clientY);
      if (targetKw) {
        if (targetKw === dragState.kw) {
          commitStamp(dragState.kw);
        } else {
          showMismatch(dragState.kw);
        }
      } else if (!dragState.moved) {
        // Quick click selects the tile for click-to-place accessibility
        setSelectedKw((prev) => (prev === dragState.kw ? null : dragState.kw));
      }
      setDragState(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [dragState, findNearestEmptySlot, commitStamp, showMismatch]);

  const handleArchive = () => {
    audioEngine.playSfx('archive');
    archivePoem({
      chapterId: chapter.chapterId,
      title: chapter.title,
      lines: COMPOSING_PLAIN_LINES,
      lawName: chapter.law.name,
      completedAt: new Date().toISOString(),
    });
  };

  const handleExport = () => {
    audioEngine.playSfx('page');
    void exportPoemCardPng({
      title: chapter.title,
      lines: COMPOSING_PLAIN_LINES,
      lawName: chapter.law.name,
    });
  };

  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 20 }}>
      {/* Per-Character 3D Water-Surface Songti Poem + Interactive Blank Slots */}
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        <svg
          id="wake-poem-svg"
          ref={svgRef}
          viewBox="0 0 1600 900"
          style={{ width: '100%', height: '100%', display: 'block', pointerEvents: 'none' }}
        >
          <defs>
            <filter id="composing-seal-rough" x="-18%" y="-18%" width="136%" height="136%">
              <feTurbulence type="fractalNoise" baseFrequency="0.065" numOctaves="2" seed="7" result="noise" />
              <feDisplacementMap in="SourceGraphic" in2="noise" scale="4.6" />
            </filter>
          </defs>

          <g>
            {glyphs.map((g) => {
              const glyphDelayMs = g.lineIdx * LINE_STAGGER_MS + g.charIdx * CHAR_STAGGER_MS;
              const visible = poemElapsedMs > 0 && poemElapsedMs >= glyphDelayMs;
              return (
                <g
                  key={g.id}
                  data-glyph-id={g.id}
                  ref={(el) => {
                    glyphTransformRefs.current[g.id] = el;
                  }}
                >
                  <g
                    style={{
                      opacity: visible ? 1 : 0,
                      transition: 'opacity 1.15s ease',
                    }}
                  >
                    <text
                      ref={(el) => {
                        glyphCrestRefs.current[g.id] = el;
                      }}
                      x="0"
                      y="0"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#062963"
                      fontSize="36"
                      fontWeight="700"
                      className="font-poem"
                      style={{ pointerEvents: 'none' }}
                    >
                      {g.ch}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Blank Carved Slots & Slammed Vermilion Woodcut Seals lying on the 3D water surface */}
            {slots.map((s) => {
              const slotDelayMs = s.lineIdx * LINE_STAGGER_MS + s.charIdx * CHAR_STAGGER_MS;
              const slotVisible =
                (poemElapsedMs > 0 && poemElapsedMs >= slotDelayMs) ||
                stampedKeywords.includes(s.keyword) ||
                auditMode;
              const isStamped = stampedKeywords.includes(s.keyword) || auditMode;
              const isHoveredDrop = dragState?.hoverSlotKw === s.keyword;
              const isMatchHover = isHoveredDrop && dragState?.kw === s.keyword;

              return (
                <g
                  key={s.keyword}
                  data-testid={`slot-${s.keyword}`}
                  ref={(el) => {
                    slotTransformRefs.current[s.keyword] = el;
                  }}
                  style={{
                    pointerEvents: isStamped ? 'none' : 'auto',
                    cursor: selectedKw ? 'pointer' : 'default',
                  }}
                  onClick={() => {
                    if (isStamped || !selectedKw) return;
                    if (selectedKw === s.keyword) {
                      commitStamp(s.keyword);
                    } else {
                      showMismatch(selectedKw);
                    }
                  }}
                >
                  <g
                    style={{
                      opacity: slotVisible ? 1 : 0,
                      transition: 'opacity 0.65s ease',
                    }}
                  >
                    <g
                      ref={(el) => {
                        stampGroupRefs.current[s.keyword] = el;
                      }}
                    >
                      <rect
                        x="-48"
                        y="-22"
                        width="96"
                        height="44"
                        rx="5"
                        fill={
                          isStamped
                            ? PALETTE.vermilion
                            : isMatchHover
                              ? 'rgba(227, 36, 20, 0.16)'
                              : 'rgba(255, 255, 255, 0.72)'
                        }
                        stroke={PALETTE.vermilion}
                        strokeWidth={isStamped || isHoveredDrop ? '3' : '2.2'}
                        strokeDasharray={isStamped ? undefined : isHoveredDrop ? undefined : '7 5'}
                        filter="url(#composing-seal-rough)"
                      />
                      {isStamped ? (
                        <text
                          x="0"
                          y="10"
                          textAnchor="middle"
                          fill={PALETTE.paper}
                          fontSize="28"
                          fontWeight="700"
                          letterSpacing="4"
                          className="font-poem"
                        >
                          {s.label}
                        </text>
                      ) : (
                        <text
                          x="0"
                          y="7"
                          textAnchor="middle"
                          fill={PALETTE.vermilion}
                          fontSize="16"
                          fontWeight="600"
                          letterSpacing="2"
                          opacity={isHoveredDrop ? 0.9 : 0.45}
                          className="font-poem"
                        >
                          {isMatchHover ? s.label : '虚位以待'}
                        </text>
                      )}
                    </g>
                  </g>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Top Centered Draggable Word Bank (林立 / 折返 / 求解) */}
      {!allStamped && !auditMode && (
        <div
          data-testid="word-bank"
          style={{
            position: 'absolute',
            top: '20px',
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '8px',
            pointerEvents: wordBankReady ? 'auto' : 'none',
            opacity: wordBankReady ? 1 : 0,
            transition: 'opacity 0.65s ease',
            zIndex: 30,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '18px',
            }}
          >
            {WORD_ORDER.map((kw) => {
              const placed = stampedKeywords.includes(kw);
              const isDraggingThis = dragState?.kw === kw && dragState.moved;
              const isSelected = selectedKw === kw;

              return (
                <div
                  key={kw}
                  data-testid={`tile-${kw}`}
                  onPointerDown={(e) => {
                    if (placed || paused) return;
                    e.preventDefault();
                    audioEngine.playSfx('pick');
                    setDragState({
                      kw,
                      x: e.clientX,
                      y: e.clientY,
                      startX: e.clientX,
                      startY: e.clientY,
                      moved: false,
                      hoverSlotKw: null,
                    });
                  }}
                  style={{
                    cursor: placed ? 'default' : isDraggingThis ? 'grabbing' : 'grab',
                    opacity: placed ? 0.35 : isDraggingThis ? 0.25 : 1,
                    transform: isSelected ? 'translateY(-3px) scale(1.05)' : 'none',
                    filter: 'drop-shadow(0 4px 10px rgba(6, 41, 99, 0.16))',
                    transition: 'transform 0.16s ease, opacity 0.2s ease',
                    userSelect: 'none',
                    touchAction: 'none',
                  }}
                >
                  <svg width="96" height="44" viewBox="0 0 96 44" style={{ display: 'block', overflow: 'visible' }}>
                    <defs>
                      <filter id={`tile-rough-${kw}`} x="-16%" y="-16%" width="132%" height="132%">
                        <feTurbulence type="fractalNoise" baseFrequency="0.065" numOctaves="2" seed="7" result="noise" />
                        <feDisplacementMap in="SourceGraphic" in2="noise" scale="4.0" />
                      </filter>
                    </defs>
                    <rect
                      x="3"
                      y="3"
                      width="90"
                      height="38"
                      rx="4"
                      fill={placed ? PALETTE.mist : PALETTE.vermilion}
                      stroke={isSelected ? PALETTE.ultramarine : PALETTE.vermilionDark}
                      strokeWidth={isSelected ? '2.5' : '1.5'}
                      filter={`url(#tile-rough-${kw})`}
                    />
                    <text
                      x="48"
                      y="29"
                      textAnchor="middle"
                      fill={placed ? PALETTE.ultramarine : PALETTE.paper}
                      fontSize="24"
                      fontWeight="700"
                      letterSpacing="4"
                      className="font-poem"
                    >
                      {WORD_LABELS[kw]}
                    </text>
                  </svg>
                </div>
              );
            })}
          </div>

          <div
            className="font-poem"
            style={{
              backgroundColor: 'transparent',
              border: 'none',
              color: '#062963',
              opacity: 0.72,
              padding: '2px 8px',
              fontSize: '12.5px',
              letterSpacing: '0.16em',
              textShadow: '0 1px 8px rgba(255, 255, 255, 0.92)',
              pointerEvents: 'none',
            }}
          >
            {mismatchHint ?? '将朱红词印拖入浪花留白处'}
          </div>
        </div>
      )}

      {/* Floating Cursor Drag Seal Ghost */}
      {dragState && dragState.moved && (
        <div
          style={{
            position: 'fixed',
            left: dragState.x,
            top: dragState.y,
            transform: 'translate(-50%, -50%) scale(1.12) rotate(-2deg)',
            pointerEvents: 'none',
            zIndex: 60,
          }}
        >
          <svg width="108" height="50" viewBox="0 0 108 50" style={{ overflow: 'visible' }}>
            <rect
              x="4"
              y="4"
              width="100"
              height="42"
              rx="4"
              fill={PALETTE.vermilion}
              filter="url(#composing-seal-rough)"
            />
            <text
              x="54"
              y="33"
              textAnchor="middle"
              fill={PALETTE.paper}
              fontSize="27"
              fontWeight="700"
              letterSpacing="4"
              className="font-poem"
            >
              {WORD_LABELS[dragState.kw]}
            </text>
          </svg>
        </div>
      )}

      {/* Borderless Poetic Ink Whisper on Stamp Impact (persists until next word is placed) */}
      <AnimatePresence mode="wait">
        {flashbackKw && !auditMode && (
          <motion.div
            key={flashbackKw}
            initial={{ opacity: 0, y: 8, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, filter: 'blur(4px)' }}
            transition={{ duration: 0.55 }}
            style={{
              position: 'absolute',
              top: '28px',
              left: '34px',
              maxWidth: '340px',
              zIndex: 25,
              pointerEvents: 'none',
            }}
          >
            <div
              className="font-poem"
              style={{
                fontSize: '12px',
                color: PALETTE.vermilion,
                letterSpacing: '0.24em',
                marginBottom: '6px',
                textShadow: '0 1px 10px rgba(255, 255, 255, 0.95)',
              }}
            >
              {FLASHBACK_CONTENT[flashbackKw].title}
            </div>
            <div
              className="font-poem"
              style={{
                fontSize: '14px',
                color: '#062963',
                lineHeight: 1.8,
                letterSpacing: '0.08em',
                textShadow: '0 1px 12px rgba(255, 255, 255, 0.96)',
              }}
            >
              {FLASHBACK_CONTENT[flashbackKw].detail}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Final Archive / Export Actions */}
      <AnimatePresence>
        {allStamped && !auditMode && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            style={{
              position: 'absolute',
              bottom: '28px',
              right: '36px',
              display: 'flex',
              gap: '12px',
              pointerEvents: 'auto',
              zIndex: 30,
            }}
          >
            <button
              onClick={handleExport}
              style={{
                backgroundColor: PALETTE.paper,
                color: PALETTE.ultramarine,
                border: `1.5px solid ${PALETTE.cobalt}`,
                padding: '11px 22px',
                fontSize: '14px',
                letterSpacing: '0.12em',
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              导出诗签 PNG
            </button>
            <button
              data-testid="archive-poem-button"
              onClick={handleArchive}
              style={{
                backgroundColor: PALETTE.vermilion,
                color: PALETTE.paper,
                border: 'none',
                padding: '11px 28px',
                fontSize: '14px',
                letterSpacing: '0.16em',
                cursor: 'pointer',
                fontFamily: 'inherit',
                boxShadow: `4px 4px 0 ${PALETTE.vermilionDark}`,
              }}
            >
              归档入航海诗集
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
