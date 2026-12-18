import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createWindRibbonMaterial, createWindWallMaterial } from '../../shaders/WindWallShader';

export interface WindWallCurtainProps {
  radius: number;
  height: number;
  ribbonCount?: number;
  radialSpread?: number;
  fresnelPower?: number;
  opacity?: number;
  reducedMotion: boolean;
}

function seededRand(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Unified Airy Fresnel Wind Wall + Volumetric InstancedMesh Rising Wind Ribbons.
 * - Camera-facing sightline clears via Fresnel grazing mask so island buildings & sky stay unobstructed.
 * - Dual-layer periodic scrolling noise + domain warp + tapered needle tips eliminate barcode repetition.
 * - Sea-level churning white spray grounds the curtain directly into the ocean.
 */
export function WindWallCurtain({
  radius,
  height,
  ribbonCount = 52,
  radialSpread = 0.85,
  fresnelPower = 2.15,
  opacity = 0.86,
  reducedMotion,
}: WindWallCurtainProps) {
  const curtainMat = useMemo(
    () =>
      createWindWallMaterial({
        fresnelPower,
        opacity,
        foamHeight: Math.min(0.22, Math.max(0.11, 1.9 / Math.max(height, 1.0))),
      }),
    [fresnelPower, opacity, height]
  );

  const ribbonMat = useMemo(
    () =>
      createWindRibbonMaterial({
        maxRise: height * 0.56,
        opacity: opacity * 0.94,
        fresnelPower: Math.max(1.35, fresnelPower * 0.78),
      }),
    [height, opacity, fresnelPower]
  );

  const cylinderGeo = useMemo(
    () => new THREE.CylinderGeometry(radius * 1.04, radius, height, 72, 1, true),
    [radius, height]
  );

  const ribbonGeo = useMemo(() => {
    const base = new THREE.PlaneGeometry(1.0, 1.0, 2, 10);
    base.translate(0, 0.5, 0);

    const instData = new Float32Array(ribbonCount * 4);
    const instScale = new Float32Array(ribbonCount * 4);

    for (let i = 0; i < ribbonCount; i++) {
      const r0 = seededRand(i * 4 + 1.1);
      const r1 = seededRand(i * 4 + 2.3);
      const r2 = seededRand(i * 4 + 3.7);
      const r3 = seededRand(i * 4 + 5.3);
      const r4 = seededRand(i * 4 + 7.9);
      const r5 = seededRand(i * 4 + 11.1);

      const angle = ((i + (r0 - 0.5) * 0.65) / ribbonCount) * Math.PI * 2;
      const rRadius = radius + (r1 - 0.42) * radialSpread;
      const phase = r2;
      const speed = 0.095 + r3 * 0.115;

      const ribbonHeight = height * (0.28 + r4 * 0.28);
      const ribbonWidth = height * (0.022 + r5 * 0.018);
      const swayAmp = 0.06 + r0 * 0.12;
      const tintMix = r3;

      const idx = i * 4;
      instData[idx] = angle;
      instData[idx + 1] = rRadius;
      instData[idx + 2] = phase;
      instData[idx + 3] = speed;

      instScale[idx] = ribbonHeight;
      instScale[idx + 1] = ribbonWidth;
      instScale[idx + 2] = swayAmp;
      instScale[idx + 3] = tintMix;
    }

    base.setAttribute('aInstanceData', new THREE.InstancedBufferAttribute(instData, 4));
    base.setAttribute('aInstanceScale', new THREE.InstancedBufferAttribute(instScale, 4));
    return base;
  }, [radius, height, ribbonCount, radialSpread]);

  useEffect(() => {
    return () => {
      curtainMat.dispose();
      ribbonMat.dispose();
      cylinderGeo.dispose();
      ribbonGeo.dispose();
    };
  }, [curtainMat, ribbonMat, cylinderGeo, ribbonGeo]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    const rm = reducedMotion ? 1.0 : 0.0;
    curtainMat.uniforms.uTime.value = t;
    curtainMat.uniforms.uReducedMotion.value = rm;
    ribbonMat.uniforms.uTime.value = t;
    ribbonMat.uniforms.uReducedMotion.value = rm;
  });

  return (
    <group>
      <mesh
        position={[0, height * 0.5, 0]}
        geometry={cylinderGeo}
        material={curtainMat}
        userData={{ skipNormalPass: true }}
        renderOrder={4}
      />

      <instancedMesh
        args={[ribbonGeo, ribbonMat, ribbonCount]}
        frustumCulled={false}
        userData={{ skipNormalPass: true }}
        renderOrder={5}
      />
    </group>
  );
}
