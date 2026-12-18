import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { motion, AnimatePresence } from 'framer-motion';
import windIslandData from '../../data/windIsland.json';
import { useGameStore } from '../../store/useGameStore';
import { audioEngine, type SfxId } from '../../audio/AudioEngine';
import { createSonarRingMaterial } from '../../shaders/UnderwaterInvertShader';
import { createAscentColumnMaterial } from '../../shaders/UnderwaterEcosystemShaders';
import { ProceduralSub } from '../three/ProceduralSub';
import { UnderwaterEcosystem } from '../three/UnderwaterEcosystem';
import { PainterlyMoebiusComposer } from '../three/PainterlyMoebiusComposer';
import { SurfacingPoemCinematic } from '../ui/SurfacingPoemCinematic';
import type { ChapterConfig } from '../../types/chapter';

const chapter = windIslandData as ChapterConfig;

const ANOMALY_SFX: Record<string, SfxId> = {
  bubbles: 'bubbles',
  fish_layers: 'fish',
  wreck: 'wreck',
};

const SONAR_MAX_RADIUS = 5.4;

const ANOMALY_POSITIONS: Record<string, { x: number; y: number }> = {
  fish_layers: { x: -10.2, y: -0.75 },
  bubbles: { x: -2.4, y: -3.2 },
  wreck: { x: 4.2, y: -2.55 },
};

function seededMote(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const DIVE_ENTRY_DURATION = 1.65;

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

/**
 * 3D translucent bubble plume trailing behind the red submarine as it breaks
 * through the sunlit ocean surface and pulls out to cruising depth.
 */
function DiveEntryBubbles({
  active,
  elapsedRef,
}: {
  active: boolean;
  elapsedRef: React.MutableRefObject<number>;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const seeds = useMemo(
    () =>
      Array.from({ length: 42 }, (_, i) => ({
        spawnT: seededMote(i * 2.3) * 0.85,
        offX: (seededMote(i * 4.7) - 0.5) * 1.4,
        offY: (seededMote(i * 6.1) - 0.5) * 0.9,
        offZ: (seededMote(i * 8.9) - 0.5) * 1.2,
        driftX: 0.45 + seededMote(i * 11.7) * 0.95,
        riseY: 0.75 + seededMote(i * 13.3) * 1.25,
        size: 0.055 + seededMote(i * 17.1) * 0.105,
        life: 1.4 + seededMote(i * 19.7) * 1.1,
      })),
    []
  );

  useFrame(() => {
    if (!meshRef.current) return;
    const t = elapsedRef.current;
    if (!active || t > 3.2) {
      meshRef.current.visible = false;
      return;
    }
    meshRef.current.visible = true;

    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i];
      const age = t - s.spawnT;
      if (age <= 0 || age >= s.life) {
        dummy.scale.setScalar(0.0001);
        dummy.position.set(0, 20, 0);
        dummy.updateMatrix();
        meshRef.current.setMatrixAt(i, dummy.matrix);
        continue;
      }

      const lifeP = age / s.life;
      const spawnP = easeOutCubic(s.spawnT / DIVE_ENTRY_DURATION);
      const originX = THREE.MathUtils.lerp(-8.8, -7.2, spawnP) + s.offX;
      const originY = THREE.MathUtils.lerp(4.0, -2.2, spawnP) + s.offY;
      const originZ = 0.8 + s.offZ;

      // Subtle lateral drift foreshadowing the island's horizontal gas-gravity law
      const px = originX - age * s.driftX * (0.35 + 0.65 * spawnP);
      const py = originY + age * s.riseY * (1.0 - 0.45 * lifeP);
      const scale = s.size * Math.sin(lifeP * Math.PI) * 1.15;

      dummy.position.set(px, py, originZ);
      dummy.scale.setScalar(Math.max(0.001, scale));
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  if (!active) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, 42]}
      frustumCulled={false}
      userData={{ skipNormalPass: true }}
    >
      <sphereGeometry args={[1, 10, 10]} />
      <meshBasicMaterial color="#DDF6FF" transparent opacity={0.62} depthWrite={false} />
    </instancedMesh>
  );
}

/**
 * Purely diegetic sunlit underwater ascent column on the left (zero red UI rings)
 */
function DiegeticAscentColumn({ reducedMotion }: { reducedMotion: boolean }) {
  const columnMat = useMemo(() => createAscentColumnMaterial(), []);
  const motesRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const moteSeeds = useMemo(
    () =>
      Array.from({ length: 24 }, (_, i) => ({
        x: (seededMote(i * 3.1) - 0.5) * 2.1,
        yOffset: seededMote(i * 5.7),
        z: (seededMote(i * 7.9) - 0.5) * 0.9,
        speed: 0.14 + seededMote(i * 11.3) * 0.12,
        size: 0.032 + seededMote(i * 13.7) * 0.036,
      })),
    []
  );

  useEffect(() => {
    return () => {
      columnMat.dispose();
    };
  }, [columnMat]);

  useFrame(({ clock }) => {
    const t = reducedMotion ? 0 : clock.getElapsedTime();
    columnMat.uniforms.uTime.value = t;
    columnMat.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;

    if (motesRef.current) {
      for (let i = 0; i < moteSeeds.length; i++) {
        const m = moteSeeds[i];
        const p = (m.yOffset + t * m.speed) % 1.0;
        const py = THREE.MathUtils.lerp(-4.6, 5.2, p);
        const px = m.x + Math.sin(t * 1.4 + i) * 0.14;
        dummy.position.set(px, py, m.z);
        dummy.scale.setScalar(m.size * Math.sin(p * Math.PI));
        dummy.updateMatrix();
        motesRef.current.setMatrixAt(i, dummy.matrix);
      }
      motesRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group position={[-14.2, 0.2, 0.45]} userData={{ skipNormalPass: true }}>
      <mesh material={columnMat}>
        <planeGeometry args={[3.4, 11.5]} />
      </mesh>
      <mesh material={columnMat} rotation={[0, 0.35, 0]}>
        <planeGeometry args={[2.2, 11.5]} />
      </mesh>
      <instancedMesh ref={motesRef} args={[undefined, undefined, 24]} frustumCulled={false}>
        <circleGeometry args={[1, 8]} />
        <meshBasicMaterial color="#F2FCFF" transparent opacity={0.78} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

function UnderwaterWorld({
  detectedAnomalies,
  onDetectAnomaly,
  onInspectAnomaly,
  onRevealEpiphany,
  onShowSubtitle,
  onClearInitialCue,
  sonarTriggerRef,
}: {
  detectedAnomalies: string[];
  onDetectAnomaly: (id: string) => void;
  onInspectAnomaly: (id: string) => void;
  onRevealEpiphany: () => void;
  onShowSubtitle: (text: string, durationMs?: number) => void;
  onClearInitialCue: () => void;
  sonarTriggerRef: React.MutableRefObject<() => void>;
}) {
  const phase = useGameStore((s) => s.phase);
  const paused = useGameStore((s) => s.paused);
  const auditMode = useGameStore((s) => s.auditMode);
  const scannedAnomalies = useGameStore((s) => s.scannedAnomalies);
  const axisRevealed = useGameStore((s) => s.axisRevealed);
  const reducedMotion = useGameStore((s) => s.settings.reducedMotion);
  const setPhase = useGameStore((s) => s.setPhase);
  const setDiveStage = useGameStore((s) => s.setDiveStage);

  const sonarMat = useMemo(() => createSonarRingMaterial(), []);

  const arrivedFromDive = useRef(
    useGameStore.getState().diveStage === 'submerging' && !auditMode
  );
  const playDiveArc = useRef(arrivedFromDive.current && !reducedMotion);
  const diveEntryElapsedRef = useRef(0);
  const diveEntryDoneRef = useRef(!playDiveArc.current);
  const readyFramesRef = useRef(0);
  const emergenceSignaledRef = useRef(false);

  const subGroupRef = useRef<THREE.Group>(null);
  const sonarMeshRef = useRef<THREE.Mesh>(null);
  const subX = useRef(playDiveArc.current ? -8.8 : -7.2);
  const subY = useRef(playDiveArc.current ? 4.0 : -2.2);
  const subPitchRef = useRef(playDiveArc.current ? -0.56 : 0);
  const velX = useRef(0);
  const facing = useRef<1 | -1>(1);
  const cruiseTargetX = useRef<number | null>(null);
  const keys = useRef<Record<string, boolean>>({});
  const sonarState = useRef({
    active: false,
    progress: 0,
    originX: -7.2,
    lastFiredAt: -10,
  });
  const surfacingStarted = useRef(false);
  const lastLateralWhisperAt = useRef(-10);

  useEffect(() => {
    return () => {
      sonarMat.dispose();
    };
  }, [sonarMat]);

  useEffect(() => {
    if (paused || phase !== 'SURFACING') {
      surfacingStarted.current = false;
    }
  }, [paused, phase]);

  const fireSonar = () => {
    if (paused || phase !== 'UNDERWATER') return;
    const now = performance.now() / 1000;
    if (now - sonarState.current.lastFiredAt < 1.25) return;
    onClearInitialCue();
    sonarState.current = {
      active: true,
      progress: 0.01,
      originX: subX.current + facing.current * 1.1,
      lastFiredAt: now,
    };
    audioEngine.playSfx('ping');
  };

  sonarTriggerRef.current = fireSonar;

  const handleProbeCenter = () => {
    if (paused || phase !== 'UNDERWATER' || axisRevealed) return;
    if (scannedAnomalies.length < chapter.underwater.revealRequires) return;
    onClearInitialCue();
    if (Math.abs(subX.current) <= 5.8) {
      fireSonar();
      onRevealEpiphany();
    } else {
      cruiseTargetX.current = 0;
    }
  };

  const triggerLateralWhisper = () => {
    const now = performance.now() / 1000;
    if (now - lastLateralWhisperAt.current < 3.5) return;
    lastLateralWhisperAt.current = now;
    audioEngine.playSfx('ballast');
    onShowSubtitle('压载舱气体失去竖直浮力，潜艇只能沿水层水平巡航。', 3600);
  };

  const keyHandlerRef = useRef({
    paused,
    phase,
    fireSonar,
    triggerLateralWhisper,
    onClearInitialCue,
  });
  keyHandlerRef.current = {
    paused,
    phase,
    fireSonar,
    triggerLateralWhisper,
    onClearInitialCue,
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const s = keyHandlerRef.current;
      const k = e.key.toLowerCase();
      keys.current[k] = true;
      if (
        (k === 'a' || k === 'd' || k === 'arrowleft' || k === 'arrowright') &&
        !s.paused &&
        s.phase === 'UNDERWATER'
      ) {
        cruiseTargetX.current = null;
      }
      if ((k === ' ' || e.code === 'Space') && !s.paused && s.phase === 'UNDERWATER') {
        e.preventDefault();
        s.onClearInitialCue();
        s.fireSonar();
      }
      if (
        (k === 'w' || k === 's' || k === 'arrowup' || k === 'arrowdown') &&
        !s.paused &&
        s.phase === 'UNDERWATER'
      ) {
        s.triggerLateralWhisper();
      }
    };
    const up = (e: KeyboardEvent) => {
      keys.current[e.key.toLowerCase()] = false;
    };
    const clearKeys = () => {
      keys.current = {};
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearKeys);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearKeys);
    };
  }, []);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);

    // Signal DivePlungeVeil to begin clearing ONLY after UnderwaterScene has rendered 2 live WebGL frames
    if (arrivedFromDive.current && !emergenceSignaledRef.current) {
      readyFramesRef.current += 1;
      if (readyFramesRef.current >= 2) {
        emergenceSignaledRef.current = true;
        setDiveStage('emerging');
      }
    }

    // Continuous 1.65s 3D underwater dive pull-out matching SailingScene's downward plunge momentum
    if (!diveEntryDoneRef.current && phase === 'UNDERWATER') {
      if (!paused) {
        diveEntryElapsedRef.current += dt;
      }
      const pRaw = Math.min(1, diveEntryElapsedRef.current / DIVE_ENTRY_DURATION);
      const pEase = easeOutCubic(pRaw);
      const pCam = 1 - Math.pow(1 - pRaw, 2.6);

      subX.current = THREE.MathUtils.lerp(-8.8, -7.2, pEase);
      // Graceful curved pull-out from sunlit surface (y=+4.0) to cruising depth (y=-2.2)
      subY.current = THREE.MathUtils.lerp(4.0, -2.2, pEase);
      // Smoothly level submarine pitch from -0.56 rad dive to horizontal 0 rad
      subPitchRef.current = THREE.MathUtils.lerp(-0.56, 0.0, Math.min(1, pRaw * 1.15));

      if (subGroupRef.current) {
        subGroupRef.current.position.set(subX.current, subY.current, 0.8);
      }

      // Camera descends smoothly from near the bright ocean underside down to gameplay framing
      const endCamX = THREE.MathUtils.clamp(-7.2 * 0.28, -4.2, 2.8);
      state.camera.position.set(
        THREE.MathUtils.lerp(-3.2, endCamX, pCam),
        THREE.MathUtils.lerp(4.2, 0.9, pCam),
        THREE.MathUtils.lerp(19.6, 21.5, pCam)
      );
      state.camera.lookAt(
        THREE.MathUtils.lerp(-2.8, endCamX * 0.82, pCam),
        THREE.MathUtils.lerp(1.1, -2.0, pCam),
        THREE.MathUtils.lerp(-5.0, -6.0, pCam)
      );

      if (pRaw >= 1) {
        diveEntryDoneRef.current = true;
        subY.current = -2.2;
        subPitchRef.current = 0;
      }
      return;
    }

    if (phase === 'UNDERWATER' && !paused) {
      if (playDiveArc.current && diveEntryElapsedRef.current < 3.6) {
        diveEntryElapsedRef.current += dt;
      }
      const k = keys.current;
      let moveDir = (k['d'] || k['arrowright'] ? 1 : 0) - (k['a'] || k['arrowleft'] ? 1 : 0);

      // Gentle vertical key deflection whisper
      if (moveDir === 0 && (k['w'] || k['s'] || k['arrowup'] || k['arrowdown'])) {
        moveDir = subX.current >= 0 ? 0.45 : -0.45;
      }

      // Click-to-swim smooth autopilot if no key pressed
      if (moveDir === 0 && cruiseTargetX.current !== null) {
        const diff = cruiseTargetX.current - subX.current;
        if (Math.abs(diff) <= 0.25) {
          cruiseTargetX.current = null;
        } else {
          moveDir = THREE.MathUtils.clamp(diff * 0.65, -1, 1);
        }
      }

      const targetVel = moveDir * 6.4;
      velX.current = THREE.MathUtils.lerp(velX.current, targetVel, Math.min(1, dt * 6.5));
      if (Math.abs(velX.current) > 0.08) {
        if (Math.abs(moveDir) > 0.05) {
          facing.current = moveDir > 0 ? 1 : -1;
        }
        subX.current = THREE.MathUtils.clamp(subX.current + velX.current * dt, -15.2, 9.0);
      }
      audioEngine.setSubSpeed(Math.abs(velX.current) / 6.4);

      // Advance hydrophone sonar pulse -> reveals subtle white hotspot on anomaly, or unveils 90° law at central funnel
      if (sonarState.current.active) {
        sonarState.current.progress += dt * 0.85;
        const radius = sonarState.current.progress * SONAR_MAX_RADIUS;

        for (const anom of chapter.underwater.anomalies) {
          if (detectedAnomalies.includes(anom.id)) continue;
          const pos = ANOMALY_POSITIONS[anom.id];
          const dist = Math.hypot(pos.x - sonarState.current.originX, pos.y + 2.2);
          if (dist <= SONAR_MAX_RADIUS && Math.abs(radius - dist) < 0.90) {
            onDetectAnomaly(anom.id);
            const pan = THREE.MathUtils.clamp((pos.x - subX.current) / 10, -0.85, 0.85);
            audioEngine.playSfx('echo', { pan });
          }
        }

        if (
          scannedAnomalies.length >= chapter.underwater.revealRequires &&
          !axisRevealed
        ) {
          const distAxis = Math.abs(0 - sonarState.current.originX);
          if (distAxis <= SONAR_MAX_RADIUS && Math.abs(radius - distAxis) < 0.95) {
            onRevealEpiphany();
          }
        }

        if (sonarState.current.progress >= 1) {
          sonarState.current.active = false;
          sonarState.current.progress = 0;
        }
      }

      // Swim into sunlit left ascent column once axis is revealed -> seamless SURFACING poetic transition
      if (axisRevealed && subX.current <= -13.0 && !surfacingStarted.current) {
        surfacingStarted.current = true;
        audioEngine.setSubSpeed(0);
        audioEngine.playSfx('rise');
        setPhase('SURFACING');
      }
    }

    if (subGroupRef.current) {
      subGroupRef.current.position.set(subX.current, subY.current, 0.8);
    }

    if (sonarMeshRef.current) {
      sonarMeshRef.current.position.set(sonarState.current.originX, -2.2, 1.65);
      sonarMat.uniforms.uProgress.value = sonarState.current.progress;
    }

    // Smooth 3D exploration camera parallax tracking submarine across the reef corridor
    const targetCamX = THREE.MathUtils.clamp(subX.current * 0.28, -4.2, 2.8);
    state.camera.position.x = THREE.MathUtils.lerp(state.camera.position.x, targetCamX, Math.min(1, dt * 2.4));
    state.camera.position.y = THREE.MathUtils.lerp(state.camera.position.y, 0.9, Math.min(1, dt * 3.0));
    state.camera.position.z = THREE.MathUtils.lerp(state.camera.position.z, 21.5, Math.min(1, dt * 3.0));
    state.camera.lookAt(state.camera.position.x * 0.82, -2.0, -6.0);
  });

  return (
    <>
      <UnderwaterEcosystem
        reducedMotion={reducedMotion}
        axisRevealed={axisRevealed}
        allScanned={scannedAnomalies.length >= chapter.underwater.revealRequires}
        detectedAnomalies={detectedAnomalies}
        scannedAnomalies={scannedAnomalies}
        onInspectAnomaly={onInspectAnomaly}
        onProbeCenter={handleProbeCenter}
        subXRef={subX}
        facingRef={facing}
      />

      {/* Full-corridor water click plane (z = 0.75, behind z = 0.95 white hotspots so hotspots always take priority) */}
      <mesh
        position={[0, -1.5, 0.75]}
        userData={{ skipNormalPass: true }}
        onClick={(e) => {
          if (paused || phase !== 'UNDERWATER') return;
          const target = THREE.MathUtils.clamp(e.point.x, -15.2, 9.0);
          if (Math.abs(target - subX.current) < 1.35) {
            fireSonar();
          } else {
            cruiseTargetX.current = target;
          }
        }}
      >
        <planeGeometry args={[60, 26]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Diegetic Sunlit Ascent Light-Column on left once all 3 anomalies have been inspected */}
      {axisRevealed && <DiegeticAscentColumn reducedMotion={reducedMotion} />}

      {/* 3D Bubble Plume trailing behind the submarine during continuous dive entry */}
      <DiveEntryBubbles active={playDiveArc.current} elapsedRef={diveEntryElapsedRef} />

      {/* Submarine (scaled down 20% to 0.8x; directly clickable to fire sonar) */}
      <group
        ref={subGroupRef}
        scale={0.8}
        onPointerOver={(e) => {
          if (paused || phase !== 'UNDERWATER') return;
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'auto';
        }}
        onClick={(e) => {
          if (paused || phase !== 'UNDERWATER') return;
          e.stopPropagation();
          fireSonar();
        }}
      >
        <ProceduralSub
          facing={facing.current}
          reducedMotion={reducedMotion}
          showHeadlamp
          pitchRef={subPitchRef}
        />
      </group>

      {/* Expanding Translucent Hydrophone Ripple */}
      <mesh
        ref={sonarMeshRef}
        material={sonarMat}
        renderOrder={10}
        raycast={() => null}
        userData={{ skipNormalPass: true }}
      >
        <planeGeometry args={[10.8, 10.8]} />
      </mesh>

      {/* Maxime Heckel Painterly Kuwahara + Moebius Post-Processing */}
      <PainterlyMoebiusComposer mode="underwater" />
    </>
  );
}

export function UnderwaterScene() {
  const phase = useGameStore((s) => s.phase);
  const setPhase = useGameStore((s) => s.setPhase);
  const scannedAnomalies = useGameStore((s) => s.scannedAnomalies);
  const scanAnomaly = useGameStore((s) => s.scanAnomaly);
  const axisRevealed = useGameStore((s) => s.axisRevealed);
  const revealAxis = useGameStore((s) => s.revealAxis);
  const reducedMotion = useGameStore((s) => s.settings.reducedMotion);
  const auditMode = useGameStore((s) => s.auditMode);
  const [detectedAnomalies, setDetectedAnomalies] = useState<string[]>(() => [...scannedAnomalies]);
  const [subtitle, setSubtitle] = useState<string | null>(null);
  const [showSonarCue, setShowSonarCue] = useState(() => scannedAnomalies.length === 0 && !axisRevealed);
  const [epiphanyPhase, setEpiphanyPhase] = useState<'idle' | 'active' | 'done'>(() =>
    axisRevealed ? 'done' : 'idle'
  );
  const prevScannedLenRef = useRef(scannedAnomalies.length);
  const sonarTriggerRef = useRef<() => void>(() => {});
  const subtitleTimerRef = useRef<number | null>(null);
  const epiphanyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const prevLen = prevScannedLenRef.current;
    prevScannedLenRef.current = scannedAnomalies.length;

    if (prevLen > 0 && scannedAnomalies.length === 0) {
      setDetectedAnomalies([]);
      setSubtitle(null);
      setEpiphanyPhase('idle');
      if (epiphanyTimerRef.current !== null) {
        window.clearTimeout(epiphanyTimerRef.current);
        epiphanyTimerRef.current = null;
      }
      return;
    }

    setDetectedAnomalies((prev) => {
      const merged = Array.from(new Set([...prev, ...scannedAnomalies]));
      return merged.length === prev.length ? prev : merged;
    });
  }, [scannedAnomalies]);

  useEffect(() => {
    return () => {
      if (subtitleTimerRef.current !== null) {
        window.clearTimeout(subtitleTimerRef.current);
        subtitleTimerRef.current = null;
      }
      if (epiphanyTimerRef.current !== null) {
        window.clearTimeout(epiphanyTimerRef.current);
        epiphanyTimerRef.current = null;
      }
    };
  }, []);

  const showSubtitle = (text: string, durationMs = 5200) => {
    setSubtitle(text);
    if (subtitleTimerRef.current !== null) {
      window.clearTimeout(subtitleTimerRef.current);
    }
    subtitleTimerRef.current = window.setTimeout(() => {
      subtitleTimerRef.current = null;
      setSubtitle(null);
    }, durationMs);
  };

  const handleRevealEpiphany = () => {
    if (axisRevealed) return;
    revealAxis();
    audioEngine.playSfx('axis');
    setSubtitle(null);
    if (subtitleTimerRef.current !== null) {
      window.clearTimeout(subtitleTimerRef.current);
      subtitleTimerRef.current = null;
    }
    setEpiphanyPhase('active');
    if (epiphanyTimerRef.current !== null) {
      window.clearTimeout(epiphanyTimerRef.current);
    }
    epiphanyTimerRef.current = window.setTimeout(() => {
      epiphanyTimerRef.current = null;
      setEpiphanyPhase('done');
    }, 5200);
  };

  const handleDetectAnomaly = (id: string) => {
    setDetectedAnomalies((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const handleInspectAnomaly = (id: string) => {
    const anom = chapter.underwater.anomalies.find((a) => a.id === id);
    if (!anom) return;
    setShowSonarCue(false);
    setDetectedAnomalies((prev) => (prev.includes(id) ? prev : [...prev, id]));
    scanAnomaly(id);
    audioEngine.playSfx(ANOMALY_SFX[id] ?? 'page');
    showSubtitle(anom.note, 5200);
  };

  const activeText = subtitle ?? (showSonarCue ? '点击船身进行声呐探测' : null);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <Canvas
        camera={{
          fov: 42,
          near: 0.4,
          far: 160,
          position:
            useGameStore.getState().diveStage === 'submerging' && !auditMode && !reducedMotion
              ? [-3.2, 4.2, 19.6]
              : [-1.5, 0.9, 21.5],
        }}
        dpr={[1, 1.5]}
        gl={{
          antialias: true,
          toneMapping: THREE.NoToneMapping,
          outputColorSpace: THREE.SRGBColorSpace,
          preserveDrawingBuffer: true,
        }}
        onCreated={({ camera }) => {
          if (useGameStore.getState().diveStage === 'submerging' && !auditMode && !reducedMotion) {
            camera.lookAt(-2.8, 1.1, -5.0);
          } else {
            camera.lookAt(-1.5, -2.0, -6.0);
          }
        }}
      >
        <UnderwaterWorld
          detectedAnomalies={detectedAnomalies}
          onDetectAnomaly={handleDetectAnomaly}
          onInspectAnomaly={handleInspectAnomaly}
          onRevealEpiphany={handleRevealEpiphany}
          onShowSubtitle={showSubtitle}
          onClearInitialCue={() => setShowSonarCue(false)}
          sonarTriggerRef={sonarTriggerRef}
        />
      </Canvas>

      {/* Bespoke 90° Rotating Axis Epiphany Upon Probing Central Funnel */}
      <AnimatePresence>
        {epiphanyPhase === 'active' && !auditMode && phase === 'UNDERWATER' && (
          <motion.div
            data-testid="underwater-epiphany"
            initial={{ opacity: 0, filter: 'blur(8px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, filter: 'blur(6px)' }}
            transition={{ duration: 1.05, ease: [0.22, 1, 0.36, 1] }}
            style={{
              position: 'absolute',
              top: '18%',
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '28px 56px',
              background:
                'radial-gradient(ellipse at center, rgba(3, 18, 42, 0.52) 0%, rgba(3, 18, 42, 0.22) 48%, rgba(3, 18, 42, 0) 74%)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '14px',
              pointerEvents: 'none',
              zIndex: 28,
            }}
          >
            {/* Animated 90° Rotating Gravity Vector Emblem */}
            <svg width="120" height="76" viewBox="0 0 120 76" style={{ overflow: 'visible' }}>
              {/* Original upright dashed gravity axis */}
              <line
                x1="72"
                y1="62"
                x2="72"
                y2="14"
                stroke="rgba(210, 238, 252, 0.36)"
                strokeWidth="1.2"
                strokeDasharray="3 4"
              />
              <path
                d="M 68.5 19 L 72 13 L 75.5 19"
                fill="none"
                stroke="rgba(210, 238, 252, 0.36)"
                strokeWidth="1.2"
              />

              {/* Thin 90° quarter-circle rotation arc */}
              <motion.path
                d="M 72 28 A 34 34 0 0 0 38 62"
                fill="none"
                stroke="rgba(253, 241, 216, 0.65)"
                strokeWidth="1.15"
                strokeDasharray="56"
                initial={reducedMotion ? { strokeDashoffset: 0 } : { strokeDashoffset: 56 }}
                animate={{ strokeDashoffset: 0 }}
                transition={{ duration: 1.3, delay: 0.25, ease: 'easeOut' }}
              />

              {/* Solid sunlit-gold vector rotating smoothly -90° from vertical to horizontal */}
              <motion.g
                style={{ originX: '72px', originY: '62px' }}
                initial={reducedMotion ? { rotate: -90 } : { rotate: 0 }}
                animate={{ rotate: -90 }}
                transition={{ duration: 1.4, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
              >
                <line x1="72" y1="62" x2="72" y2="12" stroke="#FDF1D8" strokeWidth="1.75" />
                <path d="M 67.5 18.5 L 72 11 L 76.5 18.5" fill="none" stroke="#FDF1D8" strokeWidth="1.75" />
              </motion.g>

              {/* Tiny vermilion woodcut seal square 「气」 at axis corner */}
              <motion.g
                initial={reducedMotion ? { scale: 1, opacity: 1 } : { scale: 1.45, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.45, delay: 1.05, ease: 'easeOut' }}
                style={{ originX: '92px', originY: '56px' }}
              >
                <rect x="84" y="48" width="16" height="16" rx="1.5" fill="#E32414" />
                <text
                  x="92"
                  y="59.5"
                  textAnchor="middle"
                  fill="#FDF1D8"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily='"Noto Serif SC", "Source Han Serif SC", "Songti SC", serif'
                >
                  气
                </text>
              </motion.g>
            </svg>

            <p
              style={{
                margin: 0,
                fontFamily: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", Georgia, serif',
                fontSize: '23px',
                lineHeight: 1.5,
                letterSpacing: '0.26em',
                color: '#FDF1D8',
                textShadow:
                  '0 0 22px rgba(255, 224, 168, 0.42), 0 2px 14px rgba(2, 12, 32, 0.82)',
                whiteSpace: 'nowrap',
              }}
            >
              气体的重力，旋转了九十度
            </p>
            <p
              style={{
                margin: 0,
                fontFamily: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", Georgia, serif',
                fontSize: '13.5px',
                lineHeight: 1.6,
                letterSpacing: '0.24em',
                color: 'rgba(210, 238, 252, 0.84)',
                textShadow: '0 2px 12px rgba(2, 12, 32, 0.78)',
                whiteSpace: 'nowrap',
              }}
            >
              岸上之风竖直参天，水下之气水平横流
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pulsing wordless leftward beacon once all 3 anomalies are explored & axis revealed */}
      <AnimatePresence>
        {axisRevealed && epiphanyPhase === 'done' && !auditMode && phase === 'UNDERWATER' && (
          <motion.div
            data-testid="underwater-left-beacon"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.9 }}
            style={{
              position: 'absolute',
              left: '4.2%',
              top: '50%',
              transform: 'translateY(-50%)',
              pointerEvents: 'none',
              zIndex: 26,
            }}
          >
            <motion.div
              animate={
                reducedMotion
                  ? { opacity: 0.82 }
                  : { opacity: [0.22, 0.96, 0.22], x: [4, -7, 4] }
              }
              transition={
                reducedMotion
                  ? undefined
                  : { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
              }
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                filter: 'drop-shadow(0 0 12px rgba(252, 235, 208, 0.65))',
              }}
            >
              <svg width="46" height="44" viewBox="0 0 46 44" fill="none">
                <path
                  d="M22 8 L8 22 L22 36"
                  stroke="#FCEBD0"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M36 12 L26 22 L36 32"
                  stroke="rgba(252, 235, 208, 0.58)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <rect
                  x="38"
                  y="19"
                  width="6"
                  height="6"
                  transform="rotate(45 41 22)"
                  fill="#E32414"
                />
              </svg>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pure Borderless Floating Poetic Observation Subtitle (appears after clicking white hotspot) */}
      <AnimatePresence>
        {activeText && !auditMode && phase === 'UNDERWATER' && (
          <motion.div
            key={activeText}
            data-testid="underwater-subtitle"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.65, ease: 'easeOut' }}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              padding: '48px 32px 34px',
              background:
                'linear-gradient(to top, rgba(3, 18, 42, 0.56) 0%, rgba(3, 18, 42, 0.20) 55%, rgba(3, 18, 42, 0) 100%)',
              display: 'flex',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 25,
            }}
          >
            <p
              style={{
                margin: 0,
                maxWidth: '780px',
                textAlign: 'center',
                fontFamily: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", Georgia, serif',
                fontSize: subtitle ? '17px' : '13px',
                lineHeight: 1.75,
                letterSpacing: subtitle ? '0.12em' : '0.16em',
                color: subtitle ? 'rgba(242, 249, 255, 0.96)' : 'rgba(214, 238, 252, 0.72)',
                textShadow: '0 2px 14px rgba(2, 12, 32, 0.75)',
              }}
            >
              {activeText}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Surfacing poetic climax cinematic: 「他们依旧试图 求解风的轨迹方程」 */}
      <AnimatePresence>
        {phase === 'SURFACING' && (
          <SurfacingPoemCinematic onComplete={() => setPhase('COMPOSING')} />
        )}
      </AnimatePresence>
    </div>
  );
}
