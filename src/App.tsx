import { useGameStore } from './store/useGameStore';
import { ViewportShell } from './components/ui/ViewportShell';
import { TitleScene } from './components/ui/TitleScene';
import { ChartScene } from './components/ui/ChartScene';
import { PauseModal } from './components/ui/PauseModal';
import { DivePlungeVeil } from './components/ui/DivePlungeVeil';
import { SailingScene } from './components/scenes/SailingScene';
import { UnderwaterScene } from './components/scenes/UnderwaterScene';
import { ComposingScene } from './components/scenes/ComposingScene';

export function App() {
  const phase = useGameStore((s) => s.phase);

  return (
    <ViewportShell>
      {phase === 'TITLE' && <TitleScene />}
      {phase === 'CHART' && <ChartScene />}
      {(phase === 'PROLOGUE' ||
        phase === 'SAILING' ||
        phase === 'CROSSING' ||
        phase === 'ISLAND' ||
        phase === 'TRANSFORM') && <SailingScene />}
      {(phase === 'UNDERWATER' || phase === 'SURFACING') && <UnderwaterScene />}
      {phase === 'COMPOSING' && <ComposingScene />}

      <DivePlungeVeil />
      <PauseModal />
    </ViewportShell>
  );
}

export default App;
