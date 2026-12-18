import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGameStore } from '../../store/useGameStore';
import { PALETTE } from '../../theme/palette';
import { createOceanNormalMaterial, createOceanPrintMaterial } from '../../shaders/OceanPrintShader';
import { ProceduralBoat } from '../three/ProceduralBoat';
import { PainterlyMoebiusComposer } from '../three/PainterlyMoebiusComposer';
import { ComposingPoemSvgOverlay } from '../ui/ComposingPoemSvgOverlay';
import type { KeywordId } from '../../types/chapter';

interface WorldRippleRequest {
  wx: number;
  wz: number;
  seq: number;
}

export interface ComposingWaveSync {
  boatProgress: number;
  time: number;
  flowOffsetX: number;
  flowOffsetZ: number;
  camera: THREE.Camera | null;
}

export interface ComposingWaveSample {
  dispX: number;
  dispY: number;
  dispZ: number;
  nx: number;
  ny: number;
  nz: number;
}

const CURVE_P0 = new THREE.Vector2(-14.8, 6.4);
const CURVE_P1 = new THREE.Vector2(-2.6, 1.8);
const CURVE_P2 = new THREE.Vector2(6.6, -5.6);
const ENTRY_DURATION_SEC = 5.7;
const FLOW_SPEED = 1.50;

export const WAKE_LINE_W_OFFSETS = [-2.95, -1.73, -0.51, 0.71, 1.93, 3.15];
export const WAKE_LINE_U_RANGES: Array<[number, number]> = [
  [0.11, 0.47],
  [0.13, 0.49],
  [0.15, 0.51],
  [0.17, 0.53],
  [0.19, 0.55],
  [0.21, 0.57],
];

export function evalBoatCurve(u: number, out = new THREE.Vector2()): THREE.Vector2 {
  const t = THREE.MathUtils.clamp(u, 0, 1);
  const inv = 1 - t;
  out.set(
    inv * inv * CURVE_P0.x + 2 * inv * t * CURVE_P1.x + t * t * CURVE_P2.x,
    inv * inv * CURVE_P0.y + 2 * inv * t * CURVE_P1.y + t * t * CURVE_P2.y
  );
  return out;
}

export function evalBoatTangent(u: number, out = new THREE.Vector2()): THREE.Vector2 {
  const t = THREE.MathUtils.clamp(u, 0, 1);
  out.set(
    2 * (1 - t) * (CURVE_P1.x - CURVE_P0.x) + 2 * t * (CURVE_P2.x - CURVE_P1.x),
    2 * (1 - t) * (CURVE_P1.y - CURVE_P0.y) + 2 * t * (CURVE_P2.y - CURVE_P1.y)
  );
  return out.normalize();
}

const ARRIVED_DIR = evalBoatTangent(1.0);
const ARRIVED_YAW = Math.atan2(-ARRIVED_DIR.x, -ARRIVED_DIR.y);

export function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

const GERSTNER_COMPONENTS = (() => {
  const specs = [
    { x: 0.55, y: 0.83, k: 0.42, a: 0.13, q: 0.16, speed: 1.15 },
    { x: -0.72, y: 0.69, k: 0.68, a: 0.085, q: 0.12, speed: 0.95 },
    { x: 0.18, y: -0.98, k: 1.08, a: 0.048, q: 0.08, speed: 1.45 },
    { x: -0.35, y: -0.94, k: 1.65, a: 0.024, q: 0.05, speed: 1.85 },
  ];
  return specs.map((w) => {
    const len = Math.hypot(w.x, w.y);
    return { dx: w.x / len, dy: w.y / len, k: w.k, a: w.a, q: w.q, speed: w.speed };
  });
})();

/**
 * Evaluates the exact 4 Gerstner ocean waves from OceanPrintShader.ts at world (wx, wz)
 * so every floating poem glyph heaves and pitches seamlessly on the live 3D water surface.
 */
export function evalComposingWavePoint(
  wx: number,
  wz: number,
  flowX: number,
  flowZ: number,
  t: number,
  out: ComposingWaveSample
): void {
  const sampleX = wx + flowX;
  const sampleZ = wz + flowZ;
  const heaveScale = 1.32;
  const slopeScale = 1.48;
  const orbitalScale = 0.80;

  let dispX = 0;
  let dispY = 0;
  let dispZ = 0;

  let tx = 1;
  let ty = 0;
  let tz = 0;

  let bx = 0;
  let by = 0;
  let bz = 1;

  for (let i = 0; i < GERSTNER_COMPONENTS.length; i++) {
    const w = GERSTNER_COMPONENTS[i];
    const f = w.k * (w.dx * sampleX + w.dy * sampleZ) - t * w.speed;
    const c = Math.cos(f);
    const s = Math.sin(f);

    const qOverK = w.q / w.k;
    dispX += w.dx * qOverK * orbitalScale * c;
    dispY += w.a * heaveScale * s;
    dispZ += w.dy * qOverK * orbitalScale * c;

    const akSlope = w.a * w.k * slopeScale;
    tx += -w.dx * w.dx * w.q * s;
    ty += w.dx * akSlope * c;
    tz += -w.dx * w.dy * w.q * s;

    bx += -w.dx * w.dy * w.q * s;
    by += w.dy * akSlope * c;
    bz += -w.dy * w.dy * w.q * s;
  }

  // cross(binormal, tangent) -> +Y upward surface normal
  const nx = by * tz - bz * ty;
  const ny = bz * tx - bx * tz;
  const nz = bx * ty - by * tx;
  const invLen = 1 / (Math.hypot(nx, ny, nz) || 1);

  out.dispX = dispX;
  out.dispY = dispY;
  out.dispZ = dispZ;
  out.nx = nx * invLen;
  out.ny = ny * invLen;
  out.nz = nz * invLen;
}

function ComposingWorld({
  auditMode,
  reducedMotion,
  rippleRequest,
  waveSyncRef,
}: {
  auditMode: boolean;
  reducedMotion: boolean;
  rippleRequest: WorldRippleRequest | null;
  waveSyncRef: React.MutableRefObject<ComposingWaveSync>;
}) {
  const { camera, size } = useThree();
  const initialU = auditMode || reducedMotion ? 1.0 : 0.02;
  const oceanMat = useMemo(() => {
    const m = createOceanPrintMaterial();
    const startPos = evalBoatCurve(initialU);
    const startDir = evalBoatTangent(initialU);
    m.uniforms.uComposingFlow.value = 1.0;
    m.uniforms.uBoatPos.value.set(startPos.x, 0.08, startPos.y);
    m.uniforms.uBoatDir.value.copy(startDir);
    m.uniforms.uWakeProgress.value = 1.0;
    m.uniforms.uBoatProgress.value = initialU;
    return m;
  }, [initialU]);

  const oceanNormalMat = useMemo(() => {
    const m = createOceanNormalMaterial();
    m.uniforms.uComposingFlow.value = 1.0;
    return m;
  }, []);

  const boatGroupRef = useRef<THREE.Group>(null);
  const islandGroupRef = useRef<THREE.Group>(null);
  const islandMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const islandTipMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const flowOffsetRef = useRef(new THREE.Vector2(0, 0));
  const entryElapsedRef = useRef(0);
  const rippleSlotRef = useRef(0);
  const lastRippleSeqRef = useRef(0);
  const activeRipplesRef = useRef<Array<{ wx: number; wz: number; startT: number; active: boolean }>>([
    { wx: 0, wz: 0, startT: -100, active: false },
    { wx: 0, wz: 0, startT: -100, active: false },
    { wx: 0, wz: 0, startT: -100, active: false },
  ]);
  const rippleWaveSample = useMemo<ComposingWaveSample>(
    () => ({ dispX: 0, dispY: 0, dispZ: 0, nx: 0, ny: 1, nz: 0 }),
    []
  );
  const tmpPos2 = useMemo(() => new THREE.Vector2(), []);
  const tmpDir2 = useMemo(() => new THREE.Vector2(), []);

  // Lock 55° high-oblique aerial camera and expose live camera ref for 3D wave-lying SVG projection
  useEffect(() => {
    camera.position.set(0.0, 23.0, 18.0);
    camera.lookAt(0.0, 0.0, 1.0);
    camera.updateMatrixWorld();
    waveSyncRef.current.camera = camera;
  }, [camera, size.width, size.height, waveSyncRef]);

  useEffect(() => {
    return () => {
      oceanMat.dispose();
      oceanNormalMat.dispose();
    };
  }, [oceanMat, oceanNormalMat]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.getElapsedTime();
    const rm = reducedMotion ? 1.0 : 0.0;

    let uBoat = 1.0;
    if (auditMode || reducedMotion) {
      uBoat = 1.0;
    } else {
      entryElapsedRef.current = Math.min(ENTRY_DURATION_SEC, entryElapsedRef.current + dt);
      const rawT = entryElapsedRef.current / ENTRY_DURATION_SEC;
      uBoat = THREE.MathUtils.lerp(0.02, 1.0, 1 - Math.pow(1 - rawT, 1.65));
    }

    evalBoatCurve(uBoat, tmpPos2);
    evalBoatTangent(uBoat, tmpDir2);
    const boatYaw = Math.atan2(-tmpDir2.x, -tmpDir2.y);

    // Reverse world flow: waves roll steadily backward along the sailboat's current heading
    if (!reducedMotion) {
      flowOffsetRef.current.addScaledVector(tmpDir2, FLOW_SPEED * dt);
    }

    waveSyncRef.current.boatProgress = uBoat;
    waveSyncRef.current.time = t;
    waveSyncRef.current.flowOffsetX = flowOffsetRef.current.x;
    waveSyncRef.current.flowOffsetZ = flowOffsetRef.current.y;
    waveSyncRef.current.camera = camera;

    // Record new stamped word slot & dynamically track its live wave-bobbing 3D position every frame
    if (rippleRequest && rippleRequest.seq !== lastRippleSeqRef.current) {
      lastRippleSeqRef.current = rippleRequest.seq;
      const slot = rippleSlotRef.current % 3;
      rippleSlotRef.current += 1;
      activeRipplesRef.current[slot] = {
        wx: rippleRequest.wx,
        wz: rippleRequest.wz,
        startT: t,
        active: true,
      };
    }

    const freezeWaves = auditMode || reducedMotion;
    const rippleArr = oceanMat.uniforms.uRipples.value as THREE.Vector4[];
    for (let i = 0; i < 3; i++) {
      const r = activeRipplesRef.current[i];
      if (!r.active) continue;
      if (t - r.startT > 2.2) {
        r.active = false;
        rippleArr[i].w = 0.0;
        continue;
      }

      if (freezeWaves) {
        rippleWaveSample.dispX = 0;
        rippleWaveSample.dispY = 0;
        rippleWaveSample.dispZ = 0;
      } else {
        evalComposingWavePoint(
          r.wx,
          r.wz,
          flowOffsetRef.current.x,
          flowOffsetRef.current.y,
          t,
          rippleWaveSample
        );
      }

      const cx = r.wx + rippleWaveSample.dispX;
      const cy = 0.06 + rippleWaveSample.dispY;
      const cz = r.wz + rippleWaveSample.dispZ;
      const oceanY = rippleWaveSample.dispY / 1.32;
      const denom = cy - camera.position.y;
      const s = Math.abs(denom) > 1e-4 ? (oceanY - camera.position.y) / denom : 1.0;
      const px = camera.position.x + s * (cx - camera.position.x);
      const pz = camera.position.z + s * (cz - camera.position.z);
      rippleArr[i].set(px, pz, r.startT, 1.0);
    }

    oceanMat.uniforms.uTime.value = t;
    oceanMat.uniforms.uReducedMotion.value = rm;
    oceanMat.uniforms.uFlowOffset.value.copy(flowOffsetRef.current);
    oceanMat.uniforms.uWakeProgress.value = 1.0;
    oceanMat.uniforms.uBoatProgress.value = uBoat;
    oceanMat.uniforms.uBoatPos.value.set(tmpPos2.x, 0.08, tmpPos2.y);
    oceanMat.uniforms.uBoatDir.value.copy(tmpDir2);

    oceanNormalMat.uniforms.uTime.value = t;
    oceanNormalMat.uniforms.uReducedMotion.value = rm;
    oceanNormalMat.uniforms.uFlowOffset.value.copy(flowOffsetRef.current);

    // Sailing red sailboat carving along curved trajectory with gentle pitch & roll
    if (boatGroupRef.current) {
      const bob = reducedMotion ? 0 : Math.sin(t * 1.9) * 0.06;
      const roll = reducedMotion ? 0 : Math.cos(t * 1.4) * 0.045;
      const pitch = reducedMotion ? 0 : Math.sin(t * 1.6) * 0.025;
      boatGroupRef.current.position.set(tmpPos2.x, 0.08 + bob, tmpPos2.y);
      boatGroupRef.current.rotation.set(pitch, boatYaw, roll);
    }

    // Distant Wind Island recedes softly into the upper-left horizon mist
    if (islandGroupRef.current) {
      const drift = reducedMotion ? 0.2 : Math.min(1.0, t / 22.0);
      islandGroupRef.current.position.set(-7.5 - drift * 4.2, 0.02, -10.2 - drift * 3.6);
      islandGroupRef.current.scale.setScalar(THREE.MathUtils.lerp(0.52, 0.28, drift));
      const fade = THREE.MathUtils.lerp(0.48, 0.06, drift);
      if (islandMatRef.current) islandMatRef.current.opacity = fade;
      if (islandTipMatRef.current) islandTipMatRef.current.opacity = fade * 0.78;
    }
  });

  return (
    <>
      <color attach="background" args={[PALETTE.paper]} />

      {/* Unified 3D Gerstner Ocean + Analytic V-Shaped Dry-Brush Kelvin Wake + Moebius Normals */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        material={oceanMat}
        userData={{ customNormalMaterial: oceanNormalMat }}
      >
        <planeGeometry args={[140, 120, 128, 128]} />
      </mesh>

      {/* Distant receding Wind Island silhouette dissolving into upper horizon mist */}
      <group ref={islandGroupRef} position={[-7.5, 0.02, -10.2]} scale={0.52} userData={{ skipNormalPass: true }}>
        <mesh position={[0, 0.16, 0]}>
          <cylinderGeometry args={[1.6, 2.2, 0.32, 9]} />
          <meshBasicMaterial ref={islandMatRef} color="#BFE4FA" transparent opacity={0.48} />
        </mesh>
        <mesh position={[0.15, 0.52, -0.1]}>
          <coneGeometry args={[0.9, 0.68, 6]} />
          <meshBasicMaterial ref={islandTipMatRef} color="#FFFFFF" transparent opacity={0.38} />
        </mesh>
      </group>

      {/* Red Sailboat Heading Upper-Right Trailing Curved Braided Kelvin Wake */}
      <group
        ref={boatGroupRef}
        position={[CURVE_P2.x, 0.08, CURVE_P2.y]}
        rotation={[0, ARRIVED_YAW, 0]}
        scale={0.95}
      >
        <ProceduralBoat bobAmplitude={0} reducedMotion={reducedMotion} />
      </group>

      {/* Identical Painterly + Moebius Post-Processing as Sailing & Island */}
      <PainterlyMoebiusComposer
        mode="surface"
        painterlyBlend={0.86}
        hatchStrength={0.36}
        outlineStrength={0.8}
      />
    </>
  );
}

export function ComposingScene() {
  const settings = useGameStore((s) => s.settings);
  const auditMode = useGameStore((s) => s.auditMode);
  const [rippleRequest, setRippleRequest] = useState<WorldRippleRequest | null>(null);
  const seqRef = useRef(0);
  const waveSyncRef = useRef<ComposingWaveSync>({
    boatProgress: auditMode || settings.reducedMotion ? 1.0 : 0.02,
    time: 0,
    flowOffsetX: 0,
    flowOffsetZ: 0,
    camera: null,
  });

  const handlePlaceStamp = useCallback((_kw: KeywordId, wx: number, wz: number) => {
    seqRef.current += 1;
    setRippleRequest({ wx, wz, seq: seqRef.current });
  }, []);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', backgroundColor: PALETTE.paper }}>
      <Canvas
        camera={{ fov: 34, near: 0.5, far: 180, position: [0.0, 23.0, 18.0] }}
        dpr={[1, 1.5]}
        gl={{
          antialias: true,
          toneMapping: THREE.NoToneMapping,
          outputColorSpace: THREE.SRGBColorSpace,
          preserveDrawingBuffer: true,
        }}
      >
        <ComposingWorld
          auditMode={auditMode}
          reducedMotion={settings.reducedMotion}
          rippleRequest={rippleRequest}
          waveSyncRef={waveSyncRef}
        />
      </Canvas>

      {/* Top Draggable Word Bank + Per-Glyph 3D Water-Surface Songti Poetry */}
      <ComposingPoemSvgOverlay
        waveSyncRef={waveSyncRef}
        onPlaceStamp={handlePlaceStamp}
      />
    </div>
  );
}
