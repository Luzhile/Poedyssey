import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Outlines } from '@react-three/drei';
import * as THREE from 'three';
import { createToonVermilionMaterial } from './ToonVermilionMaterial';
import { PALETTE } from '../../theme/palette';

interface ProceduralBoatProps {
  crossingLift?: number;
  sailBillow?: number;
  sailFurl?: number;
  sailFurlRef?: React.MutableRefObject<number>;
  bobAmplitude?: number;
  reducedMotion?: boolean;
  showWhiteOutline?: boolean;
}

/**
 * Single-masted vermilion sailboat matching Ref 2 (left):
 * - Sleek pointed hull with white gunwale highlight and open cockpit benches
 * - Slightly raked mast, small triangular foresail, broad triangular mainsail
 * - Strict 2-tone vermilion shading (#E32414 / #B51C12) + crisp #FFFFFF lines
 */
export function ProceduralBoat({
  crossingLift = 0,
  sailBillow = 0,
  sailFurl = 0,
  sailFurlRef,
  bobAmplitude = 0.06,
  reducedMotion = false,
  showWhiteOutline = false,
}: ProceduralBoatProps) {
  const groupRef = useRef<THREE.Group>(null);
  const mastGroupRef = useRef<THREE.Group>(null);
  const mainSailRef = useRef<THREE.Mesh>(null);
  const foreSailRef = useRef<THREE.Mesh>(null);

  const toonMat = useMemo(() => createToonVermilionMaterial(), []);
  const whiteMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: PALETTE.paper, side: THREE.DoubleSide }),
    []
  );
  const darkDeckMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: PALETTE.vermilionDark, side: THREE.DoubleSide }),
    []
  );

  // Hull geometry: sleek pointed bow (+Z forward -> oriented toward -Z as Three forward, rotated so bow points -Z)
  const { hullGeo, gunwaleGeo, mainSailGeo, foreSailGeo } = useMemo(() => {
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, -1.75); // pointed bow
    hullShape.quadraticCurveTo(0.68, -0.5, 0.56, 1.05);
    hullShape.lineTo(0.38, 1.52);
    hullShape.lineTo(-0.38, 1.52);
    hullShape.lineTo(-0.56, 1.05);
    hullShape.quadraticCurveTo(-0.68, -0.5, 0, -1.75);

    const extrudeHull = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.44,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.08,
      bevelSegments: 2,
    });
    extrudeHull.rotateX(Math.PI / 2);
    extrudeHull.translate(0, 0.34, 0);

    // White gunwale rim curve
    const rimPoints = [
      new THREE.Vector3(0, 0.46, -1.8),
      new THREE.Vector3(0.56, 0.41, -0.45),
      new THREE.Vector3(0.54, 0.4, 1.02),
      new THREE.Vector3(0.36, 0.42, 1.53),
      new THREE.Vector3(-0.36, 0.42, 1.53),
      new THREE.Vector3(-0.54, 0.4, 1.02),
      new THREE.Vector3(-0.56, 0.41, -0.45),
      new THREE.Vector3(0, 0.46, -1.8),
    ];
    const rimCurve = new THREE.CatmullRomCurve3(rimPoints, true);
    const rimGeo = new THREE.TubeGeometry(rimCurve, 48, 0.032, 6, true);

    // Broad triangular mainsail
    const mShape = new THREE.Shape();
    mShape.moveTo(0, 0);
    mShape.lineTo(1.38, -0.22);
    mShape.quadraticCurveTo(1.22, 1.55, 0.08, 3.25);
    mShape.lineTo(0, 0);
    const mGeo = new THREE.ShapeGeometry(mShape, 12);
    // Curve slightly in Z for volume
    const mPos = mGeo.attributes.position;
    for (let i = 0; i < mPos.count; i++) {
      const px = mPos.getX(i);
      const py = mPos.getY(i);
      mPos.setZ(i, Math.sin((px / 1.4) * Math.PI) * 0.22 * (1.0 - py / 4.0));
    }
    mGeo.computeVertexNormals();
    // Orient mainsail angled clearly so broad triangular sail reads cleanly from chase camera
    mGeo.rotateY(-Math.PI / 2 + 0.65);

    // Small triangular foresail
    const fShape = new THREE.Shape();
    fShape.moveTo(0, 0);
    fShape.lineTo(-0.88, -0.15);
    fShape.lineTo(0.02, 2.35);
    fShape.lineTo(0, 0);
    const fGeo = new THREE.ShapeGeometry(fShape, 8);
    const fPos = fGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const px = Math.abs(fPos.getX(i));
      fPos.setZ(i, Math.sin((px / 0.9) * Math.PI) * 0.14);
    }
    fGeo.computeVertexNormals();
    fGeo.rotateY(-Math.PI / 2 + 0.36);

    return {
      hullGeo: extrudeHull,
      gunwaleGeo: rimGeo,
      mainSailGeo: mGeo,
      foreSailGeo: fGeo,
    };
  }, []);

  useEffect(() => {
    return () => {
      toonMat.dispose();
      whiteMat.dispose();
      darkDeckMat.dispose();
      hullGeo.dispose();
      gunwaleGeo.dispose();
      mainSailGeo.dispose();
      foreSailGeo.dispose();
    };
  }, [toonMat, whiteMat, darkDeckMat, hullGeo, gunwaleGeo, mainSailGeo, foreSailGeo]);

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = reducedMotion ? 0 : clock.getElapsedTime();
    const bob = Math.sin(t * 1.9) * bobAmplitude;
    groupRef.current.position.y = bob + crossingLift;
    groupRef.current.rotation.z = Math.sin(t * 1.4) * 0.035;
    groupRef.current.rotation.x = Math.cos(t * 1.7) * 0.025;

    const billowScale = 1 + sailBillow * 0.35;
    const rawFurl = sailFurlRef ? sailFurlRef.current : sailFurl;
    const furl = Math.max(0, Math.min(1, rawFurl));
    const sailHeightScale = Math.max(0.02, 1 - furl * 0.96);
    const sailWidthScale = Math.max(0.14, 1 - furl * 0.82);

    if (mainSailRef.current) {
      mainSailRef.current.scale.set(
        billowScale * sailWidthScale,
        (1 + sailBillow * 0.12) * sailHeightScale,
        billowScale * sailWidthScale
      );
      mainSailRef.current.position.y = 0.55 - furl * 0.28;
    }
    if (foreSailRef.current) {
      foreSailRef.current.scale.set(
        billowScale * sailWidthScale,
        (1 + sailBillow * 0.12) * sailHeightScale,
        billowScale * sailWidthScale
      );
      foreSailRef.current.position.y = 0.45 - furl * 0.22;
    }
    if (mastGroupRef.current) {
      // Gently telescope mast downward as boat prepares to submerge
      const mastScaleY = 1 - Math.max(0, (furl - 0.35) / 0.65) * 0.48;
      mastGroupRef.current.scale.set(1, mastScaleY, 1);
    }
  });

  return (
    <group ref={groupRef}>
      {/* Main Hull */}
      <mesh geometry={hullGeo} material={toonMat}>
        {showWhiteOutline && (
          <group userData={{ skipNormalPass: true }}>
            <Outlines color="#FFFFFF" thickness={0.042} angle={Math.PI} />
          </group>
        )}
      </mesh>
      {/* Open Cockpit Recess */}
      <mesh position={[0, 0.486, 0.32]} rotation={[-Math.PI / 2, 0, 0]} material={darkDeckMat}>
        <planeGeometry args={[0.66, 1.55]} />
      </mesh>
      {/* White Cockpit Benches & Gunwale */}
      <mesh geometry={gunwaleGeo} material={whiteMat} />
      <mesh position={[0, 0.502, 0.08]} material={whiteMat}>
        <boxGeometry args={[0.68, 0.036, 0.14]} />
      </mesh>
      <mesh position={[0, 0.502, 0.72]} material={whiteMat}>
        <boxGeometry args={[0.60, 0.036, 0.14]} />
      </mesh>

      {/* Slightly Raked Main Mast */}
      <group ref={mastGroupRef} position={[0, 0.35, -0.25]} rotation={[0.06, 0, 0]}>
        <mesh position={[0, 1.8, 0]} material={toonMat}>
          <cylinderGeometry args={[0.032, 0.048, 3.65, 8]} />
        </mesh>
        {/* Boom */}
        <mesh position={[0, 0.45, 0.72]} rotation={[Math.PI / 2 - 0.15, 0, 0]} material={toonMat}>
          <cylinderGeometry args={[0.024, 0.028, 1.48, 6]} />
        </mesh>
        {/* Mainsail */}
        <mesh ref={mainSailRef} position={[0, 0.55, 0.04]} geometry={mainSailGeo} material={toonMat}>
          {showWhiteOutline && (
            <group userData={{ skipNormalPass: true }}>
              <Outlines color="#FFFFFF" thickness={0.036} angle={Math.PI} />
            </group>
          )}
        </mesh>
        {/* Foresail */}
        <mesh ref={foreSailRef} position={[0, 0.45, -0.15]} geometry={foreSailGeo} material={toonMat}>
          {showWhiteOutline && (
            <group userData={{ skipNormalPass: true }}>
              <Outlines color="#FFFFFF" thickness={0.036} angle={Math.PI} />
            </group>
          )}
        </mesh>
        {/* Crisp white forestay & backstay lines */}
        <mesh position={[0, 1.65, -0.75]} rotation={[0.42, 0, 0]} material={whiteMat}>
          <cylinderGeometry args={[0.008, 0.008, 3.25, 4]} />
        </mesh>
        <mesh position={[0, 1.75, 0.85]} rotation={[-0.45, 0, 0]} material={whiteMat}>
          <cylinderGeometry args={[0.008, 0.008, 3.55, 4]} />
        </mesh>
      </group>
    </group>
  );
}
