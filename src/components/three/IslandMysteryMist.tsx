import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export interface IslandMysteryMistProps {
  position: [number, number, number];
  radius?: number;
  mistOpacityRef: React.MutableRefObject<number>;
  reducedMotion?: boolean;
}

const NOISE_GLSL = /* glsl */ `
float mistHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.12);
  return fract(p.x * p.y);
}

float mistNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mistHash(i + vec2(0.0, 0.0)), mistHash(i + vec2(1.0, 0.0)), u.x),
    mix(mistHash(i + vec2(0.0, 1.0)), mistHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float mistFbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += a * mistNoise(p);
    p = rot * p * 2.03 + vec2(11.3, 5.7);
    a *= 0.48;
  }
  return v;
}
`;

interface WispConfig {
  baseX: number;
  baseY: number;
  baseZ: number;
  rotY: number;
  scaleX: number;
  scaleY: number;
  driftSpeed: number;
  phase: number;
  partDir: number;
}

const WISP_CONFIGS: WispConfig[] = [
  { baseX: -7.8, baseY: 2.8, baseZ: 9.2, rotY: 0.24, scaleX: 1.05, scaleY: 0.95, driftSpeed: 0.22, phase: 0.2, partDir: -1 },
  { baseX: -3.2, baseY: 2.3, baseZ: 12.9, rotY: 0.08, scaleX: 1.15, scaleY: 1.02, driftSpeed: 0.18, phase: 1.4, partDir: -1 },
  { baseX: 2.8, baseY: 2.4, baseZ: 13.4, rotY: -0.09, scaleX: 1.12, scaleY: 1.0, driftSpeed: -0.20, phase: 2.5, partDir: 1 },
  { baseX: 7.9, baseY: 3.1, baseZ: 9.6, rotY: -0.26, scaleX: 1.04, scaleY: 0.94, driftSpeed: -0.24, phase: 3.6, partDir: 1 },
  { baseX: -5.4, baseY: 4.5, baseZ: 8.0, rotY: 0.16, scaleX: 0.96, scaleY: 0.88, driftSpeed: 0.15, phase: 4.8, partDir: -1 },
  { baseX: 5.2, baseY: 4.4, baseZ: 8.3, rotY: -0.17, scaleX: 0.98, scaleY: 0.90, driftSpeed: -0.16, phase: 5.7, partDir: 1 },
];

/**
 * Localized two-layer white mystery mist around Wind Island during Sailing:
 * - Layer A: gossamer wrapping mist skirt hugging the wind wall
 * - Layer B: 6 drifting sea-skimming mist wisps that gently part open as the boat nears
 */
export function IslandMysteryMist({
  position,
  radius = 12.0,
  mistOpacityRef,
  reducedMotion = false,
}: IslandMysteryMistProps) {
  const groupRef = useRef<THREE.Group>(null);
  const wispMeshRefs = useRef<(THREE.Mesh | null)[]>([]);

  const skirtGeo = useMemo(
    () => new THREE.CylinderGeometry(radius * 0.94, radius * 1.06, 10.6, 48, 1, true),
    [radius]
  );

  const wispGeo = useMemo(() => new THREE.PlaneGeometry(11.5, 5.2), []);

  const skirtMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uMistOpacity: { value: 1.0 },
          uReducedMotion: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uMistOpacity;
          uniform float uReducedMotion;
          varying vec2 vUv;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          ${NOISE_GLSL}
          void main() {
            float t = uReducedMotion > 0.5 ? 0.0 : uTime;
            vec2 uvA = vec2(vUv.x * 5.0 + t * 0.035, vUv.y * 2.2 - t * 0.012);
            vec2 uvB = vec2(vUv.x * 9.0 - t * 0.028, vUv.y * 3.4 + 4.1);
            float n = mistFbm(uvA) * 0.62 + mistFbm(uvB) * 0.38;
            float topFeather = smoothstep(1.0, 0.22, vUv.y);
            float botFeather = smoothstep(0.0, 0.14, vUv.y);
            float wisp = smoothstep(0.24, 0.78, n);

            vec3 viewDir = normalize(cameraPosition - vWorldPos);
            float softAngle = smoothstep(0.05, 0.42, abs(dot(normalize(vWorldNormal), viewDir)) + 0.25);
            vec3 mistCol = mix(vec3(0.92, 0.968, 1.0), vec3(1.0, 1.0, 1.0), smoothstep(0.15, 0.70, vUv.y));
            float alpha = wisp * topFeather * botFeather * softAngle * 0.50 * uMistOpacity;
            if (alpha < 0.004) discard;
            gl_FragColor = vec4(mistCol, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    []
  );

  const wispMats = useMemo(
    () =>
      WISP_CONFIGS.map(
        (cfg) =>
          new THREE.ShaderMaterial({
            uniforms: {
              uTime: { value: 0 },
              uMistOpacity: { value: 1.0 },
              uReducedMotion: { value: 0 },
              uSeed: { value: cfg.phase },
            },
            vertexShader: /* glsl */ `
              varying vec2 vUv;
              void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
              }
            `,
            fragmentShader: /* glsl */ `
              uniform float uTime;
              uniform float uMistOpacity;
              uniform float uReducedMotion;
              uniform float uSeed;
              varying vec2 vUv;
              ${NOISE_GLSL}
              void main() {
                float t = uReducedMotion > 0.5 ? 0.0 : uTime;
                vec2 p = (vUv - 0.5) * vec2(2.0, 2.0);
                float ellipse = 1.0 - smoothstep(0.32, 0.98, length(vec2(p.x * 0.92, p.y * 1.15)));
                float n = mistFbm(vec2(vUv.x * 3.8 + t * 0.04 + uSeed, vUv.y * 2.6 - t * 0.018));
                float feather = smoothstep(0.28, 0.78, n) * ellipse;
                vec3 mistCol = mix(vec3(0.935, 0.975, 1.0), vec3(1.0, 1.0, 1.0), smoothstep(0.25, 0.85, vUv.y));
                float alpha = feather * 0.36 * uMistOpacity;
                if (alpha < 0.004) discard;
                gl_FragColor = vec4(mistCol, alpha);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
              }
            `,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
      ),
    []
  );

  useEffect(() => {
    return () => {
      skirtGeo.dispose();
      wispGeo.dispose();
      skirtMat.dispose();
      wispMats.forEach((m) => m.dispose());
    };
  }, [skirtGeo, wispGeo, skirtMat, wispMats]);

  useFrame(({ clock }) => {
    const op = THREE.MathUtils.clamp(mistOpacityRef.current, 0, 1);
    const t = clock.getElapsedTime();
    const rm = reducedMotion ? 1.0 : 0.0;

    if (groupRef.current) {
      groupRef.current.visible = op > 0.004;
    }
    if (op <= 0.004) return;

    skirtMat.uniforms.uTime.value = t;
    skirtMat.uniforms.uMistOpacity.value = op;
    skirtMat.uniforms.uReducedMotion.value = rm;

    const partAmount = 1.0 - op;
    for (let i = 0; i < WISP_CONFIGS.length; i++) {
      const cfg = WISP_CONFIGS[i];
      const m = wispMats[i];
      m.uniforms.uTime.value = t;
      m.uniforms.uMistOpacity.value = op;
      m.uniforms.uReducedMotion.value = rm;

      const mesh = wispMeshRefs.current[i];
      if (mesh) {
        const driftX = reducedMotion ? 0 : Math.sin(t * cfg.driftSpeed + cfg.phase) * 1.1;
        const driftY = reducedMotion ? 0 : Math.cos(t * 0.35 + cfg.phase) * 0.16;
        const partSpread = partAmount * 4.5 * cfg.partDir;
        mesh.position.set(
          cfg.baseX + driftX + partSpread,
          cfg.baseY + driftY,
          cfg.baseZ + partAmount * 0.9
        );
      }
    }
  });

  return (
    <group ref={groupRef} position={position}>
      {/* Layer A: Gossamer Wrapping Mist Skirt hugging the outer wind boundary */}
      <mesh
        position={[0, 4.9, 0]}
        geometry={skirtGeo}
        material={skirtMat}
        renderOrder={6}
        userData={{ skipNormalPass: true }}
      />

      {/* Layer B: 6 Sea-Skimming Mist Wisps parting as the boat draws near */}
      {WISP_CONFIGS.map((cfg, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            wispMeshRefs.current[idx] = el;
          }}
          position={[cfg.baseX, cfg.baseY, cfg.baseZ]}
          rotation={[-0.08, cfg.rotY, 0]}
          scale={[cfg.scaleX, cfg.scaleY, 1]}
          geometry={wispGeo}
          material={wispMats[idx]}
          renderOrder={6}
          userData={{ skipNormalPass: true }}
        />
      ))}
    </group>
  );
}
