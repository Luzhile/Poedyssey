import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { motion } from 'framer-motion';
import { useGameStore } from '../../store/useGameStore';
import { audioEngine } from '../../audio/AudioEngine';
import { PALETTE } from '../../theme/palette';
import { createOceanNormalMaterial, createOceanPrintMaterial } from '../../shaders/OceanPrintShader';
import { ProceduralBoat } from '../three/ProceduralBoat';
import { PainterlyMoebiusComposer } from '../three/PainterlyMoebiusComposer';

function TitleSeaWorld({ reducedMotion }: { reducedMotion: boolean }) {
  const oceanMat = useMemo(() => createOceanPrintMaterial(), []);
  const oceanNormalMat = useMemo(() => createOceanNormalMaterial(), []);
  const boatRef = useRef<THREE.Group>(null);

  useEffect(() => {
    oceanMat.uniforms.uBoatPos.value.set(4.1, 0, 6.2);
    oceanMat.uniforms.uBoatDir.value.set(-0.34, -0.94).normalize();
    oceanMat.uniforms.uIslandPos.value.set(-140, -140);
    oceanMat.uniforms.uWindWallRadius.value = 1.0;

    oceanNormalMat.uniforms.uIslandPos.value.set(-140, -140);
    oceanNormalMat.uniforms.uWindWallRadius.value = 1.0;
    return () => {
      oceanMat.dispose();
      oceanNormalMat.dispose();
    };
  }, [oceanMat, oceanNormalMat]);

  useFrame(({ clock }) => {
    const t = reducedMotion ? 0 : clock.getElapsedTime();
    oceanMat.uniforms.uTime.value = t;
    oceanMat.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;
    oceanNormalMat.uniforms.uTime.value = t;
    oceanNormalMat.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;
    if (boatRef.current) {
      boatRef.current.position.y = 0.1 + Math.sin(t * 1.45) * 0.12;
      boatRef.current.rotation.z = Math.sin(t * 1.1) * 0.04;
      boatRef.current.rotation.x = Math.cos(t * 0.9) * 0.025;
    }
  });

  return (
    <>
      <color attach="background" args={[PALETTE.paper]} />

      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, -28]}
        material={oceanMat}
        userData={{ customNormalMaterial: oceanNormalMat }}
      >
        <planeGeometry args={[200, 180, 96, 96]} />
      </mesh>

      <group ref={boatRef} position={[4.1, 0.1, 6.2]} rotation={[0, 0.35, 0]}>
        <ProceduralBoat sailBillow={0.45} reducedMotion={reducedMotion} />
      </group>

      <PainterlyMoebiusComposer
        mode="surface"
        painterlyBlend={0.84}
        hatchStrength={0.34}
        outlineStrength={0.8}
      />
    </>
  );
}

export function TitleScene() {
  const prologueSeen = useGameStore((s) => s.prologueSeen);
  const completedChapters = useGameStore((s) => s.completedChapters);
  const activeVoyagePhase = useGameStore((s) => s.activeVoyagePhase);
  const settings = useGameStore((s) => s.settings);
  const setPhase = useGameStore((s) => s.setPhase);
  const resumeVoyage = useGameStore((s) => s.resumeVoyage);
  const jumpToComposing = useGameStore((s) => s.jumpToComposing);

  const handleJumpComposing = () => {
    audioEngine.ensureStarted(settings, 'COMPOSING');
    audioEngine.playSfx('open');
    jumpToComposing();
  };

  const handleOpenChart = () => {
    audioEngine.ensureStarted(settings, 'CHART');
    audioEngine.playSfx('open');
    setPhase('CHART');
  };

  const handleStartFresh = () => {
    audioEngine.ensureStarted(settings, 'PROLOGUE');
    audioEngine.playSfx('open');
    setPhase('PROLOGUE');
  };

  const handleResumeVoyage = () => {
    audioEngine.ensureStarted(settings, activeVoyagePhase ?? 'CHART');
    audioEngine.playSfx('open');
    resumeVoyage();
  };

  const hasMidVoyage = activeVoyagePhase !== null;
  const hasSavedHistory = prologueSeen || completedChapters.length > 0;

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        backgroundColor: PALETTE.paper,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        overflow: 'hidden',
      }}
    >
      {/* Top 42% pure white silkscreen negative space + title lockup */}
      <div
        style={{
          paddingTop: '7%',
          paddingLeft: '8%',
          paddingRight: '8%',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          zIndex: 2,
        }}
      >
        <motion.div
          initial={settings.reducedMotion ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8 }}
        >
          <div
            style={{
              fontSize: '12px',
              letterSpacing: '0.28em',
              color: PALETTE.cobalt,
              marginBottom: '12px',
            }}
          >
            海上意象考古 · 红帆航记
          </div>
          <h1
            style={{
              margin: 0,
              fontSize: 'clamp(34px, 4.4vw, 56px)',
              fontWeight: 700,
              letterSpacing: '0.08em',
              color: PALETTE.ultramarine,
              lineHeight: 1.15,
            }}
          >
            红帆诗航
          </h1>
          <div
            style={{
              marginTop: '6px',
              fontSize: 'clamp(14px, 1.5vw, 20px)',
              letterSpacing: '0.24em',
              color: PALETTE.cobalt,
            }}
          >
            POEDYSSEY
          </div>
        </motion.div>

        <motion.div
          initial={settings.reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.9, delay: 0.25 }}
          style={{ textAlign: 'right', paddingTop: '14px' }}
        >
          <p
            style={{
              margin: '0 0 20px',
              fontSize: '14px',
              lineHeight: 1.9,
              color: PALETTE.ultramarine,
              maxWidth: '300px',
            }}
          >
            黑帆报丧，白帆报喜。
            <br />
            红帆什么也不汇报——
            <br />
            它只替散落海上的诗稿，在风里占一个位置。
          </p>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
            <button
              type="button"
              data-testid="title-jump-composing"
              onClick={handleJumpComposing}
              style={{
                backgroundColor: PALETTE.paper,
                color: PALETTE.vermilion,
                border: `1.5px solid ${PALETTE.vermilion}`,
                padding: '12px 20px',
                fontSize: '14px',
                letterSpacing: '0.14em',
                fontFamily: 'inherit',
                cursor: 'pointer',
              }}
            >
              直达写诗页
            </button>
            {hasMidVoyage && (
              <button
                data-testid="view-chart-button"
                onClick={handleOpenChart}
                style={{
                  backgroundColor: PALETTE.paper,
                  color: PALETTE.ultramarine,
                  border: `1.5px solid ${PALETTE.cobalt}`,
                  padding: '12px 22px',
                  fontSize: '14px',
                  letterSpacing: '0.16em',
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                }}
              >
                查看海图
              </button>
            )}
            <button
              data-testid="embark-button"
              onClick={
                hasMidVoyage
                  ? handleResumeVoyage
                  : hasSavedHistory
                    ? handleOpenChart
                    : handleStartFresh
              }
              style={{
                backgroundColor: PALETTE.vermilion,
                color: PALETTE.paper,
                border: 'none',
                padding: '12px 32px',
                fontSize: '15px',
                letterSpacing: '0.24em',
                fontFamily: 'inherit',
                cursor: 'pointer',
                boxShadow: `4px 4px 0 ${PALETTE.vermilionDark}`,
              }}
            >
              {hasMidVoyage ? '继续航程' : hasSavedHistory ? '展开海图' : '点击启航'}
            </button>
          </div>
        </motion.div>
      </div>

      {/* Bottom 58% live Painterly + Moebius WebGL sea & bobbing sailboat */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '58%',
          overflow: 'hidden',
        }}
      >
        <Canvas
          camera={{ fov: 30, near: 0.5, far: 220, position: [1.0, 4.1, 19.5] }}
          dpr={[1, 1.5]}
          gl={{
            antialias: true,
            toneMapping: THREE.NoToneMapping,
            outputColorSpace: THREE.SRGBColorSpace,
            preserveDrawingBuffer: true,
          }}
          onCreated={({ camera }) => {
            camera.lookAt(-0.5, 0.9, -18);
          }}
        >
          <TitleSeaWorld reducedMotion={settings.reducedMotion} />
        </Canvas>
      </div>
    </div>
  );
}
