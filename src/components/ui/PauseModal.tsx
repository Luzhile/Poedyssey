import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useGameStore } from '../../store/useGameStore';
import { audioEngine } from '../../audio/AudioEngine';
import { PALETTE } from '../../theme/palette';

export function PauseModal() {
  const phase = useGameStore((s) => s.phase);
  const paused = useGameStore((s) => s.paused);
  const settings = useGameStore((s) => s.settings);
  const setPaused = useGameStore((s) => s.setPaused);
  const setPhase = useGameStore((s) => s.setPhase);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const jumpToComposing = useGameStore((s) => s.jumpToComposing);
  const resetProgress = useGameStore((s) => s.resetProgress);

  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!paused) {
      setConfirmReset(false);
    }
  }, [paused]);

  return (
    <AnimatePresence>
      {paused && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: 'rgba(255, 255, 255, 0.88)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 42,
          }}
        >
          <motion.div
            data-testid="pause-modal"
            initial={settings.reducedMotion ? false : { scale: 0.97, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.97, opacity: 0 }}
            style={{
              width: '520px',
              backgroundColor: PALETTE.paper,
              border: `1.5px solid ${PALETTE.cobalt}`,
              padding: '28px 32px',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: `8px 8px 0 ${PALETTE.mist}`,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div>
                <div style={{ fontSize: '11px', letterSpacing: '0.2em', color: PALETTE.cobalt }}>
                  航海诗集
                </div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: PALETTE.ultramarine, marginTop: '2px' }}>
                  航行暂停 · 设置
                </div>
              </div>
              <button
                onClick={() => setPaused(false)}
                style={{
                  backgroundColor: PALETTE.paper,
                  border: `1px solid ${PALETTE.cobalt}`,
                  color: PALETTE.ultramarine,
                  padding: '5px 14px',
                  fontSize: '12px',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                继续 · Esc
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', fontSize: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span id="label-reduced-motion">减少动态（关闭笔触抖动与镜头微颤）</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.reducedMotion}
                  aria-labelledby="label-reduced-motion"
                  onClick={() => updateSettings({ reducedMotion: !settings.reducedMotion })}
                  style={{
                    width: '18px',
                    height: '18px',
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: settings.reducedMotion ? PALETTE.vermilion : PALETTE.paper,
                    border: `1.5px solid ${settings.reducedMotion ? PALETTE.vermilion : PALETTE.cobalt}`,
                    cursor: 'pointer',
                    color: PALETTE.paper,
                    fontSize: '12px',
                    lineHeight: 1,
                    fontFamily: 'inherit',
                  }}
                >
                  {settings.reducedMotion ? '✓' : ''}
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span id="label-muted">静音</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.muted}
                  aria-labelledby="label-muted"
                  onClick={() => {
                    const next = !settings.muted;
                    updateSettings({ muted: next });
                    audioEngine.setMuted(next);
                  }}
                  style={{
                    width: '18px',
                    height: '18px',
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: settings.muted ? PALETTE.vermilion : PALETTE.paper,
                    border: `1.5px solid ${settings.muted ? PALETTE.vermilion : PALETTE.cobalt}`,
                    cursor: 'pointer',
                    color: PALETTE.paper,
                    fontSize: '12px',
                    lineHeight: 1,
                    fontFamily: 'inherit',
                  }}
                >
                  {settings.muted ? '✓' : ''}
                </button>
              </div>

              {(
                [
                  { key: 'musicVolume', label: '配乐音量' },
                  { key: 'ambienceVolume', label: '环境音量' },
                  { key: 'sfxVolume', label: '音效音量' },
                ] as const
              ).map(({ key, label }) => {
                const value = settings[key];
                const pct = Math.round(value * 100);
                return (
                  <div
                    key={key}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '14px',
                      opacity: settings.muted ? 0.45 : 1,
                    }}
                  >
                    <label htmlFor={`slider-${key}`} style={{ minWidth: '72px' }}>
                      {label}
                    </label>
                    <input
                      id={`slider-${key}`}
                      type="range"
                      min={0}
                      max={100}
                      value={pct}
                      disabled={settings.muted}
                      onChange={(e) => {
                        const nextVol = Number(e.target.value) / 100;
                        updateSettings({ [key]: nextVol });
                        audioEngine.applySettings({ [key]: nextVol });
                      }}
                      style={{
                        flex: 1,
                        accentColor: PALETTE.vermilion,
                        cursor: settings.muted ? 'default' : 'pointer',
                      }}
                    />
                    <span
                      style={{
                        width: '38px',
                        textAlign: 'right',
                        fontSize: '12px',
                        color: PALETTE.cobalt,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {pct}%
                    </span>
                  </div>
                );
              })}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>对话字号</span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {(['sm', 'md', 'lg'] as const).map((sz) => (
                    <button
                      key={sz}
                      onClick={() => updateSettings({ fontSize: sz })}
                      style={{
                        padding: '4px 10px',
                        border: `1px solid ${settings.fontSize === sz ? PALETTE.vermilion : PALETTE.cobalt}`,
                        backgroundColor: settings.fontSize === sz ? PALETTE.vermilion : PALETTE.paper,
                        color: settings.fontSize === sz ? PALETTE.paper : PALETTE.ultramarine,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                      }}
                    >
                      {sz === 'sm' ? '小' : sz === 'md' ? '中' : '大'}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ fontSize: '12px', color: PALETTE.cobalt }}>
                已收录的诗作与导出诗签请前往海图页《航海诗集》查看。
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '6px', paddingTop: '14px', borderTop: `1px solid ${PALETTE.mist}` }}>
                {phase !== 'CHART' && (
                  <button
                    data-testid="pause-return-chart"
                    onClick={() => {
                      setPaused(false);
                      audioEngine.playSfx('page');
                      setPhase('CHART');
                    }}
                    style={{
                      flex: 1,
                      padding: '8px',
                      border: `1px solid ${PALETTE.cobalt}`,
                      backgroundColor: PALETTE.paper,
                      color: PALETTE.ultramarine,
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    返回海图
                  </button>
                )}
                <button
                  type="button"
                  data-testid="pause-jump-composing"
                  onClick={() => {
                    audioEngine.playSfx('page');
                    jumpToComposing();
                  }}
                  style={{
                    flex: 1,
                    padding: '8px',
                    border: `1px solid ${PALETTE.vermilion}`,
                    backgroundColor: PALETTE.paper,
                    color: PALETTE.vermilion,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  {phase === 'COMPOSING' ? '重玩写诗页' : '直达写诗页'}
                </button>
                <button
                  data-testid="pause-return-title"
                  onClick={() => {
                    setPaused(false);
                    setPhase('TITLE');
                  }}
                  style={{
                    flex: 1,
                    padding: '8px',
                    border: `1px solid ${PALETTE.cobalt}`,
                    backgroundColor: PALETTE.paper,
                    color: PALETTE.ultramarine,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  返回封面
                </button>
                {!confirmReset ? (
                  <button
                    data-testid="pause-reset-btn"
                    onClick={() => setConfirmReset(true)}
                    style={{
                      padding: '8px 14px',
                      border: `1px solid ${PALETTE.vermilion}`,
                      backgroundColor: PALETTE.paper,
                      color: PALETTE.vermilion,
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    重置进度
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      data-testid="pause-confirm-reset"
                      onClick={() => {
                        resetProgress();
                        setConfirmReset(false);
                        setPaused(false);
                      }}
                      style={{
                        padding: '8px 12px',
                        border: 'none',
                        backgroundColor: PALETTE.vermilion,
                        color: PALETTE.paper,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                      }}
                    >
                      确认清空？
                    </button>
                    <button
                      onClick={() => setConfirmReset(false)}
                      style={{
                        padding: '8px 10px',
                        border: `1px solid ${PALETTE.cobalt}`,
                        backgroundColor: PALETTE.paper,
                        color: PALETTE.ultramarine,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                      }}
                    >
                      取消
                    </button>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
