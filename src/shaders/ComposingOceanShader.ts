import * as THREE from 'three';

const NOISE_GLSL = /* glsl */ `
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

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.55;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.03 + vec2(13.7, 7.1);
      a *= 0.48;
    }
    return v;
  }
`;

/**
 * 1. Reverse-Flowing Watercolor & Engraving Composing Ocean Shader
 *    - Camera & boat stay locked in frame while world sea coords scroll backward along uFlowDir
 *    - Features bright horizon mist, diagonal copperplate cross-hatching, serrated red boat reflection,
 *      and crisp concentric vermilion + white sea ripples radiating beneath each slammed stamp
 */
export function createComposingOceanMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uFlowDir: { value: new THREE.Vector2(-0.62, 0.78).normalize() },
      uFlowSpeed: { value: 2.2 },
      uBoatPos: { value: new THREE.Vector3(6.8, 0.0, -4.4) },
      uRipples: {
        value: [
          new THREE.Vector4(0, 0, -100, 0),
          new THREE.Vector4(0, 0, -100, 0),
          new THREE.Vector4(0, 0, -100, 0),
        ],
      },
      uPaper: { value: new THREE.Color('#FFFFFF') },
      uHorizonMist: { value: new THREE.Color('#B9E1F8') },
      uMidWater: { value: new THREE.Color('#79C4EE') },
      uCobaltWater: { value: new THREE.Color('#2A8EDB') },
      uDeepHatch: { value: new THREE.Color('#0E4B9E') },
      uVermilion: { value: new THREE.Color('#E32414') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      uniform vec2 uFlowDir;
      uniform float uFlowSpeed;
      uniform vec3 uBoatPos;
      uniform vec4 uRipples[3];
      uniform vec3 uPaper;
      uniform vec3 uHorizonMist;
      uniform vec3 uMidWater;
      uniform vec3 uCobaltWater;
      uniform vec3 uDeepHatch;
      uniform vec3 uVermilion;

      varying vec3 vWorldPos;
      varying vec2 vUv;

      ${NOISE_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float t10 = uReducedMotion > 0.5 ? 0.0 : floor(uTime * 10.0) / 10.0;
        vec2 wp = vWorldPos.xz;

        // World reverse-flow: sea textures scroll continuously backward past the boat stern
        vec2 flowWp = wp - uFlowDir * (t * uFlowSpeed);
        vec2 flowStep = wp - uFlowDir * (t10 * uFlowSpeed);

        // Sunlit cerulean-to-cobalt depth gradient matching the horizon-to-foreground water sheet
        float depthT = smoothstep(-10.5, 7.5, wp.y + wp.x * 0.14);
        float swell = fbm(flowWp * 0.19) * 0.5 + 0.5;
        vec3 col = mix(uHorizonMist, uMidWater, smoothstep(0.0, 0.55, depthT + (swell - 0.5) * 0.25));
        col = mix(col, uCobaltWater, smoothstep(0.45, 1.0, depthT + (swell - 0.5) * 0.22));

        // Soft gouache broad wave bands gliding across the sea
        float waveBand = sin(flowWp.y * 0.85 + flowWp.x * 0.28 + fbm(flowWp * 0.24) * 2.8);
        float waveRidge = smoothstep(0.38, 0.88, waveBand);
        col = mix(col, uHorizonMist, waveRidge * 0.36 * (1.0 - smoothstep(4.0, 9.0, wp.y)));

        // Upper-horizon luminous wash fading smoothly into sunlit mist
        float upperWash = smoothstep(-5.5, -13.5, wp.y);
        col = mix(col, uPaper, upperWash * 0.62);

        // Delicate 10fps broken horizontal white wave glint threads
        float glintWave = sin(flowStep.y * 4.2 + fbm(flowStep * 0.55) * 3.4);
        float glintMask = smoothstep(0.91, 0.99, glintWave) *
          smoothstep(0.48, 0.78, vnoise(flowStep * 0.62 + vec2(3.1, 7.4)));
        col = mix(col, uPaper, glintMask * 0.46);

        // Engraving diagonal cross-hatch bands framing upper-left & bottom-right water corners
        float hatchCoord = (flowWp.x * 0.52 + flowWp.y * 0.86) * 4.4 + vnoise(flowWp * 0.35) * 0.75;
        float fwH = max(fwidth(hatchCoord), 1e-4);
        float hatchLine = 1.0 - smoothstep(0.0, 1.45 * fwH, abs(fract(hatchCoord) - 0.5));
        float ulZone = smoothstep(-2.0, -10.5, wp.x) * smoothstep(-2.0, -9.5, wp.y);
        float brZone = smoothstep(2.0, 10.5, wp.x) * smoothstep(2.0, 8.5, wp.y);
        float hatchZone = clamp(ulZone + brZone, 0.0, 1.0) * smoothstep(0.35, 0.72, vnoise(flowWp * 0.16));
        col = mix(col, uDeepHatch, hatchLine * hatchZone * 0.26);

        // Serrated vermilion sailboat reflection trailing downward (+z) from boat keel
        vec2 bRel = wp - uBoatPos.xz;
        float waveRippleX = sin(bRel.y * 5.6 - t10 * 3.2) * 0.22 + (vnoise(vec2(bRel.x * 2.4, bRel.y * 3.2 - t10)) - 0.5) * 0.28;
        float widthMask = smoothstep(0.05, 0.45, bRel.y) * (1.0 - smoothstep(2.1, 3.1, bRel.y));
        float taperHalf = mix(0.46, 0.10, smoothstep(0.1, 2.9, bRel.y));
        float reflDist = abs(bRel.x + waveRippleX * 0.65);
        float reflShape = (1.0 - smoothstep(taperHalf * 0.65, taperHalf + 0.18, reflDist)) * widthMask;
        float reflBreaks = smoothstep(0.28, 0.64, sin(bRel.y * 9.5 - t10 * 4.0) * 0.5 + 0.5 + vnoise(flowWp * 1.4) * 0.35);
        col = mix(col, uVermilion * 0.78 + uDeepHatch * 0.12, reflShape * reflBreaks * 0.66);

        // Stamp Impact Concentric Vermilion + White Sea Ripples beneath slammed seals
        for (int i = 0; i < 3; i++) {
          if (uRipples[i].w > 0.5) {
            float age = uTime - uRipples[i].z;
            if (age > 0.0 && age < 2.8) {
              float d = length(wp - uRipples[i].xy);
              float rOuter = age * 3.8;
              float rInner = max(0.0, (age - 0.14) * 3.4);
              float fade = 1.0 - smoothstep(0.4, 2.8, age);
              float fwD = max(fwidth(d), 0.025);

              float ringRed = (1.0 - smoothstep(0.045, 0.045 + fwD * 1.6, abs(d - rOuter))) * fade;
              float ringWhite = (1.0 - smoothstep(0.04, 0.04 + fwD * 1.5, abs(d - rInner))) * fade * step(0.14, age);

              col = mix(col, uPaper, clamp(ringWhite * 0.92, 0.0, 1.0));
              col = mix(col, uVermilion, clamp(ringRed * 0.88, 0.0, 1.0));
            }
          }
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export interface ComposingWakeMaterialOptions {
  isSprayArm?: boolean;
}

/**
 * 2. Kelvin-Wake Dynamic Dry-Brush Foam Ribbon Shader
 *    - 10fps quantized woodblock breathing
 *    - Sweeping gouache bristle ribbing inside center canvas (no plastic flat white worm)
 *    - High-frequency stretched dry-brush edge erosion + fwidth() crisp print edges
 *    - Discrete scattered foam spray droplets in outer margins
 */
export function createComposingWakeRibbonMaterial(
  options: ComposingWakeMaterialOptions = {}
): THREE.ShaderMaterial {
  const { isSprayArm = false } = options;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uReveal: { value: 1.0 },
      uIsSprayArm: { value: isSprayArm ? 1.0 : 0.0 },
      uPaper: { value: new THREE.Color('#FFFFFF') },
      uIceTint: { value: new THREE.Color('#D4EEFD') },
      uMistTint: { value: new THREE.Color('#7EC6F2') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      uniform float uReveal;
      uniform float uIsSprayArm;
      uniform vec3 uPaper;
      uniform vec3 uIceTint;
      uniform vec3 uMistTint;

      varying vec2 vUv;
      varying vec3 vWorldPos;

      ${NOISE_GLSL}

      void main() {
        // Initial unfurl reveal along the curved Kelvin wake from boat stern -> lower-left
        float revealMask = smoothstep(uReveal + 0.06, uReveal - 0.08, vUv.x);
        if (revealMask < 0.01) discard;

        // 10fps discrete woodblock print frame cadence
        float t10 = uReducedMotion > 0.5 ? 0.0 : floor(uTime * 10.0) / 10.0;

        float edgeDist = abs(vUv.y - 0.5);
        vec2 flowUv = vec2(vUv.x * 8.2 - t10 * 1.55, vUv.y);

        // Stretched dry-brush gouache streaks along wake flow
        float brushBroad = fbm(vec2(flowUv.x * 1.4, vUv.y * 6.4));
        float brushFine = fbm(vec2(flowUv.x * 5.2 + 4.2, vUv.y * 28.0));
        float bristleStrands = vnoise(vec2(flowUv.x * 9.5, vUv.y * 42.0));
        float streakField = brushBroad * 0.45 + brushFine * 0.35 + bristleStrands * 0.20;

        float bodyAlpha;
        if (uIsSprayArm > 0.5) {
          // Delicate feathery V-arm wisps with open Moebius water gaps between bristles
          float armLimit = 0.12 + streakField * 0.34;
          float fwA = max(fwidth(edgeDist - armLimit), 0.018);
          float armShape = 1.0 - smoothstep(-fwA, fwA, edgeDist - armLimit);
          float dryBreaks = smoothstep(0.38, 0.72, brushFine * 0.65 + bristleStrands * 0.45);
          bodyAlpha = armShape * dryBreaks * 0.88;
        } else {
          // Main poem wake canvas: luminous pure-white center (<0.33), dry-brush bristle erosion along flanks
          float erodeLimit = 0.33 + streakField * 0.165;
          float fwEdge = max(fwidth(edgeDist - erodeLimit), 0.014);
          float ribbonBody = 1.0 - smoothstep(-fwEdge, fwEdge, edgeDist - erodeLimit);

          float flankFactor = smoothstep(0.32, 0.45, edgeDist);
          float bristleGap = smoothstep(0.30, 0.62, brushFine * 0.6 + bristleStrands * 0.4 + (1.0 - flankFactor) * 0.72);
          bodyAlpha = ribbonBody * mix(1.0, bristleGap, flankFactor);
        }

        // Scattered discrete foam spray droplets in outer border band
        float dotMin = uIsSprayArm > 0.5 ? 0.16 : 0.32;
        float dotZone = smoothstep(dotMin, dotMin + 0.06, edgeDist) * (1.0 - smoothstep(0.47, 0.50, edgeDist));
        vec2 dotGrid = vec2(vUv.x * 74.0 - t10 * 3.8, vUv.y * 28.0);
        vec2 dCell = floor(dotGrid);
        vec2 dLocal = fract(dotGrid) - 0.5;
        vec2 dJitter = vec2(hash21(dCell + 1.3), hash21(dCell + 19.7)) - 0.5;
        float dotRad = mix(0.11, 0.27, hash21(dCell + 43.1));
        float dotChance = uIsSprayArm > 0.5 ? 0.45 : 0.52;
        float foamDot = (1.0 - smoothstep(dotRad - 0.06, dotRad + 0.04, length(dLocal - dJitter * 0.44))) *
          step(dotChance, hash21(dCell + 71.9)) * dotZone;

        // Sharp behind stern -> full canvas through bottom-left
        float endFade = smoothstep(0.0, 0.025, vUv.x) * (uIsSprayArm > 0.5 ? smoothstep(1.0, 0.78, vUv.x) : smoothstep(1.0, 0.96, vUv.x));
        float alpha = clamp(max(bodyAlpha, foamDot) * revealMask * endFade, 0.0, 1.0);
        if (alpha < 0.02) discard;

        // Internal pale-ice gouache brush ribbing so center white wake retains hand-painted texture
        float gouacheRib = smoothstep(0.56, 0.84, brushBroad * 0.6 + bristleStrands * 0.4) *
          smoothstep(0.08, 0.34, edgeDist) * (1.0 - smoothstep(0.36, 0.46, edgeDist));
        vec3 col = mix(uPaper, uIceTint, gouacheRib * 0.52);
        float flankTint = smoothstep(0.33, 0.46, edgeDist);
        col = mix(col, uMistTint, flankTint * (1.0 - brushBroad) * 0.42 * (1.0 - foamDot));

        gl_FragColor = vec4(col, alpha * 0.96);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
