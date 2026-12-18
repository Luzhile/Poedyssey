import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createComposingWakeRibbonMaterial } from '../../shaders/ComposingOceanShader';

export interface ComposingWakeRibbonProps {
  reducedMotion: boolean;
  immediateReveal?: boolean;
}

/**
 * Extrudes a horizontal ribbon geometry along a 3D sea-plane curve with an arbitrary width profile,
 * preserving smooth UVs (u = curve progress 0..1, v = width 0..1) for dry-brush Kelvin wake shading.
 */
function buildVariableWidthRibbonGeometry(
  controlPoints: THREE.Vector3[],
  widthAtT: (t: number) => number,
  lengthSegments = 110
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(controlPoints, false, 'catmullrom', 0.5);
  const vertCount = (lengthSegments + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const right = new THREE.Vector3();

  for (let i = 0; i <= lengthSegments; i++) {
    const t = i / lengthSegments;
    curve.getPointAt(t, pt);
    curve.getTangentAt(t, tan);

    right.set(-tan.z, 0, tan.x);
    if (right.lengthSq() < 1e-6) {
      right.set(1, 0, 0);
    } else {
      right.normalize();
    }

    const halfW = widthAtT(t) * 0.5;
    const baseIdx = i * 2;

    positions[baseIdx * 3] = pt.x - right.x * halfW;
    positions[baseIdx * 3 + 1] = pt.y;
    positions[baseIdx * 3 + 2] = pt.z - right.z * halfW;
    normals[baseIdx * 3] = 0;
    normals[baseIdx * 3 + 1] = 1;
    normals[baseIdx * 3 + 2] = 0;
    uvs[baseIdx * 2] = t;
    uvs[baseIdx * 2 + 1] = 0;

    positions[(baseIdx + 1) * 3] = pt.x + right.x * halfW;
    positions[(baseIdx + 1) * 3 + 1] = pt.y;
    positions[(baseIdx + 1) * 3 + 2] = pt.z + right.z * halfW;
    normals[(baseIdx + 1) * 3] = 0;
    normals[(baseIdx + 1) * 3 + 1] = 1;
    normals[(baseIdx + 1) * 3 + 2] = 0;
    uvs[(baseIdx + 1) * 2] = t;
    uvs[(baseIdx + 1) * 2 + 1] = 1;

    if (i < lengthSegments) {
      const a = baseIdx;
      const b = baseIdx + 1;
      const c = baseIdx + 2;
      const d = baseIdx + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Multi-Arm Dry-Brush Kelvin Wake Foam Ribbons + Receding Distant Wind Island Silhouette.
 */
export function ComposingWakeRibbon({
  reducedMotion,
  immediateReveal = false,
}: ComposingWakeRibbonProps) {
  const mainMat = useMemo(() => createComposingWakeRibbonMaterial({ isSprayArm: false }), []);
  const sprayMat = useMemo(() => createComposingWakeRibbonMaterial({ isSprayArm: true }), []);
  const revealRef = useRef(immediateReveal || reducedMotion ? 1.0 : 0.06);
  const islandGroupRef = useRef<THREE.Group>(null);
  const islandMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const islandTipMatRef = useRef<THREE.MeshBasicMaterial>(null);

  // Broad sweeping lower-left dry-brush canvas enclosing all 6 curved poem lines
  const mainWakeGeo = useMemo(() => {
    const pts = [
      new THREE.Vector3(6.8, 0.05, -4.1),
      new THREE.Vector3(8.5, 0.05, -1.6),
      new THREE.Vector3(7.9, 0.05, 1.9),
      new THREE.Vector3(4.4, 0.05, 4.1),
      new THREE.Vector3(-0.6, 0.05, 3.0),
      new THREE.Vector3(-5.8, 0.05, 2.2),
      new THREE.Vector3(-11.4, 0.05, 2.9),
      new THREE.Vector3(-16.5, 0.05, 5.4),
    ];
    return buildVariableWidthRibbonGeometry(
      pts,
      (t) => THREE.MathUtils.lerp(0.48, 12.8, Math.pow(t, 0.66)),
      124
    );
  }, []);

  // Outer divergent Kelvin V-arm (~19.47 deg envelope) on lower-right curve
  const kelvinOuterArmGeo = useMemo(() => {
    const pts = [
      new THREE.Vector3(7.1, 0.04, -3.7),
      new THREE.Vector3(9.6, 0.04, -0.3),
      new THREE.Vector3(9.1, 0.04, 3.6),
      new THREE.Vector3(4.8, 0.04, 6.8),
      new THREE.Vector3(-1.8, 0.04, 7.2),
      new THREE.Vector3(-9.5, 0.04, 6.4),
    ];
    return buildVariableWidthRibbonGeometry(
      pts,
      (t) => THREE.MathUtils.lerp(0.32, 2.75, Math.pow(t, 0.85)) * (1.0 - Math.max(0, t - 0.78) * 2.2),
      84
    );
  }, []);

  // Upper divergent Kelvin V-crest peeling left from stern shoulder
  const kelvinInnerArmGeo = useMemo(() => {
    const pts = [
      new THREE.Vector3(6.5, 0.04, -4.2),
      new THREE.Vector3(2.2, 0.04, -2.6),
      new THREE.Vector3(-3.6, 0.04, -2.8),
      new THREE.Vector3(-10.2, 0.04, -2.1),
      new THREE.Vector3(-15.5, 0.04, -0.5),
    ];
    return buildVariableWidthRibbonGeometry(
      pts,
      (t) => THREE.MathUtils.lerp(0.28, 2.25, Math.pow(t, 0.8)) * (1.0 - Math.max(0, t - 0.72) * 2.4),
      72
    );
  }, []);

  useEffect(() => {
    return () => {
      mainMat.dispose();
      sprayMat.dispose();
      mainWakeGeo.dispose();
      kelvinOuterArmGeo.dispose();
      kelvinInnerArmGeo.dispose();
    };
  }, [mainMat, sprayMat, mainWakeGeo, kelvinOuterArmGeo, kelvinInnerArmGeo]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.getElapsedTime();
    const rm = reducedMotion ? 1.0 : 0.0;

    if (immediateReveal || reducedMotion) {
      revealRef.current = 1.0;
    } else if (revealRef.current < 1.0) {
      revealRef.current = Math.min(1.0, revealRef.current + dt * 0.85);
    }

    mainMat.uniforms.uTime.value = t;
    mainMat.uniforms.uReducedMotion.value = rm;
    mainMat.uniforms.uReveal.value = revealRef.current;

    sprayMat.uniforms.uTime.value = t + 0.35;
    sprayMat.uniforms.uReducedMotion.value = rm;
    sprayMat.uniforms.uReveal.value = Math.min(1.0, revealRef.current * 1.06);

    // Distant Wind Island recedes slowly into the upper-left horizon mist
    if (islandGroupRef.current) {
      const drift = reducedMotion ? 0.2 : Math.min(1.0, t / 20.0);
      islandGroupRef.current.position.set(
        -5.8 - drift * 4.5,
        0.02,
        -9.8 - drift * 3.8
      );
      const s = THREE.MathUtils.lerp(0.55, 0.30, drift);
      islandGroupRef.current.scale.setScalar(s);
      const fade = THREE.MathUtils.lerp(0.52, 0.08, drift);
      if (islandMatRef.current) islandMatRef.current.opacity = fade;
      if (islandTipMatRef.current) islandTipMatRef.current.opacity = fade * 0.78;
    }
  });

  return (
    <group>
      {/* Receding distant Wind Island silhouette dissolving into horizon mist */}
      <group ref={islandGroupRef} position={[-5.8, 0.02, -9.8]} scale={0.55} userData={{ skipNormalPass: true }}>
        <mesh position={[0, 0.16, 0]}>
          <cylinderGeometry args={[1.6, 2.2, 0.32, 9]} />
          <meshBasicMaterial ref={islandMatRef} color="#BFE4FA" transparent opacity={0.52} />
        </mesh>
        <mesh position={[0.15, 0.52, -0.1]}>
          <coneGeometry args={[0.9, 0.68, 6]} />
          <meshBasicMaterial ref={islandTipMatRef} color="#FFFFFF" transparent opacity={0.42} />
        </mesh>
      </group>

      {/* Primary sweeping Kelvin-wake dry-brush canvas */}
      <mesh
        geometry={mainWakeGeo}
        material={mainMat}
        userData={{ skipNormalPass: true }}
        renderOrder={2}
      />

      {/* Outer & upper Kelvin divergent V-spray arms */}
      <mesh
        geometry={kelvinOuterArmGeo}
        material={sprayMat}
        userData={{ skipNormalPass: true }}
        renderOrder={2}
      />
      <mesh
        geometry={kelvinInnerArmGeo}
        material={sprayMat}
        userData={{ skipNormalPass: true }}
        renderOrder={2}
      />
    </group>
  );
}
