import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { GamePhase, KeywordId } from '../types/chapter';

export interface ArchivedPoem {
  chapterId: string;
  title: string;
  lines: string[];
  lawName: string;
  completedAt: string;
}

export interface GameSettings {
  reducedMotion: boolean;
  fontSize: 'sm' | 'md' | 'lg';
  muted: boolean;
  musicVolume: number;
  ambienceVolume: number;
  sfxVolume: number;
}

export type DiveTransitionStage = 'idle' | 'submerging' | 'emerging';

interface GameState {
  phase: GamePhase;
  activeVoyagePhase: GamePhase | null;
  pendingCircleChapterId: string | null;
  diveStage: DiveTransitionStage;
  paused: boolean;
  prologueSeen: boolean;
  chapterId: string;
  visitedHotspots: string[];
  unlockedKeywords: KeywordId[];
  scannedAnomalies: string[];
  axisRevealed: boolean;
  stampedKeywords: KeywordId[];
  completedChapters: string[];
  poemArchive: ArchivedPoem[];
  settings: GameSettings;
  auditMode: boolean;

  setPhase: (phase: GamePhase) => void;
  setDiveStage: (stage: DiveTransitionStage) => void;
  setPaused: (paused: boolean) => void;
  togglePaused: () => void;
  markPrologueSeen: () => void;
  visitHotspot: (id: string) => void;
  unlockKeyword: (kw: KeywordId) => void;
  scanAnomaly: (id: string) => void;
  revealAxis: () => void;
  stampKeyword: (kw: KeywordId) => void;
  archivePoem: (poem: ArchivedPoem) => void;
  completeCircle: (chapterId: string) => void;
  startChapter: (chapterId: string) => void;
  enterChapter: (chapterId: string) => void;
  resumeVoyage: () => void;
  replayChapter: () => void;
  jumpToComposing: () => void;
  resetProgress: () => void;
  updateSettings: (partial: Partial<GameSettings>) => void;
}

const getInitialReducedMotion = (): boolean => {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
};

const getQueryFlags = (): { phaseOverride: GamePhase | null; auditMode: boolean } => {
  if (typeof window === 'undefined') return { phaseOverride: null, auditMode: false };
  const params = new URLSearchParams(window.location.search);
  const rawPhase = params.get('phase') as GamePhase | null;
  const validPhases: GamePhase[] = [
    'TITLE',
    'PROLOGUE',
    'CHART',
    'SAILING',
    'CROSSING',
    'ISLAND',
    'TRANSFORM',
    'UNDERWATER',
    'SURFACING',
    'COMPOSING',
  ];
  const phaseOverride = rawPhase && validPhases.includes(rawPhase) ? rawPhase : null;
  const auditMode = params.get('audit') === '1';
  return { phaseOverride, auditMode };
};

function toStableVoyagePhase(phase: GamePhase): GamePhase | null {
  if (phase === 'CROSSING' || phase === 'SAILING') return 'SAILING';
  if (phase === 'TRANSFORM' || phase === 'ISLAND') return 'ISLAND';
  if (phase === 'SURFACING' || phase === 'UNDERWATER') return 'UNDERWATER';
  if (phase === 'COMPOSING') return 'COMPOSING';
  return null;
}

const queryFlags = getQueryFlags();

export const useGameStore = create<GameState>()(
  persist(
    (set, get) => ({
      phase: queryFlags.phaseOverride ?? 'TITLE',
      activeVoyagePhase: queryFlags.phaseOverride
        ? toStableVoyagePhase(queryFlags.phaseOverride)
        : null,
      pendingCircleChapterId: null,
      diveStage: 'idle',
      paused: false,
      prologueSeen: false,
      chapterId: 'island_of_wind',
      visitedHotspots: [],
      unlockedKeywords: [],
      scannedAnomalies: [],
      axisRevealed: false,
      stampedKeywords: [],
      completedChapters: [],
      poemArchive: [],
      settings: {
        reducedMotion: getInitialReducedMotion(),
        fontSize: 'md',
        muted: false,
        musicVolume: 0.72,
        ambienceVolume: 0.62,
        sfxVolume: 0.86,
      },
      auditMode: queryFlags.auditMode,

      setPhase: (phase) =>
        set((s) => {
          const voyage = toStableVoyagePhase(phase);
          const clearDive = phase !== 'TRANSFORM' && phase !== 'UNDERWATER';
          return {
            phase,
            activeVoyagePhase: voyage ?? s.activeVoyagePhase,
            ...(clearDive ? { diveStage: 'idle' as const } : {}),
          };
        }),
      setDiveStage: (diveStage) => set({ diveStage }),
      setPaused: (paused) => set({ paused }),
      togglePaused: () =>
        set((s) => {
          if (s.phase === 'TITLE') return s;
          return { paused: !s.paused };
        }),
      markPrologueSeen: () => set({ prologueSeen: true }),
      visitHotspot: (id) =>
        set((s) =>
          s.visitedHotspots.includes(id)
            ? s
            : { visitedHotspots: [...s.visitedHotspots, id] }
        ),
      unlockKeyword: (kw) =>
        set((s) =>
          s.unlockedKeywords.includes(kw)
            ? s
            : { unlockedKeywords: [...s.unlockedKeywords, kw] }
        ),
      scanAnomaly: (id) =>
        set((s) =>
          s.scannedAnomalies.includes(id)
            ? s
            : { scannedAnomalies: [...s.scannedAnomalies, id] }
        ),
      revealAxis: () =>
        set((s) => ({
          axisRevealed: true,
          unlockedKeywords: s.unlockedKeywords.includes('pingtang')
            ? s.unlockedKeywords
            : [...s.unlockedKeywords, 'pingtang'],
        })),
      stampKeyword: (kw) =>
        set((s) =>
          s.stampedKeywords.includes(kw)
            ? s
            : { stampedKeywords: [...s.stampedKeywords, kw] }
        ),
      archivePoem: (poem) =>
        set((s) => {
          const exists = s.poemArchive.some((p) => p.chapterId === poem.chapterId);
          const poemArchive = exists
            ? s.poemArchive.map((p) => (p.chapterId === poem.chapterId ? poem : p))
            : [...s.poemArchive, poem];
          const alreadyCompleted = s.completedChapters.includes(poem.chapterId);
          return {
            poemArchive,
            pendingCircleChapterId: alreadyCompleted ? null : poem.chapterId,
            phase: 'CHART',
            activeVoyagePhase: null,
          };
        }),
      completeCircle: (chapterId) =>
        set((s) => ({
          completedChapters: s.completedChapters.includes(chapterId)
            ? s.completedChapters
            : [...s.completedChapters, chapterId],
          pendingCircleChapterId:
            s.pendingCircleChapterId === chapterId ? null : s.pendingCircleChapterId,
        })),
      startChapter: (chapterId) =>
        set({
          chapterId,
          phase: 'SAILING',
          activeVoyagePhase: 'SAILING',
          paused: false,
          visitedHotspots: [],
          unlockedKeywords: [],
          scannedAnomalies: [],
          axisRevealed: false,
          stampedKeywords: [],
        }),
      enterChapter: (chapterId) => {
        const s = get();
        if (
          s.chapterId === chapterId &&
          s.activeVoyagePhase &&
          !s.completedChapters.includes(chapterId)
        ) {
          set({ phase: s.activeVoyagePhase, paused: false });
          return;
        }
        s.startChapter(chapterId);
      },
      resumeVoyage: () => {
        const s = get();
        set({
          phase: s.activeVoyagePhase ?? 'CHART',
          paused: false,
        });
      },
      replayChapter: () => {
        const cid = get().chapterId;
        set({
          chapterId: cid,
          phase: 'SAILING',
          activeVoyagePhase: 'SAILING',
          paused: false,
          visitedHotspots: [],
          unlockedKeywords: [],
          scannedAnomalies: [],
          axisRevealed: false,
          stampedKeywords: [],
        });
      },
      jumpToComposing: () =>
        set({
          phase: 'COMPOSING',
          activeVoyagePhase: 'COMPOSING',
          paused: false,
          unlockedKeywords: ['linli', 'shuzhi', 'pingtang'],
          axisRevealed: true,
          stampedKeywords: [],
        }),
      resetProgress: () =>
        set({
          phase: 'TITLE',
          activeVoyagePhase: null,
          pendingCircleChapterId: null,
          diveStage: 'idle',
          paused: false,
          prologueSeen: false,
          chapterId: 'island_of_wind',
          visitedHotspots: [],
          unlockedKeywords: [],
          scannedAnomalies: [],
          axisRevealed: false,
          stampedKeywords: [],
          completedChapters: [],
          poemArchive: [],
        }),
      updateSettings: (partial) =>
        set((s) => ({ settings: { ...s.settings, ...partial } })),
    }),
    {
      name: 'poedyssey-save-v1',
      partialize: (state) => ({
        phase: toStableVoyagePhase(state.phase) ?? state.phase,
        activeVoyagePhase: state.activeVoyagePhase,
        pendingCircleChapterId: state.pendingCircleChapterId,
        prologueSeen: state.prologueSeen,
        chapterId: state.chapterId,
        visitedHotspots: state.visitedHotspots,
        unlockedKeywords: state.unlockedKeywords,
        scannedAnomalies: state.scannedAnomalies,
        axisRevealed: state.axisRevealed,
        stampedKeywords: state.stampedKeywords,
        completedChapters: state.completedChapters,
        poemArchive: state.poemArchive,
        settings: state.settings,
      }),
      merge: (persisted, current) => {
        const persistedState = persisted as Partial<GameState>;
        const merged: GameState = {
          ...current,
          ...persistedState,
          settings: {
            ...current.settings,
            ...(persistedState.settings ?? {}),
          },
          activeVoyagePhase:
            persistedState.activeVoyagePhase !== undefined
              ? persistedState.activeVoyagePhase
              : toStableVoyagePhase(persistedState.phase ?? current.phase),
        };
        // Respect explicit URL phase override for testing/audits
        if (queryFlags.phaseOverride) {
          merged.phase = queryFlags.phaseOverride;
          merged.activeVoyagePhase = toStableVoyagePhase(queryFlags.phaseOverride);
          if (queryFlags.phaseOverride === 'COMPOSING') {
            merged.unlockedKeywords = ['linli', 'shuzhi', 'pingtang'];
            merged.axisRevealed = true;
          }
          if (queryFlags.phaseOverride === 'ISLAND') {
            merged.unlockedKeywords = [];
          }
        }
        merged.auditMode = queryFlags.auditMode;
        return merged;
      },
    }
  )
);
