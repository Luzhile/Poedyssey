import { useEffect, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Outlines, QuadraticBezierLine } from '@react-three/drei';
import * as THREE from 'three';
import {
  createCardstockCoreMaterial,
  createCutoutDepthMaterial,
  createIslandLimestoneMaterial,
  createPapercraftCutoutMaterial,
  createPierWoodMaterial,
  type PapercraftCutoutOptions,
} from '../../shaders/IslandDioramaShaders';
import { WindWallCurtain } from './WindWallCurtain';

export const DIORAMA_SCALE = 1.35;
export const DOCK_LOCAL_BOAT_POS: [number, number, number] = [-5.45, 0.06, 2.75];
export const DOCK_LOCAL_BOAT_YAW = 0.56;
export const DOCK_LOCAL_MAST_POS: [number, number, number] = [-5.56, 3.36, 2.57];

export interface IslandCutoutConfig {
  key: string;
  hotspotId: string;
  label: string;
  required: boolean;
  spriteUrl: string;
  position: [number, number, number];
  height: number;
  rotationY?: number;
  mastTargetOffsetY?: number;
  shaderOpts?: PapercraftCutoutOptions;
}

export const ISLAND_CUTOUTS: IslandCutoutConfig[] = [
  {
    key: 'keeper_a',
    hotspotId: 'keeper_a',
    label: '守风人 · 望天者',
    required: true,
    spriteUrl: './assets/wind_island/sprites/keeper_left.png',
    position: [-2.55, 0.34, 2.25],
    height: 2.35,
    rotationY: 0.12,
    mastTargetOffsetY: 1.7,
    shaderOpts: { borderPx: 8.5, boilAmp: 0.022, boilMinY: 0.56 },
  },
  {
    key: 'clothesline',
    hotspotId: 'clothesline',
    label: '风中晾衣绳',
    required: false,
    spriteUrl: './assets/wind_island/sprites/clothesline.png',
    position: [0.55, 0.70, 2.25],
    height: 2.54,
    rotationY: -0.05,
    mastTargetOffsetY: 1.75,
    shaderOpts: { borderPx: 8.0, boilAmp: 0.026, boilMinY: 0.60 },
  },
  {
    key: 'belltower',
    hotspotId: 'belltower',
    label: '拱形石钟楼',
    required: true,
    spriteUrl: './assets/wind_island/sprites/bell_tower.png',
    position: [-2.25, 1.36, -0.35],
    height: 3.35,
    rotationY: 0.08,
    mastTargetOffsetY: 2.35,
    shaderOpts: { borderPx: 8.5, boilAmp: 0.008, boilMinY: 0.45 },
  },
  {
    key: 'cypress_left',
    hotspotId: 'cypress',
    label: '丝柏石阶',
    required: false,
    spriteUrl: './assets/wind_island/sprites/cypress.png',
    position: [-4.15, 0.94, 0.55],
    height: 3.9,
    rotationY: 0.06,
    mastTargetOffsetY: 2.8,
    shaderOpts: { borderPx: 8.5, boilAmp: 0.018, boilMinY: 0.35 },
  },
  {
    key: 'keeper_b',
    hotspotId: 'keeper_b',
    label: '守风人 · 慢行者',
    required: true,
    spriteUrl: './assets/wind_island/sprites/keeper_right.png',
    position: [2.75, 1.30, 0.45],
    height: 2.35,
    rotationY: -0.14,
    mastTargetOffsetY: 1.7,
    shaderOpts: { borderPx: 8.5, boilAmp: 0.022, boilMinY: 0.56 },
  },
  {
    key: 'cypress_right',
    hotspotId: 'cypress',
    label: '丝柏石阶',
    required: false,
    spriteUrl: './assets/wind_island/sprites/cypress.png',
    position: [4.05, 1.03, -0.45],
    height: 3.7,
    rotationY: -0.10,
    mastTargetOffsetY: 2.6,
    shaderOpts: { borderPx: 8.5, boilAmp: 0.018, boilMinY: 0.35 },
  },
  {
    key: 'windmill',
    hotspotId: 'windmill',
    label: '竖叶风车屋',
    required: false,
    spriteUrl: './assets/wind_island/sprites/windmill.png',
    position: [0.70, 2.16, -1.45],
    height: 4.35,
    rotationY: -0.04,
    mastTargetOffsetY: 3.35,
    shaderOpts: { borderPx: 8.5, boilAmp: 0.022, boilMinY: 0.62, windmillStutter: true },
  },
];

interface LoadedCutoutTexture {
  texture: THREE.CanvasTexture;
  width: number;
  height: number;
  aspect: number;
}

const PAD_PX = 24;

function loadPaddedCanvasTexture(url: string): Promise<LoadedCutoutTexture> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth + PAD_PX * 2;
      const h = img.naturalHeight + PAD_PX * 2;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, PAD_PX, PAD_PX);
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.needsUpdate = true;
      resolve({ texture, width: w, height: h, aspect: w / h });
    };
    img.onerror = () => reject(new Error(`Failed to load island sprite: ${url}`));
    img.src = url;
  });
}

function usePaddedCutoutTextures(urls: string[]) {
  const [map, setMap] = useState<Record<string, LoadedCutoutTexture>>({});

  useEffect(() => {
    let cancelled = false;
    const loadedList: LoadedCutoutTexture[] = [];
    const uniqueUrls = Array.from(new Set(urls));

    Promise.all(uniqueUrls.map((u) => loadPaddedCanvasTexture(u).then((res) => [u, res] as const)))
      .then((entries) => {
        if (cancelled) {
          entries.forEach(([, res]) => res.texture.dispose());
          return;
        }
        const next: Record<string, LoadedCutoutTexture> = {};
        for (const [u, res] of entries) {
          next[u] = res;
          loadedList.push(res);
        }
        setMap(next);
      })
      .catch(() => {
        // Keep partial safely without crashing
      });

    return () => {
      cancelled = true;
      loadedList.forEach((item) => item.texture.dispose());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return map;
}

/**
 * Generates an organic chiseled limestone terrace tier with crisp white paper-top vertex colors
 * and cobalt/ultramarine faceted cliff sides.
 */
function buildLimestoneTerraceGeometry({
  rx,
  rz,
  height,
  points = 26,
  seed = 1,
  topTaper = 0.88,
  spurAngles = [],
}: {
  rx: number;
  rz: number;
  height: number;
  points?: number;
  seed?: number;
  topTaper?: number;
  spurAngles?: Array<{ angle: number; reach: number }>;
}): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const facet =
      1.0 +
      0.11 * Math.sin(a * 3.0 + seed * 1.7) +
      0.07 * Math.cos(a * 5.0 - seed * 2.3) +
      0.04 * Math.sin(a * 9.0 + seed);
    let spur = 1.0;
    for (const s of spurAngles) {
      const da = Math.atan2(Math.sin(a - s.angle), Math.cos(a - s.angle));
      spur += Math.exp(-(da * da) / 0.24) * s.reach;
    }
    const px = Math.cos(a) * rx * facet * spur;
    const py = Math.sin(a) * rz * facet * spur;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    steps: 2,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.07,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, y / height));
    const scaleXZ = THREE.MathUtils.lerp(1.0, topTaper, t);
    const cliffNoise = Math.sin(x * 2.6 + z * 2.1 + seed) * 0.045 * (1.0 - t * 0.6);
    pos.setXYZ(i, x * scaleXZ + cliffNoise, y, z * scaleXZ + cliffNoise);
  }
  geo.computeVertexNormals();

  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color('#F7FAFE');
  const cLedge = new THREE.Color('#A8D2F5');
  const cCliff = new THREE.Color('#1960C4');

  for (let i = 0; i < pos.count; i++) {
    const ny = nrm.getY(i);
    const y = pos.getY(i);
    const c = ny > 0.72 && y > height * 0.65 ? cTop : ny > 0.35 ? cLedge : cCliff;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function buildSteppedStairsGeometry(
  steps: number,
  width: number,
  stepRise: number,
  stepRun: number
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let s = 0; s < steps; s++) {
    const h = (s + 1) * stepRise;
    const box = new THREE.BoxGeometry(width, h, stepRun * 1.1);
    box.translate(0, h * 0.5, -s * stepRun);
    box.computeVertexNormals();
    const g = box.index ? box.toNonIndexed() : box;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const topC = new THREE.Color('#F7FAFE');
    const sideC = new THREE.Color('#1B62C6');
    for (let i = 0; i < pos.count; i++) {
      const c = nrm.getY(i) > 0.6 ? topC : sideC;
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
    if (g !== box) box.dispose();
  }

  let total = 0;
  parts.forEach((p) => (total += p.attributes.position.count));
  const pOut = new Float32Array(total * 3);
  const nOut = new Float32Array(total * 3);
  const cOut = new Float32Array(total * 3);
  let off = 0;
  for (const p of parts) {
    pOut.set((p.attributes.position as THREE.BufferAttribute).array as Float32Array, off);
    nOut.set((p.attributes.normal as THREE.BufferAttribute).array as Float32Array, off);
    cOut.set((p.attributes.color as THREE.BufferAttribute).array as Float32Array, off);
    off += p.attributes.position.count * 3;
    p.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pOut, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nOut, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(cOut, 3));
  merged.computeBoundingSphere();
  return merged;
}

const CARDSTOCK_THICKNESS = 0.044;

/**
 * Generates a single merged cardstock core stack spanning [-thickness*0.44, +thickness*0.44]
 * so rotating ±25° reveals a continuous, gap-free warm #F3EFE6 paperboard thickness around every cutout.
 */
function buildCardstockCoreGeometry(
  width: number,
  height: number,
  thickness: number,
  slices = 9,
  segX = 10,
  segY = 14
): THREE.BufferGeometry {
  const halfSpan = thickness * 0.44;
  const parts: THREE.BufferGeometry[] = [];

  for (let i = 0; i < slices; i++) {
    const t = slices > 1 ? i / (slices - 1) : 0.5;
    const zOffset = THREE.MathUtils.lerp(-halfSpan, halfSpan, t);
    const slice = new THREE.PlaneGeometry(width, height, segX, segY);
    slice.translate(0, 0, zOffset);
    const nonIndexed = slice.index ? slice.toNonIndexed() : slice;
    if (nonIndexed !== slice) slice.dispose();
    parts.push(nonIndexed);
  }

  let totalVerts = 0;
  for (const p of parts) {
    totalVerts += p.attributes.position.count;
  }

  const pOut = new Float32Array(totalVerts * 3);
  const nOut = new Float32Array(totalVerts * 3);
  const uvOut = new Float32Array(totalVerts * 2);

  let off3 = 0;
  let off2 = 0;
  for (const p of parts) {
    const posAttr = p.attributes.position as THREE.BufferAttribute;
    const nrmAttr = p.attributes.normal as THREE.BufferAttribute;
    const uvAttr = p.attributes.uv as THREE.BufferAttribute;
    pOut.set(posAttr.array as Float32Array, off3);
    nOut.set(nrmAttr.array as Float32Array, off3);
    uvOut.set(uvAttr.array as Float32Array, off2);
    off3 += posAttr.count * 3;
    off2 += posAttr.count * 2;
    p.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pOut, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nOut, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
  merged.computeBoundingSphere();
  return merged;
}

function CutoutStandee({
  config,
  loaded,
  interactive,
  hovered,
  selected,
  reducedMotion,
  onHover,
  onSelect,
}: {
  config: IslandCutoutConfig;
  loaded: LoadedCutoutTexture;
  interactive: boolean;
  hovered: boolean;
  selected: boolean;
  reducedMotion: boolean;
  onHover: (id: string | null) => void;
  onSelect: (hotspotId: string) => void;
}) {
  const width = config.height * loaded.aspect;
  const bottomCut = PAD_PX / Math.max(loaded.height, 1);
  const halfThick = CARDSTOCK_THICKNESS * 0.5;
  const standCenterY = config.height * 0.5 - 0.14;

  const frontMat = useMemo(
    () =>
      createPapercraftCutoutMaterial(
        loaded.texture,
        [loaded.width, loaded.height],
        {
          ...config.shaderOpts,
          bottomCut,
          curveAmp: 0.024,
          meshWidth: width,
          side: THREE.FrontSide,
          isBackFace: false,
        }
      ),
    [loaded.texture, loaded.width, loaded.height, config.shaderOpts, bottomCut, width]
  );

  const backMat = useMemo(
    () =>
      createPapercraftCutoutMaterial(
        loaded.texture,
        [loaded.width, loaded.height],
        {
          ...config.shaderOpts,
          bottomCut,
          curveAmp: 0.024,
          meshWidth: width,
          side: THREE.BackSide,
          isBackFace: true,
        }
      ),
    [loaded.texture, loaded.width, loaded.height, config.shaderOpts, bottomCut, width]
  );

  const coreMat = useMemo(
    () =>
      createCardstockCoreMaterial(
        loaded.texture,
        [loaded.width, loaded.height],
        {
          ...config.shaderOpts,
          bottomCut,
          curveAmp: 0.024,
          meshWidth: width,
        }
      ),
    [loaded.texture, loaded.width, loaded.height, config.shaderOpts, bottomCut, width]
  );

  const coreGeo = useMemo(
    () => buildCardstockCoreGeometry(width, config.height, CARDSTOCK_THICKNESS, 9, 10, 14),
    [width, config.height]
  );

  const depthMat = useMemo(() => createCutoutDepthMaterial(loaded.texture), [loaded.texture]);

  useEffect(() => {
    return () => {
      frontMat.dispose();
      backMat.dispose();
      coreMat.dispose();
      coreGeo.dispose();
      depthMat.dispose();
    };
  }, [frontMat, backMat, coreMat, coreGeo, depthMat]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    const rm = reducedMotion ? 1.0 : 0.0;
    const hVal = THREE.MathUtils.lerp(
      frontMat.uniforms.uHovered.value,
      interactive && hovered ? 1.0 : 0.0,
      0.2
    );
    const sVal = THREE.MathUtils.lerp(
      frontMat.uniforms.uSelected.value,
      interactive && selected ? 1.0 : 0.0,
      0.2
    );

    for (const m of [frontMat, backMat, coreMat]) {
      m.uniforms.uTime.value = t;
      m.uniforms.uReducedMotion.value = rm;
      m.uniforms.uHovered.value = hVal;
      m.uniforms.uSelected.value = sVal;
    }
  });

  return (
    <group position={config.position} rotation={[0, config.rotationY ?? 0, 0]}>
      {/* Front Printed Cardstock Face (casts true silhouette shadows via alphaTest=0.5 + customDepthMaterial) */}
      <mesh
        position={[0, standCenterY, halfThick]}
        material={frontMat}
        customDepthMaterial={depthMat}
        castShadow
        userData={{ skipNormalPass: true }}
        onPointerOver={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHover(config.key);
        }}
        onPointerOut={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          document.body.style.cursor = 'auto';
          onHover(null);
        }}
        onClick={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          if (e.delta > 6) return;
          onSelect(config.hotspotId);
        }}
      >
        <planeGeometry args={[width, config.height, 10, 14]} />
      </mesh>

      {/* Extruded Warm Cream #F3EFE6 Cardstock Core Thickness */}
      <mesh
        position={[0, standCenterY, 0]}
        geometry={coreGeo}
        material={coreMat}
        userData={{ skipNormalPass: true }}
      />

      {/* Reverse Printed Cardstock Backing Face */}
      <mesh
        position={[0, standCenterY, -halfThick]}
        material={backMat}
        userData={{ skipNormalPass: true }}
      >
        <planeGeometry args={[width, config.height, 10, 14]} />
      </mesh>

      {/* Tengami Die-Cut Terrace Insertion Slot Groove */}
      <mesh
        position={[0, 0.012, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        userData={{ skipNormalPass: true }}
        renderOrder={3}
      >
        <planeGeometry args={[width * 0.62, 0.085]} />
        <meshBasicMaterial
          color="#0C3B8C"
          transparent
          opacity={0.48}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-3}
        />
      </mesh>
    </group>
  );
}

export interface WindIslandDioramaProps {
  position: [number, number, number];
  scale?: number;
  interactive: boolean;
  activeHotspotId: string | null;
  visitedHotspots?: string[];
  reducedMotion: boolean;
  onHoverLabelChange: (label: string | null) => void;
  onSelectHotspot: (hotspotId: string) => void;
}

/**
 * Reusable world-placed 2.5D papercraft Wind Island diorama:
 * visible on the distant horizon during SAILING, landed into seamlessly via CROSSING,
 * and interactive during ISLAND.
 */
export function WindIslandDiorama({
  position,
  scale = DIORAMA_SCALE,
  interactive,
  activeHotspotId,
  reducedMotion,
  onHoverLabelChange,
  onSelectHotspot,
}: WindIslandDioramaProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const textures = usePaddedCutoutTextures(ISLAND_CUTOUTS.map((c) => c.spriteUrl));

  const limestoneMat = useMemo(() => createIslandLimestoneMaterial(), []);
  const pierWoodMat = useMemo(() => createPierWoodMaterial(), []);
  const shadowOverlayMat = useMemo(
    () =>
      new THREE.ShadowMaterial({
        color: '#0C3B8C',
        transparent: true,
        opacity: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    []
  );

  const {
    tier0Geo,
    tier1Geo,
    tier2LeftGeo,
    tier2RightGeo,
    tier3SummitGeo,
    stairsFrontGeo,
    stairsLeftGeo,
    stairsCenterGeo,
    stairsRightGeo,
  } = useMemo(() => {
    return {
      tier0Geo: buildLimestoneTerraceGeometry({
        rx: 4.9,
        rz: 3.65,
        height: 0.34,
        points: 30,
        seed: 1.2,
        topTaper: 0.93,
        spurAngles: [
          { angle: 2.55, reach: 0.22 },
          { angle: -0.45, reach: 0.14 },
        ],
      }),
      tier1Geo: buildLimestoneTerraceGeometry({
        rx: 1.95,
        rz: 1.22,
        height: 0.38,
        points: 18,
        seed: 3.4,
        topTaper: 0.90,
      }),
      tier2LeftGeo: buildLimestoneTerraceGeometry({
        rx: 2.05,
        rz: 1.55,
        height: 1.04,
        points: 22,
        seed: 5.1,
        topTaper: 0.86,
        spurAngles: [{ angle: 2.75, reach: 0.32 }],
      }),
      tier2RightGeo: buildLimestoneTerraceGeometry({
        rx: 1.85,
        rz: 1.45,
        height: 0.98,
        points: 20,
        seed: 7.7,
        topTaper: 0.87,
        spurAngles: [{ angle: 0.25, reach: 0.22 }],
      }),
      tier3SummitGeo: buildLimestoneTerraceGeometry({
        rx: 2.08,
        rz: 1.52,
        height: 1.20,
        points: 22,
        seed: 9.3,
        topTaper: 0.88,
      }),
      stairsFrontGeo: buildSteppedStairsGeometry(4, 0.78, 0.10, 0.22),
      stairsLeftGeo: buildSteppedStairsGeometry(5, 0.82, 0.13, 0.24),
      stairsCenterGeo: buildSteppedStairsGeometry(6, 0.92, 0.15, 0.24),
      stairsRightGeo: buildSteppedStairsGeometry(4, 0.72, 0.14, 0.22),
    };
  }, []);

  useEffect(() => {
    return () => {
      limestoneMat.dispose();
      pierWoodMat.dispose();
      shadowOverlayMat.dispose();
      [
        tier0Geo,
        tier1Geo,
        tier2LeftGeo,
        tier2RightGeo,
        tier3SummitGeo,
        stairsFrontGeo,
        stairsLeftGeo,
        stairsCenterGeo,
        stairsRightGeo,
      ].forEach((g) => g.dispose());
    };
  }, [
    limestoneMat,
    pierWoodMat,
    shadowOverlayMat,
    tier0Geo,
    tier1Geo,
    tier2LeftGeo,
    tier2RightGeo,
    tier3SummitGeo,
    stairsFrontGeo,
    stairsLeftGeo,
    stairsCenterGeo,
    stairsRightGeo,
  ]);

  useEffect(() => {
    if (!interactive) {
      setHoveredKey(null);
    }
  }, [interactive]);

  // Active hotspot takes precedence over hover so dialogue arc stays anchored during orbit drags
  const activeOrHoveredCutout = useMemo(() => {
    if (!interactive) return null;
    if (activeHotspotId) {
      return ISLAND_CUTOUTS.find((c) => c.hotspotId === activeHotspotId) ?? null;
    }
    if (hoveredKey) {
      return ISLAND_CUTOUTS.find((c) => c.key === hoveredKey) ?? null;
    }
    return null;
  }, [interactive, hoveredKey, activeHotspotId]);

  const handleHover = (key: string | null) => {
    setHoveredKey(key);
    if (!key) {
      onHoverLabelChange(null);
    } else {
      const found = ISLAND_CUTOUTS.find((c) => c.key === key);
      onHoverLabelChange(found ? found.label : null);
    }
  };

  const arcTargetPos: [number, number, number] | null = activeOrHoveredCutout
    ? [
        activeOrHoveredCutout.position[0],
        activeOrHoveredCutout.position[1] + (activeOrHoveredCutout.mastTargetOffsetY ?? 1.8),
        activeOrHoveredCutout.position[2],
      ]
    : null;
  const arcMidPos: [number, number, number] | null = arcTargetPos
    ? [
        (DOCK_LOCAL_MAST_POS[0] + arcTargetPos[0]) * 0.5,
        Math.max(DOCK_LOCAL_MAST_POS[1], arcTargetPos[1]) + 1.65,
        (DOCK_LOCAL_MAST_POS[2] + arcTargetPos[2]) * 0.5 + 0.6,
      ]
    : null;

  return (
    <group position={position} scale={scale}>
      {/* Seamless #0C3B8C Sea Shadow-Catcher Around Shoreline (excluded from Pass 0b normal pass) */}
      <mesh
        position={[0, 0.08, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        userData={{ skipNormalPass: true }}
      >
        <planeGeometry args={[28, 24]} />
        <shadowMaterial color="#0C3B8C" transparent opacity={0.44} />
      </mesh>

      {/* 4-Tier Stepped Limestone Island Base with Pure-White <Outlines> + Stepped #0C3B8C Shadow Catchers */}
      <group>
        <mesh position={[0, 0, 0.25]} geometry={tier0Geo} material={limestoneMat} castShadow>
          <group userData={{ skipNormalPass: true }}>
            <Outlines color="#FFFFFF" thickness={0.06} angle={Math.PI} />
          </group>
        </mesh>
        <mesh position={[0, 0.004, 0.25]} geometry={tier0Geo} material={shadowOverlayMat} receiveShadow userData={{ skipNormalPass: true }} renderOrder={2} />

        <mesh position={[0.55, 0.34, 2.15]} geometry={tier1Geo} material={limestoneMat} castShadow>
          <group userData={{ skipNormalPass: true }}>
            <Outlines color="#FFFFFF" thickness={0.055} angle={Math.PI} />
          </group>
        </mesh>
        <mesh position={[0.55, 0.344, 2.15]} geometry={tier1Geo} material={shadowOverlayMat} receiveShadow userData={{ skipNormalPass: true }} renderOrder={2} />

        <mesh position={[-2.35, 0.34, -0.25]} geometry={tier2LeftGeo} material={limestoneMat} castShadow>
          <group userData={{ skipNormalPass: true }}>
            <Outlines color="#FFFFFF" thickness={0.055} angle={Math.PI} />
          </group>
        </mesh>
        <mesh position={[-2.35, 0.344, -0.25]} geometry={tier2LeftGeo} material={shadowOverlayMat} receiveShadow userData={{ skipNormalPass: true }} renderOrder={2} />

        <mesh position={[2.75, 0.34, 0.35]} geometry={tier2RightGeo} material={limestoneMat} castShadow>
          <group userData={{ skipNormalPass: true }}>
            <Outlines color="#FFFFFF" thickness={0.055} angle={Math.PI} />
          </group>
        </mesh>
        <mesh position={[2.75, 0.344, 0.35]} geometry={tier2RightGeo} material={shadowOverlayMat} receiveShadow userData={{ skipNormalPass: true }} renderOrder={2} />

        <mesh position={[0.65, 0.98, -1.35]} geometry={tier3SummitGeo} material={limestoneMat} castShadow>
          <group userData={{ skipNormalPass: true }}>
            <Outlines color="#FFFFFF" thickness={0.06} angle={Math.PI} />
          </group>
        </mesh>
        <mesh position={[0.65, 0.984, -1.35]} geometry={tier3SummitGeo} material={shadowOverlayMat} receiveShadow userData={{ skipNormalPass: true }} renderOrder={2} />

        {/* Carved Stone Staircases Connecting Terraces */}
        <mesh
          position={[-1.05, 0.34, 2.05]}
          rotation={[0, -0.58, 0]}
          geometry={stairsFrontGeo}
          material={limestoneMat}
          castShadow
        />
        <mesh
          position={[-1.05, 0.344, 2.05]}
          rotation={[0, -0.58, 0]}
          geometry={stairsFrontGeo}
          material={shadowOverlayMat}
          receiveShadow
          userData={{ skipNormalPass: true }}
          renderOrder={2}
        />
        <mesh
          position={[-2.2, 0.34, 1.35]}
          rotation={[0, 0.08, 0]}
          geometry={stairsLeftGeo}
          material={limestoneMat}
          castShadow
        />
        <mesh
          position={[-2.2, 0.344, 1.35]}
          rotation={[0, 0.08, 0]}
          geometry={stairsLeftGeo}
          material={shadowOverlayMat}
          receiveShadow
          userData={{ skipNormalPass: true }}
          renderOrder={2}
        />
        <mesh
          position={[0.25, 0.72, 0.75]}
          rotation={[0, -0.24, 0]}
          geometry={stairsCenterGeo}
          material={limestoneMat}
          castShadow
        />
        <mesh
          position={[0.25, 0.724, 0.75]}
          rotation={[0, -0.24, 0]}
          geometry={stairsCenterGeo}
          material={shadowOverlayMat}
          receiveShadow
          userData={{ skipNormalPass: true }}
          renderOrder={2}
        />
        <mesh
          position={[1.75, 1.30, -0.35]}
          rotation={[0, 0.65, 0]}
          geometry={stairsRightGeo}
          material={limestoneMat}
          castShadow
        />
        <mesh
          position={[1.75, 1.304, -0.35]}
          rotation={[0, 0.65, 0]}
          geometry={stairsRightGeo}
          material={shadowOverlayMat}
          receiveShadow
          userData={{ skipNormalPass: true }}
          renderOrder={2}
        />

        {/* Flat White Stepping Stones Leading From Wooden Pier */}
        {[
          [-3.25, 0.36, 2.25],
          [-2.75, 0.36, 2.05],
          [-2.20, 0.36, 2.15],
          [-1.65, 0.36, 2.05],
          [-0.65, 0.74, 1.75],
          [-0.15, 0.74, 1.45],
        ].map(([sx, sy, sz], idx) => (
          <mesh key={idx} position={[sx, sy, sz]} material={limestoneMat} castShadow>
            <cylinderGeometry args={[0.22, 0.25, 0.05, 7]} />
          </mesh>
        ))}

        {/* Lower-Left Wooden Pier Jetty */}
        <group position={[-4.45, 0.28, 2.55]} rotation={[0, -0.44, 0]}>
          {[-0.65, -0.32, 0, 0.32, 0.65].map((px, idx) => (
            <mesh key={idx} position={[px, 0.05, 0]} material={pierWoodMat} castShadow>
              <boxGeometry args={[0.26, 0.07, 0.88]} />
              <group userData={{ skipNormalPass: true }}>
                <Outlines color="#FFFFFF" thickness={0.03} angle={Math.PI} />
              </group>
            </mesh>
          ))}
          <mesh position={[0, 0.09, 0]} material={shadowOverlayMat} receiveShadow userData={{ skipNormalPass: true }} renderOrder={2}>
            <boxGeometry args={[1.65, 0.01, 0.88]} />
          </mesh>
          <mesh position={[0, -0.02, -0.32]} material={limestoneMat} castShadow>
            <boxGeometry args={[1.65, 0.06, 0.09]} />
          </mesh>
          <mesh position={[0, -0.02, 0.32]} material={limestoneMat} castShadow>
            <boxGeometry args={[1.65, 0.06, 0.09]} />
          </mesh>
          {[
            [-0.68, -0.36],
            [-0.68, 0.36],
            [0.68, -0.36],
            [0.68, 0.36],
          ].map(([px, pz], idx) => (
            <mesh key={idx} position={[px, -0.18, pz]} material={limestoneMat} castShadow>
              <cylinderGeometry args={[0.055, 0.065, 0.56, 7]} />
            </mesh>
          ))}
        </group>
      </group>

      {/* 7 Papercraft Cutout Planes With Pure-White Sticker Borders & Real Silhouette Shadows */}
      {ISLAND_CUTOUTS.map((cfg) => {
        const loaded = textures[cfg.spriteUrl];
        if (!loaded) return null;
        return (
          <CutoutStandee
            key={cfg.key}
            config={cfg}
            loaded={loaded}
            interactive={interactive}
            hovered={hoveredKey === cfg.key}
            selected={activeHotspotId === cfg.hotspotId}
            reducedMotion={reducedMotion}
            onHover={handleHover}
            onSelect={onSelectHotspot}
          />
        );
      })}

      {/* Perimeter Fresnel Wind Curtain + Volumetric Rising Wind Ribbons */}
      <WindWallCurtain
        radius={5.15}
        height={5.4}
        ribbonCount={48}
        radialSpread={0.62}
        fresnelPower={2.0}
        opacity={0.84}
        reducedMotion={reducedMotion}
      />

      {/* Delicate Vermilion Arc Connecting Boat Masthead to Active / Hovered Hotspot */}
      {arcTargetPos && arcMidPos && (
        <group userData={{ skipNormalPass: true }}>
          <QuadraticBezierLine
            start={DOCK_LOCAL_MAST_POS}
            mid={arcMidPos}
            end={arcTargetPos}
            color="#E03A2E"
            lineWidth={1.65}
          />
        </group>
      )}
    </group>
  );
}
