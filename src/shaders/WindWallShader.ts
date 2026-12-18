import * as THREE from 'three';
import { makeColor } from '../theme/palette';

export interface WindWallMaterialOptions {
  fresnelPower?: number;
  opacity?: number;
  foamHeight?: number;
  boilFps?: number;
}

export interface WindRibbonMaterialOptions {
  maxRise?: number;
  opacity?: number;
  fresnelPower?: number;
}

const WIND_NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.12);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  // Horizontally seamless tileable value noise around cylindrical circumference
  float pnoiseX(vec2 p, float period) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float ix0 = mod(i.x, period);
    float ix1 = mod(i.x + 1.0, period);
    return mix(
      mix(hash21(vec2(ix0, i.y)), hash21(vec2(ix1, i.y)), u.x),
      mix(hash21(vec2(ix0, i.y + 1.0)), hash21(vec2(ix1, i.y + 1.0)), u.x),
      u.y
    );
  }

  float pFbmX(vec2 p, float period) {
    float v = 0.0;
    float a = 0.55;
    float per = period;
    for (int i = 0; i < 3; i++) {
      v += a * pnoiseX(p, per);
      p = p * vec2(2.0, 2.05) + vec2(0.0, 7.13);
      per *= 2.0;
      a *= 0.48;
    }
    return v;
  }
`;

/**
 * 1. Fresnel-Masked Woodblock Wind Curtain Material
 *    - Grazing Fresnel falloff clears camera-facing center completely so island buildings & sky stay unobstructed
 *    - Dual-layer scrolling periodic FBM noise + horizontal sway domain warp (eliminates barcode repetition)
 *    - Height-progressive thresholding for tapered calligraphy needle tips
 *    - Grounded sea-level churning white foam collar at vUv.y = 0
 */
export function createWindWallMaterial(options: WindWallMaterialOptions = {}): THREE.ShaderMaterial {
  const {
    fresnelPower = 2.15,
    opacity = 0.86,
    foamHeight = 0.15,
    boilFps = 10.0,
  } = options;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uFresnelPower: { value: fresnelPower },
      uOpacity: { value: opacity },
      uFoamHeight: { value: foamHeight },
      uBoilFps: { value: boilFps },
      uMist: { value: makeColor('mist') },
      uPaper: { value: makeColor('paper') },
      uLightMist: { value: new THREE.Color('#BFE3FA') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      uniform float uFresnelPower;
      uniform float uOpacity;
      uniform float uFoamHeight;
      uniform float uBoilFps;
      uniform vec3 uMist;
      uniform vec3 uPaper;
      uniform vec3 uLightMist;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${WIND_NOISE_GLSL}

      void main() {
        // Grazing-angle Fresnel falloff: clear center sightline, dense calligraphic strokes on flanks
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 n = normalize(vWorldNormal);
        float ndv = abs(dot(n, viewDir));
        float fresnel = pow(clamp(1.0 - ndv, 0.0, 1.0), uFresnelPower);
        float edgeMask = smoothstep(0.16, 0.72, fresnel);
        if (edgeMask < 0.01) discard;

        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float tStep = uReducedMotion > 0.5 ? 0.0 : floor(uTime * uBoilFps) / uBoilFps;

        // Circular domain warp so rising streaks sway organically around circumference with zero seam
        float ang = vUv.x * 6.2831853;
        vec2 ringCoord = vec2(cos(ang), sin(ang));
        float warp = (vnoise(vec2(ringCoord.x * 3.5 + ringCoord.y * 2.1, vUv.y * 2.2 - tStep * 0.28)) - 0.5) * 0.65;

        // Dual-layer scrolling noise: broad rising plumes + finer fast dry-brush needles
        float n1 = pFbmX(vec2(vUv.x * 18.0 + warp, vUv.y * 1.45 - t * 0.42), 18.0);
        float n2 = pFbmX(vec2(vUv.x * 46.0 - warp * 0.65, vUv.y * 2.65 - t * 0.78), 46.0);
        float streakField = n1 * 0.56 + n2 * 0.48;

        // Per-column staggered peak height + height-progressive tightening into sharp needle tips
        float peakH = 0.46 + 0.48 * pnoiseX(vec2(vUv.x * 12.0, 3.7), 12.0);
        float hNorm = clamp(vUv.y / max(peakH, 0.2), 0.0, 1.0);
        float thresh = mix(0.44, 0.88, pow(hNorm, 1.35));
        float fw = max(fwidth(streakField), 0.02);
        float stroke = smoothstep(thresh - fw, thresh + fw, streakField) * (1.0 - smoothstep(0.86, 1.0, hNorm));

        // Grounded sea-level spray / foam collar anchored at vUv.y = 0 (no floating bottom edge)
        float foamNoise = pnoiseX(vec2(vUv.x * 28.0, vUv.y * 6.0 - t * 0.55), 28.0);
        float foamRoof = uFoamHeight * (0.72 + foamNoise * 0.65);
        float baseFoam = (1.0 - smoothstep(0.0, foamRoof, vUv.y)) *
          smoothstep(0.26, 0.54, foamNoise + (1.0 - clamp(vUv.y / max(uFoamHeight, 0.01), 0.0, 1.0)) * 0.45);

        // Palette lock: white spray & mist low against dark ocean -> whisper mist needles high against sky
        float skyMix = smoothstep(0.24, 0.68, vUv.y);
        vec3 plumeCol = mix(uPaper, uLightMist, smoothstep(0.32, 0.76, streakField));
        plumeCol = mix(plumeCol, uMist, skyMix * 0.78);
        vec3 col = mix(plumeCol, uPaper, clamp(baseFoam * 0.92, 0.0, 1.0));

        float verticalAlpha = mix(0.84, 0.46, smoothstep(0.25, 0.82, vUv.y));
        float alpha = (stroke * verticalAlpha + baseFoam * 0.92) * edgeMask * uOpacity;
        alpha = clamp(alpha, 0.0, 0.92);
        if (alpha < 0.015) discard;

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 2. GPU-Animated InstancedMesh Volumetric Wind Ribbons
 *    - 48-56 slender vertical ribbons scattered radially around the island
 *    - Individual X-axis sine sway + upward sea-to-sky ascent
 *    - Analytical tapered calligraphy needle profile with dry-brush tooth & Fresnel sightline clearing
 */
export function createWindRibbonMaterial(options: WindRibbonMaterialOptions = {}): THREE.ShaderMaterial {
  const {
    maxRise = 5.5,
    opacity = 0.82,
    fresnelPower = 1.65,
  } = options;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uMaxRise: { value: maxRise },
      uOpacity: { value: opacity },
      uFresnelPower: { value: fresnelPower },
      uMist: { value: makeColor('mist') },
      uPaper: { value: makeColor('paper') },
      uLightMist: { value: new THREE.Color('#BFE3FA') },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aInstanceData;  // x: angle, y: radius, z: phase, w: speed
      attribute vec4 aInstanceScale; // x: ribbonHeight, y: ribbonWidth, z: swayAmp, w: tintMix

      uniform float uTime;
      uniform float uReducedMotion;
      uniform float uMaxRise;
      uniform float uFresnelPower;

      varying vec2 vUv;
      varying float vFade;
      varying float vPhase;
      varying float vTintMix;
      varying float vHeightNorm;

      void main() {
        vUv = uv;
        vPhase = aInstanceData.z;
        vTintMix = aInstanceScale.w;

        float angle = aInstanceData.x;
        float radius = aInstanceData.y;
        float phase = aInstanceData.z;
        float speed = aInstanceData.w;

        float ribbonHeight = aInstanceScale.x;
        float ribbonWidth = aInstanceScale.y;
        float swayAmp = aInstanceScale.z;

        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float stepT = uReducedMotion > 0.5 ? 0.0 : floor(uTime * 10.0) / 10.0;
        float cycle = fract(t * speed + phase);
        float baseY = cycle * uMaxRise;

        // Grounded origin in local cylinder space -> world space
        vec3 originLocal = vec3(cos(angle) * radius, baseY, sin(angle) * radius);
        vec3 originWorld = (modelMatrix * vec4(originLocal, 1.0)).xyz;
        vec3 centerWorld = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;

        vec2 camDelta = cameraPosition.xz - centerWorld.xz;
        float camLen = max(length(camDelta), 1e-4);
        vec2 toCam2D = camDelta / camLen;
        vec3 toCamXZ = vec3(toCam2D.x, 0.0, toCam2D.y);
        vec3 radialXZ = normalize(vec3(cos(angle), 0.0, sin(angle)));

        // Sightline clearing: fade ribbons directly in front of or behind center architecture
        float ndv = abs(dot(radialXZ, toCamXZ));
        float flankFade = smoothstep(0.14, 0.68, pow(clamp(1.0 - ndv, 0.0, 1.0), uFresnelPower));
        float lifeFade = smoothstep(0.0, 0.14, cycle) * (1.0 - smoothstep(0.58, 1.0, cycle));
        vFade = flankFade * lifeFade;

        // Cylindrical Y-axis billboard + individual per-ribbon sinusoidal flutter
        vec3 rightAxis = normalize(vec3(toCamXZ.z, 0.0, -toCamXZ.x));
        float worldScale = length(vec3(modelMatrix[0].xyz));
        float swayX = sin(uv.y * 5.0 - t * 2.4 + phase * 6.2831853) * swayAmp * smoothstep(0.0, 0.35, uv.y);
        float boilX = sin(stepT * 8.5 + phase * 19.0 + uv.y * 7.0) * (swayAmp * 0.22) * smoothstep(0.25, 1.0, uv.y);

        vec3 localBillboard =
          rightAxis * ((position.x * ribbonWidth + swayX + boilX) * worldScale) +
          vec3(0.0, position.y * ribbonHeight * worldScale, 0.0);

        vec3 worldPos = originWorld + localBillboard;
        vHeightNorm = clamp((baseY + position.y * ribbonHeight) / max(uMaxRise + ribbonHeight, 0.1), 0.0, 1.0);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uMist;
      uniform vec3 uPaper;
      uniform vec3 uLightMist;

      varying vec2 vUv;
      varying float vFade;
      varying float vPhase;
      varying float vTintMix;
      varying float vHeightNorm;

      ${WIND_NOISE_GLSL}

      void main() {
        if (vFade < 0.015) discard;

        // Analytical tapered calligraphy needle profile: full belly low, needle tip high
        float halfW = 0.46 * pow(sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265), 0.72) * (1.0 - 0.52 * vUv.y);
        float dryBreak = vnoise(vec2(vUv.x * 4.0, vUv.y * 10.0 + vPhase * 9.0));
        float edgeDist = abs(vUv.x - 0.5);
        float fw = max(fwidth(edgeDist), 0.03);
        float shape = (1.0 - smoothstep(halfW - fw, halfW + fw, edgeDist)) *
          smoothstep(0.18, 0.48, dryBreak + (1.0 - vUv.y) * 0.45);

        float alpha = shape * vFade * uOpacity;
        if (alpha < 0.02) discard;

        vec3 skyMist = mix(uLightMist, uMist, clamp(vTintMix * 0.65 + vHeightNorm * 0.55, 0.0, 1.0));
        vec3 col = mix(uPaper, skyMist, smoothstep(0.18, 0.62, vHeightNorm));

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
