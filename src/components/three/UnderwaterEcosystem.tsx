import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createAnomalyPulseMaterial,
  createBoulderMaterial,
  createCoralMaterial,
  createCurrentVortexMaterial,
  createFishSchoolMaterial,
  createKelpRibbonMaterial,
  createOceanUndersideMaterial,
  createReefTerrainMaterial,
  createSeagrassMaterial,
  createShipwreckSailMaterial,
  createShipwreckWoodMaterial,
  createStratumTrailMaterial,
  createUnderwaterBackdropMaterial,
  createVolumetricGodRaysMaterial,
  createWhiteHotspotMaterial,
} from '../../shaders/UnderwaterEcosystemShaders';
import { extractIsosurface, fbm3 } from '../../utils/marchingTetrahedra';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function seededRand(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function floorFbm(x: number, z: number): number {
  const n1 = Math.sin(x * 0.24 + z * 0.19) * Math.cos(x * 0.17 - z * 0.27);
  const n2 = Math.sin(x * 0.58 - z * 0.44 + 1.7) * 0.48;
  const n3 = Math.cos(x * 1.15 + z * 0.92 - 0.8) * 0.22;
  return (n1 + n2 + n3) / 1.7;
}

/**
 * Continuous 3D ocean floor elevation extending smoothly from under the camera (z=+32)
 * all the way back to the distant horizon (z=-88).
 */
export function sampleSeabedY(x: number, z: number): number {
  // Slight sandy channel near central axis & bubble vent (-2.4), terraced reef shelf for wreck (4.2, -1.5)
  const centralTrough = -0.58 * Math.exp(-((x + 2.0) * (x + 2.0) + z * z * 0.24) / 26.0);
  const wreckReefBank = 0.86 * Math.exp(-((x - 4.4) * (x - 4.4) + (z + 1.5) * (z + 1.5)) / 22.0);
  const ventKnoll = 0.28 * Math.exp(-((x + 2.4) * (x + 2.4) + (z + 0.5) * (z + 0.5)) / 4.2);

  // Foreground framing reef shelves at lower-left and lower-right, plus rising canyon wings
  const fgLeftShelf = 0.72 * Math.exp(-((x + 12.2) * (x + 12.2) + (z - 5.2) * (z - 5.2)) / 24.0);
  const fgRightShelf = 0.78 * Math.exp(-((x - 11.4) * (x - 11.4) + (z - 5.0) * (z - 5.0)) / 26.0);
  const outerWings = smoothstep(12.5, 38.0, Math.abs(x)) * 2.45;
  const deepRise = smoothstep(-14.0, -48.0, z) * 1.65;
  const foregroundBowl = -0.25 * smoothstep(7.5, 22.0, z);

  const dunes = floorFbm(x, z) * 0.58 + Math.sin(x * 0.13 + z * 0.08) * 0.32;

  const y =
    -5.32 +
    centralTrough +
    wreckReefBank +
    ventKnoll +
    fgLeftShelf +
    fgRightShelf +
    outerWings +
    deepRise +
    foregroundBowl +
    dunes;
  return Math.min(-3.82, y);
}

function mergePartGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
  }

  const posOut = new Float32Array(totalVerts * 3);
  const nrmOut = new Float32Array(totalVerts * 3);
  let offset = 0;

  for (const g of nonIndexed) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    posOut.set(pos.array as Float32Array, offset);
    nrmOut.set(nrm.array as Float32Array, offset);
    offset += pos.count * 3;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nrmOut, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Expansive continuous sandy & rocky seabed (160 x 120) with no foreground cut.
 */
function buildSeabedGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(160, 120, 128, 96);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) - 28;
    pos.setZ(i, z);
    pos.setY(i, sampleSeabedY(x, z));
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Asymmetric stratified limestone reef walls & terraced canyon ledges extracted via Marching Tetrahedra
 * (replaces the earlier artificial symmetrical twin arches).
 * - Left grotto shelf (-24 .. -7.5): stepped overhang framing the 4 horizontal fish strata
 * - Open sunlit central valley (-6.5 .. +2.5): keeps deep canyon perspective open
 * - Right tiered reef wall (+3.2 .. +24): natural craggy limestone shoulder behind the horizontal shipwreck
 */
function buildLayeredReefCliffGeometry(): THREE.BufferGeometry {
  return extractIsosurface({
    boundsMin: [-24, -7.2, -19.5],
    boundsMax: [24, 5.8, -3.2],
    resolution: [52, 22, 16],
    isoLevel: 0,
    gradStep: 0.24,
    densityFn: (x, y, z) => {
      const zEnv = Math.min(z - (-18.8), -3.9 - z) * 0.50;
      const xEnv = Math.min(x - (-23.0), 23.0 - x) * 0.45;

      // Left coastal grotto shelf + terraced upper lip
      const leftCliff = smoothstep(-5.5, -16.5, x) * 6.8;
      // Stepped right limestone reef rising asymmetrically behind the shipwreck
      const rightTerrace = smoothstep(2.2, 11.5, x) * 4.4 + smoothstep(11.5, 22.0, x) * 3.8;
      // Subtle low rocky spur at x ~ -4.5, z ~ -15 for spatial rhythm without blocking central god-rays
      const midSpur = Math.exp(-((x + 4.4) * (x + 4.4) + (z + 15.2) * (z + 15.2)) / 18.0) * 2.2;

      // Natural recessed seabed floor through central valley (x in [-6, +2])
      const centralValley = -2.4 * Math.exp(-((x + 1.4) * (x + 1.4)) / 22.0);
      const roofY = -2.75 + leftCliff + rightTerrace + midSpur + centralValley;

      let density = roofY - y;
      if (y < -5.8) density += (-5.8 - y) * 1.45;

      // Carve a natural shaded undercut grotto overhang behind the left fish strata (x=-10.2, y=-0.9)
      const grottoDx = (x + 10.6) * 0.42;
      const grottoDy = (y + 1.0) * 0.65;
      const grottoDz = (z + 7.2) * 0.25;
      const grottoR = Math.hypot(grottoDx, grottoDy, Math.max(0, -grottoDz));
      density -= Math.max(0, 2.35 - grottoR) * 2.1;

      // Stratified sedimentary rock ledges + coastal limestone detail
      const strataNoise = fbm3(x * 0.14, y * 0.14, z * 0.14, 2);
      const strataLedges = Math.sin(y * 2.5 + strataNoise * 1.4) * 0.28;
      const organicRock = fbm3(x * 0.17 + 1.4, y * 0.24, z * 0.18, 3) * 1.18;
      density += organicRock + strataLedges;

      return Math.min(density, zEnv, xEnv);
    },
  });
}

/**
 * Craggy irregular coastal limestone spurs clinging to the upper ocean surface on the upper-right
 * (natural coastal underside without any flat bottom cut or centered dome).
 */
function buildIslandRootUndersideGeometry(): THREE.BufferGeometry {
  return extractIsosurface({
    boundsMin: [2.5, 4.1, -12.0],
    boundsMax: [18.5, 7.6, 2.0],
    resolution: [28, 12, 14],
    isoLevel: 0,
    gradStep: 0.24,
    densityFn: (x, y, z) => {
      const cx = (x - 11.8) / 8.0;
      const cz = (z + 4.8) / 6.2;
      const radial = Math.hypot(cx, cz);
      const waveFloor = 4.95 + fbm3(x * 0.24, 1.3, z * 0.24, 2) * 0.85;
      const yFrac = clamp01((y - waveFloor) / 2.4);
      const shelfRadius = 1.05 * Math.pow(yFrac, 0.45) + 0.08;
      let density = (shelfRadius - radial) * 3.8;

      // Craggy tapered limestone spurs on the upper-right coastal shelf
      const spur1 = Math.exp(-((x - 9.8) * (x - 9.8) + (z + 3.8) * (z + 3.8)) / 4.8) * 1.15;
      const spur2 = Math.exp(-((x - 14.2) * (x - 14.2) + (z + 6.2) * (z + 6.2)) / 7.5) * 1.35;
      density += spur1 + spur2;
      density = Math.min(density, (7.05 - y) * 1.8);
      density += fbm3(x * 0.28 + 3.7, y * 0.36, z * 0.24, 3) * 1.05;

      return density;
    },
  });
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Asymmetric distant abyssal ridges and towering sea-stack silhouettes fading smoothly into Beer-Lambert mist.
 */
function buildFarCanyonGeometry(): THREE.BufferGeometry {
  return extractIsosurface({
    boundsMin: [-46, -9.0, -52],
    boundsMax: [46, 11.5, -23],
    resolution: [36, 14, 10],
    isoLevel: 0,
    gradStep: 0.45,
    densityFn: (x, y, z) => {
      const zEnv = Math.min(z - (-50.5), -24.2 - z) * 0.35;
      const xEnv = Math.min(x - (-44.5), 44.5 - x) * 0.35;

      const leftRidge = smoothstep(-2.0, -24.0, x) * 8.4;
      const rightRidge = smoothstep(5.5, 28.0, x) * 9.2;
      const stackA = Math.exp(-((x + 6.5) * (x + 6.5) + (z + 36.0) * (z + 36.0)) / 18.0) * 6.4;
      const stackB = Math.exp(-((x - 7.8) * (x - 7.8) + (z + 41.0) * (z + 41.0)) / 24.0) * 7.2;

      const topY = -2.8 + leftRidge + rightRidge + stackA + stackB;
      let density = topY - y;
      density += fbm3(x * 0.10, y * 0.17, z * 0.11, 3) * 2.6;
      density += Math.sin(y * 1.6 + x * 0.12) * 0.35;

      return Math.min(density, zEnv, xEnv);
    },
  });
}

/**
 * Stratified mossy reef boulder with crisp organic facets for Moebius ink lines.
 */
function buildSmoothBoulderGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const strata = 0.08 * Math.sin(y * 5.2 + x * 1.4);
    const warp =
      0.86 +
      0.16 * Math.sin(x * 2.5 + y * 1.9) +
      0.11 * Math.cos(z * 3.1 - x * 2.2) +
      strata;
    const flatten = y < 0 ? 0.56 : 0.90;
    pos.setXYZ(i, x * warp, y * warp * flatten, z * warp);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Lush 7-blade gracefully arching seagrass tuft (base at y = 0, height ~ 1.05).
 */
function buildSeagrassTuftGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 7; b++) {
    const angle = (b / 7) * Math.PI * 2 + 0.22;
    const h = 0.68 + (b % 3) * 0.19;
    const width = 0.115 + (b % 2) * 0.025;
    const blade = new THREE.PlaneGeometry(width, h, 1, 6);
    const pos = blade.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i) + h * 0.5;
      const t = Math.max(0, Math.min(1, ly / h));
      const taper = 1.0 - Math.pow(t, 1.35) * 0.88;
      const arch = t * t * 0.24;
      pos.setXYZ(i, lx * taper, ly, arch);
    }
    blade.rotateY(angle);
    blade.translate(Math.cos(angle) * 0.08, 0, Math.sin(angle) * 0.08);
    blade.computeVertexNormals();
    parts.push(blade);
  }
  return mergePartGeometries(parts);
}

/**
 * Tiered Subnautica-style Table Coral (sturdy stalk + 3 ruffled undulating shelf plates).
 */
function buildTableCoralGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stalk = new THREE.CylinderGeometry(0.11, 0.18, 0.55, 8);
  stalk.translate(0, 0.26, 0);
  stalk.computeVertexNormals();
  parts.push(stalk);

  const shelves = [
    { rx: 0, ry: 0.42, rz: 0, rad: 0.78, tiltX: 0.08, tiltZ: -0.06 },
    { rx: 0.28, ry: 0.64, rz: 0.14, rad: 0.56, tiltX: -0.1, tiltZ: 0.11 },
    { rx: -0.24, ry: 0.28, rz: -0.18, rad: 0.48, tiltX: 0.12, tiltZ: 0.08 },
  ];
  for (const s of shelves) {
    const disc = new THREE.CylinderGeometry(s.rad, s.rad * 0.72, 0.09, 16, 1);
    const pos = disc.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const ang = Math.atan2(pz, px);
      const r = Math.hypot(px, pz);
      const scallop = 1.0 + 0.14 * Math.sin(ang * 6.0) + 0.06 * Math.cos(ang * 11.0);
      const cup = r * r * 0.14;
      pos.setXYZ(i, px * scallop, py + cup, pz * scallop);
    }
    disc.rotateX(s.tiltX);
    disc.rotateZ(s.tiltZ);
    disc.translate(s.rx, s.ry, s.rz);
    disc.computeVertexNormals();
    parts.push(disc);
  }
  return mergePartGeometries(parts);
}

/**
 * Tube Coral Cluster (5 splayed cylindrical coral tubes with flared crowns).
 */
function buildTubeCoralGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tubes = [
    { x: 0, z: 0, h: 0.94, r: 0.12, tx: 0.04, tz: -0.04 },
    { x: 0.19, z: 0.1, h: 0.74, r: 0.1, tx: 0.18, tz: -0.22 },
    { x: -0.18, z: 0.14, h: 0.68, r: 0.095, tx: 0.22, tz: 0.2 },
    { x: -0.14, z: -0.16, h: 0.80, r: 0.105, tx: -0.2, tz: 0.16 },
    { x: 0.15, z: -0.17, h: 0.58, r: 0.085, tx: -0.24, tz: -0.15 },
  ];
  for (const tb of tubes) {
    const body = new THREE.CylinderGeometry(tb.r * 1.18, tb.r * 0.78, tb.h, 10, 2);
    body.translate(0, tb.h * 0.5, 0);
    body.rotateX(tb.tx);
    body.rotateZ(tb.tz);
    body.translate(tb.x, 0, tb.z);
    body.computeVertexNormals();
    parts.push(body);

    const lip = new THREE.TorusGeometry(tb.r * 1.08, tb.r * 0.22, 6, 10);
    lip.rotateX(Math.PI / 2);
    lip.translate(0, tb.h, 0);
    lip.rotateX(tb.tx);
    lip.rotateZ(tb.tz);
    lip.translate(tb.x, 0, tb.z);
    lip.computeVertexNormals();
    parts.push(lip);
  }
  return mergePartGeometries(parts);
}

/**
 * Branching Staghorn Coral.
 */
function buildStaghornCoralGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.08, 0.14, 0.65, 8);
  trunk.translate(0, 0.3, 0);
  trunk.computeVertexNormals();
  parts.push(trunk);

  const branches = [
    { x: -0.18, y: 0.62, z: 0.06, rz: 0.48, rx: 0.14, len: 0.55 },
    { x: 0.18, y: 0.64, z: -0.05, rz: -0.45, rx: -0.12, len: 0.58 },
    { x: 0.02, y: 0.72, z: 0.18, rz: 0.1, rx: 0.52, len: 0.5 },
    { x: -0.32, y: 0.94, z: 0.12, rz: 0.65, rx: -0.18, len: 0.38 },
    { x: 0.34, y: 0.96, z: -0.08, rz: -0.62, rx: 0.22, len: 0.4 },
    { x: 0.04, y: 0.98, z: -0.22, rz: -0.14, rx: -0.54, len: 0.36 },
  ];
  for (const b of branches) {
    const cyl = new THREE.CylinderGeometry(0.045, 0.075, b.len, 7);
    cyl.rotateZ(b.rz);
    cyl.rotateX(b.rx);
    cyl.translate(b.x, b.y, b.z);
    cyl.computeVertexNormals();
    parts.push(cyl);

    const tip = new THREE.SphereGeometry(0.05, 7, 6);
    tip.translate(
      b.x - Math.sin(b.rz) * b.len * 0.48,
      b.y + Math.cos(b.rz) * Math.cos(b.rx) * b.len * 0.48,
      b.z + Math.sin(b.rx) * b.len * 0.48
    );
    tip.computeVertexNormals();
    parts.push(tip);
  }
  return mergePartGeometries(parts);
}

/**
 * Brain Coral Dome with sinusoidal surface ridges.
 */
function buildBrainCoralGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.55, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const fold = 1.0 + 0.09 * Math.sin(x * 16.0 + Math.cos(z * 12.0) * 1.4);
    pos.setXYZ(i, x * fold, y * 0.78 * fold, z * fold);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Graceful Branching Gorgonian Sea-Fan Coral (5th coral species, gently swaying).
 */
function buildSeaFanGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.CylinderGeometry(0.03, 0.06, 0.38, 6);
  stem.translate(0, 0.19, 0);
  stem.computeVertexNormals();
  parts.push(stem);

  const fanRibs = [
    { x: 0, y: 0.65, rz: 0.0, len: 0.92, w: 0.028 },
    { x: -0.18, y: 0.62, rz: 0.36, len: 0.85, w: 0.024 },
    { x: 0.18, y: 0.62, rz: -0.36, len: 0.85, w: 0.024 },
    { x: -0.35, y: 0.52, rz: 0.66, len: 0.68, w: 0.02 },
    { x: 0.35, y: 0.52, rz: -0.66, len: 0.68, w: 0.02 },
  ];
  for (const r of fanRibs) {
    const rib = new THREE.CylinderGeometry(r.w * 0.65, r.w * 1.15, r.len, 5);
    rib.rotateZ(r.rz);
    rib.translate(r.x, r.y, 0);
    rib.computeVertexNormals();
    parts.push(rib);
  }

  // Lacy scalloped gorgonian fan web bridging the ribs
  const web = new THREE.PlaneGeometry(1.18, 0.88, 10, 6);
  const pos = web.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const u = px / 0.59;
    const v = (py + 0.44) / 0.88;
    const fanWidth = 0.25 + 0.78 * Math.sin(v * Math.PI * 0.72);
    const scallop = 0.05 * Math.sin(u * 14.0) * v;
    const billow = Math.sin(u * Math.PI * 0.5) * 0.09 * v;
    pos.setXYZ(i, px * fanWidth, 0.28 + v * 0.88 + scallop, billow);
  }
  web.computeVertexNormals();
  parts.push(web);

  return mergePartGeometries(parts);
}

/**
 * Streamlined 3D Fish Mesh (facing +X, smooth tapered fusiform body + tail & dorsal fin).
 */
function buildStreamlinedFishGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.SphereGeometry(0.22, 12, 8);
  body.scale(1.9, 0.65, 0.44);
  const bPos = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    const y = bPos.getY(i);
    const z = bPos.getZ(i);
    const tailPinch = x < 0 ? Math.max(0.22, 1.0 + x * 1.15) : 1.0 - x * 0.28;
    bPos.setXYZ(i, x, y * tailPinch, z * tailPinch);
  }
  body.computeVertexNormals();
  parts.push(body);

  const tail = new THREE.BufferGeometry();
  tail.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([
        -0.30, 0.0, 0.0,
        -0.54, 0.19, 0.0,
        -0.46, 0.0, 0.0,
        -0.30, 0.0, 0.0,
        -0.46, 0.0, 0.0,
        -0.54, -0.18, 0.0,
      ]),
      3
    )
  );
  tail.computeVertexNormals();
  parts.push(tail);

  const dorsal = new THREE.BufferGeometry();
  dorsal.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([0.08, 0.11, 0, -0.14, 0.24, 0, -0.22, 0.08, 0]), 3)
  );
  dorsal.computeVertexNormals();
  parts.push(dorsal);

  return mergePartGeometries(parts);
}

/**
 * Unmistakable Parametric Wooden Sailboat Hull + Mast & Spar
 * Local frame: +X = pointed upturned bow, -X = transom stern, +Y = deck/mast up, ±Z = port/starboard.
 * When capsized ~82° sideways in JSX, players immediately read the pointed bow, keel, curved planks,
 * open deck benches, cabin, and horizontal mast + tattered vermilion sail.
 */
function buildShipwreckGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Lofted wooden sailboat hull shell (outer bilge -> sheer gunwale -> inner cockpit floor)
  const uCount = 14;
  const profileV = [
    { zSign: 0.0, yOff: -0.62, wScale: 0.0 },   // keel spine
    { zSign: -0.65, yOff: -0.44, wScale: 0.56 }, // port lower bilge
    { zSign: -1.0, yOff: -0.08, wScale: 0.94 },  // port beam
    { zSign: -0.94, yOff: 0.34, wScale: 0.90 },  // port sheer rail
    { zSign: -0.78, yOff: 0.12, wScale: 0.72 },  // port deck bench level
    { zSign: 0.0, yOff: 0.06, wScale: 0.0 },     // cockpit floor centerline
    { zSign: 0.78, yOff: 0.12, wScale: 0.72 },   // starboard deck bench level
    { zSign: 0.94, yOff: 0.34, wScale: 0.90 },   // starboard sheer rail
    { zSign: 1.0, yOff: -0.08, wScale: 0.94 },   // starboard beam
    { zSign: 0.65, yOff: -0.44, wScale: 0.56 },  // starboard lower bilge
    { zSign: 0.0, yOff: -0.62, wScale: 0.0 },    // close keel spine
  ];
  const vLen = profileV.length;

  const grid: THREE.Vector3[][] = [];
  for (let iu = 0; iu <= uCount; iu++) {
    const u = iu / uCount; // 0 = stern (-2.4), 1 = pointed bow (+2.75)
    const xBase = THREE.MathUtils.lerp(-2.4, 2.75, u);
    // Boat width envelope: full at midships (u~0.42), sleek transom at stern (u=0), sharp prow at bow (u=1)
    const beamWidth =
      u < 0.45
        ? 0.52 + 0.36 * Math.sin((u / 0.45) * Math.PI * 0.5)
        : 0.88 * Math.pow(Math.max(0, 1.0 - (u - 0.45) / 0.55), 0.78);
    // Classic sailboat sheer rise toward upturned bow & gentle stern rise
    const sheerLift = Math.pow(Math.max(0, (u - 0.45) / 0.55), 1.65) * 0.46 + (1.0 - u) * 0.12;
    const keelDrop = Math.sin(u * Math.PI) * 0.18;

    const ring: THREE.Vector3[] = [];
    for (let iv = 0; iv < vLen; iv++) {
      const pv = profileV[iv];
      const z = pv.zSign * beamWidth * pv.wScale;
      const bowPinchY = u > 0.85 ? (u - 0.85) * 2.2 : 0;
      const y = pv.yOff * (1.0 - bowPinchY * 0.35) + sheerLift - (pv.yOff < -0.4 ? keelDrop : 0);
      const x = xBase + (pv.yOff > 0.2 && u > 0.88 ? 0.14 : 0);
      ring.push(new THREE.Vector3(x, y, z));
    }
    grid.push(ring);
  }

  const hullPos: number[] = [];
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    hullPos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  for (let iu = 0; iu < uCount; iu++) {
    for (let iv = 0; iv < vLen - 1; iv++) {
      const a = grid[iu][iv];
      const b = grid[iu + 1][iv];
      const c = grid[iu + 1][iv + 1];
      const d = grid[iu][iv + 1];
      pushTri(a, b, c);
      pushTri(a, c, d);
    }
  }

  // Cap flat transom stern at iu = 0
  const sternCenter = new THREE.Vector3(-2.4, -0.02, 0);
  for (let iv = 0; iv < vLen - 1; iv++) {
    pushTri(sternCenter, grid[0][iv + 1], grid[0][iv]);
  }

  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(hullPos, 3));
  hullGeo.computeVertexNormals();
  parts.push(hullGeo);

  // 2. Prominent central keel fin & stern rudder blade
  const keel = new THREE.BoxGeometry(3.8, 0.26, 0.11);
  keel.translate(-0.15, -0.70, 0);
  keel.computeVertexNormals();
  parts.push(keel);

  const rudder = new THREE.BoxGeometry(0.46, 0.62, 0.08);
  rudder.rotateZ(0.18);
  rudder.translate(-2.48, -0.34, 0);
  rudder.computeVertexNormals();
  parts.push(rudder);

  // 3. 3 Interior wooden thwarts (cross-benches) & aft deck cabin
  for (const tx of [-0.55, 0.45, 1.35]) {
    const span = tx > 1.0 ? 0.95 : 1.38;
    const bench = new THREE.BoxGeometry(0.24, 0.08, span);
    bench.translate(tx, 0.22, 0);
    bench.computeVertexNormals();
    parts.push(bench);
  }

  const cabin = new THREE.BoxGeometry(0.95, 0.34, 0.86);
  cabin.translate(-1.55, 0.30, 0);
  cabin.computeVertexNormals();
  parts.push(cabin);

  // 4. Pointed Bowsprit jutting forward from the upturned bow prow
  const bowsprit = new THREE.CylinderGeometry(0.032, 0.065, 1.25, 7);
  bowsprit.rotateZ(-1.38);
  bowsprit.translate(2.98, 0.66, 0);
  bowsprit.computeVertexNormals();
  parts.push(bowsprit);

  // 5. Tall Mainmast rising from midships (+Y in local coords -> horizontal in world coords)
  const mast = new THREE.CylinderGeometry(0.055, 0.095, 3.65, 9);
  mast.rotateZ(0.08);
  mast.translate(0.32, 1.82, 0);
  mast.computeVertexNormals();
  parts.push(mast);

  // Boom & angled gaff spar holding the tattered vermilion sail
  const boom = new THREE.CylinderGeometry(0.035, 0.045, 2.55, 7);
  boom.rotateZ(Math.PI / 2 - 0.10);
  boom.translate(-0.92, 0.78, 0.05);
  boom.computeVertexNormals();
  parts.push(boom);

  const gaff = new THREE.CylinderGeometry(0.028, 0.04, 2.25, 7);
  gaff.rotateZ(0.98);
  gaff.translate(-0.55, 2.45, 0.05);
  gaff.computeVertexNormals();
  parts.push(gaff);

  return mergePartGeometries(parts);
}

/**
 * Broad triangular tattered lateen sail billowing cleanly from the sailboat mast & boom.
 */
function buildShipwreckSailGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(3.2, 3.1, 14, 10);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i); // -1.6 .. +1.6
    const ly = pos.getY(i); // -1.55 .. +1.55
    const u = clamp01((lx + 1.6) / 3.2); // 0 = aft leech (-2.35), 1 = masthead luff (+0.52)
    const v = clamp01((ly + 1.55) / 3.1); // 0 = boom edge, 1 = gaff/masthead peak

    // Full dramatic triangular sail silhouette tapering toward the aft boom clew
    const worldX = THREE.MathUtils.lerp(-2.35 + v * 0.55, 0.42 - v * 0.12, u);
    const maxV = Math.max(0.14, Math.pow(u, 0.58));
    const clampedV = v * maxV;
    const bottomEdge = 0.62 + (1.0 - u) * 0.24;
    const topEdge = 3.65;
    const worldY = THREE.MathUtils.lerp(bottomEdge, topEdge, clampedV);

    // Frayed tattered trailing scallops & broad underwater billowing camber
    const fray = (1.0 - u) * (0.14 * Math.sin(v * 15.0) + 0.07 * Math.cos(v * 25.0));
    const camber = Math.sin(u * Math.PI) * 0.38 * Math.sin(clampedV * Math.PI * 0.85);
    pos.setXYZ(i, worldX + fray, worldY, camber + 0.12);
  }
  g.computeVertexNormals();
  return g;
}

// Harmonious painterly marine gouache coral pigments (natural yet vivid enough to anchor the reef)
const CORAL_SWATCHES = ['#3C9BA8', '#5BB3A5', '#C7A06A', '#B6CFD4', '#B96E60', '#4A7B9C', '#69998A'];
const FISH_SWATCHES = ['#ECF9FF', '#D4F4FF'];
const FISH_STRATA_Y = [-1.65, -1.05, -0.45, 0.15];
const FISH_STRATA_DIR = [1, -1, 1, -1];

function smoothStepRange(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Keep immediate footprints clear right around the geothermal vent throat and shipwreck hull
function inAnomalyClearing(x: number, z: number): boolean {
  if (Math.hypot(x + 2.4, z + 0.5) < 2.25) return true;
  if (Math.hypot(x - 4.3, z + 1.5) < 2.45) return true;
  return false;
}

export function UnderwaterEcosystem({
  reducedMotion,
  axisRevealed,
  allScanned,
  detectedAnomalies,
  scannedAnomalies,
  onInspectAnomaly,
  onProbeCenter,
  subXRef,
  facingRef,
}: {
  reducedMotion: boolean;
  axisRevealed: boolean;
  allScanned: boolean;
  detectedAnomalies: string[];
  scannedAnomalies: string[];
  onInspectAnomaly: (id: string) => void;
  onProbeCenter?: () => void;
  subXRef: React.MutableRefObject<number>;
  facingRef: React.MutableRefObject<1 | -1>;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, []);

  // Shaders
  const backdropMat = useMemo(() => createUnderwaterBackdropMaterial(), []);
  const reefMat = useMemo(() => createReefTerrainMaterial(), []);
  const boulderMat = useMemo(() => createBoulderMaterial(), []);
  const undersideMat = useMemo(() => createOceanUndersideMaterial(), []);
  const godRayAmbientMat = useMemo(() => createVolumetricGodRaysMaterial(0.32), []);
  const godRaySpotlightMat = useMemo(() => createVolumetricGodRaysMaterial(0.86), []);
  const seagrassMat = useMemo(() => createSeagrassMaterial(), []);
  const kelpMat = useMemo(() => createKelpRibbonMaterial(), []);
  const coralMat = useMemo(() => createCoralMaterial(0.0), []);
  const coralSwayMat = useMemo(() => createCoralMaterial(1.0), []);
  const fishMat = useMemo(() => createFishSchoolMaterial(), []);
  const wreckMat = useMemo(() => createShipwreckWoodMaterial(), []);
  const sailMat = useMemo(() => createShipwreckSailMaterial(), []);
  const vortexMat = useMemo(() => createCurrentVortexMaterial(), []);
  const stratumPosMat = useMemo(() => createStratumTrailMaterial(1.0, 0.0), []);
  const stratumNegMat = useMemo(() => createStratumTrailMaterial(-1.0, 0.0), []);
  const bubbleGuideMat = useMemo(() => createStratumTrailMaterial(-1.0, 0.08), []);
  const pulseFishMat = useMemo(() => createAnomalyPulseMaterial(), []);
  const pulseBubblesMat = useMemo(() => createAnomalyPulseMaterial(), []);
  const pulseWreckMat = useMemo(() => createAnomalyPulseMaterial(), []);
  const pulseCenterMat = useMemo(() => createAnomalyPulseMaterial(), []);
  const hotspotFishMat = useMemo(() => createWhiteHotspotMaterial(), []);
  const hotspotBubblesMat = useMemo(() => createWhiteHotspotMaterial(), []);
  const hotspotWreckMat = useMemo(() => createWhiteHotspotMaterial(), []);
  const hotspotCenterMat = useMemo(() => createWhiteHotspotMaterial(), []);

  // 3D World Geometries
  const seabedGeo = useMemo(() => buildSeabedGeometry(), []);
  const cliffGeo = useMemo(() => buildLayeredReefCliffGeometry(), []);
  const islandRootGeo = useMemo(() => buildIslandRootUndersideGeometry(), []);
  const farCanyonGeo = useMemo(() => buildFarCanyonGeometry(), []);
  const boulderGeo = useMemo(() => buildSmoothBoulderGeometry(), []);
  const seagrassGeo = useMemo(() => buildSeagrassTuftGeometry(), []);
  const tableCoralGeo = useMemo(() => buildTableCoralGeometry(), []);
  const tubeCoralGeo = useMemo(() => buildTubeCoralGeometry(), []);
  const staghornGeo = useMemo(() => buildStaghornCoralGeometry(), []);
  const brainCoralGeo = useMemo(() => buildBrainCoralGeometry(), []);
  const seaFanGeo = useMemo(() => buildSeaFanGeometry(), []);
  const fishGeo = useMemo(() => buildStreamlinedFishGeometry(), []);
  const wreckGeo = useMemo(() => buildShipwreckGeometry(), []);
  const sailGeo = useMemo(() => buildShipwreckSailGeometry(), []);

  const kelpGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(0.56, 4.4, 2, 18);
    g.translate(0, 2.2, 0);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const h = Math.max(0, Math.min(1, y / 4.4));
      const bulbProfile = Math.sin(Math.pow(h, 0.72) * Math.PI);
      const ruffle = 1.0 + 0.30 * Math.sin(h * 26.0);
      const widthScale = Math.max(0.04, bulbProfile * ruffle * (1.0 - h * 0.28));
      pos.setX(i, x * widthScale);
      pos.setZ(i, Math.sin(h * 16.0) * 0.09 * (1.0 - Math.abs(x) * 2.0));
    }
    g.computeVertexNormals();
    return g;
  }, []);

  const vortexRibbons = useMemo(() => {
    const geos: THREE.TubeGeometry[] = [];
    for (let s = 0; s < 5; s++) {
      const pts: THREE.Vector3[] = [];
      const baseAngle = (s / 5) * Math.PI * 2;
      for (let i = 0; i <= 28; i++) {
        const t = i / 28;
        const y = THREE.MathUtils.lerp(2.8, -4.7, t);
        const r = THREE.MathUtils.lerp(4.0, 0.48, Math.pow(t, 0.85));
        const a = baseAngle + t * Math.PI * 2.4;
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r * 0.55));
      }
      geos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.045, 5, false));
    }
    return geos;
  }, []);

  const ventBaseY = useMemo(() => sampleSeabedY(-2.4, -0.5), []);
  const wreckBaseY = useMemo(() => sampleSeabedY(4.2, -1.5), []);

  // 90-degree bent luminous flow guide for Anomaly 2 ("气泡离缝后并未上浮，而是沿固定深度水平横移")
  const bubbleFlowGuideGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.4, ventBaseY + 0.5, -0.5),
      new THREE.Vector3(-2.4, -3.55, -0.5),
      new THREE.Vector3(-2.55, -3.22, -0.5),
      new THREE.Vector3(-6.4, -3.22, -0.5),
      new THREE.Vector3(-11.0, -3.22, -0.5),
    ]);
    return new THREE.TubeGeometry(curve, 36, 0.055, 6, false);
  }, [ventBaseY]);

  // 3 delicate convergence tethers pulling attention to central vortex as each anomaly is witnessed
  const convergenceTethers = useMemo(() => {
    const origins: Array<[number, number, number]> = [
      [-10.2, -0.75, -0.4],
      [-2.4, -3.2, -0.3],
      [4.2, -2.85, -0.4],
    ];
    return origins.map(([ox, oy, oz]) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ox, oy, oz),
        new THREE.Vector3(ox * 0.5, (oy - 0.6) * 0.5 + 0.55, oz * 0.5 - 0.2),
        new THREE.Vector3(0, -0.6, -0.4),
      ]);
      return new THREE.TubeGeometry(curve, 24, 0.036, 5, false);
    });
  }, []);

  // InstancedMesh & Anomaly Refs
  const boulderRef = useRef<THREE.InstancedMesh>(null);
  const seagrassRef = useRef<THREE.InstancedMesh>(null);
  const kelpRef = useRef<THREE.InstancedMesh>(null);
  const tableCoralRef = useRef<THREE.InstancedMesh>(null);
  const tubeCoralRef = useRef<THREE.InstancedMesh>(null);
  const staghornRef = useRef<THREE.InstancedMesh>(null);
  const brainRef = useRef<THREE.InstancedMesh>(null);
  const seaFanRef = useRef<THREE.InstancedMesh>(null);
  const fishRef = useRef<THREE.InstancedMesh>(null);
  const ventBubblesRef = useRef<THREE.InstancedMesh>(null);
  const subWakeRef = useRef<THREE.InstancedMesh>(null);
  const snowRef = useRef<THREE.InstancedMesh>(null);
  const vortexGroupRef = useRef<THREE.Group>(null);
  const ventGlowRef = useRef<THREE.Mesh>(null);
  const hotspotFishGroupRef = useRef<THREE.Group>(null);
  const hotspotBubblesGroupRef = useRef<THREE.Group>(null);
  const hotspotWreckGroupRef = useRef<THREE.Group>(null);
  const hotspotCenterGroupRef = useRef<THREE.Group>(null);
  const vortexFadeRef = useRef(allScanned || axisRevealed ? 1 : 0);

  // Smooth discovery bloom timers & animation states
  const prevDetectedRef = useRef<string[]>(detectedAnomalies);
  const revealStateRef = useRef({
    fish_layers: scannedAnomalies.includes('fish_layers') ? 1 : 0,
    bubbles: scannedAnomalies.includes('bubbles') ? 1 : 0,
    wreck: scannedAnomalies.includes('wreck') ? 1 : 0,
  });
  const bloomTimerRef = useRef({
    fish_layers: 0,
    bubbles: 0,
    wreck: 0,
  });

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);

  // Populate lush clustered reef ecology (boulders, seagrass meadows, kelp groves & 5 coral species)
  useLayoutEffect(() => {
    // 1. 95 Clustered Stratified Reef Boulders framing foreground shelves, reef bases & flanks
    if (boulderRef.current) {
      const boulderClusters: Array<{ cx: number; cz: number }> = [];
      for (let c = 0; c < 24; c++) {
        let cx: number;
        let cz: number;
        if (c < 8) {
          // Visible foreground corner reef piles
          const side = c % 2 === 0 ? -1 : 1;
          cx = side * (6.2 + seededRand(c * 3.9 + 1) * 9.5);
          cz = 2.6 + seededRand(c * 6.1 + 2) * 5.8;
        } else if (c < 16) {
          // Midground reef shelves framing the seabed
          cx = -16.5 + seededRand(c * 4.7 + 3) * 33.0;
          cz = -6.5 + seededRand(c * 8.3 + 4) * 7.8;
        } else {
          // Cliff base rock talus
          cx = -20.0 + seededRand(c * 5.5 + 5) * 40.0;
          cz = -13.0 + seededRand(c * 7.7 + 6) * 6.5;
        }
        if (inAnomalyClearing(cx, cz)) {
          cz -= 3.8;
        }
        boulderClusters.push({ cx, cz });
      }

      for (let i = 0; i < 95; i++) {
        const cl = boulderClusters[i % boulderClusters.length];
        const isAnchor = i < boulderClusters.length;
        const spread = isAnchor ? 0.3 : 1.7;
        let bx = cl.cx + (seededRand(i * 3.1 + 9) - 0.5) * spread * 2.0;
        let bz = cl.cz + (seededRand(i * 5.3 + 11) - 0.5) * spread * 1.4;
        if (inAnomalyClearing(bx, bz)) bz -= 3.2;

        const by = sampleSeabedY(bx, bz);
        const sx = (isAnchor ? 0.85 : 0.36) + seededRand(i * 7.3) * (isAnchor ? 0.85 : 0.62);
        const sy = (isAnchor ? 0.52 : 0.24) + seededRand(i * 11.1) * (isAnchor ? 0.55 : 0.38);
        const sz = (isAnchor ? 0.78 : 0.36) + seededRand(i * 13.7) * (isAnchor ? 0.82 : 0.58);
        dummy.position.set(bx, by + sy * 0.10, bz);
        dummy.rotation.set(
          (seededRand(i * 2.1) - 0.5) * 0.45,
          seededRand(i * 4.3) * Math.PI * 2,
          (seededRand(i * 6.9) - 0.5) * 0.40
        );
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        boulderRef.current.setMatrixAt(i, dummy.matrix);
      }
      boulderRef.current.instanceMatrix.needsUpdate = true;
    }

    // 2. 280 Lush Clustered Seagrass Tufts across foreground meadows, boulder skirts & canyon shelves
    if (seagrassRef.current) {
      const grassPatches = [
        { cx: -12.8, cz: 3.4 },
        { cx: -8.6, cz: 4.8 },
        { cx: -5.4, cz: 2.2 },
        { cx: -0.6, cz: 4.5 },
        { cx: 6.4, cz: 3.6 },
        { cx: 10.6, cz: 4.2 },
        { cx: -14.2, cz: -3.2 },
        { cx: -7.0, cz: -4.2 },
        { cx: 0.8, cz: -4.6 },
        { cx: 8.6, cz: -3.4 },
        { cx: 13.2, cz: -2.0 },
        { cx: -4.5, cz: -8.5 },
      ];
      for (let i = 0; i < 280; i++) {
        let sx: number;
        let sz: number;
        if (i < 210) {
          const patch = grassPatches[i % grassPatches.length];
          sx = patch.cx + (seededRand(i * 2.7 + 3) - 0.5) * 4.8;
          sz = patch.cz + (seededRand(i * 5.9 + 8) - 0.5) * 3.8;
        } else {
          sx = -20 + seededRand(i * 3.7 + 13) * 40;
          sz = -13 + seededRand(i * 6.3 + 17) * 21;
        }
        if (inAnomalyClearing(sx, sz)) {
          sz -= 3.2;
          sx += sx > 0 ? 2.4 : -2.4;
        }
        const sy = sampleSeabedY(sx, sz) - 0.06;
        const sc = 0.72 + seededRand(i * 9.1) * 0.82;
        dummy.position.set(sx, sy, sz);
        dummy.rotation.set(0, seededRand(i * 4.3) * Math.PI * 2, 0);
        dummy.scale.set(sc, sc * (0.85 + seededRand(i * 3.3) * 0.65), sc);
        dummy.updateMatrix();
        seagrassRef.current.setMatrixAt(i, dummy.matrix);
      }
      seagrassRef.current.instanceMatrix.needsUpdate = true;
    }

    // 3. 110 Graceful Swaying Kelp Stalks framing left/right foreground & reef cliff walls
    if (kelpRef.current) {
      for (let i = 0; i < 110; i++) {
        const grove = i % 4;
        let kx = 0;
        let kz = 0;
        if (grove === 0) {
          // Far-left framing grove
          kx = -17.5 + seededRand(i * 3.7) * 5.5;
          kz = 0.8 + seededRand(i * 7.1) * 7.5;
        } else if (grove === 1) {
          // Far-right reef grove framing shipwreck
          kx = 9.2 + seededRand(i * 3.7) * 7.5;
          kz = 0.6 + seededRand(i * 7.1) * 7.6;
        } else if (grove === 2) {
          // Midground left/right cliff flanks
          kx = (i % 2 === 0 ? -1 : 1) * (5.2 + seededRand(i * 4.3) * 11.5);
          kz = -10.5 + seededRand(i * 6.7) * 5.2;
        } else {
          // Deep reef background
          kx = -20.0 + seededRand(i * 5.3) * 40.0;
          kz = -19.5 + seededRand(i * 8.9) * 8.5;
        }
        if (inAnomalyClearing(kx, kz)) {
          kx += kx >= 0 ? 3.2 : -3.2;
        }

        const fy = sampleSeabedY(kx, kz) - 0.14;
        const hScale = 0.68 + seededRand(i * 11.3) * 0.74;
        dummy.position.set(kx, fy, kz);
        dummy.rotation.set(0, seededRand(i * 2.9) * Math.PI, 0);
        dummy.scale.set(0.82 + seededRand(i * 4.9) * 0.45, hScale, 1);
        dummy.updateMatrix();
        kelpRef.current.setMatrixAt(i, dummy.matrix);
      }
      kelpRef.current.instanceMatrix.needsUpdate = true;
    }

    // 4. Populate 5 Harmonious Reef Coral Species right across visible shelves & boulder reefs
    const populateCoral = (
      mesh: THREE.InstancedMesh | null,
      count: number,
      seedBase: number,
      scaleMin: number,
      scaleMax: number,
      yOffset: number
    ) => {
      if (!mesh) return;
      const reefZones = [
        { cx: -11.5, cz: 4.0, rx: 4.5, rz: 3.0 },  // Lower-left foreground shelf
        { cx: -5.8, cz: 3.8, rx: 3.4, rz: 2.6 },   // Center-left foreground reef
        { cx: 1.6, cz: 4.4, rx: 3.5, rz: 2.8 },    // Center-right foreground reef
        { cx: 9.8, cz: 3.4, rx: 4.5, rz: 3.2 },    // Lower-right foreground shelf
        { cx: -13.2, cz: -3.5, rx: 4.2, rz: 3.5 }, // Mid-left reef slope
        { cx: -6.4, cz: -5.2, rx: 3.6, rz: 3.0 },  // Mid-center reef ledge
        { cx: 8.8, cz: -4.2, rx: 4.5, rz: 3.5 },   // Behind/right of shipwreck terrace
        { cx: -0.5, cz: -10.5, rx: 9.0, rz: 3.5 }, // Deep valley ledges
      ];

      for (let i = 0; i < count; i++) {
        const s = seedBase + i * 7.13;
        const zBand = reefZones[i % reefZones.length];
        let cx = zBand.cx + (seededRand(s + 1.1) - 0.5) * 2.0 * zBand.rx;
        let cz = zBand.cz + (seededRand(s + 2.3) - 0.5) * 2.0 * zBand.rz;
        if (inAnomalyClearing(cx, cz)) {
          cz -= 3.2;
          cx += cx >= 0 ? 2.2 : -2.2;
        }
        const cy = sampleSeabedY(cx, cz) + yOffset;
        const sc = scaleMin + seededRand(s + 3.7) * (scaleMax - scaleMin);
        dummy.position.set(cx, cy, cz);
        dummy.rotation.set(
          (seededRand(s + 4.1) - 0.5) * 0.24,
          seededRand(s + 5.9) * Math.PI * 2,
          (seededRand(s + 6.7) - 0.5) * 0.24
        );
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        const swatch = CORAL_SWATCHES[(i + seedBase) % CORAL_SWATCHES.length];
        tmpColor.set(swatch);
        mesh.setColorAt(i, tmpColor);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    populateCoral(tableCoralRef.current, 44, 100, 0.72, 1.38, -0.05);
    populateCoral(tubeCoralRef.current, 42, 300, 0.68, 1.32, -0.06);
    populateCoral(staghornRef.current, 34, 500, 0.74, 1.28, -0.05);
    populateCoral(brainRef.current, 30, 700, 0.68, 1.26, -0.08);
    populateCoral(seaFanRef.current, 36, 900, 0.75, 1.35, -0.04);
  }, [dummy, tmpColor]);

  // ALL 56 fish belong exclusively to Anomaly 1 (fish_layers): 4 strictly horizontal strata inside left reef grotto
  const fishSeeds = useMemo(() => {
    const arr = [];
    const speeds = [0.68, -0.82, 0.74, -0.62];
    for (let i = 0; i < 56; i++) {
      const layer = Math.floor(i / 14);
      const slot = i % 14;
      const dir = FISH_STRATA_DIR[layer];
      arr.push({
        x0: -13.0 + (slot / 14) * 5.6 + seededRand(i * 3.1) * 0.35,
        y: FISH_STRATA_Y[layer],
        z: -1.5 + seededRand(i * 8.1) * 1.0,
        speed: speeds[layer] * (0.9 + seededRand(i * 11.3) * 0.2),
        scale: 0.40 + seededRand(i * 13.7) * 0.24,
        dir,
        color: FISH_SWATCHES[i % FISH_SWATCHES.length],
      });
    }
    return arr;
  }, []);

  useLayoutEffect(() => {
    if (!fishRef.current) return;
    for (let i = 0; i < fishSeeds.length; i++) {
      tmpColor.set(fishSeeds[i].color);
      fishRef.current.setColorAt(i, tmpColor);
    }
    if (fishRef.current.instanceColor) fishRef.current.instanceColor.needsUpdate = true;
  }, [fishSeeds, tmpColor]);

  // 46 pearl-white Anomaly 2 vent bubbles
  const ventBubbles = useMemo(() => {
    const arr = [];
    for (let i = 0; i < 46; i++) {
      arr.push({
        offset: i / 46 + seededRand(i * 2.7) * 0.02,
        speed: 0.22 + seededRand(i * 4.9) * 0.08,
        size: 0.095 + seededRand(i * 7.3) * 0.07,
        zJitter: (seededRand(i * 9.1) - 0.5) * 0.32,
        yJitter: (seededRand(i * 11.7) - 0.5) * 0.14,
      });
    }
    return arr;
  }, []);

  // 14 subtle submarine wake bubbles
  const subWakeBubbles = useMemo(() => {
    const arr = [];
    for (let i = 0; i < 14; i++) {
      arr.push({
        size: 0.032 + seededRand(i * 5.1) * 0.024,
        zJitter: (seededRand(i * 8.3) - 0.5) * 0.18,
      });
    }
    return arr;
  }, []);

  // 100 dim background marine snow motes
  const snowSeeds = useMemo(() => {
    const arr = [];
    for (let i = 0; i < 100; i++) {
      arr.push({
        x: -24 + seededRand(i * 3.3) * 48,
        y: -4.5 + seededRand(i * 6.1) * 10.5,
        z: -22 + seededRand(i * 8.9) * 34,
        speed: -0.22 - seededRand(i * 12.3) * 0.45,
        size: 0.018 + seededRand(i * 14.7) * 0.022,
      });
    }
    return arr;
  }, []);

  // Dispose GPU assets on unmount
  useEffect(() => {
    return () => {
      [
        backdropMat,
        reefMat,
        boulderMat,
        undersideMat,
        godRayAmbientMat,
        godRaySpotlightMat,
        seagrassMat,
        kelpMat,
        coralMat,
        coralSwayMat,
        fishMat,
        wreckMat,
        sailMat,
        vortexMat,
        stratumPosMat,
        stratumNegMat,
        bubbleGuideMat,
        pulseFishMat,
        pulseBubblesMat,
        pulseWreckMat,
        pulseCenterMat,
        hotspotFishMat,
        hotspotBubblesMat,
        hotspotWreckMat,
        hotspotCenterMat,
      ].forEach((m) => m.dispose());
      [
        seabedGeo,
        cliffGeo,
        islandRootGeo,
        farCanyonGeo,
        boulderGeo,
        seagrassGeo,
        kelpGeo,
        tableCoralGeo,
        tubeCoralGeo,
        staghornGeo,
        brainCoralGeo,
        seaFanGeo,
        fishGeo,
        wreckGeo,
        sailGeo,
        bubbleFlowGuideGeo,
        ...vortexRibbons,
        ...convergenceTethers,
      ].forEach((g) => g.dispose());
    };
  }, [
    backdropMat,
    reefMat,
    boulderMat,
    undersideMat,
    godRayAmbientMat,
    godRaySpotlightMat,
    seagrassMat,
    kelpMat,
    coralMat,
    coralSwayMat,
    fishMat,
    wreckMat,
    sailMat,
    vortexMat,
    stratumPosMat,
    stratumNegMat,
    bubbleGuideMat,
    pulseFishMat,
    pulseBubblesMat,
    pulseWreckMat,
    pulseCenterMat,
    hotspotFishMat,
    hotspotBubblesMat,
    hotspotWreckMat,
    hotspotCenterMat,
    seabedGeo,
    cliffGeo,
    islandRootGeo,
    farCanyonGeo,
    boulderGeo,
    seagrassGeo,
    kelpGeo,
    tableCoralGeo,
    tubeCoralGeo,
    staghornGeo,
    brainCoralGeo,
    seaFanGeo,
    fishGeo,
    wreckGeo,
    sailGeo,
    bubbleFlowGuideGeo,
    vortexRibbons,
    convergenceTethers,
  ]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = reducedMotion ? 0 : clock.getElapsedTime();
    const rm = reducedMotion ? 1.0 : 0.0;

    // Trigger expanding luminous water-light bloom the instant sonar detects an anomaly
    for (const id of ['fish_layers', 'bubbles', 'wreck'] as const) {
      if (detectedAnomalies.includes(id) && !prevDetectedRef.current.includes(id)) {
        bloomTimerRef.current[id] = 0.001;
      }
      if (bloomTimerRef.current[id] > 0) {
        bloomTimerRef.current[id] += dt / 1.65;
        if (bloomTimerRef.current[id] >= 1.0) bloomTimerRef.current[id] = 0;
      }
      const target = scannedAnomalies.includes(id) ? 1.0 : 0.0;
      revealStateRef.current[id] = THREE.MathUtils.lerp(revealStateRef.current[id], target, Math.min(1, dt * 2.8));
    }
    prevDetectedRef.current = detectedAnomalies;

    const revFish = revealStateRef.current.fish_layers;
    const revBubbles = revealStateRef.current.bubbles;
    const revWreck = revealStateRef.current.wreck;

    backdropMat.uniforms.uTime.value = t;
    backdropMat.uniforms.uReducedMotion.value = rm;
    reefMat.uniforms.uTime.value = t;
    reefMat.uniforms.uReducedMotion.value = rm;
    boulderMat.uniforms.uTime.value = t;
    boulderMat.uniforms.uReducedMotion.value = rm;
    undersideMat.uniforms.uTime.value = t;
    undersideMat.uniforms.uReducedMotion.value = rm;
    godRayAmbientMat.uniforms.uTime.value = t;
    godRayAmbientMat.uniforms.uReducedMotion.value = rm;
    godRaySpotlightMat.uniforms.uTime.value = t;
    godRaySpotlightMat.uniforms.uReducedMotion.value = rm;
    godRaySpotlightMat.uniforms.uSpotlight.value = THREE.MathUtils.lerp(0.95, 1.90, revWreck);
    seagrassMat.uniforms.uTime.value = t;
    seagrassMat.uniforms.uReducedMotion.value = rm;
    kelpMat.uniforms.uTime.value = t;
    kelpMat.uniforms.uReducedMotion.value = rm;
    coralMat.uniforms.uTime.value = t;
    coralMat.uniforms.uReducedMotion.value = rm;
    coralSwayMat.uniforms.uTime.value = t;
    coralSwayMat.uniforms.uReducedMotion.value = rm;
    fishMat.uniforms.uTime.value = t;
    fishMat.uniforms.uReducedMotion.value = rm;
    wreckMat.uniforms.uTime.value = t;
    wreckMat.uniforms.uReducedMotion.value = rm;
    sailMat.uniforms.uTime.value = t;
    sailMat.uniforms.uReducedMotion.value = rm;
    vortexMat.uniforms.uTime.value = t;
    vortexMat.uniforms.uReducedMotion.value = rm;

    const showFunnel = allScanned || axisRevealed;
    vortexFadeRef.current = THREE.MathUtils.lerp(
      vortexFadeRef.current,
      showFunnel ? 1.0 : 0.0,
      Math.min(1, dt * 1.8)
    );
    const targetVortex = axisRevealed ? 1.05 : allScanned ? 0.82 : 0.0;
    vortexMat.uniforms.uIntensity.value = targetVortex * vortexFadeRef.current;

    // Progressive law-materialization uniforms
    stratumPosMat.uniforms.uTime.value = t;
    stratumPosMat.uniforms.uReducedMotion.value = rm;
    stratumPosMat.uniforms.uOpacity.value = revFish * 0.62;
    stratumNegMat.uniforms.uTime.value = t;
    stratumNegMat.uniforms.uReducedMotion.value = rm;
    stratumNegMat.uniforms.uOpacity.value = revFish * 0.62;
    bubbleGuideMat.uniforms.uTime.value = t;
    bubbleGuideMat.uniforms.uReducedMotion.value = rm;
    bubbleGuideMat.uniforms.uOpacity.value = THREE.MathUtils.lerp(0.08, 0.68, revBubbles);

    // Pure diegetic proximity acoustic shimmer (active before sonar detection) & detection bloom
    const subX = subXRef.current;
    const dFish = Math.abs(subX - (-10.2));
    const dBubbles = Math.abs(subX - (-2.4));
    const dWreck = Math.abs(subX - 4.2);

    pulseFishMat.uniforms.uTime.value = t;
    pulseFishMat.uniforms.uReducedMotion.value = rm;
    pulseFishMat.uniforms.uStrength.value = detectedAnomalies.includes('fish_layers')
      ? 0.0
      : 1.0 - smoothStepRange(1.8, 5.5, dFish);
    pulseFishMat.uniforms.uBloom.value = bloomTimerRef.current.fish_layers;

    pulseBubblesMat.uniforms.uTime.value = t;
    pulseBubblesMat.uniforms.uReducedMotion.value = rm;
    pulseBubblesMat.uniforms.uPhaseOffset.value = 0.33;
    pulseBubblesMat.uniforms.uStrength.value = detectedAnomalies.includes('bubbles')
      ? 0.0
      : 1.0 - smoothStepRange(1.8, 5.5, dBubbles);
    pulseBubblesMat.uniforms.uBloom.value = bloomTimerRef.current.bubbles;

    pulseWreckMat.uniforms.uTime.value = t;
    pulseWreckMat.uniforms.uReducedMotion.value = rm;
    pulseWreckMat.uniforms.uPhaseOffset.value = 0.66;
    pulseWreckMat.uniforms.uStrength.value = detectedAnomalies.includes('wreck')
      ? 0.0
      : 1.0 - smoothStepRange(1.8, 5.5, dWreck);
    pulseWreckMat.uniforms.uBloom.value = bloomTimerRef.current.wreck;

    // Subtle white clickable hotspot state on detected anomalies
    const updateHotspot = (
      id: 'fish_layers' | 'bubbles' | 'wreck',
      mat: THREE.ShaderMaterial,
      group: THREE.Group | null
    ) => {
      const detected = detectedAnomalies.includes(id);
      const inspected = scannedAnomalies.includes(id);
      const hovered = hoveredId === id;
      const targetOpacity = !detected ? 0.0 : inspected ? (hovered ? 0.65 : 0.16) : hovered ? 0.92 : 0.62;
      const targetHover = detected && hovered ? 1.0 : 0.0;
      const targetScale = detected && hovered ? 1.16 : 1.0;

      mat.uniforms.uTime.value = t;
      mat.uniforms.uReducedMotion.value = rm;
      mat.uniforms.uOpacity.value = THREE.MathUtils.lerp(mat.uniforms.uOpacity.value, targetOpacity, Math.min(1, dt * 8.0));
      mat.uniforms.uHover.value = THREE.MathUtils.lerp(mat.uniforms.uHover.value, targetHover, Math.min(1, dt * 10.0));
      mat.uniforms.uInspected.value = inspected ? 1.0 : 0.0;

      if (group) {
        const nextScale = THREE.MathUtils.lerp(group.scale.x, targetScale, Math.min(1, dt * 10.0));
        group.scale.setScalar(nextScale);
      }
    };

    updateHotspot('fish_layers', hotspotFishMat, hotspotFishGroupRef.current);
    updateHotspot('bubbles', hotspotBubblesMat, hotspotBubblesGroupRef.current);
    updateHotspot('wreck', hotspotWreckMat, hotspotWreckGroupRef.current);

    // Central funnel acoustic shimmer & clickable probe hotspot (active ONLY after all 3 anomalies inspected & before axisRevealed)
    const centerProbeActive = allScanned && !axisRevealed;
    pulseCenterMat.uniforms.uTime.value = t;
    pulseCenterMat.uniforms.uReducedMotion.value = rm;
    pulseCenterMat.uniforms.uPhaseOffset.value = 0.5;
    pulseCenterMat.uniforms.uStrength.value = centerProbeActive
      ? (1.0 - smoothStepRange(2.4, 7.2, Math.abs(subX))) * 0.72 + 0.25
      : 0.0;
    pulseCenterMat.uniforms.uBloom.value = 0.0;

    const centerHovered = hoveredId === 'center';
    hotspotCenterMat.uniforms.uTime.value = t;
    hotspotCenterMat.uniforms.uReducedMotion.value = rm;
    hotspotCenterMat.uniforms.uOpacity.value = THREE.MathUtils.lerp(
      hotspotCenterMat.uniforms.uOpacity.value,
      centerProbeActive ? (centerHovered ? 0.94 : 0.68) : 0.0,
      Math.min(1, dt * 8.0)
    );
    hotspotCenterMat.uniforms.uHover.value = THREE.MathUtils.lerp(
      hotspotCenterMat.uniforms.uHover.value,
      centerProbeActive && centerHovered ? 1.0 : 0.0,
      Math.min(1, dt * 10.0)
    );
    hotspotCenterMat.uniforms.uInspected.value = 0.0;
    if (hotspotCenterGroupRef.current) {
      const cs = THREE.MathUtils.lerp(
        hotspotCenterGroupRef.current.scale.x,
        centerProbeActive && centerHovered ? 1.15 : 1.0,
        Math.min(1, dt * 10.0)
      );
      hotspotCenterGroupRef.current.scale.setScalar(cs);
    }

    if (ventGlowRef.current) {
      ventGlowRef.current.scale.setScalar(THREE.MathUtils.lerp(1.0, 1.38, revBubbles));
    }

    if (vortexGroupRef.current && !reducedMotion) {
      vortexGroupRef.current.rotation.y = t * (axisRevealed ? 0.42 : 0.16);
    }

    // Update 56 Anomaly-1 fish swimming strictly horizontally inside left grotto strata
    if (fishRef.current) {
      for (let i = 0; i < fishSeeds.length; i++) {
        const f = fishSeeds[i];
        const span = 5.6;
        const wrappedX = ((((f.x0 + t * f.speed + 13.0) % span) + span) % span) - 13.0;
        dummy.position.set(wrappedX, f.y, f.z);
        dummy.rotation.set(0, f.dir > 0 ? 0 : Math.PI, 0);
        dummy.scale.setScalar(f.scale);
        dummy.updateMatrix();
        fishRef.current.setMatrixAt(i, dummy.matrix);
      }
      fishRef.current.instanceMatrix.needsUpdate = true;
    }

    // Update 46 bright pearl-white Anomaly-2 bubbles snapping cleanly 90 degrees left at x=-2.4
    if (ventBubblesRef.current) {
      const startY = ventBaseY + 0.55;
      const elbowY = -3.22;
      for (let i = 0; i < ventBubbles.length; i++) {
        const b = ventBubbles[i];
        const p = (b.offset + t * b.speed) % 1.0;
        if (p < 0.24) {
          const v = p / 0.24;
          dummy.position.set(-2.4 + b.zJitter * 0.25, THREE.MathUtils.lerp(startY, elbowY, v), -0.5 + b.zJitter);
        } else {
          const h = (p - 0.24) / 0.76;
          dummy.position.set(-2.4 - h * 9.0, elbowY + b.yJitter, -0.5 + b.zJitter);
        }
        dummy.scale.setScalar(b.size * (0.85 + Math.sin(p * Math.PI) * 0.3));
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        ventBubblesRef.current.setMatrixAt(i, dummy.matrix);
      }
      ventBubblesRef.current.instanceMatrix.needsUpdate = true;
    }

    // Update 14 subtle faint submarine wake bubbles
    if (subWakeRef.current) {
      const dir = facingRef.current;
      for (let k = 0; k < subWakeBubbles.length; k++) {
        const b = subWakeBubbles[k];
        const p = (k / 14 + t * 0.55) % 1.0;
        const tailX = subXRef.current - dir * (2.25 + p * 6.5);
        dummy.position.set(tailX, -2.2 + Math.sin(k * 1.9 + t * 3.0) * 0.08, 0.8 + b.zJitter);
        dummy.scale.setScalar(b.size * (1.0 - p * 0.55));
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        subWakeRef.current.setMatrixAt(k, dummy.matrix);
      }
      subWakeRef.current.instanceMatrix.needsUpdate = true;
    }

    // Update 100 faint background marine snow particles
    if (snowRef.current) {
      for (let i = 0; i < snowSeeds.length; i++) {
        const s = snowSeeds[i];
        const wx = ((((s.x + t * s.speed + 24) % 48) + 48) % 48) - 24;
        dummy.position.set(wx, s.y, s.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(s.size * 1.6, s.size * 0.8, s.size);
        dummy.updateMatrix();
        snowRef.current.setMatrixAt(i, dummy.matrix);
      }
      snowRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  const showFunnel = allScanned || axisRevealed;
  const centerProbeReady = allScanned && !axisRevealed;

  return (
    <>
      <color attach="background" args={['#041A3B']} />

      {/* Moody Underwater Ambient + Sunlit Water Scattering */}
      <ambientLight intensity={0.48} color="#4A9CB8" />
      <hemisphereLight args={['#7CD8EE', '#061C3C', 0.88]} />
      <directionalLight position={[6, 18, 10]} intensity={1.34} color="#DCF7FF" />

      {/* Enclosing Deep-Ocean Volumetric Backdrop Dome */}
      <mesh material={backdropMat} userData={{ skipNormalPass: true }} renderOrder={-10}>
        <sphereGeometry args={[120, 32, 20]} />
      </mesh>

      {/* Overhead Shimmering Ocean Underside + Snell's Window */}
      <mesh
        position={[0, 6.8, -28]}
        rotation={[Math.PI / 2, 0, 0]}
        material={undersideMat}
        userData={{ skipNormalPass: true }}
      >
        <planeGeometry args={[180, 140, 48, 36]} />
      </mesh>

      {/* Subtle Ambient Rays + Dedicated Spotlight Illuminating Horizontal Shipwreck (x = 4.2) */}
      <group userData={{ skipNormalPass: true }}>
        <mesh position={[-10.5, 0.8, -12]} rotation={[0, 0.14, 0.14]} material={godRayAmbientMat}>
          <planeGeometry args={[15, 15.5]} />
        </mesh>
        <mesh position={[-2.6, 0.5, -7.0]} rotation={[0, 0.05, 0.14]} material={godRayAmbientMat}>
          <planeGeometry args={[13, 15.0]} />
        </mesh>
        <mesh position={[4.1, 0.6, -1.8]} rotation={[0, -0.05, 0.10]} material={godRaySpotlightMat}>
          <planeGeometry args={[10.5, 14.5]} />
        </mesh>
      </group>

      {/* Expansive Continuous Rippled Sandy Seabed (z = +32 to -88) */}
      <mesh geometry={seabedGeo} material={reefMat} />

      {/* Marching-Tetrahedra Distant Abyssal Ridges & Sea-Stacks */}
      <mesh geometry={farCanyonGeo} material={reefMat} />

      {/* Marching-Tetrahedra Asymmetric Stratified Limestone Reef Cliffs */}
      <mesh geometry={cliffGeo} material={reefMat} />

      {/* Marching-Tetrahedra Craggy Upper Island Root Shelf */}
      <mesh geometry={islandRootGeo} material={reefMat} />

      {/* Clustered Reef Boulders & Swaying Seagrass Meadows */}
      <instancedMesh ref={boulderRef} args={[boulderGeo, boulderMat, 95]} frustumCulled={false} />
      <instancedMesh
        ref={seagrassRef}
        args={[seagrassGeo, seagrassMat, 280]}
        frustumCulled={false}
        userData={{ skipNormalPass: true }}
      />

      {/* Swaying Kelp Forest Groves */}
      <instancedMesh
        ref={kelpRef}
        args={[kelpGeo, kelpMat, 110]}
        frustumCulled={false}
        userData={{ skipNormalPass: true }}
      />

      {/* Diverse 5-Species Painterly Coral Reef Ecosystems */}
      <instancedMesh ref={tableCoralRef} args={[tableCoralGeo, coralMat, 44]} frustumCulled={false} />
      <instancedMesh ref={tubeCoralRef} args={[tubeCoralGeo, coralMat, 42]} frustumCulled={false} />
      <instancedMesh ref={staghornRef} args={[staghornGeo, coralMat, 34]} frustumCulled={false} />
      <instancedMesh ref={brainRef} args={[brainCoralGeo, coralMat, 30]} frustumCulled={false} />
      <instancedMesh
        ref={seaFanRef}
        args={[seaFanGeo, coralSwayMat, 36]}
        frustumCulled={false}
        userData={{ skipNormalPass: true }}
      />

      {/* ANOMALY 1 STAGE: Stratified Silver-White Fish in Left Reef Grotto */}
      <instancedMesh ref={fishRef} args={[fishGeo, fishMat, 56]} frustumCulled={false} />
      <group userData={{ skipNormalPass: true }}>
        {FISH_STRATA_Y.map((fy, idx) => (
          <mesh
            key={fy}
            position={[-10.2, fy, -0.85]}
            material={FISH_STRATA_DIR[idx] > 0 ? stratumPosMat : stratumNegMat}
          >
            <planeGeometry args={[6.0, 0.075]} />
          </mesh>
        ))}
      </group>

      {/* ANOMALY 3 STAGE: Unmistakably Horizontally-Sunk Wooden Sailboat + Sideways Mast & Tattered Red Sail */}
      <group position={[4.3, wreckBaseY + 1.02, -1.4]} rotation={[0, 0.56, 0]} scale={1.18}>
        <group rotation={[0.92, 0, -0.06]}>
          <mesh geometry={wreckGeo} material={wreckMat} />
          <mesh geometry={sailGeo} material={sailMat} />
        </group>
      </group>

      {/* ANOMALY 2 STAGE: Glowing Geothermal Fissure + 90-Degree Deflected Pearl-White Bubble Stream */}
      <group position={[-2.4, ventBaseY - 0.12, -0.5]}>
        <mesh position={[0, 0.44, 0]} material={reefMat}>
          <cylinderGeometry args={[0.22, 0.62, 0.96, 12]} />
        </mesh>
        <mesh position={[-0.48, 0.30, 0.18]} material={reefMat}>
          <cylinderGeometry args={[0.14, 0.40, 0.68, 10]} />
        </mesh>
        <mesh position={[0.44, 0.25, -0.15]} material={reefMat}>
          <cylinderGeometry args={[0.12, 0.36, 0.56, 10]} />
        </mesh>
        {/* Geothermal Cyan Vent Throat Glow */}
        <mesh ref={ventGlowRef} position={[0, 0.88, 0.05]} userData={{ skipNormalPass: true }}>
          <sphereGeometry args={[0.30, 12, 10]} />
          <meshBasicMaterial color="#7AF4FF" transparent opacity={0.72} />
        </mesh>
      </group>
      <mesh geometry={bubbleFlowGuideGeo} material={bubbleGuideMat} userData={{ skipNormalPass: true }} />
      <instancedMesh
        ref={ventBubblesRef}
        args={[undefined, undefined, 46]}
        frustumCulled={false}
        userData={{ skipNormalPass: true }}
      >
        <sphereGeometry args={[1, 10, 10]} />
        <meshBasicMaterial color="#F6FEFF" transparent opacity={0.94} />
      </instancedMesh>

      {/* Faint Submarine Wake Bubbles */}
      <instancedMesh
        ref={subWakeRef}
        args={[undefined, undefined, 14]}
        frustumCulled={false}
        userData={{ skipNormalPass: true }}
      >
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial color="#B5E6F7" transparent opacity={0.32} depthWrite={false} />
      </instancedMesh>

      {/* Diegetic Water-Light Acoustic Shimmer, Discovery Ripple & Clickable Subtle White Hotspots */}
      {[
        {
          id: 'fish_layers',
          pulsePos: [-10.2, -0.75, 0.25] as [number, number, number],
          hotspotPos: [-10.2, -0.75, 0.95] as [number, number, number],
          pulseMat: pulseFishMat,
          hotspotMat: hotspotFishMat,
          hotspotGroupRef: hotspotFishGroupRef,
        },
        {
          id: 'bubbles',
          pulsePos: [-2.4, -3.2, 0.25] as [number, number, number],
          hotspotPos: [-2.4, -3.2, 0.95] as [number, number, number],
          pulseMat: pulseBubblesMat,
          hotspotMat: hotspotBubblesMat,
          hotspotGroupRef: hotspotBubblesGroupRef,
        },
        {
          id: 'wreck',
          pulsePos: [4.2, -2.85, 0.65] as [number, number, number],
          hotspotPos: [4.2, -2.55, 0.95] as [number, number, number],
          pulseMat: pulseWreckMat,
          hotspotMat: hotspotWreckMat,
          hotspotGroupRef: hotspotWreckGroupRef,
        },
      ].map((item) => {
        const isDetected = detectedAnomalies.includes(item.id);
        return (
          <group key={item.id} userData={{ skipNormalPass: true }}>
            <mesh position={item.pulsePos} material={item.pulseMat} raycast={() => null}>
              <planeGeometry args={[5.4, 5.4]} />
            </mesh>
            <group ref={item.hotspotGroupRef} position={item.hotspotPos}>
              <mesh material={item.hotspotMat} raycast={() => null}>
                <planeGeometry args={[1.55, 1.55]} />
              </mesh>
              {isDetected && (
                <mesh
                  position={[0, 0, 0.05]}
                  onPointerOver={(e) => {
                    e.stopPropagation();
                    setHoveredId(item.id);
                    document.body.style.cursor = 'pointer';
                  }}
                  onPointerOut={(e) => {
                    e.stopPropagation();
                    setHoveredId((prev) => (prev === item.id ? null : prev));
                    document.body.style.cursor = 'auto';
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onInspectAnomaly(item.id);
                  }}
                >
                  <circleGeometry args={[0.95, 24]} />
                  <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
                </mesh>
              )}
            </group>
          </group>
        );
      })}

      {/* Convergence Flow Filaments & Bioluminescent Central Funnel (emerge ONLY after all 3 anomalies are inspected) */}
      {showFunnel && (
        <>
          <group userData={{ skipNormalPass: true }}>
            {convergenceTethers.map((g, idx) => (
              <mesh key={idx} geometry={g} material={vortexMat} />
            ))}
          </group>

          <group ref={vortexGroupRef} position={[0, 0, -0.4]}>
            {vortexRibbons.map((g, idx) => (
              <mesh key={idx} geometry={g} material={vortexMat} userData={{ skipNormalPass: true }} />
            ))}
          </group>
        </>
      )}

      {/* Central Funnel Probe Shimmer & Clickable Hotspot (when all 3 inspected, waiting for final mystery probe) */}
      {centerProbeReady && (
        <group userData={{ skipNormalPass: true }}>
          <mesh position={[0, -1.2, 0.55]} material={pulseCenterMat} raycast={() => null}>
            <planeGeometry args={[6.4, 6.4]} />
          </mesh>
          <group ref={hotspotCenterGroupRef} position={[0, -1.2, 0.98]}>
            <mesh material={hotspotCenterMat} raycast={() => null}>
              <planeGeometry args={[2.1, 2.1]} />
            </mesh>
            <mesh
              position={[0, 0, 0.04]}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHoveredId('center');
                document.body.style.cursor = 'pointer';
              }}
              onPointerOut={(e) => {
                e.stopPropagation();
                setHoveredId((prev) => (prev === 'center' ? null : prev));
                document.body.style.cursor = 'auto';
              }}
              onClick={(e) => {
                e.stopPropagation();
                onProbeCenter?.();
              }}
            >
              <circleGeometry args={[1.65, 24]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
            </mesh>
          </group>
        </group>
      )}

      {/* 100 Subtle Background Marine Snow Particles */}
      <instancedMesh
        ref={snowRef}
        args={[undefined, undefined, 100]}
        frustumCulled={false}
        userData={{ skipNormalPass: true }}
      >
        <circleGeometry args={[1, 8]} />
        <meshBasicMaterial color="#A8DCF0" transparent opacity={0.24} depthWrite={false} />
      </instancedMesh>
    </>
  );
}
