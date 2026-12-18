import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createToonVermilionMaterial } from './ToonVermilionMaterial';
import { createSubHeadlampMaterial } from '../../shaders/UnderwaterEcosystemShaders';
import { PALETTE } from '../../theme/palette';

interface ProceduralSubProps {
  facing?: 1 | -1;
  reducedMotion?: boolean;
  showHeadlamp?: boolean;
  pitchRef?: React.MutableRefObject<number>;
}

/**
 * Streamlined retro spindle submarine matching Ref 2 (right) & Ref 3:
 * - Vermilion 2-tone spindle hull with white segmented hull rib rings
 * - 3 circular portholes on each flank (thick white ring + mist-blue glass)
 * - Trapezoidal conning tower + slender periscope/sonar mast
 */
export function ProceduralSub({
  facing = 1,
  reducedMotion = false,
  showHeadlamp = false,
  pitchRef,
}: ProceduralSubProps) {
  const groupRef = useRef<THREE.Group>(null);
  const propRef = useRef<THREE.Group>(null);

  const toonMat = useMemo(() => createToonVermilionMaterial(), []);
  const whiteMat = useMemo(() => new THREE.MeshBasicMaterial({ color: PALETTE.paper }), []);
  const mistMat = useMemo(() => new THREE.MeshBasicMaterial({ color: PALETTE.mist }), []);
  const headlampMat = useMemo(() => (showHeadlamp ? createSubHeadlampMaterial() : null), [showHeadlamp]);

  const { hullGeo, ribRadii } = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    const steps = 22;
    const halfLen = 2.15;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps; // 0 (stern) -> 1 (bow)
      const x = (t - 0.5) * 2 * halfLen;
      // Asymmetric spindle profile: plumper bow-center, sleek tapered stern
      const r = 0.62 * Math.pow(Math.sin(t * Math.PI), 0.72) * (0.85 + 0.22 * t);
      pts.push(new THREE.Vector2(Math.max(0.01, r), x));
    }
    const geo = new THREE.LatheGeometry(pts, 24);
    geo.rotateZ(-Math.PI / 2); // Align along X axis (+X bow)
    geo.computeVertexNormals();

    // Sample rib ring positions mapped cleanly outside the 3 portholes [-0.38, 0.04, 0.46]
    const ribXs = [-1.26, -0.78, 0.78, 1.32, 1.72];
    const ribs = ribXs.map((x) => {
      const t = x / (2 * halfLen) + 0.5;
      const r = 0.62 * Math.pow(Math.sin(t * Math.PI), 0.72) * (0.85 + 0.22 * t) + 0.012;
      return { x, r };
    });

    return { hullGeo: geo, ribRadii: ribs };
  }, []);

  useEffect(() => {
    return () => {
      toonMat.dispose();
      whiteMat.dispose();
      mistMat.dispose();
      headlampMat?.dispose();
      hullGeo.dispose();
    };
  }, [toonMat, whiteMat, mistMat, headlampMat, hullGeo]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = reducedMotion ? 0 : clock.getElapsedTime();
    if (groupRef.current) {
      const divePitch = pitchRef ? pitchRef.current : 0;
      groupRef.current.position.y = Math.sin(t * 1.4) * 0.06;
      groupRef.current.rotation.z = Math.sin(t * 1.1) * 0.025 + divePitch;
    }
    if (propRef.current && !reducedMotion) {
      propRef.current.rotation.x += dt * 7.5;
    }
  });

  const portholeXs = [-0.38, 0.04, 0.46];
  const halfLen = 2.15;
  const getHullRadiusAtX = (x: number) => {
    const t = Math.max(0.05, Math.min(0.95, x / (2 * halfLen) + 0.5));
    return 0.62 * Math.pow(Math.sin(t * Math.PI), 0.72) * (0.85 + 0.22 * t);
  };

  return (
    <group ref={groupRef} scale={[facing, 1, 1]}>
      {/* Main Spindle Hull */}
      <mesh geometry={hullGeo} material={toonMat} />

      {/* White Segmented Hull Ribs */}
      {ribRadii.map((rib, idx) => (
        <mesh key={idx} position={[rib.x, 0, 0]} rotation={[0, Math.PI / 2, 0]} material={whiteMat}>
          <torusGeometry args={[rib.r, 0.022, 8, 28]} />
        </mesh>
      ))}

      {/* 3 Circular Portholes snugly seated between central ribs */}
      {[1, -1].map((side) =>
        portholeXs.map((px, i) => {
          const zSeat = side * (getHullRadiusAtX(px) - 0.02);
          return (
            <group key={`${side}-${i}`} position={[px, 0.05, zSeat]}>
              <mesh material={whiteMat}>
                <torusGeometry args={[0.142, 0.03, 8, 20]} />
              </mesh>
              <mesh position={[0, 0, side * 0.006]} rotation={[0, side > 0 ? 0 : Math.PI, 0]} material={mistMat}>
                <circleGeometry args={[0.122, 20]} />
              </mesh>
            </group>
          );
        })
      )}

      {/* Trapezoidal Conning Tower */}
      <group position={[0.05, 0.68, 0]}>
        <mesh material={toonMat}>
          <cylinderGeometry args={[0.24, 0.38, 0.52, 12]} />
        </mesh>
        {/* White collar line */}
        <mesh position={[0, -0.22, 0]} rotation={[Math.PI / 2, 0, 0]} material={whiteMat}>
          <torusGeometry args={[0.37, 0.018, 6, 20]} />
        </mesh>
        {/* Slender Periscope & Sonar Mast */}
        <mesh position={[0.04, 0.52, 0]} material={toonMat}>
          <cylinderGeometry args={[0.022, 0.03, 0.62, 8]} />
        </mesh>
        <mesh position={[-0.08, 0.36, 0]} material={toonMat}>
          <boxGeometry args={[0.09, 0.22, 0.09]} />
        </mesh>
        <mesh position={[0.06, 0.82, 0]} material={whiteMat}>
          <sphereGeometry args={[0.03, 8, 8]} />
        </mesh>
      </group>

      {/* Rear Rudder, Stabilizer Fins & Crossed Propeller Blades */}
      <mesh position={[-1.92, 0, 0]} material={toonMat}>
        <boxGeometry args={[0.32, 0.62, 0.04]} />
      </mesh>
      <mesh position={[-1.92, 0, 0]} material={toonMat}>
        <boxGeometry args={[0.32, 0.04, 0.68]} />
      </mesh>
      <group ref={propRef} position={[-2.17, 0, 0]}>
        <mesh material={whiteMat} rotation={[Math.PI / 4, 0, 0]}>
          <boxGeometry args={[0.04, 0.36, 0.07]} />
        </mesh>
        <mesh material={whiteMat} rotation={[-Math.PI / 4, 0, 0]}>
          <boxGeometry args={[0.04, 0.36, 0.07]} />
        </mesh>
      </group>

      {/* Soft volumetric headlamp searchlight cone (+Y tip at bow, fanning forward +X) */}
      {showHeadlamp && headlampMat && (
        <mesh
          position={[5.25, -0.05, 0]}
          rotation={[0, 0, Math.PI / 2]}
          material={headlampMat}
          userData={{ skipNormalPass: true }}
        >
          <coneGeometry args={[1.35, 6.2, 24, 1, true]} />
        </mesh>
      )}
    </group>
  );
}
