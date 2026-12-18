import React, { useEffect, useState } from 'react';
import { useGameStore } from '../../store/useGameStore';
import { audioEngine } from '../../audio/AudioEngine';
import { PALETTE } from '../../theme/palette';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class SceneErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-white p-8 text-center" style={{ color: PALETTE.ultramarine }}>
          <div className="max-w-md border p-6" style={{ borderColor: PALETTE.cobalt }}>
            <h2 className="mb-2 text-xl font-semibold">航线临时中断</h2>
            <p className="mb-4 text-sm opacity-80">{this.state.message || '渲染上下文发生异常'}</p>
            <button
              onClick={() => window.location.reload()}
              className="border px-5 py-2 text-sm transition hover:opacity-80"
              style={{ borderColor: PALETTE.vermilion, color: PALETTE.vermilion }}
            >
              重新载入海图
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function checkWebGL2(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    return !!(window.WebGL2RenderingContext && canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

export function ViewportShell({ children }: { children: React.ReactNode }) {
  const phase = useGameStore((s) => s.phase);
  const paused = useGameStore((s) => s.paused);
  const auditMode = useGameStore((s) => s.auditMode);
  const settings = useGameStore((s) => s.settings);
  const togglePaused = useGameStore((s) => s.togglePaused);
  const jumpToComposing = useGameStore((s) => s.jumpToComposing);

  const [hasWebGL2] = useState(() => checkWebGL2());
  const [isMobileOrPortrait, setIsMobileOrPortrait] = useState(false);

  useEffect(() => {
    const checkViewport = () => {
      const narrow = window.innerWidth < 720;
      const portrait = window.innerHeight > window.innerWidth * 1.05;
      setIsMobileOrPortrait(narrow || portrait);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        togglePaused();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePaused]);

  // Wake Web Audio on first user click or key press in any phase
  useEffect(() => {
    const wakeAudio = () => {
      audioEngine.ensureStarted(settings, phase);
    };
    window.addEventListener('pointerdown', wakeAudio, { capture: true });
    window.addEventListener('keydown', wakeAudio, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', wakeAudio, { capture: true });
      window.removeEventListener('keydown', wakeAudio, { capture: true });
    };
  }, [phase, settings]);

  // Keep music, ambience, pause ducking, and bus volumes synchronized
  useEffect(() => {
    if (audioEngine.isInitialized()) {
      audioEngine.setPhase(phase);
    }
  }, [phase]);

  useEffect(() => {
    if (audioEngine.isInitialized()) {
      audioEngine.setPaused(paused);
    }
  }, [paused]);

  useEffect(() => {
    if (audioEngine.isInitialized()) {
      audioEngine.applySettings(settings);
    }
  }, [settings]);

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: PALETTE.paper,
      }}
    >
      {/* Full-Bleed Print Stage */}
      <div
        id="poedyssey-stage"
        style={{
          position: 'relative',
          width: '100vw',
          height: '100vh',
          overflow: 'hidden',
          backgroundColor: PALETTE.paper,
          containerType: 'inline-size',
        }}
      >
        {!hasWebGL2 ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              padding: '32px',
              textAlign: 'center',
              color: PALETTE.ultramarine,
            }}
          >
            <h1 style={{ fontSize: '28px', marginBottom: '12px' }}>《Poedyssey · 红帆诗航》</h1>
            <p style={{ maxWidth: '480px', lineHeight: 1.8 }}>
              当前浏览器未启用 WebGL2，无法呈现海面版画与水下蓝图。请使用桌面端最新版 Chrome、Edge、Firefox 或 Safari 打开。
            </p>
          </div>
        ) : isMobileOrPortrait && !auditMode ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              padding: '28px',
              textAlign: 'center',
              color: PALETTE.ultramarine,
            }}
          >
            <svg width="64" height="64" viewBox="0 0 64 64" style={{ marginBottom: '16px' }}>
              <path d="M32 6 L48 44 L32 38 Z" fill={PALETTE.vermilion} />
              <path d="M30 12 L18 40 L30 37 Z" fill={PALETTE.vermilionDark} />
              <path d="M12 46 Q32 54 52 46 L46 54 L18 54 Z" fill={PALETTE.vermilion} />
            </svg>
            <h2 style={{ fontSize: '20px', margin: '0 0 8px' }}>请在电脑上启航</h2>
            <p style={{ fontSize: '14px', color: PALETTE.cobalt, maxWidth: '300px', lineHeight: 1.7 }}>
              本作针对 16:9 桌面横屏与键盘鼠标交互设计，请移步桌面浏览器或将设备横置。
            </p>
          </div>
        ) : (
          <SceneErrorBoundary>
            {children}

            {/* Minimal top-right shortcut jump & pause trigger (hidden during TITLE, PROLOGUE, & auditMode) */}
            {phase !== 'TITLE' && phase !== 'PROLOGUE' && !paused && !auditMode && (
              <div
                style={{
                  position: 'absolute',
                  top: '18px',
                  right: '20px',
                  zIndex: 40,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                {phase !== 'COMPOSING' && (
                  <button
                    type="button"
                    data-testid="shortcut-jump-composing"
                    title="跳过前面场景，直接进入写诗页"
                    onClick={() => {
                      audioEngine.playSfx('page');
                      jumpToComposing();
                    }}
                    style={{
                      background: 'rgba(255,255,255,0.88)',
                      border: `1px solid ${PALETTE.vermilion}`,
                      color: PALETTE.vermilion,
                      padding: '6px 12px',
                      fontSize: '12px',
                      letterSpacing: '0.12em',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    跳至写诗页
                  </button>
                )}
                <button
                  aria-label="暂停菜单 (Esc)"
                  title="海图集 / 设置 (Esc)"
                  onClick={() => togglePaused()}
                  style={{
                    background: 'rgba(255,255,255,0.88)',
                    border: `1px solid ${PALETTE.cobalt}`,
                    color: PALETTE.ultramarine,
                    padding: '6px 12px',
                    fontSize: '12px',
                    letterSpacing: '0.12em',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  手记 · Esc
                </button>
              </div>
            )}

            {/* 4% Warm Watercolor Paper Grain Overlay (suppressed during ?audit=1) */}
            {!auditMode && <div className="paper-grain-overlay" />}
          </SceneErrorBoundary>
        )}
      </div>
    </div>
  );
}
