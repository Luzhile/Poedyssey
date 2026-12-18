import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import windIslandData from '../../data/windIsland.json';
import { useGameStore } from '../../store/useGameStore';
import { audioEngine } from '../../audio/AudioEngine';
import { PALETTE } from '../../theme/palette';
import { exportPoemCardPng } from '../../utils/exportPoemCard';
import type { ChapterConfig, ChapterKeyword, KeywordId, PoemLine } from '../../types/chapter';

const chapter = windIslandData as ChapterConfig;

interface WakePoemOverlayProps {
  path0D: string;
  path1D: string;
}

interface StampAnchor {
  keyword: KeywordId;
  label: string;
  x: number;
  y: number;
  angle: number;
}

interface LineSlotSpec {
  keyword: KeywordId;
  label: string;
  startCharIndex: number;
  slotLen: number;
}

interface LineRenderSpec {
  pathSegment: number;
  displayText: string;
  slots: LineSlotSpec[];
}

const SLOT_FULLWIDTH_SPACES = 3;

function buildPoemSpecs(lines: PoemLine[], keywords: ChapterKeyword[]): {
  lineSpecs: LineRenderSpec[];
  stampOrder: KeywordId[];
  archivedLines: string[];
} {
  const kwMap = new Map(keywords.map((k) => [k.id, k.text]));
  const stampOrder: KeywordId[] = [];
  const archivedLines: string[] = [];

  const lineSpecs = lines.map((line) => {
    let displayText = '';
    let plainLine = '';
    let charCursor = 0;
    const slots: LineSlotSpec[] = [];

    for (const seg of line.segments) {
      if (seg.text) {
        displayText += seg.text;
        plainLine += seg.text;
        charCursor += seg.text.length;
      } else if (seg.keyword) {
        const label = kwMap.get(seg.keyword) ?? seg.keyword;
        slots.push({
          keyword: seg.keyword,
          label,
          startCharIndex: charCursor,
          slotLen: SLOT_FULLWIDTH_SPACES,
        });
        stampOrder.push(seg.keyword);
        displayText += '\u3000'.repeat(SLOT_FULLWIDTH_SPACES);
        plainLine += label;
        charCursor += SLOT_FULLWIDTH_SPACES;
      }
    }

    archivedLines.push(plainLine);
    return {
      pathSegment: line.pathSegment,
      displayText,
      slots,
    };
  });

  return { lineSpecs, stampOrder, archivedLines };
}

const FLASHBACK_CONTENT: Record<KeywordId, { title: string; detail: string }> = {
  pingtang: {
    title: '崖壁沉船与横飞的气泡',
    detail: '水下的一切都被惯性推向了水平，连下沉的船也横躺着撞上陡崖。',
  },
  linli: {
    title: '冲天风墙与笔直丝柏',
    detail: '横向的风触到边界便竖立起来，托起整座岛屿的树与发丝。',
  },
  shuzhi: {
    title: '守风人的仰望',
    detail: '在这里往前迈步，惯性会拽着你往天上长。',
  },
};

export function WakePoemOverlay({ path0D, path1D }: WakePoemOverlayProps) {
  const paused = useGameStore((s) => s.paused);
  const stampedKeywords = useGameStore((s) => s.stampedKeywords);
  const settings = useGameStore((s) => s.settings);
  const auditMode = useGameStore((s) => s.auditMode);
  const stampKeyword = useGameStore((s) => s.stampKeyword);
  const archivePoem = useGameStore((s) => s.archivePoem);

  const svgRef = useRef<SVGSVGElement>(null);
  const textRefs = useRef<(SVGTextElement | null)[]>([]);
  const [anchors, setAnchors] = useState<StampAnchor[]>([]);
  const [pressingKw, setPressingKw] = useState<KeywordId | null>(null);
  const [pressProgress, setPressProgress] = useState(0);
  const [flashbackKw, setFlashbackKw] = useState<KeywordId | null>(null);
  const holdTimer = useRef<number | null>(null);
  const flashbackTimerRef = useRef<number | null>(null);

  const { lineSpecs, stampOrder, archivedLines } = useMemo(
    () => buildPoemSpecs(chapter.poem.lines, chapter.keywords),
    []
  );

  const activeKw = stampOrder.find((kw) => !stampedKeywords.includes(kw)) ?? null;
  const allStamped = stampedKeywords.length >= stampOrder.length;

  // Query exact SVG character slot positions on curved <textPath>, synced on layout, font load, and resize
  useLayoutEffect(() => {
    let cancelled = false;

    const computeAnchors = () => {
      if (cancelled) return;
      const next: StampAnchor[] = [];
      for (let i = 0; i < lineSpecs.length; i++) {
        const textEl = textRefs.current[i];
        if (!textEl || typeof textEl.getStartPositionOfChar !== 'function') continue;
        for (const slot of lineSpecs[i].slots) {
          try {
            const p1 = textEl.getStartPositionOfChar(slot.startCharIndex);
            const p2 = textEl.getEndPositionOfChar(slot.startCharIndex + slot.slotLen - 1);
            const midIdx = slot.startCharIndex + Math.floor(slot.slotLen / 2);
            const rot = textEl.getRotationOfChar(midIdx);
            next.push({
              keyword: slot.keyword,
              label: slot.label,
              x: (p1.x + p2.x) * 0.5,
              y: (p1.y + p2.y) * 0.5 - 10,
              angle: rot,
            });
          } catch {
            // Safe fallback if SVG path / fonts not ready yet
          }
        }
      }

      if (next.length === stampOrder.length) {
        setAnchors(next);
      }
    };

    computeAnchors();
    const rafId = window.requestAnimationFrame(computeAnchors);
    const fallbackTimer = window.setTimeout(computeAnchors, 120);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) computeAnchors();
      });
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && svgRef.current) {
      resizeObserver = new ResizeObserver(() => {
        computeAnchors();
      });
      resizeObserver.observe(svgRef.current);
    }

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(fallbackTimer);
      resizeObserver?.disconnect();
    };
  }, [path0D, path1D, lineSpecs, stampOrder.length]);

  const stopHolding = () => {
    if (holdTimer.current) {
      window.cancelAnimationFrame(holdTimer.current);
      holdTimer.current = null;
    }
    setPressingKw(null);
    setPressProgress(0);
  };

  const startHolding = (kw: KeywordId) => {
    if (kw !== activeKw || paused || holdTimer.current !== null) return;
    setPressingKw(kw);
    const start = performance.now();
    const duration = settings.reducedMotion ? 150 : 480;

    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      setPressProgress(p);
      if (p >= 1) {
        stopHolding();
        audioEngine.playSfx(kw === 'linli' ? 'seal_d' : kw === 'shuzhi' ? 'seal_a' : 'seal_e');
        stampKeyword(kw);
        setFlashbackKw(kw);
        if (flashbackTimerRef.current !== null) {
          window.clearTimeout(flashbackTimerRef.current);
        }
        flashbackTimerRef.current = window.setTimeout(() => {
          flashbackTimerRef.current = null;
          setFlashbackKw(null);
        }, 1300);
      } else {
        holdTimer.current = window.requestAnimationFrame(tick);
      }
    };
    holdTimer.current = window.requestAnimationFrame(tick);
  };

  const keyHoldRef = useRef({ activeKw, paused, startHolding, stopHolding });
  keyHoldRef.current = { activeKw, paused, startHolding, stopHolding };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const s = keyHoldRef.current;
      if (s.paused || !s.activeKw) return;
      e.preventDefault();
      s.startHolding(s.activeKw);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        keyHoldRef.current.stopHolding();
      }
    };
    const onBlur = () => keyHoldRef.current.stopHolding();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      stopHolding();
      if (flashbackTimerRef.current !== null) {
        window.clearTimeout(flashbackTimerRef.current);
        flashbackTimerRef.current = null;
      }
    };
  }, []);

  const handleArchive = () => {
    audioEngine.playSfx('archive');
    archivePoem({
      chapterId: chapter.chapterId,
      title: chapter.title,
      lines: archivedLines,
      lawName: chapter.law.name,
      completedAt: new Date().toISOString(),
    });
  };

  const handleExport = () => {
    audioEngine.playSfx('page');
    void exportPoemCardPng({
      title: chapter.title,
      lines: archivedLines,
      lawName: chapter.law.name,
    });
  };

  // Visibility gating: progressive reveal along the wake
  const line0Slots = lineSpecs[0]?.slots ?? [];
  const showLine1 = line0Slots.every((slot) => stampedKeywords.includes(slot.keyword));

  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 20 }}>
      <svg
        id="wake-poem-svg"
        ref={svgRef}
        viewBox="0 0 1600 900"
        style={{ width: '100%', height: '100%', display: 'block', pointerEvents: 'auto' }}
      >
        <defs>
          <path id="wake-path-0" d={path0D} />
          <path id="wake-path-1" d={path1D} />
          <filter id="stamp-rough" x="-15%" y="-15%" width="130%" height="130%">
            <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="4.5" />
          </filter>
        </defs>

        {lineSpecs.map((spec, idx) => (
          <text
            key={spec.pathSegment}
            ref={(el) => {
              textRefs.current[idx] = el;
            }}
            fill={PALETTE.ultramarine}
            fontSize="40"
            fontWeight="600"
            letterSpacing="6"
            opacity={idx === 0 || showLine1 || auditMode ? 1 : 0.45}
            className="font-poem"
          >
            <textPath href={`#wake-path-${spec.pathSegment}`} startOffset={idx === 0 ? '6%' : '8%'}>
              {spec.displayText}
            </textPath>
          </text>
        ))}

        {/* Vermilion Hand-carved Stamp Slots (pending slots show dashed placeholder frames) */}
        {anchors.map((a) => {
          const isStamped = stampedKeywords.includes(a.keyword);
          const isActive = activeKw === a.keyword;
          const isPressing = pressingKw === a.keyword;
          const isPendingFuture = !isStamped && !isActive && !auditMode;

          return (
            <g
              key={a.keyword}
              data-testid={`stamp-${a.keyword}`}
              transform={`translate(${a.x}, ${a.y}) rotate(${a.angle})`}
              style={{ cursor: isActive ? 'pointer' : 'default' }}
              onPointerDown={() => isActive && startHolding(a.keyword)}
              onPointerUp={stopHolding}
              onPointerLeave={stopHolding}
            >
              {/* Long-press ink progress ring */}
              {isActive && !auditMode && (
                <circle
                  cx="0"
                  cy="0"
                  r="48"
                  fill="none"
                  stroke={PALETTE.vermilion}
                  strokeWidth="2.5"
                  strokeDasharray={302}
                  strokeDashoffset={302 * (1 - pressProgress)}
                  opacity={isPressing ? 1 : 0.45}
                />
              )}

              {/* Hand-carved rough vermilion rectangle (dashed placeholder if waiting turn) */}
              <rect
                x="-52"
                y="-26"
                width="104"
                height="52"
                rx="4"
                fill={isStamped ? PALETTE.vermilion : isPendingFuture ? 'none' : PALETTE.paper}
                stroke={PALETTE.vermilion}
                strokeWidth={isPendingFuture ? '2' : '3'}
                strokeDasharray={isPendingFuture ? '6 6' : undefined}
                opacity={isPendingFuture ? 0.5 : 1}
                filter={isPendingFuture ? undefined : 'url(#stamp-rough)'}
                transform={isPressing ? 'scale(0.95)' : 'scale(1)'}
              />

              {!isPendingFuture && (
                <text
                  x="0"
                  y="12"
                  textAnchor="middle"
                  fill={isStamped ? PALETTE.paper : PALETTE.vermilion}
                  fontSize="32"
                  fontWeight="700"
                  letterSpacing="4"
                  className="font-poem"
                >
                  {a.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Top instruction prompt */}
      {!allStamped && !auditMode && (
        <div
          style={{
            position: 'absolute',
            top: '22px',
            left: '26px',
            backgroundColor: 'rgba(255,255,255,0.92)',
            border: `1px solid ${PALETTE.cobalt}`,
            color: PALETTE.ultramarine,
            padding: '8px 16px',
            fontSize: '13px',
            letterSpacing: '0.1em',
          }}
        >
          长按朱红印章位或按住 Space（约 0.5 秒），将顿悟盖印成诗（{stampedKeywords.length} / {stampOrder.length}）
        </div>
      )}

      {/* Observation Flashback Vignette when a stamp lands */}
      <AnimatePresence>
        {flashbackKw && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            style={{
              position: 'absolute',
              top: '76px',
              left: '26px',
              width: '360px',
              backgroundColor: 'rgba(255,255,255,0.95)',
              border: `1.5px solid ${PALETTE.vermilion}`,
              padding: '14px 18px',
              boxShadow: `5px 5px 0 ${PALETTE.mist}`,
            }}
          >
            <div style={{ fontSize: '12px', color: PALETTE.vermilion, letterSpacing: '0.14em', marginBottom: '4px' }}>
              记忆闪回 · {FLASHBACK_CONTENT[flashbackKw].title}
            </div>
            <div style={{ fontSize: '14px', color: PALETTE.ultramarine, lineHeight: 1.7 }}>
              {FLASHBACK_CONTENT[flashbackKw].detail}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Final Archive / Export actions once all 3 stamps are set */}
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
