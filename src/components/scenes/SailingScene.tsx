import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import gsap from 'gsap';
import { useGameStore } from '../../store/useGameStore';
import { audioEngine } from '../../audio/AudioEngine';
import { PALETTE } from '../../theme/palette';
import {
  createGouacheSeaMarkerMaterial,
  createOceanNormalMaterial,
  createOceanPrintMaterial,
} from '../../shaders/OceanPrintShader';
import { WindWallCurtain } from '../three/WindWallCurtain';
import { IslandMysteryMist } from '../three/IslandMysteryMist';
import { ProceduralBoat } from '../three/ProceduralBoat';
import { PainterlyMoebiusComposer } from '../three/PainterlyMoebiusComposer';
import {
  DIORAMA_SCALE,
  DOCK_LOCAL_BOAT_POS,
  DOCK_LOCAL_BOAT_YAW,
  WindIslandDiorama,
} from '../three/IslandDioramaStage';
import { IslandOverlayUI } from './IslandScene';
import {
  createPrologueCloudMaterial,
  PROLOGUE_BOAT_SPEED,
  PROLOGUE_BOAT_START_Z,
  PROLOGUE_HANDOFF_TIME,
  PROLOGUE_SWOOP_END,
  PROLOGUE_SWOOP_START,
  PrologueOverlayUI,
  type PrologueSync,
} from '../ui/PrologueCinematic';
import { preloadIslandSprites } from '../../utils/preloadIslandSprites';

const DEFAULT_ISLAND_POS = new THREE.Vector2(0, -56);
const WIND_WALL_RADIUS = 12.2;
const ISLAND_ANCHOR_SAIL_SEC = 13.0;
const ISLAND_HORIZON_SPAWN_DIST = 148.0;
const OCEAN_PLANE_SIZE = 320;
const OCEAN_PLANE_SEGMENTS = 128;
const OCEAN_GRID_STEP = OCEAN_PLANE_SIZE / OCEAN_PLANE_SEGMENTS;

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function smootherstepJS(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function shortestAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/** Transform an island-local offset (lx, ly, lz) into world coordinates for any (islandPos, islandYaw) */
function islandLocalToWorld(
  lx: number,
  ly: number,
  lz: number,
  islandPos: THREE.Vector2,
  islandYaw: number,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const c = Math.cos(islandYaw);
  const s = Math.sin(islandYaw);
  out.set(
    islandPos.x + lx * c + lz * s,
    ly,
    islandPos.y - lx * s + lz * c
  );
  return out;
}

function computeChaseCamera(
  boatPos: THREE.Vector3,
  camYaw: number,
  outPos: THREE.Vector3,
  outLook: THREE.Vector3
): void {
  const fwdX = -Math.sin(camYaw);
  const fwdZ = -Math.cos(camYaw);
  const rightX = Math.cos(camYaw);
  const rightZ = -Math.sin(camYaw);
  outPos.set(
    boatPos.x - fwdX * 16.5 + rightX * 4.4,
    5.0,
    boatPos.z - fwdZ * 16.5 + rightZ * 4.4
  );
  outLook.set(
    boatPos.x + fwdX * 28.0 - rightX * 1.5,
    1.35,
    boatPos.z + fwdZ * 28.0 - rightZ * 1.5
  );
}

interface IslandPoseState {
  spawned: boolean;
  x: number;
  z: number;
  yaw: number;
}

interface SailingWorldProps {
  activeHotspotId: string | null;
  onSelectHotspot: (id: string | null) => void;
  onHoverLabelChange: (label: string | null) => void;
  onBoatClick: () => void;
  onCrossingDone: () => void;
  onPrologueDone: () => void;
  prologueSyncRef: React.MutableRefObject<PrologueSync>;
  skipPrologueHandlerRef: React.MutableRefObject<() => void>;
}

function OuterWindWallBeacon({
  visible,
  reducedMotion,
}: {
  visible: boolean;
  reducedMotion: boolean;
}) {
  const buoyRingRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (buoyRingRef.current) {
      const pulse = reducedMotion ? 1.0 : 1.0 + Math.sin(t * 2.2) * 0.08;
      buoyRingRef.current.scale.set(pulse, pulse, 1);
    }
  });

  if (!visible) return null;

  return (
    <group>
      {/* Fresnel-masked airy wind curtain + volumetric rising wind ribbons */}
      <WindWallCurtain
        radius={WIND_WALL_RADIUS}
        height={14.0}
        ribbonCount={56}
        radialSpread={1.8}
        fresnelPower={2.2}
        opacity={0.88}
        reducedMotion={reducedMotion}
      />

      {/* Concentric vermilion sea-buoy rings on outer shoreline */}
      <group position={[0, 0.16, WIND_WALL_RADIUS + 1.2]} rotation={[-Math.PI / 2, 0, 0]}>
        <mesh ref={buoyRingRef} userData={{ skipNormalPass: true }}>
          <ringGeometry args={[0.72, 0.94, 32]} />
          <meshBasicMaterial color={PALETTE.vermilion} side={THREE.DoubleSide} />
        </mesh>
        <mesh userData={{ skipNormalPass: true }}>
          <circleGeometry args={[0.32, 24]} />
          <meshBasicMaterial color={PALETTE.vermilion} side={THREE.DoubleSide} />
        </mesh>
      </group>
    </group>
  );
}

function SailingWorld({
  activeHotspotId,
  onSelectHotspot,
  onHoverLabelChange,
  onBoatClick,
  onCrossingDone,
  onPrologueDone,
  prologueSyncRef,
  skipPrologueHandlerRef,
}: SailingWorldProps) {
  const phase = useGameStore((s) => s.phase);
  const paused = useGameStore((s) => s.paused);
  const visitedHotspots = useGameStore((s) => s.visitedHotspots);
  const unlockedKeywords = useGameStore((s) => s.unlockedKeywords);
  const reducedMotion = useGameStore((s) => s.settings.reducedMotion);
  const setPhase = useGameStore((s) => s.setPhase);
  const { camera } = useThree();

  const canDiveOnIsland =
    phase === 'ISLAND' &&
    unlockedKeywords.includes('linli') &&
    unlockedKeywords.includes('shuzhi') &&
    visitedHotspots.includes('belltower');

  const oceanMat = useMemo(() => createOceanPrintMaterial(), []);
  const oceanNormalMat = useMemo(() => createOceanNormalMaterial(), []);
  const targetMarkerMat = useMemo(() => createGouacheSeaMarkerMaterial(), []);
  const diveBeaconMat = useMemo(() => createGouacheSeaMarkerMaterial(), []);
  const cloudMatA = useMemo(() => createPrologueCloudMaterial(0.0), []);
  const cloudMatB = useMemo(() => createPrologueCloudMaterial(7.4), []);
  const sunTarget = useMemo(() => {
    const obj = new THREE.Object3D();
    obj.position.set(DEFAULT_ISLAND_POS.x, 0, DEFAULT_ISLAND_POS.y);
    return obj;
  }, []);

  const initialOnIsland = phase === 'ISLAND' || phase === 'TRANSFORM';
  const initialPrologue = phase === 'PROLOGUE';

  const islandPosRef = useRef(DEFAULT_ISLAND_POS.clone());
  const islandYawRef = useRef(0);
  const islandSpawnedRef = useRef(initialOnIsland);
  const islandLockedRef = useRef(initialOnIsland);
  const sailingElapsedRef = useRef(0);

  const [islandPose, setIslandPose] = useState<IslandPoseState>(() => ({
    spawned: initialOnIsland,
    x: DEFAULT_ISLAND_POS.x,
    z: DEFAULT_ISLAND_POS.y,
    yaw: 0,
  }));

  const initialDockPos = useMemo(
    () =>
      islandLocalToWorld(
        DOCK_LOCAL_BOAT_POS[0] * DIORAMA_SCALE,
        DOCK_LOCAL_BOAT_POS[1],
        DOCK_LOCAL_BOAT_POS[2] * DIORAMA_SCALE,
        DEFAULT_ISLAND_POS,
        0
      ),
    []
  );

  const boatPos = useRef(
    initialOnIsland
      ? initialDockPos.clone()
      : initialPrologue
        ? new THREE.Vector3(0, 0.08, PROLOGUE_BOAT_START_Z)
        : new THREE.Vector3(0, 0, 0)
  );
  const boatYaw = useRef(initialOnIsland ? DOCK_LOCAL_BOAT_YAW : 0);
  const camYawRef = useRef(0);
  const boatScale = useRef(initialOnIsland ? 1.15 : initialPrologue ? 0.82 : 1.0);
  const boatSpeed = useRef(0);
  const targetPoint = useRef<THREE.Vector2 | null>(null);
  const keys = useRef<Record<string, boolean>>({});

  const prologueElapsedRef = useRef(0);
  const prologueFinalChimeRef = useRef(false);
  const prologueFinishedRef = useRef(false);

  const oceanMeshRef = useRef<THREE.Mesh>(null);
  const islandAnchorRef = useRef<THREE.Group>(null);
  const cloudGroupRef = useRef<THREE.Group>(null);
  const boatGroupRef = useRef<THREE.Group>(null);
  const sailFurlRef = useRef(0);
  const boatPitchRef = useRef(0);
  const boatRollRef = useRef(0);
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const orbitRef = useRef<OrbitControlsImpl | null>(null);
  const targetMarkerRef = useRef<THREE.Mesh>(null);
  const diveBeaconRef = useRef<THREE.Mesh>(null);
  const diveBeaconAlphaRef = useRef(0);
  const markerPosRef = useRef(new THREE.Vector2(0, 0));
  const markerAlphaRef = useRef(0);
  const markerClickTimeRef = useRef(-10);
  const latestClockRef = useRef(0);
  const draggingRef = useRef(false);
  const [boatHovered, setBoatHovered] = useState(false);

  const crossingState = useRef({
    lift: 0,
    billow: 0,
    boatX: boatPos.current.x,
    boatZ: boatPos.current.z,
    boatYaw: boatYaw.current,
    boatScale: boatScale.current,
    camX: 0,
    camY: 14.04,
    camZ: 0,
    lookX: 0,
    lookY: 2.9,
    lookZ: 0,
  });

  const diveAnimState = useRef({
    boatX: 0,
    boatY: 0,
    boatZ: 0,
    boatPitch: 0,
    sailFurl: 0,
    camX: 0,
    camY: 14.04,
    camZ: 0,
    lookX: 0,
    lookY: 2.9,
    lookZ: 0,
  });

  const onCrossingDoneRef = useRef(onCrossingDone);
  onCrossingDoneRef.current = onCrossingDone;
  const onPrologueDoneRef = useRef(onPrologueDone);
  onPrologueDoneRef.current = onPrologueDone;

  const camTargetPos = useRef(new THREE.Vector3());
  const camTargetLook = useRef(new THREE.Vector3());
  const camCurrentLook = useRef(new THREE.Vector3(0, 1.35, -28));
  const prevPhaseRef = useRef(phase);
  const veilOpacityRef = useRef(initialOnIsland ? 0.0 : 1.0);
  const aerialMistRef = useRef(initialOnIsland ? 0.0 : 1.0);

  const getDockBoatPos = useCallback(
    () =>
      islandLocalToWorld(
        DOCK_LOCAL_BOAT_POS[0] * DIORAMA_SCALE,
        DOCK_LOCAL_BOAT_POS[1],
        DOCK_LOCAL_BOAT_POS[2] * DIORAMA_SCALE,
        islandPosRef.current,
        islandYawRef.current
      ),
    []
  );
  const getDioramaTarget = useCallback(
    () => islandLocalToWorld(0, 2.9, 0.14, islandPosRef.current, islandYawRef.current),
    []
  );
  const getDioramaCamPos = useCallback(
    () => islandLocalToWorld(0, 14.04, 23.5, islandPosRef.current, islandYawRef.current),
    []
  );

  // Instant clean skip from PROLOGUE directly into open-sea SAILING on the exact same Canvas
  skipPrologueHandlerRef.current = () => {
    if (prologueFinishedRef.current) return;
    prologueFinishedRef.current = true;
    boatPos.current.set(0, 0, 0);
    boatYaw.current = 0;
    camYawRef.current = 0;
    boatScale.current = 1.0;
    boatSpeed.current = 0;
    boatPitchRef.current = 0;
    boatRollRef.current = 0;
    audioEngine.setBoatSpeed(0);

    computeChaseCamera(boatPos.current, 0, camTargetPos.current, camTargetLook.current);
    camera.position.copy(camTargetPos.current);
    camCurrentLook.current.copy(camTargetLook.current);
    camera.lookAt(camTargetLook.current);
    onPrologueDoneRef.current();
  };

  useEffect(() => {
    return () => {
      audioEngine.setBoatSpeed(0);
      oceanMat.dispose();
      oceanNormalMat.dispose();
      targetMarkerMat.dispose();
      diveBeaconMat.dispose();
      cloudMatA.dispose();
      cloudMatB.dispose();
    };
  }, [oceanMat, oceanNormalMat, targetMarkerMat, diveBeaconMat, cloudMatA, cloudMatB]);

  // Point directional shadow frustum cleanly at Wind Island whenever its pose updates
  useEffect(() => {
    const pos2 = new THREE.Vector2(islandPose.x, islandPose.z);
    const sunWorld = islandLocalToWorld(-11, 19, 9, pos2, islandPose.yaw);
    sunTarget.position.set(islandPose.x, 0, islandPose.z);
    sunTarget.updateMatrixWorld();
    if (sunRef.current) {
      sunRef.current.position.copy(sunWorld);
      sunRef.current.target = sunTarget;
    }
  }, [sunTarget, islandPose]);

  // Enable castShadow on all boat hull/sail meshes for pier mooring shadows
  useEffect(() => {
    if (!boatGroupRef.current) return;
    boatGroupRef.current.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) m.castShadow = true;
    });
  }, []);

  // Snap camera cleanly on direct mount into ISLAND or SAILING (without prologue)
  useLayoutEffect(() => {
    if (initialOnIsland) {
      const camPos = getDioramaCamPos();
      const target = getDioramaTarget();
      camera.position.copy(camPos);
      camera.lookAt(target);
      if (orbitRef.current) {
        orbitRef.current.target.copy(target);
        orbitRef.current.update();
      }
    } else if (!initialPrologue) {
      computeChaseCamera(boatPos.current, 0, camTargetPos.current, camTargetLook.current);
      camera.position.copy(camTargetPos.current);
      camCurrentLook.current.copy(camTargetLook.current);
      camera.lookAt(camTargetLook.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Handle phase transitions cleanly without unmounting Canvas
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;

    if (phase === 'PROLOGUE' && prev !== 'PROLOGUE') {
      prologueElapsedRef.current = 0;
      prologueFinalChimeRef.current = false;
      prologueFinishedRef.current = false;
      sailingElapsedRef.current = 0;
      islandSpawnedRef.current = false;
      islandLockedRef.current = false;
      setIslandPose({ spawned: false, x: DEFAULT_ISLAND_POS.x, z: DEFAULT_ISLAND_POS.y, yaw: 0 });
      boatPos.current.set(0, 0.08, PROLOGUE_BOAT_START_Z);
      boatYaw.current = 0;
      camYawRef.current = 0;
      boatScale.current = 0.82;
      boatSpeed.current = 0;
      targetPoint.current = null;
    } else if (phase === 'SAILING' && prev !== 'PROLOGUE' && prev !== 'SAILING') {
      // Fresh replay from ChartScene or reset: open empty sea, discover island naturally beyond horizon
      sailingElapsedRef.current = 0;
      islandSpawnedRef.current = false;
      islandLockedRef.current = false;
      setIslandPose({ spawned: false, x: DEFAULT_ISLAND_POS.x, z: DEFAULT_ISLAND_POS.y, yaw: 0 });
      boatPos.current.set(0, 0, 0);
      boatYaw.current = 0;
      camYawRef.current = 0;
      boatScale.current = 1.0;
      boatSpeed.current = 0;
      targetPoint.current = null;
      computeChaseCamera(boatPos.current, 0, camTargetPos.current, camTargetLook.current);
      camera.position.copy(camTargetPos.current);
      camCurrentLook.current.copy(camTargetLook.current);
      camera.lookAt(camTargetLook.current);
    } else if (phase === 'SAILING' && prev === 'PROLOGUE') {
      // Seamless 0ms handoff from PROLOGUE: keep exact boat position, camera position & lookAt!
      sailingElapsedRef.current = 0;
      islandSpawnedRef.current = false;
      islandLockedRef.current = false;
      boatScale.current = 1.0;
      boatSpeed.current = 0;
      boatPitchRef.current = 0;
      boatRollRef.current = 0;
      targetPoint.current = null;
      computeChaseCamera(boatPos.current, camYawRef.current, camTargetPos.current, camTargetLook.current);
      camCurrentLook.current.copy(camTargetLook.current);
    } else if (phase === 'ISLAND' && prev !== 'ISLAND') {
      const dockPos = getDockBoatPos();
      const camPos = getDioramaCamPos();
      const target = getDioramaTarget();
      boatPos.current.copy(dockPos);
      boatYaw.current = islandYawRef.current + DOCK_LOCAL_BOAT_YAW;
      boatScale.current = 1.15;
      sailFurlRef.current = 0;
      boatPitchRef.current = 0;
      boatRollRef.current = 0;
      camera.position.copy(camPos);
      camera.lookAt(target);
      if (orbitRef.current) {
        orbitRef.current.target.copy(target);
        orbitRef.current.update();
      }
    }
  }, [phase, camera, getDockBoatPos, getDioramaCamPos, getDioramaTarget]);

  // Real 3D continuous surface-to-underwater plunge during TRANSFORM (island-relative)
  useEffect(() => {
    if (phase !== 'TRANSFORM') {
      sailFurlRef.current = 0;
      boatPitchRef.current = 0;
      return;
    }

    const pos2 = islandPosRef.current;
    const yaw = islandYawRef.current;
    const dockPos = getDockBoatPos();
    const startTarget = orbitRef.current ? orbitRef.current.target.clone() : getDioramaTarget();

    diveAnimState.current = {
      boatX: dockPos.x,
      boatY: dockPos.y,
      boatZ: dockPos.z,
      boatPitch: 0,
      sailFurl: 0,
      camX: camera.position.x,
      camY: camera.position.y,
      camZ: camera.position.z,
      lookX: startTarget.x,
      lookY: startTarget.y,
      lookZ: startTarget.z,
    };

    const dockLocalX = DOCK_LOCAL_BOAT_POS[0] * DIORAMA_SCALE;
    const dockLocalZ = DOCK_LOCAL_BOAT_POS[2] * DIORAMA_SCALE;
    const plungeLocalX = dockLocalX - 1.4;
    const plungeLocalZ = dockLocalZ + 1.5;

    const plungeBoatW = islandLocalToWorld(plungeLocalX, 0, plungeLocalZ, pos2, yaw);
    const camBeat1 = islandLocalToWorld(plungeLocalX + 4.8, 7.4, plungeLocalZ + 15.6, pos2, yaw);
    const lookBeat1 = islandLocalToWorld(plungeLocalX + 0.8, 0.6, plungeLocalZ - 0.5, pos2, yaw);
    const camBeat2 = islandLocalToWorld(plungeLocalX + 3.6, 1.85, plungeLocalZ + 12.8, pos2, yaw);
    const lookBeat2 = islandLocalToWorld(plungeLocalX, -2.6, plungeLocalZ - 1.0, pos2, yaw);

    const ctx = gsap.context(() => {
      const tl = gsap.timeline();
      tl.to(
        diveAnimState.current,
        {
          sailFurl: 1.0,
          duration: 0.52,
          ease: 'power2.inOut',
        },
        0
      )
        .to(
          diveAnimState.current,
          {
            boatX: plungeBoatW.x,
            boatZ: plungeBoatW.z,
            duration: 1.38,
            ease: 'power1.inOut',
          },
          0
        )
        .to(
          diveAnimState.current,
          {
            boatPitch: -0.58,
            duration: 0.72,
            ease: 'power2.inOut',
          },
          0.34
        )
        .to(
          diveAnimState.current,
          {
            boatY: -3.6,
            duration: 0.98,
            ease: 'power2.in',
          },
          0.44
        )
        .to(
          diveAnimState.current,
          {
            camX: camBeat1.x,
            camY: camBeat1.y,
            camZ: camBeat1.z,
            lookX: lookBeat1.x,
            lookY: lookBeat1.y,
            lookZ: lookBeat1.z,
            duration: 0.68,
            ease: 'power2.inOut',
          },
          0
        )
        .to(
          diveAnimState.current,
          {
            camX: camBeat2.x,
            camY: camBeat2.y,
            camZ: camBeat2.z,
            lookX: lookBeat2.x,
            lookY: lookBeat2.y,
            lookZ: lookBeat2.z,
            duration: 0.78,
            ease: 'power2.in',
          },
          0.66
        );
    });

    return () => {
      ctx.revert();
    };
  }, [phase, camera, getDockBoatPos, getDioramaTarget]);

  // Sync keyboard controls and clear on window blur
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      keys.current[e.key.toLowerCase()] = true;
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

  // Seamless 3.4s GSAP choreography: Wind Wall lift-over -> glide into lower-left pier -> 45° diorama angle
  useEffect(() => {
    if (phase !== 'CROSSING') return;
    audioEngine.setWindProximity(1.0);
    audioEngine.playSfx('cross');
    targetPoint.current = null;

    const dockPos = getDockBoatPos();
    const dockYaw = islandYawRef.current + DOCK_LOCAL_BOAT_YAW;
    const camPos = getDioramaCamPos();
    const target = getDioramaTarget();

    let targetYaw = dockYaw;
    while (targetYaw - boatYaw.current > Math.PI) targetYaw -= Math.PI * 2;
    while (targetYaw - boatYaw.current < -Math.PI) targetYaw += Math.PI * 2;

    crossingState.current = {
      lift: 0,
      billow: 0,
      boatX: boatPos.current.x,
      boatZ: boatPos.current.z,
      boatYaw: boatYaw.current,
      boatScale: boatScale.current,
      camX: camera.position.x,
      camY: camera.position.y,
      camZ: camera.position.z,
      lookX: camCurrentLook.current.x,
      lookY: camCurrentLook.current.y,
      lookZ: camCurrentLook.current.z,
    };

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      boatPos.current.copy(dockPos);
      boatYaw.current = dockYaw;
      boatScale.current = 1.15;
      camera.position.copy(camPos);
      camera.lookAt(target);
      onCrossingDoneRef.current();
    };

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ onComplete: finish });
      tl.to(
        crossingState.current,
        {
          lift: 2.6,
          billow: 1.0,
          duration: 1.35,
          ease: 'power2.out',
        },
        0
      )
        .to(
          crossingState.current,
          {
            lift: 0,
            billow: 0.05,
            duration: 1.9,
            ease: 'power2.inOut',
          },
          1.45
        )
        .to(
          crossingState.current,
          {
            boatX: dockPos.x,
            boatZ: dockPos.z,
            boatYaw: targetYaw,
            boatScale: 1.15,
            duration: 3.2,
            ease: 'power2.inOut',
          },
          0
        )
        .to(
          crossingState.current,
          {
            camX: camPos.x,
            camY: camPos.y,
            camZ: camPos.z,
            lookX: target.x,
            lookY: target.y,
            lookZ: target.z,
            duration: 3.35,
            ease: 'power3.inOut',
          },
          0
        );
    });

    const fallbackTimer = window.setTimeout(finish, 3800);

    return () => {
      ctx.revert();
      window.clearTimeout(fallbackTimer);
    };
  }, [phase, camera, getDockBoatPos, getDioramaCamPos, getDioramaTarget]);

  useFrame(({ clock, pointer }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.getElapsedTime();
    latestClockRef.current = t;

    const effectiveIslandPos = islandSpawnedRef.current
      ? islandPosRef.current
      : new THREE.Vector2(boatPos.current.x - 500, boatPos.current.z - 500);

    oceanMat.uniforms.uTime.value = t;
    oceanMat.uniforms.uReducedMotion.value = reducedMotion ? 1 : 0;
    oceanMat.uniforms.uIslandPos.value.copy(effectiveIslandPos);
    oceanMat.uniforms.uWindWallRadius.value = islandSpawnedRef.current ? WIND_WALL_RADIUS : 1.0;

    oceanNormalMat.uniforms.uTime.value = t;
    oceanNormalMat.uniforms.uReducedMotion.value = reducedMotion ? 1 : 0;
    oceanNormalMat.uniforms.uIslandPos.value.copy(effectiveIslandPos);
    oceanNormalMat.uniforms.uWindWallRadius.value = islandSpawnedRef.current ? WIND_WALL_RADIUS : 1.0;

    // --------------------------------------------------------
    // PHASE 0: PROLOGUE (runs natively in this unified Canvas!)
    // --------------------------------------------------------
    if (phase === 'PROLOGUE') {
      if (!paused) {
        prologueElapsedRef.current += dt;
      }
      const pt = prologueElapsedRef.current;

      const stopBlend = smootherstepJS(PROLOGUE_SWOOP_END - 2.6, PROLOGUE_SWOOP_END, pt);
      const curSpeed = PROLOGUE_BOAT_SPEED * (1.0 - stopBlend);
      if (!paused) {
        boatPos.current.z -= curSpeed * dt;
      }
      boatPos.current.x = 0;

      const bob = reducedMotion ? 0 : Math.sin(pt * 1.65) * 0.065;
      const roll = reducedMotion ? 0 : Math.cos(pt * 1.2) * 0.022;
      const pitch = reducedMotion ? 0 : Math.sin(pt * 1.35) * 0.016;
      boatPos.current.y = 0.08 + bob;
      boatYaw.current = 0;
      camYawRef.current = 0;
      boatPitchRef.current = pitch;
      boatRollRef.current = roll;

      const swoopT = smootherstepJS(PROLOGUE_SWOOP_START, PROLOGUE_SWOOP_END, pt);
      boatScale.current = THREE.MathUtils.lerp(0.82, 1.0, swoopT);

      const speedNorm = (curSpeed / PROLOGUE_BOAT_SPEED) * 0.88;
      audioEngine.setBoatSpeed(speedNorm);
      oceanMat.uniforms.uBoatDir.value.set(0, -1);
      oceanMat.uniforms.uBoatSpeed.value = speedNorm * 8.0;

      if (!prologueFinalChimeRef.current && pt >= 27.8) {
        prologueFinalChimeRef.current = true;
        audioEngine.playSfx('line', { gain: 0.28 });
      }

      // Act I cloud veil fades gracefully as the poem begins
      const cloudFade = 1.0 - smoothstepJS(4.5, 8.6, pt);
      cloudMatA.uniforms.uTime.value = pt;
      cloudMatA.uniforms.uOpacity.value = cloudFade;
      cloudMatB.uniforms.uTime.value = pt * 0.85;
      cloudMatB.uniforms.uOpacity.value = cloudFade * 0.82;
      if (cloudGroupRef.current) {
        cloudGroupRef.current.visible = cloudFade > 0.01;
        cloudGroupRef.current.position.set(0, 0, boatPos.current.z + 2.5);
      }

      const entryLag = THREE.MathUtils.lerp(5.8, 0.0, smootherstepJS(0.0, 5.2, pt));
      const followZ = boatPos.current.z - entryLag;

      const topCamX = 0.0;
      const topCamY = 27.5;
      const topCamZ = followZ + 14.0;
      const topLookX = 0.0;
      const topLookY = 0.0;
      const topLookZ = followZ - 2.0;

      const mainCamX = boatPos.current.x + 4.4;
      const mainCamY = 5.0;
      const mainCamZ = boatPos.current.z + 16.5;
      const mainLookX = boatPos.current.x - 1.5;
      const mainLookY = 1.35;
      const mainLookZ = boatPos.current.z - 28.0;

      const arcLift = Math.sin(swoopT * Math.PI) * 1.8;
      camera.position.set(
        THREE.MathUtils.lerp(topCamX, mainCamX, swoopT),
        THREE.MathUtils.lerp(topCamY, mainCamY, swoopT) + arcLift,
        THREE.MathUtils.lerp(topCamZ, mainCamZ, swoopT)
      );
      camCurrentLook.current.set(
        THREE.MathUtils.lerp(topLookX, mainLookX, swoopT),
        THREE.MathUtils.lerp(topLookY, mainLookY, swoopT),
        THREE.MathUtils.lerp(topLookZ, mainLookZ, swoopT)
      );
      camera.lookAt(camCurrentLook.current);
      camera.updateMatrixWorld();

      prologueSyncRef.current.elapsed = pt;
      prologueSyncRef.current.camera = camera;
      aerialMistRef.current = 0.0;

      if (!prologueFinishedRef.current && pt >= PROLOGUE_HANDOFF_TIME) {
        prologueFinishedRef.current = true;
        onPrologueDoneRef.current();
      }
    } else {
      if (cloudGroupRef.current) {
        cloudGroupRef.current.visible = false;
      }
    }

    // --------------------------------------------------------
    // PHASE 1: OPEN-SEA SAILING + 5-SECOND DYNAMIC ISLAND SPAWN
    // --------------------------------------------------------
    if (phase === 'SAILING' && !paused) {
      const k = keys.current;
      const forwardInput =
        (k['w'] || k['arrowup'] ? 1 : 0) - (k['s'] || k['arrowdown'] ? 1 : 0);
      const turnInput =
        (k['a'] || k['arrowleft'] ? 1 : 0) - (k['d'] || k['arrowright'] ? 1 : 0);

      if (forwardInput !== 0 || turnInput !== 0) {
        targetPoint.current = null;
        boatYaw.current += turnInput * 1.45 * dt;
        const targetSpd = forwardInput * 9.5;
        boatSpeed.current = THREE.MathUtils.lerp(boatSpeed.current, targetSpd, dt * 3.5);
      } else if (targetPoint.current) {
        const dx = targetPoint.current.x - boatPos.current.x;
        const dz = targetPoint.current.y - boatPos.current.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 1.2) {
          targetPoint.current = null;
          boatSpeed.current = THREE.MathUtils.lerp(boatSpeed.current, 0, dt * 4);
        } else {
          const desiredYaw = Math.atan2(-dx, -dz);
          const diff = shortestAngleDiff(desiredYaw, boatYaw.current);
          boatYaw.current += diff * Math.min(1, dt * 3.6);
          boatSpeed.current = THREE.MathUtils.lerp(boatSpeed.current, 8.8, dt * 2.5);
        }
      } else {
        boatSpeed.current = THREE.MathUtils.lerp(boatSpeed.current, 0, dt * 2.4);
      }

      const dirX = -Math.sin(boatYaw.current);
      const dirZ = -Math.cos(boatYaw.current);
      boatPos.current.x += dirX * boatSpeed.current * dt;
      boatPos.current.z += dirZ * boatSpeed.current * dt;
      boatPos.current.y = 0;
      boatPitchRef.current = 0;
      boatRollRef.current = 0;

      oceanMat.uniforms.uBoatDir.value.set(dirX, dirZ);
      oceanMat.uniforms.uBoatSpeed.value = Math.abs(boatSpeed.current);
      audioEngine.setBoatSpeed(Math.abs(boatSpeed.current) / 9.5);

      // Place Wind Island silently BEYOND the white horizon mist (dist = 104, 100% invisible in fog)
      // so as the player sails forward in ANY direction, it naturally emerges out of the horizon ~5s in!
      if (!islandSpawnedRef.current) {
        if (Math.abs(boatSpeed.current) > 1.2) {
          sailingElapsedRef.current += dt;
        }
        audioEngine.setWindProximity(0);
        aerialMistRef.current = THREE.MathUtils.lerp(aerialMistRef.current, 1.0, Math.min(1, dt * 3.0));

        if (sailingElapsedRef.current >= ISLAND_ANCHOR_SAIL_SEC) {
          const spawnX = boatPos.current.x + dirX * ISLAND_HORIZON_SPAWN_DIST;
          const spawnZ = boatPos.current.z + dirZ * ISLAND_HORIZON_SPAWN_DIST;
          islandPosRef.current.set(spawnX, spawnZ);
          islandYawRef.current = boatYaw.current;
          islandSpawnedRef.current = true;
          islandLockedRef.current = false;
          setIslandPose({
            spawned: true,
            x: spawnX,
            z: spawnZ,
            yaw: boatYaw.current,
          });
        }
      } else {
        const dxIsl = islandPosRef.current.x - boatPos.current.x;
        const dzIsl = islandPosRef.current.y - boatPos.current.z;
        const distIsland = Math.hypot(dxIsl, dzIsl);

        // If the island is still beyond the far horizon and the player steered away,
        // quietly keep it positioned beyond the horizon until it naturally enters sight (< 136 units)
        if (!islandLockedRef.current) {
          if (distIsland < 136.0) {
            islandLockedRef.current = true;
          } else {
            const alignment = (dxIsl * dirX + dzIsl * dirZ) / Math.max(distIsland, 0.001);
            if (alignment < 0.45 && Math.abs(boatSpeed.current) > 1.2) {
              const spawnX = boatPos.current.x + dirX * ISLAND_HORIZON_SPAWN_DIST;
              const spawnZ = boatPos.current.z + dirZ * ISLAND_HORIZON_SPAWN_DIST;
              islandPosRef.current.set(spawnX, spawnZ);
              islandYawRef.current = boatYaw.current;
              setIslandPose({
                spawned: true,
                x: spawnX,
                z: spawnZ,
                yaw: boatYaw.current,
              });
            }
          }
        }

        const proximity = 1 - THREE.MathUtils.clamp((distIsland - WIND_WALL_RADIUS) / 48, 0, 1);
        audioEngine.setWindProximity(proximity);

        // Steady natural far-horizon atmospheric perspective (zero artificial fade-in ramp)
        const targetVeil = smoothstepJS(14.5, 42.0, distIsland);
        veilOpacityRef.current = THREE.MathUtils.lerp(veilOpacityRef.current, targetVeil, Math.min(1, dt * 3.2));
        aerialMistRef.current = 1.0;

        if (distIsland <= WIND_WALL_RADIUS + 0.9) {
          setPhase('CROSSING');
        }
      }

      // Smooth 360° dynamic chase camera following the boat's heading
      const camYawDiff = shortestAngleDiff(boatYaw.current, camYawRef.current);
      camYawRef.current += camYawDiff * Math.min(1, dt * 1.85);
      computeChaseCamera(boatPos.current, camYawRef.current, camTargetPos.current, camTargetLook.current);
      camera.position.lerp(camTargetPos.current, Math.min(1, dt * 6.5));
      camCurrentLook.current.lerp(camTargetLook.current, Math.min(1, dt * 6.5));
      camera.lookAt(camCurrentLook.current);
    } else if (phase === 'CROSSING') {
      const crossLerp = Math.min(1, dt * 3.8);
      veilOpacityRef.current = THREE.MathUtils.lerp(veilOpacityRef.current, 0.0, crossLerp);
      aerialMistRef.current = THREE.MathUtils.lerp(aerialMistRef.current, 0.0, crossLerp);
      boatPos.current.set(crossingState.current.boatX, crossingState.current.lift, crossingState.current.boatZ);
      boatYaw.current = crossingState.current.boatYaw;
      boatScale.current = crossingState.current.boatScale;
      boatPitchRef.current = 0;
      boatRollRef.current = 0;
      oceanMat.uniforms.uBoatSpeed.value = 3.5;
      camera.position.set(crossingState.current.camX, crossingState.current.camY, crossingState.current.camZ);
      camCurrentLook.current.set(
        crossingState.current.lookX,
        crossingState.current.lookY,
        crossingState.current.lookZ
      );
      camera.lookAt(camCurrentLook.current);
    } else if (phase === 'ISLAND') {
      veilOpacityRef.current = 0.0;
      aerialMistRef.current = 0.0;
      const dockPos = getDockBoatPos();
      const baseTarget = getDioramaTarget();
      boatPos.current.copy(dockPos);
      boatYaw.current = islandYawRef.current + DOCK_LOCAL_BOAT_YAW;
      boatScale.current = boatHovered ? 1.15 * 1.03 : 1.15;
      boatPitchRef.current = 0;
      boatRollRef.current = 0;
      sailFurlRef.current = 0;
      oceanMat.uniforms.uBoatSpeed.value = 0.0;

      if (!draggingRef.current && !reducedMotion && orbitRef.current) {
        const rightX = Math.cos(islandYawRef.current);
        const rightZ = -Math.sin(islandYawRef.current);
        const tx = THREE.MathUtils.lerp(
          orbitRef.current.target.x,
          baseTarget.x + rightX * pointer.x * 0.42,
          0.06
        );
        const ty = THREE.MathUtils.lerp(orbitRef.current.target.y, baseTarget.y - pointer.y * 0.20, 0.06);
        const tz = THREE.MathUtils.lerp(
          orbitRef.current.target.z,
          baseTarget.z + rightZ * pointer.x * 0.42,
          0.06
        );
        orbitRef.current.target.set(tx, ty, tz);
        orbitRef.current.update();
      }
    } else if (phase === 'TRANSFORM') {
      veilOpacityRef.current = 0.0;
      aerialMistRef.current = 0.0;
      boatPos.current.set(
        diveAnimState.current.boatX,
        diveAnimState.current.boatY,
        diveAnimState.current.boatZ
      );
      boatYaw.current = islandYawRef.current + DOCK_LOCAL_BOAT_YAW;
      boatScale.current = 1.15;
      boatPitchRef.current = diveAnimState.current.boatPitch;
      boatRollRef.current = 0;
      sailFurlRef.current = diveAnimState.current.sailFurl;
      oceanMat.uniforms.uBoatSpeed.value =
        3.2 * (1.0 - THREE.MathUtils.clamp(-diveAnimState.current.boatY / 2.2, 0, 1));
      camera.position.set(
        diveAnimState.current.camX,
        diveAnimState.current.camY,
        diveAnimState.current.camZ
      );
      camera.lookAt(
        diveAnimState.current.lookX,
        diveAnimState.current.lookY,
        diveAnimState.current.lookZ
      );
    }

    // Keep Wind Island anchor GPU-warmed when hidden; once placed beyond the horizon, it stands solid at y=0, scale=1
    if (islandAnchorRef.current) {
      if (!islandSpawnedRef.current) {
        islandAnchorRef.current.position.set(boatPos.current.x, -80, boatPos.current.z - 220);
        islandAnchorRef.current.scale.setScalar(0.001);
      } else {
        islandAnchorRef.current.position.set(
          islandPosRef.current.x,
          0.0,
          islandPosRef.current.y
        );
        islandAnchorRef.current.rotation.y = islandYawRef.current;
        islandAnchorRef.current.scale.setScalar(1.0);
      }
    }

    // Snap infinite ocean mesh cleanly to world vertex grid centered under boat (zero vertex swimming!)
    if (oceanMeshRef.current) {
      const snapX = Math.round(boatPos.current.x / OCEAN_GRID_STEP) * OCEAN_GRID_STEP;
      const snapZ = Math.round(boatPos.current.z / OCEAN_GRID_STEP) * OCEAN_GRID_STEP;
      oceanMeshRef.current.position.set(snapX, 0, snapZ);
    }

    if (boatGroupRef.current) {
      boatGroupRef.current.position.copy(boatPos.current);
      boatGroupRef.current.rotation.set(boatPitchRef.current, boatYaw.current, boatRollRef.current);
      boatGroupRef.current.scale.setScalar(boatScale.current);
    }

    oceanMat.uniforms.uBoatPos.value.copy(boatPos.current);
    oceanNormalMat.uniforms.uBoatPos.value.copy(boatPos.current);

    const wantMarker = Boolean(targetPoint.current && phase === 'SAILING');
    markerAlphaRef.current = THREE.MathUtils.lerp(
      markerAlphaRef.current,
      wantMarker ? 1.0 : 0.0,
      Math.min(1, dt * (wantMarker ? 10.0 : 4.2))
    );
    targetMarkerMat.uniforms.uTime.value = t;
    targetMarkerMat.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;
    targetMarkerMat.uniforms.uOpacity.value = markerAlphaRef.current;
    targetMarkerMat.uniforms.uClickAge.value = Math.max(0, t - markerClickTimeRef.current);

    if (targetMarkerRef.current) {
      if (markerAlphaRef.current > 0.01) {
        targetMarkerRef.current.visible = true;
        targetMarkerRef.current.position.set(markerPosRef.current.x, 0.14, markerPosRef.current.y);
      } else {
        targetMarkerRef.current.visible = false;
      }
    }

    // Diegetic 3D vermilion water-ripple heartbeat around the moored red boat once ready to dive
    diveBeaconAlphaRef.current = THREE.MathUtils.lerp(
      diveBeaconAlphaRef.current,
      canDiveOnIsland ? 0.92 : 0.0,
      Math.min(1, dt * 3.5)
    );
    diveBeaconMat.uniforms.uTime.value = t * 0.72;
    diveBeaconMat.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;
    diveBeaconMat.uniforms.uOpacity.value = diveBeaconAlphaRef.current;
    diveBeaconMat.uniforms.uClickAge.value = 10.0;
    if (diveBeaconRef.current) {
      if (diveBeaconAlphaRef.current > 0.01) {
        diveBeaconRef.current.visible = true;
        diveBeaconRef.current.position.set(boatPos.current.x, 0.14, boatPos.current.z);
      } else {
        diveBeaconRef.current.visible = false;
      }
    }
  });

  const handleOceanClick = (e: { point: THREE.Vector3 }) => {
    if (phase !== 'SAILING' || paused) return;
    const dx = e.point.x - boatPos.current.x;
    const dz = e.point.z - boatPos.current.z;
    const dist = Math.hypot(dx, dz);
    const maxClickDist = 72;
    const scale = dist > maxClickDist ? maxClickDist / dist : 1;
    const tx = boatPos.current.x + dx * scale;
    const tz = boatPos.current.z + dz * scale;

    targetPoint.current = new THREE.Vector2(tx, tz);
    markerPosRef.current.set(tx, tz);
    markerClickTimeRef.current = latestClockRef.current;

    const rightX = Math.cos(camYawRef.current);
    const rightZ = -Math.sin(camYawRef.current);
    const lateral = (tx - boatPos.current.x) * rightX + (tz - boatPos.current.z) * rightZ;
    const pan = THREE.MathUtils.clamp(lateral / 18, -0.75, 0.75);
    audioEngine.playSfx('marker', { pan });
  };

  const isIslandPhase = phase === 'ISLAND' || phase === 'TRANSFORM';
  const dioramaTarget = useMemo(
    () => islandLocalToWorld(0, 2.9, 0.14, new THREE.Vector2(islandPose.x, islandPose.z), islandPose.yaw),
    [islandPose]
  );

  return (
    <>
      <color attach="background" args={[PALETTE.paper]} />

      {/* Ultramarine shadow fill + crisp key sunlight focused on Wind Island */}
      <primitive object={sunTarget} />
      <ambientLight color="#13459E" intensity={1.15} />
      <hemisphereLight args={['#3B7AD9', '#0C3B8C', 0.65]} />
      <directionalLight
        ref={sunRef}
        position={[DEFAULT_ISLAND_POS.x - 11, 19, DEFAULT_ISLAND_POS.y + 9]}
        intensity={2.85}
        color="#FFFFFF"
        castShadow
        shadow-radius={1.0}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.015}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-camera-near={1}
        shadow-camera-far={55}
      />

      {/* Restricted ±25° OrbitControls centered on whichever direction Wind Island was discovered */}
      <OrbitControls
        ref={orbitRef}
        enabled={phase === 'ISLAND'}
        enableZoom={false}
        enablePan={false}
        enableDamping
        dampingFactor={0.07}
        minAzimuthAngle={islandPose.yaw - Math.PI * (25 / 180)}
        maxAzimuthAngle={islandPose.yaw + Math.PI * (25 / 180)}
        minPolarAngle={Math.PI * 0.33}
        maxPolarAngle={Math.PI * 0.38}
        target={[dioramaTarget.x, dioramaTarget.y, dioramaTarget.z]}
        onStart={() => {
          draggingRef.current = true;
        }}
        onEnd={() => {
          draggingRef.current = false;
        }}
      />

      {/* Infinite 360° Snapped 3D Gerstner Print Ocean */}
      <mesh
        ref={oceanMeshRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        material={oceanMat}
        onClick={handleOceanClick}
        userData={{ customNormalMaterial: oceanNormalMat }}
      >
        <planeGeometry args={[OCEAN_PLANE_SIZE, OCEAN_PLANE_SIZE, OCEAN_PLANE_SEGMENTS, OCEAN_PLANE_SEGMENTS]} />
      </mesh>

      {/* Hand-Brushed Gouache Click-to-Sail Ripple Marker */}
      <mesh
        ref={targetMarkerRef}
        rotation={[-Math.PI / 2, 0, 0]}
        material={targetMarkerMat}
        visible={false}
        raycast={() => null}
        userData={{ skipNormalPass: true }}
      >
        <planeGeometry args={[4.2, 4.2]} />
      </mesh>

      {/* Diegetic 3D Vermilion Water-Ripple Heartbeat around moored boat when ready to dive */}
      <mesh
        ref={diveBeaconRef}
        rotation={[-Math.PI / 2, 0, 0]}
        material={diveBeaconMat}
        visible={false}
        raycast={() => null}
        userData={{ skipNormalPass: true }}
      >
        <planeGeometry args={[6.4, 6.4]} />
      </mesh>

      {/* GPU-prewarmed Wind Island Anchor (emerges smoothly ahead of the player after 5s of sailing in any direction) */}
      <group ref={islandAnchorRef} position={[0, -80, -220]} scale={0.001}>
        <WindIslandDiorama
          position={[0, 0, 0]}
          scale={DIORAMA_SCALE}
          interactive={phase === 'ISLAND'}
          activeHotspotId={activeHotspotId}
          visitedHotspots={visitedHotspots}
          reducedMotion={reducedMotion}
          onHoverLabelChange={onHoverLabelChange}
          onSelectHotspot={(id) => onSelectHotspot(id)}
        />

        <OuterWindWallBeacon visible={islandPose.spawned && !isIslandPhase} reducedMotion={reducedMotion} />

        <IslandMysteryMist
          position={[0, 0, 0]}
          radius={WIND_WALL_RADIUS}
          mistOpacityRef={veilOpacityRef}
          reducedMotion={reducedMotion}
        />
      </group>

      {/* Act I Soft Painterly Cloud Veil suspended above water during PROLOGUE */}
      <group ref={cloudGroupRef} position={[0, 0, PROLOGUE_BOAT_START_Z + 2]} visible={phase === 'PROLOGUE'} userData={{ skipNormalPass: true }}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-4.5, 10.5, 4.0]} material={cloudMatA} renderOrder={6}>
          <planeGeometry args={[26, 18]} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[4.8, 11.8, 1.5]} material={cloudMatB} renderOrder={7}>
          <planeGeometry args={[24, 16]} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.0, 13.0, 7.0]} material={cloudMatA} renderOrder={8}>
          <planeGeometry args={[30, 16]} />
        </mesh>
      </group>

      {/* Single Continuous Player Vermilion Sailboat across Prologue -> Sailing -> Crossing -> Island -> Dive */}
      <group
        ref={boatGroupRef}
        onPointerOver={(e) => {
          if (phase !== 'ISLAND') return;
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          setBoatHovered(true);
          onHoverLabelChange(canDiveOnIsland ? '收帆 · 下潜' : '红帆');
        }}
        onPointerOut={(e) => {
          if (phase !== 'ISLAND') return;
          e.stopPropagation();
          document.body.style.cursor = 'auto';
          setBoatHovered(false);
          onHoverLabelChange(null);
        }}
        onClick={(e) => {
          if (phase !== 'ISLAND') return;
          e.stopPropagation();
          if (e.delta > 6) return;
          onBoatClick();
        }}
      >
        <ProceduralBoat
          crossingLift={0}
          sailBillow={phase === 'PROLOGUE' ? 0.42 : phase === 'CROSSING' ? crossingState.current.billow : 0}
          sailFurlRef={sailFurlRef}
          bobAmplitude={phase === 'TRANSFORM' ? 0.01 : phase === 'ISLAND' || phase === 'PROLOGUE' ? 0.04 : 0.06}
          reducedMotion={reducedMotion}
          showWhiteOutline={phase === 'ISLAND'}
        />
      </group>

      {/* Unified Painterly+Moebius post-processing continuously across Prologue, Sailing, Crossing & Island */}
      <PainterlyMoebiusComposer
        mode="surface"
        painterlyBlend={phase === 'PROLOGUE' ? 0.72 : 0.86}
        hatchStrength={phase === 'PROLOGUE' ? 0.14 : 0.34}
        outlineStrength={phase === 'PROLOGUE' ? 0.68 : 0.8}
        mistStrengthRef={aerialMistRef}
        mistNear={72.0}
        mistFar={128.0}
      />
    </>
  );
}

export function SailingScene() {
  const phase = useGameStore((s) => s.phase);
  const paused = useGameStore((s) => s.paused);
  const setPhase = useGameStore((s) => s.setPhase);
  const markPrologueSeen = useGameStore((s) => s.markPrologueSeen);

  const [activeHotspotId, setActiveHotspotId] = useState<string | null>(null);
  const [hoverLabel, setHoverLabel] = useState<string | null>(null);
  const boatClickRef = useRef<() => void>(() => {});
  const prologueSyncRef = useRef<PrologueSync>({ elapsed: 0, camera: null });
  const skipPrologueHandlerRef = useRef<() => void>(() => {});

  const handleCrossingDone = useCallback(() => {
    audioEngine.playSfx('land');
    setPhase('ISLAND');
  }, [setPhase]);

  const handlePrologueDone = useCallback(() => {
    markPrologueSeen();
    setPhase('SAILING');
  }, [markPrologueSeen, setPhase]);

  useEffect(() => {
    preloadIslandSprites();
  }, [phase]);

  useEffect(() => {
    if (phase !== 'CROSSING' || paused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        handleCrossingDone();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, paused, handleCrossingDone]);

  const isIslandPhase = phase === 'ISLAND' || phase === 'TRANSFORM';

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', backgroundColor: PALETTE.cobalt }}>
      <Canvas
        shadows
        camera={{
          fov: 34,
          near: 0.4,
          far: 320,
          position: phase === 'PROLOGUE' ? [0, 27.5, PROLOGUE_BOAT_START_Z + 8.2] : [4.4, 5.0, 16.5],
        }}
        dpr={[1, 1.5]}
        gl={{
          antialias: true,
          toneMapping: THREE.NoToneMapping,
          outputColorSpace: THREE.SRGBColorSpace,
          preserveDrawingBuffer: true,
        }}
        onPointerMissed={() => {
          if (phase === 'ISLAND' && activeHotspotId) {
            setActiveHotspotId(null);
          }
        }}
      >
        <SailingWorld
          activeHotspotId={activeHotspotId}
          onSelectHotspot={setActiveHotspotId}
          onHoverLabelChange={setHoverLabel}
          onBoatClick={() => boatClickRef.current()}
          onCrossingDone={handleCrossingDone}
          onPrologueDone={handlePrologueDone}
          prologueSyncRef={prologueSyncRef}
          skipPrologueHandlerRef={skipPrologueHandlerRef}
        />
      </Canvas>

      {/* Native Prologue Floating Poem Overlay (shares SailingScene's exact 3D Canvas — 0ms handoff!) */}
      {phase === 'PROLOGUE' && (
        <PrologueOverlayUI
          syncRef={prologueSyncRef}
          onSkip={() => skipPrologueHandlerRef.current()}
        />
      )}

      {/* Island Marginalia & Dialogue Card Overlay */}
      {isIslandPhase && (
        <IslandOverlayUI
          activeHotspotId={activeHotspotId}
          hoverLabel={hoverLabel}
          onChangeHotspot={setActiveHotspotId}
          boatClickRef={boatClickRef}
        />
      )}
    </div>
  );
}
