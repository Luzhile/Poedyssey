import * as THREE from 'three';

function fract(x: number): number {
  return x - Math.floor(x);
}

function hash31(x: number, y: number, z: number): number {
  const p = x * 127.1 + y * 311.7 + z * 74.7;
  return fract(Math.sin(p) * 43758.5453123);
}

/**
 * Deterministic 3D smooth value noise in [-1, 1] for organic volumetric cave & karst sculpting.
 */
export function vnoise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;

  // Quintic C2 fade curve so gradient normals stay smooth across cell boundaries
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

  const n000 = hash31(ix, iy, iz);
  const n100 = hash31(ix + 1, iy, iz);
  const n010 = hash31(ix, iy + 1, iz);
  const n110 = hash31(ix + 1, iy + 1, iz);
  const n001 = hash31(ix, iy, iz + 1);
  const n101 = hash31(ix + 1, iy, iz + 1);
  const n011 = hash31(ix, iy + 1, iz + 1);
  const n111 = hash31(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return (nxy0 + (nxy1 - nxy0) * uz) * 2 - 1;
}

/**
 * Multi-octave 3D fBm returning values roughly in [-1, 1].
 */
export function fbm3(x: number, y: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise3(x * freq, y * freq, z * freq);
    norm += amp;
    freq *= 2.04;
    amp *= 0.48;
  }
  return norm > 0 ? sum / norm : 0;
}

export interface IsosurfaceOptions {
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
  resolution: [number, number, number];
  densityFn: (x: number, y: number, z: number) => number;
  isoLevel?: number;
  gradStep?: number;
}

// 6 face-conforming Freudenthal tetrahedra decomposing a unit cube [0..7]
// corner index = dx + 2*dy + 4*dz
const TET_CORNERS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 1, 3, 7],
  [0, 1, 7, 5],
  [0, 2, 7, 3],
  [0, 2, 6, 7],
  [0, 4, 5, 7],
  [0, 4, 7, 6],
];

const CORNER_DX = [0, 1, 0, 1, 0, 1, 0, 1];
const CORNER_DY = [0, 0, 1, 1, 0, 0, 1, 1];
const CORNER_DZ = [0, 0, 0, 0, 1, 1, 1, 1];

/**
 * Extracts a smooth volumetric 3D mesh from a scalar density field using
 * face-conforming Marching Tetrahedra and central finite-difference gradient normals.
 * Solid region: density > isoLevel; Water/empty region: density <= isoLevel.
 */
export function extractIsosurface({
  boundsMin,
  boundsMax,
  resolution,
  densityFn,
  isoLevel = 0,
  gradStep = 0.24,
}: IsosurfaceOptions): THREE.BufferGeometry {
  const [nx, ny, nz] = resolution;
  const [minX, minY, minZ] = boundsMin;
  const [maxX, maxY, maxZ] = boundsMax;

  const dx = (maxX - minX) / nx;
  const dy = (maxY - minY) / ny;
  const dz = (maxZ - minZ) / nz;

  const sx = nx + 1;
  const sy = ny + 1;
  const sz = nz + 1;
  const strideY = sx;
  const strideZ = sx * sy;

  const field = new Float32Array(sx * sy * sz);
  for (let iz = 0; iz < sz; iz++) {
    const z = minZ + iz * dz;
    const zOff = iz * strideZ;
    for (let iy = 0; iy < sy; iy++) {
      const y = minY + iy * dy;
      const yzOff = zOff + iy * strideY;
      for (let ix = 0; ix < sx; ix++) {
        const x = minX + ix * dx;
        field[yzOff + ix] = densityFn(x, y, z);
      }
    }
  }

  const positions: number[] = [];
  const normals: number[] = [];

  const cornerX = new Float64Array(8);
  const cornerY = new Float64Array(8);
  const cornerZ = new Float64Array(8);
  const cornerD = new Float64Array(8);

  const inIdx = new Int32Array(4);
  const outIdx = new Int32Array(4);

  const interpVertex = (
    cA: number,
    cB: number,
    outP: [number, number, number],
    outN: [number, number, number]
  ) => {
    const dA = cornerD[cA];
    const dB = cornerD[cB];
    const denom = dB - dA;
    let t = Math.abs(denom) > 1e-7 ? (isoLevel - dA) / denom : 0.5;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;

    const px = cornerX[cA] + (cornerX[cB] - cornerX[cA]) * t;
    const py = cornerY[cA] + (cornerY[cB] - cornerY[cA]) * t;
    const pz = cornerZ[cA] + (cornerZ[cB] - cornerZ[cA]) * t;

    outP[0] = px;
    outP[1] = py;
    outP[2] = pz;

    // Outward normal points down the density gradient (from solid > iso to empty <= iso)
    const gx = densityFn(px + gradStep, py, pz) - densityFn(px - gradStep, py, pz);
    const gy = densityFn(px, py + gradStep, pz) - densityFn(px, py - gradStep, pz);
    const gz = densityFn(px, py, pz + gradStep) - densityFn(px, py, pz - gradStep);
    const len = Math.hypot(gx, gy, gz);
    if (len > 1e-5) {
      outN[0] = -gx / len;
      outN[1] = -gy / len;
      outN[2] = -gz / len;
    } else {
      outN[0] = 0;
      outN[1] = 1;
      outN[2] = 0;
    }
  };

  const emitTri = (
    p0: [number, number, number],
    n0: [number, number, number],
    p1: [number, number, number],
    n1: [number, number, number],
    p2: [number, number, number],
    n2: [number, number, number]
  ) => {
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];

    const fx = uy * vz - uz * vy;
    const fy = uz * vx - ux * vz;
    const fz = ux * vy - uy * vx;

    const ax = n0[0] + n1[0] + n2[0];
    const ay = n0[1] + n1[1] + n2[1];
    const az = n0[2] + n1[2] + n2[2];

    if (fx * ax + fy * ay + fz * az >= 0) {
      positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
      normals.push(n0[0], n0[1], n0[2], n1[0], n1[1], n1[2], n2[0], n2[1], n2[2]);
    } else {
      positions.push(p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p1[0], p1[1], p1[2]);
      normals.push(n0[0], n0[1], n0[2], n2[0], n2[1], n2[2], n1[0], n1[1], n1[2]);
    }
  };

  const pA: [number, number, number] = [0, 0, 0];
  const nA: [number, number, number] = [0, 1, 0];
  const pB: [number, number, number] = [0, 0, 0];
  const nB: [number, number, number] = [0, 1, 0];
  const pC: [number, number, number] = [0, 0, 0];
  const nC: [number, number, number] = [0, 1, 0];
  const pD: [number, number, number] = [0, 0, 0];
  const nD: [number, number, number] = [0, 1, 0];

  for (let iz = 0; iz < nz; iz++) {
    const z0 = minZ + iz * dz;
    const zBase = iz * strideZ;
    for (let iy = 0; iy < ny; iy++) {
      const y0 = minY + iy * dy;
      const yzBase = zBase + iy * strideY;
      for (let ix = 0; ix < nx; ix++) {
        const x0 = minX + ix * dx;
        const base = yzBase + ix;

        let anyIn = false;
        let allIn = true;
        for (let c = 0; c < 8; c++) {
          const val = field[base + CORNER_DX[c] + CORNER_DY[c] * strideY + CORNER_DZ[c] * strideZ];
          cornerD[c] = val;
          if (val > isoLevel) anyIn = true;
          else allIn = false;
          cornerX[c] = x0 + CORNER_DX[c] * dx;
          cornerY[c] = y0 + CORNER_DY[c] * dy;
          cornerZ[c] = z0 + CORNER_DZ[c] * dz;
        }
        if (!anyIn || allIn) continue;

        for (let t = 0; t < 6; t++) {
          const tet = TET_CORNERS[t];
          let nIn = 0;
          let nOut = 0;
          for (let k = 0; k < 4; k++) {
            const cIdx = tet[k];
            if (cornerD[cIdx] > isoLevel) {
              inIdx[nIn++] = cIdx;
            } else {
              outIdx[nOut++] = cIdx;
            }
          }

          if (nIn === 0 || nIn === 4) continue;

          if (nIn === 1) {
            interpVertex(inIdx[0], outIdx[0], pA, nA);
            interpVertex(inIdx[0], outIdx[1], pB, nB);
            interpVertex(inIdx[0], outIdx[2], pC, nC);
            emitTri(pA, nA, pB, nB, pC, nC);
          } else if (nIn === 3) {
            interpVertex(outIdx[0], inIdx[0], pA, nA);
            interpVertex(outIdx[0], inIdx[1], pB, nB);
            interpVertex(outIdx[0], inIdx[2], pC, nC);
            emitTri(pA, nA, pB, nB, pC, nC);
          } else {
            // nIn === 2, nOut === 2 -> quad (pA, pB, pD, pC)
            interpVertex(inIdx[0], outIdx[0], pA, nA);
            interpVertex(inIdx[0], outIdx[1], pB, nB);
            interpVertex(inIdx[1], outIdx[0], pC, nC);
            interpVertex(inIdx[1], outIdx[1], pD, nD);
            emitTri(pA, nA, pB, nB, pD, nD);
            emitTri(pA, nA, pD, nD, pC, nC);
          }
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.computeBoundingSphere();
  return geo;
}
