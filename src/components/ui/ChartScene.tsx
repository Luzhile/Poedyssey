import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import windIslandData from '../../data/windIsland.json';
import { useGameStore } from '../../store/useGameStore';
import { audioEngine } from '../../audio/AudioEngine';
import { PALETTE } from '../../theme/palette';
import { exportPoemCardPng } from '../../utils/exportPoemCard';
import { preloadIslandSprites } from '../../utils/preloadIslandSprites';

const FUTURE_SEAS = [
  { id: 'crystal_bay', title: '过饱和结晶湾', x: 580, y: 310, note: '第二处奇观 · 待航' },
  { id: 'slow_light_sea', title: '光速迟滞海', x: 960, y: 215, note: '第三处奇观 · 待航' },
  { id: 'tension_drum_sea', title: '张力鼓面海', x: 1220, y: 460, note: '第四处奇观 · 待航' },
];

export function ChartScene() {
  const completedChapters = useGameStore((s) => s.completedChapters);
  const activeVoyagePhase = useGameStore((s) => s.activeVoyagePhase);
  const pendingCircleChapterId = useGameStore((s) => s.pendingCircleChapterId);
  const chapterId = useGameStore((s) => s.chapterId);
  const poemArchive = useGameStore((s) => s.poemArchive);
  const settings = useGameStore((s) => s.settings);
  const startChapter = useGameStore((s) => s.startChapter);
  const enterChapter = useGameStore((s) => s.enterChapter);
  const completeCircle = useGameStore((s) => s.completeCircle);

  const [hoveredFuture, setHoveredFuture] = useState<string | null>(null);
  const [circlingActive, setCirclingActive] = useState(false);
  const [selectedArchiveId, setSelectedArchiveId] = useState<string | null>(
    completedChapters.includes('island_of_wind') ? 'island_of_wind' : null
  );
  const circleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    preloadIslandSprites();
    return () => {
      if (circleTimerRef.current !== null) {
        window.clearTimeout(circleTimerRef.current);
        circleTimerRef.current = null;
      }
    };
  }, []);

  const windCompleted = completedChapters.includes('island_of_wind');
  const windPendingCircle = pendingCircleChapterId === 'island_of_wind';
  const hasMidWindVoyage =
    !windCompleted && !windPendingCircle && chapterId === 'island_of_wind' && activeVoyagePhase !== null;
  const windPoem = poemArchive.find((p) => p.chapterId === 'island_of_wind');

  const windX = windIslandData.chartPosition[0] * 1600;
  const windY = windIslandData.chartPosition[1] * 900;

  const handleEnterWindIsland = () => {
    audioEngine.playSfx('depart');
    enterChapter('island_of_wind');
  };

  const handleReplayWindIsland = () => {
    audioEngine.playSfx('depart');
    startChapter('island_of_wind');
  };

  const handleExport = () => {
    if (!windPoem) return;
    audioEngine.playSfx('page');
    void exportPoemCardPng({
      title: windPoem.title,
      lines: windPoem.lines,
      lawName: windPoem.lawName,
    });
  };

  const handleDrawVermilionCircle = () => {
    if (circlingActive) return;
    setCirclingActive(true);
    audioEngine.playSfx('circle');
    circleTimerRef.current = window.setTimeout(() => {
      circleTimerRef.current = null;
      completeCircle('island_of_wind');
      setCirclingActive(false);
      setSelectedArchiveId('island_of_wind');
    }, settings.reducedMotion ? 120 : 580);
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        backgroundColor: PALETTE.paper,
        overflow: 'hidden',
      }}
    >
      {/* Pure 2D SVG Sea Chart (Ref 6 spec) */}
      <svg
        viewBox="0 0 1600 900"
        style={{ width: '100%', height: '100%', display: 'block' }}
      >
        <defs>
          <filter id="rough-ink" x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="3" />
          </filter>
        </defs>

        <rect width="1600" height="900" fill={PALETTE.paper} />

        {/* Subtle latitude / longitude grid */}
        {Array.from({ length: 9 }).map((_, i) => (
          <line
            key={`v-${i}`}
            x1={160 * (i + 1)}
            y1={40}
            x2={160 * (i + 1)}
            y2={860}
            stroke={PALETTE.mist}
            strokeWidth="1"
            strokeDasharray="6 8"
          />
        ))}
        {Array.from({ length: 5 }).map((_, i) => (
          <line
            key={`h-${i}`}
            x1={40}
            y1={150 * (i + 1)}
            x2={1560}
            y2={150 * (i + 1)}
            stroke={PALETTE.mist}
            strokeWidth="1"
            strokeDasharray="6 8"
          />
        ))}

        {/* Decorative chart border */}
        <rect
          x="36"
          y="36"
          width="1528"
          height="828"
          fill="none"
          stroke={PALETTE.ultramarine}
          strokeWidth="2"
        />
        <rect
          x="44"
          y="44"
          width="1512"
          height="812"
          fill="none"
          stroke={PALETTE.cobalt}
          strokeWidth="0.8"
        />

        {/* Home port coastline on bottom-left */}
        <path
          d="M44 680 C120 670 175 725 220 770 C240 800 215 835 205 856 L44 856 Z"
          fill="none"
          stroke={PALETTE.ultramarine}
          strokeWidth="2.4"
        />
        <text x="82" y="795" fill={PALETTE.ultramarine} fontSize="15" letterSpacing="4">
          远航 · 母港
        </text>

        {/* Faint dotted sea route from port toward Wind Island */}
        <path
          d={`M185 725 Q360 660 ${windX} ${windY}`}
          fill="none"
          stroke={windCompleted ? PALETTE.vermilion : PALETTE.cobalt}
          strokeWidth="2"
          strokeDasharray="6 8"
        />

        {/* Compass rose top-right */}
        <g transform="translate(1420, 145)" opacity="0.85">
          <circle cx="0" cy="0" r="46" fill="none" stroke={PALETTE.cobalt} strokeWidth="1.2" />
          <path d="M0 -56 L8 -8 L56 0 L8 8 L0 56 L-8 8 L-56 0 L-8 -8 Z" fill="none" stroke={PALETTE.ultramarine} strokeWidth="1.4" />
          <path d="M0 -56 L8 -8 L0 0 Z" fill={PALETTE.vermilion} />
          <text x="-6" y="-64" fill={PALETTE.ultramarine} fontSize="13">N</text>
        </g>

        {/* Future 3 coordinates (faint, unvisited) */}
        {FUTURE_SEAS.map((sea) => (
          <g
            key={sea.id}
            transform={`translate(${sea.x}, ${sea.y})`}
            style={{ cursor: 'default' }}
            onMouseEnter={() => setHoveredFuture(sea.id)}
            onMouseLeave={() => setHoveredFuture(null)}
          >
            <circle cx="0" cy="0" r="14" fill={PALETTE.paper} stroke={PALETTE.mist} strokeWidth="1.5" strokeDasharray="3 3" />
            <path d="M-5 0 L5 0 M0 -5 L0 5" stroke={PALETTE.cobalt} strokeWidth="1.5" />
            <text x="20" y="5" fill={PALETTE.cobalt} fontSize="14" opacity="0.75">
              {sea.title}
            </text>
            {hoveredFuture === sea.id && (
              <g transform="translate(20, 22)">
                <rect x="0" y="0" width="136" height="28" fill={PALETTE.paper} stroke={PALETTE.cobalt} strokeWidth="1" />
                <text x="10" y="19" fill={PALETTE.ultramarine} fontSize="12">
                  {sea.note}
                </text>
              </g>
            )}
          </g>
        ))}

        {/* Wind Island coordinate */}
        <g
          data-testid="chart-wind-island"
          transform={`translate(${windX}, ${windY})`}
          style={{ cursor: 'pointer' }}
          onClick={() => {
            if (windPendingCircle) {
              handleDrawVermilionCircle();
            } else if (windCompleted) {
              setSelectedArchiveId('island_of_wind');
            } else {
              handleEnterWindIsland();
            }
          }}
        >
          {windPendingCircle ? (
            <>
              <circle
                cx="0"
                cy="0"
                r="30"
                fill="none"
                stroke={PALETTE.vermilion}
                strokeWidth="2"
                className={settings.reducedMotion ? undefined : 'animate-vermilion-pulse'}
              />
              {circlingActive && (
                <motion.path
                  d="M-32 -8 C-34 -28 24 -34 32 -6 C38 22 -22 34 -32 -8 Z"
                  fill="none"
                  stroke={PALETTE.vermilion}
                  strokeWidth="4.2"
                  strokeDasharray="220"
                  filter="url(#rough-ink)"
                  initial={{ strokeDashoffset: 220 }}
                  animate={{ strokeDashoffset: 0 }}
                  transition={{ duration: settings.reducedMotion ? 0.1 : 0.55, ease: 'easeOut' }}
                />
              )}
              <circle cx="0" cy="0" r="14" fill={PALETTE.paper} stroke={PALETTE.vermilion} strokeWidth="2.5" />
              <circle cx="0" cy="0" r="5" fill={PALETTE.vermilion} />
              <text x="42" y="-4" fill={PALETTE.ultramarine} fontSize="18" fontWeight="600">
                风之岛
              </text>
              <text x="42" y="18" fill={PALETTE.vermilion} fontSize="13" fontWeight="600">
                点击坐标 · 落笔朱圈
              </text>
            </>
          ) : !windCompleted ? (
            <>
              <circle
                cx="0"
                cy="0"
                r="24"
                fill="none"
                stroke={PALETTE.vermilion}
                strokeWidth="2"
                className={settings.reducedMotion ? undefined : 'animate-vermilion-pulse'}
              />
              <circle cx="0" cy="0" r="16" fill={PALETTE.paper} stroke={PALETTE.vermilion} strokeWidth="2" />
              <path d="M-8 0 L8 0 M0 -8 L0 8" stroke={PALETTE.vermilion} strokeWidth="2.5" />
              <text x="26" y="-4" fill={PALETTE.ultramarine} fontSize="18" fontWeight="600">
                风之岛
              </text>
              <text x="26" y="18" fill={PALETTE.vermilion} fontSize="13">
                {hasMidWindVoyage ? '点击坐标 · 继续航程' : '点击朱红坐标启航'}
              </text>
            </>
          ) : (
            <>
              {/* Hand-drawn vermilion proofreading circle */}
              <path
                d="M-32 -8 C-34 -28 24 -34 32 -6 C38 22 -22 34 -32 -8 Z"
                fill="none"
                stroke={PALETTE.vermilion}
                strokeWidth="4.2"
                filter="url(#rough-ink)"
              />
              <circle cx="0" cy="0" r="5" fill={PALETTE.vermilion} />
              <text x="42" y="-2" fill={PALETTE.ultramarine} fontSize="18" fontWeight="600">
                风之岛
              </text>
              <text x="42" y="18" fill={PALETTE.vermilion} fontSize="12">
                已圈注 · 成诗归档
              </text>
            </>
          )}
        </g>
      </svg>

      {/* Top-left Chart Header */}
      <div
        style={{
          position: 'absolute',
          top: '56px',
          left: '68px',
          pointerEvents: 'none',
        }}
      >
        <div style={{ fontSize: '12px', letterSpacing: '0.2em', color: PALETTE.cobalt }}>
          远海奇观图
        </div>
        <div style={{ fontSize: '22px', fontWeight: 700, color: PALETTE.ultramarine, marginTop: '4px' }}>
          航海诗集（{completedChapters.length} / 4）
        </div>
      </div>

      {/* Pending Vermilion Circle Ritual Prompt */}
      <AnimatePresence>
        {windPendingCircle && (
          <div
            style={{
              position: 'absolute',
              top: '54px',
              left: 0,
              right: 0,
              display: 'flex',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 20,
            }}
          >
            <motion.div
              data-testid="pending-circle-banner"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              style={{
                backgroundColor: PALETTE.paper,
                border: `1.5px solid ${PALETTE.vermilion}`,
                color: PALETTE.ultramarine,
                padding: '10px 22px',
                fontSize: '14px',
                letterSpacing: '0.1em',
                boxShadow: `5px 5px 0 ${PALETTE.mist}`,
                pointerEvents: 'none',
              }}
            >
              诗句已浮于浪花之上。请点击风之岛坐标，为这处奇观落下朱圈。
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Archived Poem Sheet beside Wind Island when completed */}
      {windCompleted && windPoem && selectedArchiveId === 'island_of_wind' && (
        <motion.div
          initial={settings.reducedMotion ? false : { opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          style={{
            position: 'absolute',
            right: '68px',
            bottom: '64px',
            width: '410px',
            backgroundColor: PALETTE.paper,
            border: `1.5px solid ${PALETTE.cobalt}`,
            padding: '24px 26px',
            boxShadow: `6px 6px 0 ${PALETTE.mist}`,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <span style={{ fontSize: '12px', letterSpacing: '0.18em', color: PALETTE.cobalt }}>
              航海诗集第一页 · {windPoem.lawName}
            </span>
            <span
              style={{
                backgroundColor: PALETTE.vermilion,
                color: PALETTE.paper,
                fontSize: '11px',
                padding: '2px 8px',
                letterSpacing: '0.12em',
              }}
            >
              已朱圈
            </span>
          </div>

          <h3 style={{ margin: '0 0 14px', fontSize: '20px', color: PALETTE.ultramarine }}>
            《{windPoem.title}》
          </h3>

          <div
            style={{
              padding: '14px 16px',
              borderLeft: `3px solid ${PALETTE.vermilion}`,
              borderTop: `1px solid ${PALETTE.mist}`,
              borderRight: `1px solid ${PALETTE.mist}`,
              borderBottom: `1px solid ${PALETTE.mist}`,
              backgroundColor: PALETTE.paper,
              marginBottom: '16px',
            }}
          >
            {windPoem.lines.map((line, i) => (
              <p
                key={i}
                style={{
                  margin: i === 0 ? '0 0 6px' : '0',
                  fontSize: '17px',
                  lineHeight: 1.75,
                  color: PALETTE.ultramarine,
                }}
              >
                {line}
              </p>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              onClick={handleExport}
              style={{
                backgroundColor: PALETTE.vermilion,
                color: PALETTE.paper,
                border: 'none',
                padding: '8px 16px',
                fontSize: '13px',
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              导出诗签 PNG
            </button>
            <button
              onClick={handleReplayWindIsland}
              style={{
                backgroundColor: PALETTE.paper,
                color: PALETTE.ultramarine,
                border: `1px solid ${PALETTE.cobalt}`,
                padding: '8px 16px',
                fontSize: '13px',
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              重游此海
            </button>
          </div>

          <div
            style={{
              marginTop: '14px',
              paddingTop: '10px',
              borderTop: `1px dashed ${PALETTE.mist}`,
              fontSize: '12px',
              color: PALETTE.cobalt,
            }}
          >
            前往下一处奇观 · 其余三处海域（结晶湾、光速迟滞海、张力鼓面海）待航
          </div>
        </motion.div>
      )}

    </div>
  );
}
