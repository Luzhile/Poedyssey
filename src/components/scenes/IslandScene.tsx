import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import windIslandData from '../../data/windIsland.json';
import { useGameStore } from '../../store/useGameStore';
import { audioEngine, type SfxId } from '../../audio/AudioEngine';
import { PALETTE } from '../../theme/palette';
import { preloadIslandSprites } from '../../utils/preloadIslandSprites';
import type { ChapterConfig, DialogueLine, KeywordId } from '../../types/chapter';

const chapter = windIslandData as ChapterConfig;

const HOTSPOT_SFX: Record<string, SfxId> = {
  keeper_a: 'watcher',
  keeper_b: 'walker',
  belltower: 'bell',
  windmill: 'mill',
  cypress: 'leaves',
  clothesline: 'cloth',
};

const CLOTHESLINE_LINES: DialogueLine[] = [
  {
    speaker: '晾衣绳',
    text: '红白衣衫被竖直吹起的风顶向半空，没有一件垂下。',
  },
  {
    speaker: '晾衣绳',
    text: '惯性困缚住时间，连晾衣的人也忘了来收。',
    highlight: '惯性困缚住时间',
  },
];

/**
 * Renders a single poetic line directly onto the pure white sky, character by
 * character with ink-unblur emergence. Highlighted phrases bloom softly in
 * vermilion ink with zero rectangular card chrome.
 */
function SkyCalligraphyLine({
  lineKey,
  text,
  highlight,
  fontSizePx,
  reducedMotion,
}: {
  lineKey: string;
  text: string;
  highlight?: string;
  fontSizePx: string;
  reducedMotion: boolean;
}) {
  const chars = Array.from(text);
  const hlStart = highlight ? text.indexOf(highlight) : -1;
  const hlEnd = hlStart >= 0 && highlight ? hlStart + Array.from(highlight).length : -1;

  // Map code-unit index to grapheme index cleanly for CJK text
  const hlCharStart = hlStart >= 0 ? Array.from(text.slice(0, hlStart)).length : -1;
  const hlCharEnd = hlCharStart >= 0 && highlight ? hlCharStart + Array.from(highlight).length : -1;

  return (
    <p
      className="font-poem"
      style={{
        margin: 0,
        fontSize: fontSizePx,
        lineHeight: 1.95,
        letterSpacing: '0.16em',
        textAlign: 'center',
        maxWidth: 'min(760px, 78vw)',
        textShadow: '0 2px 18px rgba(255, 255, 255, 0.96), 0 0 8px rgba(255, 255, 255, 0.9)',
      }}
    >
      {chars.map((ch, idx) => {
        const isHl = hlCharStart >= 0 && idx >= hlCharStart && idx < (hlEnd >= 0 ? hlCharEnd : -1);
        return (
          <motion.span
            key={`${lineKey}-${idx}`}
            initial={
              reducedMotion
                ? { opacity: 1, y: 0, filter: 'blur(0px)' }
                : { opacity: 0, y: 8, filter: 'blur(6px)' }
            }
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{
              duration: reducedMotion ? 0.12 : 0.62,
              delay: reducedMotion ? 0 : idx * 0.042,
              ease: [0.19, 1, 0.22, 1],
            }}
            style={{
              display: 'inline-block',
              color: isHl ? PALETTE.vermilion : '#062963',
              fontWeight: isHl ? 700 : 500,
              textShadow: isHl
                ? '0 0 18px rgba(227, 36, 20, 0.22), 0 2px 14px rgba(255, 255, 255, 0.96)'
                : undefined,
            }}
          >
            {ch === ' ' ? '\u00A0' : ch}
          </motion.span>
        );
      })}
    </p>
  );
}

/**
 * Hand-carved woodcut vermilion collector's chop seal stamped quietly in the
 * upper-left sky corner once a poetic keyword is discovered. Zero HUD chrome.
 */
function SkyWoodcutSeal({
  kw,
  label,
  justUnlocked,
  reducedMotion,
}: {
  kw: KeywordId;
  label: string;
  justUnlocked: boolean;
  reducedMotion: boolean;
}) {
  return (
    <motion.div
      initial={
        reducedMotion
          ? { opacity: 0.92, scale: 1 }
          : { opacity: 0, scale: 1.48, rotate: -4 }
      }
      animate={{ opacity: 0.92, scale: 1, rotate: kw === 'linli' ? -1.5 : 1.2 }}
      transition={{ duration: 0.52, ease: [0.19, 1, 0.22, 1] }}
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
    >
      {/* Brief crimson ink-wash ripple when first stamped into the sky */}
      {justUnlocked && !reducedMotion && (
        <motion.div
          initial={{ scale: 0.7, opacity: 0.55 }}
          animate={{ scale: 2.6, opacity: 0 }}
          transition={{ duration: 1.35, ease: 'easeOut' }}
          style={{
            position: 'absolute',
            inset: '-6px',
            borderRadius: '50%',
            border: `1.5px solid ${PALETTE.vermilion}`,
            pointerEvents: 'none',
          }}
        />
      )}
      <svg width="58" height="28" viewBox="0 0 58 28" style={{ display: 'block', overflow: 'visible' }}>
        <defs>
          <filter id={`sky-seal-${kw}`} x="-18%" y="-18%" width="136%" height="136%">
            <feTurbulence type="fractalNoise" baseFrequency="0.08" numOctaves="2" seed="9" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="2.6" />
          </filter>
        </defs>
        <rect
          x="2"
          y="2"
          width="54"
          height="24"
          rx="3"
          fill={PALETTE.vermilion}
          filter={`url(#sky-seal-${kw})`}
        />
        <text
          x="29"
          y="18.5"
          textAnchor="middle"
          fill="#FAF7F0"
          fontSize="13.5"
          fontWeight="700"
          letterSpacing="3"
          className="font-poem"
        >
          {label}
        </text>
      </svg>
    </motion.div>
  );
}

interface IslandOverlayUIProps {
  activeHotspotId: string | null;
  hoverLabel: string | null;
  onChangeHotspot: (id: string | null) => void;
  boatClickRef: React.MutableRefObject<() => void>;
}

/**
 * Pure contemplative sky-written interaction overlay for Wind Island:
 * - Zero cards, zero borders, zero shadows, zero gamey pagination or toasts.
 * - Words breathe directly onto the blank white archival sky above the island.
 * - Discovered keywords stamp quietly as rough woodcut vermilion chop seals.
 */
export function IslandOverlayUI({
  activeHotspotId,
  hoverLabel,
  onChangeHotspot,
  boatClickRef,
}: IslandOverlayUIProps) {
  const phase = useGameStore((s) => s.phase);
  const paused = useGameStore((s) => s.paused);
  const visitedHotspots = useGameStore((s) => s.visitedHotspots);
  const unlockedKeywords = useGameStore((s) => s.unlockedKeywords);
  const settings = useGameStore((s) => s.settings);
  const auditMode = useGameStore((s) => s.auditMode);
  const visitHotspot = useGameStore((s) => s.visitHotspot);
  const unlockKeyword = useGameStore((s) => s.unlockKeyword);
  const setPhase = useGameStore((s) => s.setPhase);
  const setDiveStage = useGameStore((s) => s.setDiveStage);

  const [lineIndex, setLineIndex] = useState(0);
  const [freshSealKw, setFreshSealKw] = useState<KeywordId | null>(null);
  const [skyWhisper, setSkyWhisper] = useState<string | null>(null);

  const diveTimerRef = useRef<number | null>(null);
  const sealTimerRef = useRef<number | null>(null);
  const whisperTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setLineIndex(0);
    if (activeHotspotId) {
      setSkyWhisper(null);
      const sfx = HOTSPOT_SFX[activeHotspotId];
      if (sfx) {
        audioEngine.playSfx(sfx);
      }
    }
  }, [activeHotspotId]);

  useEffect(() => {
    preloadIslandSprites();
    return () => {
      document.body.style.cursor = 'auto';
      if (diveTimerRef.current !== null) {
        window.clearTimeout(diveTimerRef.current);
        diveTimerRef.current = null;
      }
      if (sealTimerRef.current !== null) {
        window.clearTimeout(sealTimerRef.current);
        sealTimerRef.current = null;
      }
      if (whisperTimerRef.current !== null) {
        window.clearTimeout(whisperTimerRef.current);
        whisperTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if ((paused || phase !== 'TRANSFORM') && diveTimerRef.current !== null) {
      window.clearTimeout(diveTimerRef.current);
      diveTimerRef.current = null;
    }
  }, [paused, phase]);

  const hasKeywords =
    unlockedKeywords.includes('linli') && unlockedKeywords.includes('shuzhi');
  const hasDiveClue = visitedHotspots.includes('belltower');
  const canDive = hasKeywords && hasDiveClue;

  const activeHotspot = chapter.hotspots.find((h) => h.id === activeHotspotId);
  const activeLines: DialogueLine[] =
    activeHotspotId === 'clothesline'
      ? CLOTHESLINE_LINES
      : activeHotspot
        ? chapter.dialogues[activeHotspot.dialogueId] ?? []
        : [];
  const currentLine = activeLines[lineIndex];

  const triggerDive = () => {
    if (!canDive || phase !== 'ISLAND' || paused) return;
    onChangeHotspot(null);
    setSkyWhisper(null);
    audioEngine.playSfx('dive');
    setDiveStage('submerging');
    setPhase('TRANSFORM');
    if (diveTimerRef.current !== null) {
      window.clearTimeout(diveTimerRef.current);
    }
    diveTimerRef.current = window.setTimeout(
      () => {
        diveTimerRef.current = null;
        if (useGameStore.getState().phase === 'TRANSFORM' && !useGameStore.getState().paused) {
          setPhase('UNDERWATER');
        }
      },
      settings.reducedMotion ? 460 : 1460
    );
  };

  const advanceDialogue = () => {
    if (!activeHotspotId || !currentLine) return;
    audioEngine.playSfx('dialogue');
    if (currentLine.unlockKeyword) {
      const kw = currentLine.unlockKeyword as KeywordId;
      if (!unlockedKeywords.includes(kw)) {
        unlockKeyword(kw);
        audioEngine.playSfx('word', { delaySec: 0.13 });
        setFreshSealKw(kw);
        if (sealTimerRef.current !== null) {
          window.clearTimeout(sealTimerRef.current);
        }
        sealTimerRef.current = window.setTimeout(() => {
          sealTimerRef.current = null;
          setFreshSealKw(null);
        }, 1600);
      }
    }
    if (lineIndex + 1 < activeLines.length) {
      setLineIndex((i) => i + 1);
    } else {
      if (activeHotspot) {
        visitHotspot(activeHotspot.id);
      }
      onChangeHotspot(null);
      setLineIndex(0);
    }
  };

  boatClickRef.current = () => {
    if (paused || phase !== 'ISLAND') return;
    if (canDive) {
      triggerDive();
      return;
    }
    audioEngine.playSfx('hull');
    onChangeHotspot(null);
    const msg = !hasKeywords
      ? '岸上的风尚未听完。'
      : '水面被风墙封住，钟楼或许记着去路。';
    setSkyWhisper(msg);
    if (whisperTimerRef.current !== null) {
      window.clearTimeout(whisperTimerRef.current);
    }
    whisperTimerRef.current = window.setTimeout(() => {
      whisperTimerRef.current = null;
      setSkyWhisper(null);
    }, 3200);
  };

  const keyStateRef = useRef({
    paused,
    phase,
    activeHotspotId,
    canDive,
    advanceDialogue,
    triggerDive,
  });
  keyStateRef.current = {
    paused,
    phase,
    activeHotspotId,
    canDive,
    advanceDialogue,
    triggerDive,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const s = keyStateRef.current;
      if (s.paused || s.phase !== 'ISLAND') return;
      if (s.activeHotspotId && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        s.advanceDialogue();
      } else if (!s.activeHotspotId && s.canDive && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        s.triggerDive();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const fontSizePx =
    settings.fontSize === 'sm' ? '18px' : settings.fontSize === 'lg' ? '24px' : '21px';

  const showIslandHud = !auditMode && phase === 'ISLAND';
  const discoveredIslandKeywords = (['linli', 'shuzhi'] as KeywordId[]).filter((kw) =>
    unlockedKeywords.includes(kw)
  );

  return (
    <>
      {/* Silent hand-carved vermilion chop seals in the upper-left corner of the white sky */}
      {showIslandHud && discoveredIslandKeywords.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: '24px',
            left: '28px',
            zIndex: 20,
            display: 'flex',
            gap: '10px',
            alignItems: 'center',
            pointerEvents: 'none',
          }}
        >
          {discoveredIslandKeywords.map((kw) => {
            const label = chapter.keywords.find((k) => k.id === kw)?.text ?? kw;
            return (
              <SkyWoodcutSeal
                key={kw}
                kw={kw}
                label={label}
                justUnlocked={freshSealKw === kw}
                reducedMotion={settings.reducedMotion}
              />
            );
          })}
        </div>
      )}

      {/* Bare ink hover whisper floating directly in the upper sea mist (zero box/border) */}
      <AnimatePresence>
        {hoverLabel && !activeHotspotId && !skyWhisper && showIslandHud && (
          <motion.div
            key={hoverLabel}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 0.92, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.35 }}
            className="font-poem"
            style={{
              position: 'absolute',
              top: '26px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 22,
              padding: '8px 36px',
              background:
                'radial-gradient(ellipse at center, rgba(250, 247, 240, 0.78) 0%, rgba(250, 247, 240, 0.36) 52%, rgba(250, 247, 240, 0) 80%)',
              color: '#062963',
              fontSize: '13.5px',
              letterSpacing: '0.32em',
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            {hoverLabel}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Borderless sky whisper when clicking the boat before ready to dive */}
      <AnimatePresence>
        {skyWhisper && !activeHotspotId && showIslandHud && (
          <motion.div
            key={skyWhisper}
            data-testid="boat-hint-toast"
            initial={{ opacity: 0, y: 6, filter: 'blur(5px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, filter: 'blur(4px)' }}
            transition={{ duration: 0.55 }}
            className="font-poem"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              padding: '38px 32px 46px',
              background:
                'radial-gradient(ellipse 56% 100% at 50% 0%, rgba(250, 247, 240, 0.86) 0%, rgba(250, 247, 240, 0.45) 55%, rgba(250, 247, 240, 0) 88%)',
              display: 'flex',
              justifyContent: 'center',
              zIndex: 25,
              pointerEvents: 'none',
            }}
          >
            <span
              style={{
                fontSize: '18px',
                letterSpacing: '0.2em',
                color: '#062963',
              }}
            >
              {skyWhisper}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-canvas transparent click catcher while sky-verse is open so clicking anywhere advances smoothly */}
      {activeHotspotId && currentLine && (
        <div
          onClick={advanceDialogue}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 28,
            cursor: 'pointer',
          }}
        />
      )}

      {/* Pure Borderless Sea-Mist Calligraphic Verse (Zero Card, Zero Border, Zero Box Shadow) */}
      <AnimatePresence mode="wait">
        {activeHotspotId && currentLine && (
          <motion.div
            key={`${activeHotspotId}-${lineIndex}`}
            data-testid="dialogue-card"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, y: -6, filter: 'blur(4px)' }}
            transition={{ duration: 0.42, ease: 'easeOut' }}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '10px',
              padding: '26px 32px 54px',
              background:
                'radial-gradient(ellipse 64% 100% at 50% 0%, rgba(250, 247, 240, 0.90) 0%, rgba(250, 247, 240, 0.56) 54%, rgba(250, 247, 240, 0) 88%)',
              pointerEvents: 'none',
              zIndex: 30,
            }}
          >
            {/* Whisper-quiet voice attribution with hairline + tiny vermilion diamond */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                opacity: 0.82,
              }}
            >
              <span
                style={{
                  width: '28px',
                  height: '1px',
                  background: 'linear-gradient(to left, #0B3E8D, transparent)',
                }}
              />
              <span
                style={{
                  width: '4.5px',
                  height: '4.5px',
                  backgroundColor: PALETTE.vermilion,
                  transform: 'rotate(45deg)',
                }}
              />
              <span
                className="font-poem"
                style={{
                  fontSize: '12.5px',
                  letterSpacing: '0.32em',
                  color: '#0B3E8D',
                }}
              >
                {currentLine.speaker}
              </span>
              <span
                style={{
                  width: '28px',
                  height: '1px',
                  background: 'linear-gradient(to right, #0B3E8D, transparent)',
                }}
              />
            </div>

            {/* Character-by-character calligraphic ink verse written directly onto the white sky */}
            <SkyCalligraphyLine
              lineKey={`${activeHotspotId}-${lineIndex}`}
              text={currentLine.text}
              highlight={currentLine.highlight}
              fontSizePx={fontSizePx}
              reducedMotion={settings.reducedMotion}
            />

            {/* Silent breathing ink-dot breath indicator (zero "点击或按 Space 继续" clutter) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
              {activeLines.length > 1 ? (
                activeLines.map((_, idx) => {
                  const isCurrent = idx === lineIndex;
                  return (
                    <motion.span
                      key={idx}
                      animate={
                        isCurrent && !settings.reducedMotion
                          ? { opacity: [0.35, 0.95, 0.35], scale: [0.9, 1.2, 0.9] }
                          : { opacity: idx < lineIndex ? 0.25 : 0.4 }
                      }
                      transition={
                        isCurrent && !settings.reducedMotion
                          ? { duration: 2.0, repeat: Infinity, ease: 'easeInOut' }
                          : undefined
                      }
                      style={{
                        width: isCurrent ? '5px' : '4px',
                        height: isCurrent ? '5px' : '4px',
                        borderRadius: '50%',
                        backgroundColor: isCurrent ? PALETTE.vermilion : PALETTE.cobalt,
                      }}
                    />
                  );
                })
              ) : (
                <motion.span
                  animate={
                    settings.reducedMotion
                      ? { opacity: 0.55 }
                      : { opacity: [0.22, 0.78, 0.22], scale: [0.88, 1.18, 0.88] }
                  }
                  transition={
                    settings.reducedMotion
                      ? undefined
                      : { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
                  }
                  style={{
                    width: '5px',
                    height: '5px',
                    borderRadius: '50%',
                    backgroundColor: PALETTE.vermilion,
                  }}
                />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
