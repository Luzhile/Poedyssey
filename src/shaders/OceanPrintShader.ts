import * as THREE from 'three';
import { makeColor } from '../theme/palette';

const SIMPLEX_GLSL = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

float snoise(vec2 v) {
  const vec4 C = vec4(
    0.211324865405187,
    0.366025403784439,
    -0.577350269189626,
    0.024390243902439
  );
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += a * snoise(p);
    p = rot * p * 2.03 + vec2(13.7, 7.1);
    a *= 0.48;
  }
  return v;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;

const GERSTNER_WAVE_GLSL = /* glsl */ `
void evalOceanSurface(
  vec2 xz,
  float t,
  vec2 boatXZ,
  vec2 islandPos,
  float windWallRadius,
  float composingMode,
  float composingFlow,
  vec2 flowOffset,
  out vec3 dispPos,
  out vec3 waveNormal,
  out float crestFactor
) {
  dispPos = vec3(xz.x, 0.0, xz.y);
  waveNormal = vec3(0.0, 1.0, 0.0);
  crestFactor = 0.0;
  if (composingMode > 0.5 && composingFlow < 0.5) return;

  vec2 sampleXZ = composingFlow > 0.5 ? (xz + flowOffset) : xz;
  float distIsland = length(xz - islandPos);
  float calm = composingFlow > 0.5 ? 1.0 : smoothstep(windWallRadius * 0.85, windWallRadius * 1.65, distIsland);
  float distAtten = composingFlow > 0.5 ? 1.0 : (1.0 - smoothstep(68.0, 128.0, length(xz - boatXZ)));
  float ampScale = calm * distAtten;

  vec3 tangent = vec3(1.0, 0.0, 0.0);
  vec3 binormal = vec3(0.0, 0.0, 1.0);

  // Wave 1: Gentle primary ocean swell
  {
    vec2 d = normalize(vec2(0.55, 0.83));
    float k = 0.42;
    float a = 0.13 * ampScale;
    float q = 0.16 * ampScale;
    float f = k * dot(d, sampleXZ) - t * 1.15;
    float c = cos(f);
    float s = sin(f);
    dispPos.x += d.x * (q / k) * c;
    dispPos.y += a * s;
    dispPos.z += d.y * (q / k) * c;
    tangent += vec3(-d.x * d.x * q * s, d.x * (a * k) * c, -d.x * d.y * q * s);
    binormal += vec3(-d.x * d.y * q * s, d.y * (a * k) * c, -d.y * d.y * q * s);
  }
  // Wave 2: Gentle cross swell
  {
    vec2 d = normalize(vec2(-0.72, 0.69));
    float k = 0.68;
    float a = 0.085 * ampScale;
    float q = 0.12 * ampScale;
    float f = k * dot(d, sampleXZ) - t * 0.95;
    float c = cos(f);
    float s = sin(f);
    dispPos.x += d.x * (q / k) * c;
    dispPos.y += a * s;
    dispPos.z += d.y * (q / k) * c;
    tangent += vec3(-d.x * d.x * q * s, d.x * (a * k) * c, -d.x * d.y * q * s);
    binormal += vec3(-d.x * d.y * q * s, d.y * (a * k) * c, -d.y * d.y * q * s);
  }
  // Wave 3: Soft rolling chop
  {
    vec2 d = normalize(vec2(0.18, -0.98));
    float k = 1.08;
    float a = 0.048 * ampScale;
    float q = 0.08 * ampScale;
    float f = k * dot(d, sampleXZ) - t * 1.45;
    float c = cos(f);
    float s = sin(f);
    dispPos.x += d.x * (q / k) * c;
    dispPos.y += a * s;
    dispPos.z += d.y * (q / k) * c;
    tangent += vec3(-d.x * d.x * q * s, d.x * (a * k) * c, -d.x * d.y * q * s);
    binormal += vec3(-d.x * d.y * q * s, d.y * (a * k) * c, -d.y * d.y * q * s);
  }
  // Wave 4: Fine directional surface ripple
  {
    vec2 d = normalize(vec2(-0.35, -0.94));
    float k = 1.65;
    float a = 0.024 * ampScale;
    float q = 0.05 * ampScale;
    float f = k * dot(d, sampleXZ) - t * 1.85;
    float c = cos(f);
    float s = sin(f);
    dispPos.x += d.x * (q / k) * c;
    dispPos.y += a * s;
    dispPos.z += d.y * (q / k) * c;
    tangent += vec3(-d.x * d.x * q * s, d.x * (a * k) * c, -d.x * d.y * q * s);
    binormal += vec3(-d.x * d.y * q * s, d.y * (a * k) * c, -d.y * d.y * q * s);
  }

  waveNormal = normalize(cross(binormal, tangent));
  crestFactor = smoothstep(0.12, 0.26, dispPos.y);
}
`;

export function createOceanPrintMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uBoatPos: { value: new THREE.Vector3(0, 0, 12) },
      uBoatDir: { value: new THREE.Vector2(0, -1) },
      uBoatSpeed: { value: 0 },
      uIslandPos: { value: new THREE.Vector2(0, -56) },
      uWindWallRadius: { value: 16.0 },
      uComposingMode: { value: 0.0 },
      uComposingFlow: { value: 0.0 },
      uFlowOffset: { value: new THREE.Vector2(0, 0) },
      uRipples: {
        value: [
          new THREE.Vector4(0, 0, -100, 0),
          new THREE.Vector4(0, 0, -100, 0),
          new THREE.Vector4(0, 0, -100, 0),
        ],
      },
      uWakeProgress: { value: 1.0 },
      uBoatProgress: { value: 1.0 },
      uPaper: { value: makeColor('paper') },
      uMist: { value: makeColor('mist') },
      uCobalt: { value: makeColor('cobalt') },
      uUltramarine: { value: makeColor('ultramarine') },
      uVermilion: { value: makeColor('vermilion') },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      uniform vec3 uBoatPos;
      uniform vec2 uIslandPos;
      uniform float uWindWallRadius;
      uniform float uComposingMode;
      uniform float uComposingFlow;
      uniform vec2 uFlowOffset;

      varying vec3 vWorldPos;
      varying vec3 vWaveNormal;
      varying float vCrestFactor;
      varying vec2 vUv;

      ${GERSTNER_WAVE_GLSL}

      void main() {
        vUv = uv;
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec4 baseWorld = modelMatrix * vec4(position, 1.0);

        vec3 dispPos;
        vec3 wNormal;
        float crest;
        evalOceanSurface(
          baseWorld.xz,
          t,
          uBoatPos.xz,
          uIslandPos,
          uWindWallRadius,
          uComposingMode,
          uComposingFlow,
          uFlowOffset,
          dispPos,
          wNormal,
          crest
        );

        vWorldPos = dispPos;
        vWaveNormal = wNormal;
        vCrestFactor = crest;
        gl_Position = projectionMatrix * viewMatrix * vec4(dispPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      uniform vec3 uBoatPos;
      uniform vec2 uBoatDir;
      uniform float uBoatSpeed;
      uniform vec2 uIslandPos;
      uniform float uWindWallRadius;
      uniform float uComposingMode;
      uniform float uComposingFlow;
      uniform vec2 uFlowOffset;
      uniform vec4 uRipples[3];
      uniform float uWakeProgress;
      uniform float uBoatProgress;
      uniform vec3 uPaper;
      uniform vec3 uMist;
      uniform vec3 uCobalt;
      uniform vec3 uUltramarine;
      uniform vec3 uVermilion;

      varying vec3 vWorldPos;
      varying vec3 vWaveNormal;
      varying float vCrestFactor;
      varying vec2 vUv;

      ${SIMPLEX_GLSL}

      // Shared 3D S-curve wake ribbons in Composing mode (matches ComposingScene.tsx lines 47-56)
      float composingWakeRibbon(vec2 p, out float foamScatter) {
        float minD = 999.0;
        float bestT = 0.0;
        for (int i = 0; i <= 26; i++) {
          float t = float(i) / 26.0;
          float sx = mix(-20.0, 12.2, t);
          float sz = 3.2 * sin(t * 4.9 + 0.35) - mix(-3.2, 4.6, t);
          float width = mix(2.55, 0.42, pow(t, 1.15));
          float d = length(p - vec2(sx, sz)) - width;
          if (d < minD) {
            minD = d;
            bestT = t;
          }
        }
        for (int j = 0; j <= 18; j++) {
          float t = float(j) / 18.0;
          float sx = mix(-11.5, 6.5, t);
          float sz = 5.4 + 1.35 * sin(t * 3.4 + 1.2) - t * 1.4;
          float width = mix(2.05, 1.35, t) * sin(clamp(t, 0.0, 1.0) * 3.14159265) * 0.85 + 0.65;
          float d = length(p - vec2(sx, sz)) - width;
          if (d < minD) {
            minD = d;
            bestT = t;
          }
        }
        foamScatter = bestT;
        return minD;
      }

      // Quadratic Bezier Kelvin wake curve for Composing arrival (lower-left -> upper-right)
      void evalComposingWakeCurve(vec2 wp, out float uClosest, out float wSigned) {
        vec2 P0 = vec2(-14.8, 6.4);
        vec2 P1 = vec2(-2.6, 1.8);
        vec2 P2 = vec2(6.6, -5.6);
        float bestD2 = 99999.0;
        uClosest = 0.0;
        wSigned = 0.0;
        for (int i = 0; i < 14; i++) {
          float u0 = float(i) / 14.0;
          float u1 = float(i + 1) / 14.0;
          vec2 q0 = mix(mix(P0, P1, u0), mix(P1, P2, u0), u0);
          vec2 q1 = mix(mix(P0, P1, u1), mix(P1, P2, u1), u1);
          vec2 seg = q1 - q0;
          float segLen2 = max(dot(seg, seg), 0.0001);
          float h = clamp(dot(wp - q0, seg) / segLen2, 0.0, 1.0);
          vec2 proj = q0 + seg * h;
          float d2 = dot(wp - proj, wp - proj);
          if (d2 < bestD2) {
            bestD2 = d2;
            uClosest = mix(u0, u1, h);
            vec2 tanV = normalize(seg);
            vec2 rightV = vec2(-tanV.y, tanV.x);
            wSigned = dot(wp - proj, rightV);
          }
        }
      }

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float tStep = uReducedMotion > 0.5 ? 0.0 : floor(uTime * 10.0) / 10.0;
        vec2 wp = vWorldPos.xz;

        // ============================================================
        // COMPOSING MODE (uComposingMode > 0.5) — Preserved Intact
        // ============================================================
        if (uComposingMode > 0.5) {
          vec2 swirlCenter = vec2(-3.0, 1.0);
          vec2 relSwirl = wp - swirlCenter;
          float swirlAngle = atan(relSwirl.y, relSwirl.x);

          vec2 warp = vec2(
            snoise(wp * 0.055 + vec2(tStep * 0.14, -tStep * 0.08)),
            snoise(wp * 0.055 + vec2(17.3 - tStep * 0.1, tStep * 0.12))
          );
          vec2 wPos = wp + warp * 3.4;

          float eddy = sin(length(wPos - swirlCenter) * 1.15 - swirlAngle * 1.0 + snoise(wPos * 0.08) * 3.2 - tStep * 0.7);
          float eddy2 = sin(length(wPos - vec2(12.0, -8.0)) * 0.95 + snoise(wPos * 0.06 + 5.1) * 2.5 - tStep * 0.5);
          float contourField = eddy * 0.65 + eddy2 * 0.35;

          float stripe = fract(contourField * 1.15 + snoise(wp * 0.035) * 0.45);
          float darkTrough = smoothstep(0.70, 0.80, stripe);
          float lightRidge = 1.0 - smoothstep(0.18, 0.28, stripe);

          vec3 col = uCobalt;
          col = mix(col, uMist, lightRidge * 0.9);
          col = mix(col, uUltramarine, darkTrough * 0.88);

          float scatterDist = 0.0;
          float dRibbon = composingWakeRibbon(wp, scatterDist);
          if (dRibbon < 0.0) {
            col = uPaper;
          } else if (dRibbon < 1.8) {
            vec2 cell = floor(wp * 2.6);
            vec2 local = fract(wp * 2.6) - 0.5;
            vec2 jitter = vec2(hash21(cell), hash21(cell + 31.3)) - 0.5;
            float r = length(local - jitter * 0.45);
            float p = 1.0 - dRibbon / 1.8;
            if (r < 0.32 && hash21(cell + 9.2) < p * 0.85) {
              col = uPaper;
            }
          }

          float cornerDist = length((wp - vec2(18.0, -13.5)) * vec2(0.75, 1.15));
          if (cornerDist < 12.0) {
            vec2 cellC = floor(wp * 2.4);
            vec2 localC = fract(wp * 2.4) - 0.5;
            float rC = length(localC);
            float pC = 1.0 - cornerDist / 12.0;
            if (rC < 0.38 && hash21(cellC + 5.7) < pC * 0.95) col = uPaper;
          }

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }

        // ============================================================
        // SURFACE MODE (uComposingMode < 0.5)
        // Maxime Heckel Moebius + Painterly 3D Gerstner Ocean Shader
        // ============================================================
        float horizonDist = length(wp - vec2(uBoatPos.x, uBoatPos.z));
        if (horizonDist > 148.0) {
          gl_FragColor = vec4(uPaper, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }

        vec3 N = normalize(vWaveNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(vec3(0.45, 0.72, -0.52));

        // Precompute boat-local frame & hydrodynamic Kelvin wake geometry (surface mode)
        vec2 boatDir = normalize(uBoatDir);
        vec2 boatRight = vec2(-boatDir.y, boatDir.x);
        vec2 relBoat = wp - uBoatPos.xz;
        float along = dot(relBoat, boatDir);
        float across = dot(relBoat, boatRight);
        float absAcross = abs(across);
        float speed01 = clamp(uBoatSpeed / 5.2, 0.0, 1.0);
        float sBow = 1.66 - along;     // 0 at pointed bow tip, increases aft
        float sStern = -1.42 - along;  // 0 at stern transom, increases aft
        float wakeLen = mix(3.5, 22.0, speed01);
        float kelvinArm = 0.14 + 0.315 * pow(max(sBow, 0.0), 0.90);
        float normAcross = absAcross / max(kelvinArm, 0.10);

        // World-space anchored wave phases so Kelvin cusps & transverse ripples stay in the water as boat advances
        float wpLong = dot(wp, boatDir);
        float wpSide = dot(wp, boatRight);
        float echelonPhase = wpLong * 2.15 + absAcross * 2.75 + t * 2.35;
        float transPhase = wpLong * 1.75 - 0.28 * across * across / max(kelvinArm, 0.55) + t * 1.85;

        // Analytic Kelvin wave normal perturbation (broad, organic wave ridges without ruler-sharp dark edges)
        float kelvinWakeEnv = 0.0;
        if (uComposingFlow < 0.5 && sBow > -0.15 && sBow < wakeLen + 2.0 && speed01 > 0.02) {
          float lenFade = smoothstep(0.0, 1.8, sBow) * (1.0 - smoothstep(wakeLen * 0.42, wakeLen, sBow));
          float wNoise = fbm(wp * 0.85 + vec2(t * 0.15, -t * 0.12));
          float featheredArm = normAcross + wNoise * 0.10 + sin(echelonPhase) * 0.045;
          float armBand = exp(-pow((featheredArm - 0.94) / 0.34, 2.0));
          float armSlope = -(featheredArm - 0.94) / 0.115 * armBand * sign(across + 1e-4);
          float echelonSlope = cos(echelonPhase + wNoise * 1.8) * armBand * 0.36;

          float innerMask = (1.0 - smoothstep(0.66, 0.98, normAcross)) * smoothstep(0.0, 1.8, sStern);
          float transSlope = sin(transPhase) * innerMask * 0.30;

          vec2 slopeWorld = boatRight * (armSlope * 0.095 + echelonSlope * 0.12) + boatDir * (transSlope * 0.18);
          float kStrength = lenFade * speed01;
          N = normalize(N + vec3(slopeWorld.x * kStrength, 0.0, slopeWorld.y * kStrength));
          kelvinWakeEnv = kStrength;
        }

        vec3 H = normalize(L + V);
        float ndl = clamp(dot(N, L), -1.0, 1.0);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        float spec = pow(max(dot(N, H), 0.0), 42.0);

        // Harmonious Moebius Mediterranean gouache water tones
        vec3 deepTrough = vec3(0.043, 0.243, 0.553); // #0B3E8D
        vec3 midCobalt  = vec3(0.086, 0.455, 0.816); // #1674D0
        vec3 sunlitSea  = vec3(0.275, 0.667, 0.918); // #46AAEA
        vec3 foamWhite  = vec3(1.0, 1.0, 1.0);       // #FFFFFF

        // Combine wave height & slope-contrast lighting so both overhead and 3/4 views retain rich 3-tone cobalt depth
        vec2 waveWp = uComposingFlow > 0.5 ? (wp + uFlowOffset) : wp;
        float fbmDetail = fbm(waveWp * 0.22 + vec2(t * 0.08, -t * 0.05));
        float currentContour = sin(
          waveWp.x * 0.32 + waveWp.y * 0.24 + fbm(waveWp * 0.11 + vec2(t * 0.04, -t * 0.03)) * 3.8
        );
        float fresnelEff = uComposingFlow > 0.5 ? mix(fresnel, 0.28, 0.58) : fresnel;
        float slopeContrast = (ndl - L.y) * 1.45;
        float lightBand = clamp(
          0.44 + slopeContrast + vCrestFactor * 0.30 + fresnelEff * 0.20 + fbmDetail * 0.10 + currentContour * 0.06,
          0.0,
          1.2
        );

        // Soft-shouldered Moebius cel bands (ideal for Pass 2 Anisotropic Kuwahara brushstrokes)
        vec3 col = deepTrough;
        col = mix(col, midCobalt, smoothstep(0.24, 0.45, lightBand));
        col = mix(col, sunlitSea, smoothstep(0.62, 0.84, lightBand));

        // Subtle silkscreen water current lines echoing Ref 1's Mediterranean woodblock flow
        if (uComposingFlow < 0.5) {
          float flowLine = smoothstep(0.86, 0.98, abs(sin(
            (waveWp.x * 0.36 - waveWp.y * 0.28) * 1.8 + fbm(waveWp * 0.16 + vec2(0.0, t * 0.05)) * 4.2
          )));
          float flowMask = (1.0 - smoothstep(34.0, 76.0, horizonDist)) * smoothstep(0.32, 0.65, lightBand);
          col = mix(col, mix(sunlitSea, foamWhite, 0.32), flowLine * flowMask * 0.22);
        }

        float distToIsland = length(wp - uIslandPos);
        if (uComposingFlow < 0.5) {
          // Crisp jagged shoreline foam collar tightly hugging Wind Island (outer circular foam ring removed)
          if (distToIsland < 9.5) {
            float curlFoam = fbm(wp * 1.15 + vec2(t * 0.16, -t * 0.12)) * 1.15;
            float shoreBand = 1.0 - smoothstep(0.0, 0.42, abs(distToIsland - (6.45 + curlFoam * 0.8)) - 0.38);
            float shoreFoam = smoothstep(0.32, 0.62, shoreBand + curlFoam * 0.22);
            col = mix(col, foamWhite, clamp(shoreFoam * 0.92, 0.0, 1.0));
          }
        }

        // Organic stylized crest foam & wind-swept current streaks (suppressed cleanly in Composing mode)
        float foamNoise = fbm(waveWp * 0.52 + vec2(-t * 0.22, t * 0.14));
        float crestFoam = smoothstep(0.72, 0.92, vCrestFactor * 0.62 + foamNoise * 0.42);
        if (uComposingFlow < 0.5) {
          float specGlint = smoothstep(0.48, 0.70, spec * (0.75 + foamNoise * 0.5));
          float distFadeSpec = 1.0 - smoothstep(34.0, 76.0, horizonDist);
          float islandCrestMask = smoothstep(5.5, 7.5, distToIsland);
          col = mix(col, foamWhite, max(crestFoam * 0.68, specGlint * 0.82) * distFadeSpec * islandCrestMask);
        } else {
          col = mix(col, foamWhite, crestFoam * 0.32);
        }

        if (uComposingFlow < 0.5) {
          // 1) Compact, wave-serrated ultramarine + subtle vermilion hull/sail water reflection (aligned with sun L)
          vec2 shadowAxis = normalize(vec2(-L.x, -L.z));
          vec2 shadowPerp = vec2(-shadowAxis.y, shadowAxis.x);
          float shLong = dot(relBoat, shadowAxis);
          float shSide = dot(relBoat, shadowPerp);
          if (shLong > -0.25 && shLong < 3.1 && abs(shSide) < 1.35) {
            float shWarp = fbm(wp * 1.65 + vec2(0.0, t * 0.4)) * 0.26;
            float shLenFade = smoothstep(-0.15, 0.35, shLong) * (1.0 - smoothstep(1.65, 2.95, shLong));
            float shHalfW = mix(0.62, 0.16, smoothstep(0.0, 2.8, shLong));
            float shEnv = (1.0 - smoothstep(shHalfW * 0.45, shHalfW + 0.18, abs(shSide + shWarp))) * shLenFade;
            float shRipples = smoothstep(0.22, 0.68, sin(shLong * 10.5 - t * 3.4 + fbm(wp * 2.2) * 2.6) * 0.5 + 0.5);
            float vermHint = smoothstep(0.15, 0.65, sin(shLong * 5.8 + shSide * 3.2 + fbm(wp * 1.8) * 1.8)) * (1.0 - smoothstep(0.4, 2.2, shLong));
            vec3 reflectCol = mix(vec3(0.032, 0.165, 0.435), mix(vec3(0.032, 0.165, 0.435), uVermilion, 0.42), vermHint * 0.55);
            col = mix(col, reflectCol, shEnv * shRipples * 0.72);
          }

          // 2) Exact hull-contour parting bow-wave & idle gentle ripple (zero blobby white pillow under boat)
          float uHull = clamp((1.72 - along) / 3.22, 0.0, 1.0);
          float hullHalfW = 0.60 * sin(pow(uHull, 0.68) * 2.48);
          float hullEdgeDist = absAcross - hullHalfW;
          if (along > -1.65 && along < 1.90 && hullEdgeDist > -0.05 && hullEdgeDist < 1.15) {
            float bowNoise = fbm(wp * 2.8 - boatDir * t * 1.6);
            // Slender, crisp bow-parting foam ribbon hugging only the waterline edge when moving
            float bowWeight = smoothstep(-1.45, 1.55, along) * (1.0 - smoothstep(1.62, 1.82, along));
            float bowThin = 1.0 - smoothstep(0.02, 0.16 + 0.10 * (1.0 - bowWeight), abs(hullEdgeDist - 0.06) - bowNoise * 0.06);
            float bowFeibai = smoothstep(-0.18, 0.34, bowNoise);
            float bowAlpha = bowThin * bowFeibai * (0.28 + 0.72 * bowWeight) * speed01 * 0.90;
            col = mix(col, foamWhite, clamp(bowAlpha, 0.0, 0.92));

            // Quiet concentric waterline ripple when idling / moored (speed01 near 0)
            float idleWeight = 1.0 - smoothstep(0.05, 0.45, speed01);
            if (idleWeight > 0.02 && hullEdgeDist > 0.04) {
              float idleRing = smoothstep(0.76, 0.96, sin(hullEdgeDist * 13.5 - t * 2.2 + bowNoise * 1.5));
              float idleEnv = (1.0 - smoothstep(0.08, 0.95, hullEdgeDist)) * smoothstep(-1.60, -1.20, along) * (1.0 - smoothstep(1.55, 1.85, along));
              col = mix(col, mix(sunlitSea, foamWhite, 0.58), idleRing * idleEnv * idleWeight * 0.45);
            }
          }

          // 3) Hydrodynamic Painterly Kelvin Wake:
          //    Feathered oblique echelon cusps + curved transverse wavelets + lacy stern churn + world-anchored spray flecks
          if (kelvinWakeEnv > 0.005 && normAcross < 1.55) {
            float laceCoarse = fbm(wp * 1.15 + vec2(t * 0.12, -t * 0.10));
            float laceFine = fbm(wp * 3.10 - vec2(t * 0.18, t * 0.14));
            float distGrow = smoothstep(0.0, 2.2, sBow);
            float sternClear = smoothstep(0.0, 0.85, sStern);
            float aftFade = 1.0 - smoothstep(wakeLen * 0.36, wakeLen, sBow);

            // Feathered oblique Kelvin echelon plumes stepping organically outward (no ruler-straight edge!)
            float featherWave = sin(wpLong * 1.85 - absAcross * 1.65 + t * 2.1 + laceCoarse * 2.6);
            float armJitter = laceCoarse * 0.13 + laceFine * 0.055 + featherWave * 0.055;
            float nArm = normAcross + armJitter;
            float echelonCusp = 0.28 + 0.72 * smoothstep(-0.32, 0.62, sin(echelonPhase + laceCoarse * 2.4));
            float outerLineW = mix(0.075, 0.18, smoothstep(1.0, 14.0, sBow));
            float outerStroke = (1.0 - smoothstep(outerLineW * 0.22, outerLineW, abs(nArm - 0.94))) * echelonCusp;
            float outerFeibai = smoothstep(-0.22, 0.34, laceFine * 0.68 + laceCoarse * 0.46);

            // Soft outer feathered foam plumes curling slightly outside the main V crest
            float outerPlume = smoothstep(0.88, 1.08, nArm) * (1.0 - smoothstep(1.08, 1.42, nArm)) *
              smoothstep(0.12, 0.72, featherWave * 0.65 + laceFine * 0.55) *
              smoothstep(1.8, 5.5, sBow) * 0.58;

            // Second braided companion strand slightly inside the Kelvin arm
            float innerStrand = (1.0 - smoothstep(0.03, 0.11, abs(nArm - 0.74 + sin(echelonPhase * 0.7) * 0.045))) *
              smoothstep(-0.15, 0.48, sin(echelonPhase * 1.35 + 1.4 + laceFine * 2.0)) *
              smoothstep(1.2, 3.8, sBow);

            // Curved transverse stern wave arcs inside the V (luminous cerulean-white, NEVER flat solid paint)
            float transCrest = pow(clamp(0.5 + 0.5 * cos(transPhase + laceCoarse * 1.4), 0.0, 1.0), 4.8);
            float transMask = (1.0 - smoothstep(0.68, 0.95, nArm)) * sternClear * (1.0 - smoothstep(wakeLen * 0.28, wakeLen * 0.82, sBow));
            float transFoam = transCrest * transMask * smoothstep(-0.32, 0.35, laceCoarse) * 0.48;

            // Delicate lacy stern turbulence thread right behind transom (dissolves smoothly into frothy filigree)
            float sternHalfW = 0.26 + 0.14 * sqrt(max(sStern, 0.0));
            float sternEnv = (1.0 - smoothstep(sternHalfW * 0.42, sternHalfW * 1.55, absAcross)) *
              smoothstep(-0.05, 0.55, sStern) *
              (1.0 - smoothstep(2.4, 10.5 * (0.4 + 0.6 * speed01), sStern));
            float sternFiligree = smoothstep(0.14, 0.56, laceFine * 0.74 + laceCoarse * 0.38 + (1.0 - absAcross / max(sternHalfW, 0.15)) * 0.26);
            float sternChurn = sternEnv * sternFiligree * 0.68;

            // World-anchored stippled gouache spray droplets flaking off the outer Kelvin crests (Ref 1 & Ref 5)
            vec2 dropGrid = wp * 2.65;
            vec2 dCell = floor(dropGrid);
            vec2 dLoc = fract(dropGrid) - 0.5;
            vec2 dJit = vec2(hash21(dCell + 3.1), hash21(dCell + 19.7)) - 0.5;
            float dRnd = hash21(dCell + 13.7);
            float dRad = mix(0.08, 0.20, hash21(dCell + 41.3));
            float dropZone = smoothstep(0.76, 1.00, normAcross) * (1.0 - smoothstep(1.12, 1.44, normAcross)) * distGrow;
            float sprayDots = (1.0 - smoothstep(dRad - 0.04, dRad + 0.04, length(dLoc - dJit * 0.55))) *
              step(0.58, dRnd) * dropZone * echelonCusp * 0.85;

            // Subtle bright cerulean churn glow inside wake bed
            float bedMask = (1.0 - smoothstep(0.75, 1.12, nArm)) * sternClear * aftFade * speed01;
            col = mix(col, sunlitSea, bedMask * (0.14 + 0.18 * transCrest));

            // Composite fine pale-cerulean secondary foam & crisp white breaking crests
            float secondaryFoam = clamp(max(max(innerStrand * 0.58, transFoam), outerPlume) * aftFade * speed01, 0.0, 0.76);
            col = mix(col, mix(sunlitSea, foamWhite, 0.72), secondaryFoam);

            float primaryFoam = clamp(
              max(max(outerStroke * outerFeibai * 0.88, sternChurn), sprayDots) * aftFade * distGrow * speed01,
              0.0,
              0.94
            );
            col = mix(col, foamWhite, primaryFoam);
          }

          // Seamless 360-degree radial atmospheric horizon mist far out at the sea-sky line
          float horizonMist = smoothstep(74.0, 128.0, horizonDist);
          col = mix(col, foamWhite, horizonMist);
        } else {
          // Composing Mode: Interwoven Ultramarine+Vermilion Boat Shadow + Braided Curved Kelvin Wake + Ripples
          vec2 bRel = wp - uBoatPos.xz;
          vec2 shadowAxis = normalize(vec2(-0.34, 0.94));
          vec2 shadowPerp = vec2(-shadowAxis.y, shadowAxis.x);
          float shLong = dot(bRel, shadowAxis);
          float shSide = dot(bRel, shadowPerp);
          float shJitter = sin(shLong * 7.8 - tStep * 3.4) * 0.24 + (fbm(vec2(bRel.x * 1.5, shLong * 2.4 - tStep)) - 0.1) * 0.30;
          float shLenFade = smoothstep(0.05, 0.42, shLong) * (1.0 - smoothstep(2.3, 3.65, shLong));
          float shHalfW = mix(0.62, 0.14, smoothstep(0.05, 3.4, shLong));
          float shEnv = (1.0 - smoothstep(shHalfW * 0.55, shHalfW + 0.22, abs(shSide + shJitter * 0.65))) * shLenFade;
          float shSerration = smoothstep(0.24, 0.66, sin(shLong * 10.5 - tStep * 4.2) * 0.5 + 0.5 + fbm(waveWp * 1.35) * 0.32);
          float redBlueMix = smoothstep(-0.18, 0.35, sin(shLong * 6.2 + shSide * 3.8 + fbm(waveWp * 1.6) * 2.2));
          vec3 ultraShadow = vec3(0.035, 0.173, 0.439); // #092C70
          vec3 waterShadowCol = mix(ultraShadow, uVermilion * 0.86 + ultraShadow * 0.14, redBlueMix);
          col = mix(col, waterShadowCol, shEnv * shSerration * 0.78);

          // Delicate bow/hull waterline foam collar
          float bowHull = length(bRel * vec2(1.1, 0.8));
          if (bowHull < 1.15) {
            float bowFoam = smoothstep(-0.08, 0.32, fbm(waveWp * 1.8 - tStep * 1.2)) * (1.0 - smoothstep(0.55, 1.15, bowHull));
            col = mix(col, foamWhite, bowFoam * 0.85);
          }

          // Braided curved quadratic Bezier Kelvin wake trailing smoothly behind advancing sailboat
          float uClosest = 0.0;
          float wSigned = 0.0;
          evalComposingWakeCurve(wp, uClosest, wSigned);
          float sBehind = max(0.0, (uBoatProgress - uClosest) * 26.0);
          float halfW = 0.44 + 0.28 * sBehind + 1.15 * smoothstep(2.0, 14.0, sBehind);
          float uAcross = abs(wSigned) / max(halfW, 0.01);
          float fwCurve = max(fwidth(uAcross), 0.015);

          if (sBehind > 0.08 && uAcross < 1.28) {
            // Cohesive luminous white wave body with organic 10fps dry-brush feibai outer rim
            float brushLong = fbm(vec2(sBehind * 0.48 - tStep * 2.0, wSigned * 1.15));
            float brushFine = fbm(vec2(sBehind * 1.45 - tStep * 2.7, uAcross * 8.5));
            float edgeLimit = 0.92 + (brushLong * 0.60 + brushFine * 0.40) * 0.20;
            float outerEnv = 1.0 - smoothstep(-fwCurve * 1.5, fwCurve * 1.5, uAcross - edgeLimit);

            float outerRim = smoothstep(0.76, 0.96, uAcross);
            float feibai = smoothstep(-0.12, 0.36, brushFine * 0.72 + brushLong * 0.45);
            float baseBodyAlpha = outerEnv * mix(0.84, 0.96, 1.0 - smoothstep(0.55, 0.94, uAcross)) * mix(1.0, feibai, outerRim * 0.72);

            // Multi-strand interwoven foam ribs & bright outer Kelvin arms inside the cohesive white body
            float braidShift = brushLong * 0.42 + sin(sBehind * 0.55 - tStep * 1.5) * 0.14;
            float strand1 = sin((wSigned / max(halfW, 0.35)) * 7.8 + braidShift * 3.1 - sBehind * 0.35);
            float strand2 = sin((wSigned / max(halfW, 0.35)) * 13.5 - braidShift * 2.4 + sBehind * 0.48 + brushFine * 2.6);
            float braidRibs = smoothstep(-0.10, 0.46, strand1 * 0.56 + strand2 * 0.44);

            float outerArm = smoothstep(0.64, 0.82, uAcross) * (1.0 - smoothstep(0.89, 1.04, uAcross));
            float transverseVein = smoothstep(0.42, 0.86, sin((sBehind - 0.18 * (wSigned * wSigned) / max(halfW, 0.7)) * 1.95 - tStep * 2.2) * 0.5 + 0.5);

            float veinFactor = (1.0 - braidRibs) * (1.0 - outerArm) * (0.45 + 0.55 * transverseVein);
            float ribHighlight = clamp(max(outerArm, braidRibs * 0.88), 0.0, 1.0);
            vec3 baseCream = vec3(0.94, 0.98, 1.0);
            vec3 veinBlue  = vec3(0.76, 0.91, 0.99);
            vec3 wakeColor = mix(baseCream, veinBlue, veinFactor * 0.55);
            wakeColor = mix(wakeColor, foamWhite, ribHighlight);

            // Jittered white gouache spray droplets along curved V-edges
            vec2 dGrid = vec2(sBehind * 3.2 - tStep * 2.8, uAcross * 15.0 + sin(sBehind * 0.7) * 1.3);
            vec2 dCell = floor(dGrid);
            vec2 dLoc = fract(dGrid) - 0.5;
            vec2 dJit = vec2(hash21(dCell + 3.1), hash21(dCell + 19.7)) - 0.5;
            float dRnd = hash21(dCell + 13.7);
            float dRad = mix(0.10, 0.23, hash21(dCell + 41.3));
            float dMask = (1.0 - smoothstep(dRad - 0.05, dRad + 0.04, length(dLoc - dJit * 0.55))) *
              step(0.58, dRnd) *
              smoothstep(0.84, 0.98, uAcross) *
              (1.0 - smoothstep(1.08, 1.26, uAcross));

            float sEnterFade = smoothstep(0.08, 0.46, sBehind) * smoothstep(0.0, 0.05, uClosest);
            float wakeAlpha = clamp(max(baseBodyAlpha, dMask) * sEnterFade, 0.0, 1.0);
            col = mix(col, wakeColor, wakeAlpha);
          }

          // Graceful upper-horizon pure paper mist matching Sailing's horizon fade
          float upperMist = smoothstep(-9.0, -17.5, wp.y);
          col = mix(col, foamWhite, upperMist * 0.86);

          // Compact wet-on-wet gouache ink-and-foam stamp blooms layered cleanly ABOVE white wake & mist
          for (int i = 0; i < 3; i++) {
            if (uRipples[i].w > 0.5) {
              float age = uTime - uRipples[i].z;
              if (age > 0.0 && age < 2.1) {
                vec2 relR = wp - uRipples[i].xy;
                float d = length(relR);
                float ang = atan(relR.y, relR.x);
                float rOuter = 0.32 + pow(age, 0.65) * 1.38;
                float rInner = 0.18 + pow(max(0.0, age - 0.12), 0.68) * 0.96;
                float fade = (1.0 - smoothstep(0.32, 2.1, age)) * smoothstep(0.0, 0.08, age);

                // Tighter polar + spatial watercolor edge distortion
                float warpN = fbm(wp * 0.78 + vec2(cos(ang), sin(ang)) * 0.75 - age * 0.35 + tStep * 0.04);
                float organicD = d + warpN * (0.18 + age * 0.10);

                // Dry-brush stroke modulation + bristle grain
                float brushNoise = fbm(vec2(ang * 2.2 + float(i) * 4.1, age * 1.15));
                float brushPressure = smoothstep(-0.22, 0.42, brushNoise);
                float bristle = smoothstep(-0.25, 0.32, fbm(vec2(ang * 14.0, d * 5.2 - tStep * 0.8)));

                // 1) Compact soft crimson watercolor blush diffusing near stamp impact
                float impactBlush = exp(-organicD * organicD * 2.2) * (1.0 - smoothstep(0.0, 1.15, age)) * 0.36;
                vec3 crimsonWash = vec3(0.89, 0.25, 0.20);
                col = mix(col, crimsonWash, clamp(impactBlush, 0.0, 0.36));

                // 2) Crisp dry-brush vermilion outer wave crest legible on top of white Kelvin wake
                float ringWidth = mix(0.08, 0.15, brushPressure);
                float crestBand = 1.0 - smoothstep(ringWidth * 0.35, ringWidth, abs(organicD - rOuter));
                float crestAlpha = crestBand * (0.34 + 0.66 * brushPressure) * mix(0.68, 1.0, bristle) * fade * 0.78;
                vec3 crestTint = mix(crimsonWash, uVermilion, 0.35 + 0.65 * brushPressure);

                // 3) Pale cobalt-rose companion inner water ripple + subtle spray droplets
                float innerBand = 1.0 - smoothstep(0.045, 0.115, abs(organicD - rInner));
                float innerStroke = innerBand * (0.38 + 0.62 * brushPressure) * step(0.12, age) * fade * 0.45;
                vec3 innerWash = mix(vec3(0.45, 0.72, 0.92), uVermilion, 0.42);

                vec2 dropCell = floor(vec2(ang * 16.0, organicD * 5.5));
                vec2 dropLoc = fract(vec2(ang * 16.0, organicD * 5.5)) - 0.5;
                float dropMask = (1.0 - smoothstep(0.10, 0.24, length(dropLoc))) *
                  step(0.70, hash21(dropCell + float(i) * 11.3)) *
                  (1.0 - smoothstep(0.14, 0.36, abs(organicD - rOuter))) *
                  fade * 0.56;

                col = mix(col, innerWash, clamp(innerStroke, 0.0, 0.45));
                col = mix(col, crestTint, clamp(max(crestAlpha, dropMask * 0.65), 0.0, 0.78));
              }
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

/**
 * Matching custom view-space normal material for OceanPrintShader's 3D Gerstner waves.
 * Used during PainterlyMoebiusComposer Pass 0b so Moebius outlines and trough hatching
 * trace real displaced 3D waves instead of a flat plane.
 */
export function createOceanNormalMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uBoatPos: { value: new THREE.Vector3(0, 0, 12) },
      uIslandPos: { value: new THREE.Vector2(0, -56) },
      uWindWallRadius: { value: 16.0 },
      uComposingMode: { value: 0.0 },
      uComposingFlow: { value: 0.0 },
      uFlowOffset: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      uniform vec3 uBoatPos;
      uniform vec2 uIslandPos;
      uniform float uWindWallRadius;
      uniform float uComposingMode;
      uniform float uComposingFlow;
      uniform vec2 uFlowOffset;

      varying vec3 vViewNormal;

      ${GERSTNER_WAVE_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec4 baseWorld = modelMatrix * vec4(position, 1.0);

        vec3 dispPos;
        vec3 wNormal;
        float crest;
        evalOceanSurface(
          baseWorld.xz,
          t,
          uBoatPos.xz,
          uIslandPos,
          uWindWallRadius,
          uComposingMode,
          uComposingFlow,
          uFlowOffset,
          dispPos,
          wNormal,
          crest
        );

        vViewNormal = normalize((viewMatrix * vec4(wNormal, 0.0)).xyz);
        gl_Position = projectionMatrix * viewMatrix * vec4(dispPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vViewNormal;

      void main() {
        gl_FragColor = vec4(normalize(vViewNormal) * 0.5 + 0.5, 1.0);
      }
    `,
  });
}

/**
 * Hand-brushed gouache Ensō & sea-foam click-to-sail marker shader for SailingScene
 */
export function createGouacheSeaMarkerMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uOpacity: { value: 0 },
      uClickAge: { value: 10 },
      uVermilion: { value: makeColor('vermilion') },
      uPaper: { value: makeColor('paper') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      uniform float uOpacity;
      uniform float uClickAge;
      uniform vec3 uVermilion;
      uniform vec3 uPaper;
      varying vec2 vUv;

      ${SIMPLEX_GLSL}

      void main() {
        if (uOpacity <= 0.005) discard;
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float tStep = uReducedMotion > 0.5 ? 0.0 : floor(uTime * 10.0) / 10.0;

        float r = length(vUv);
        float ang = atan(vUv.y, vUv.x);

        // Polar FBM organic warp + 10fps handmade woodblock/brush cadence
        float warp = fbm(vec2(cos(ang), sin(ang)) * 1.45 + vUv * 2.2 + vec2(tStep * 0.14, -tStep * 0.11));
        float rOrg = r + warp * 0.055;

        // 1) Hand-brushed vermilion gouache Ensō ring (with tapered thickness, bristle feibai & breath gap)
        float rotAng = ang - tStep * 0.45;
        float gapPhase = mod(rotAng + 3.14159265, 6.2831853);
        float ensoArc = smoothstep(0.18, 0.92, gapPhase) * (1.0 - smoothstep(5.45, 6.18, gapPhase));
        float bristle = smoothstep(-0.22, 0.36, fbm(vec2(ang * 12.0, r * 28.0 + tStep * 0.6)));
        float brushWidth = mix(0.022, 0.058, smoothstep(0.4, 3.2, gapPhase) * (1.0 - smoothstep(3.6, 5.9, gapPhase)));
        float ensoR = 0.42 + 0.02 * sin(t * 2.2);
        float ensoStroke = (1.0 - smoothstep(brushWidth * 0.35, brushWidth, abs(rOrg - ensoR))) * ensoArc * mix(0.55, 1.0, bristle);

        // 2) Graceful expanding white sea-foam pulse + initial click splash ring
        float pulsePhase = fract(t * 0.58);
        float foamR = 0.24 + pulsePhase * 0.64;
        float foamFade = sin(pulsePhase * 3.14159265) * 0.68;
        float foamBrush = smoothstep(-0.20, 0.38, fbm(vec2(ang * 7.5, r * 14.0 - tStep * 0.8)));
        float foamRing = (1.0 - smoothstep(0.014, 0.048, abs(rOrg - foamR))) * foamFade * foamBrush;

        float clickBurst = 0.0;
        if (uClickAge < 1.35) {
          float bProg = clamp(uClickAge / 1.35, 0.0, 1.0);
          float bR = 0.14 + pow(bProg, 0.7) * 0.80;
          clickBurst = (1.0 - smoothstep(0.015, 0.06, abs(rOrg - bR))) * (1.0 - bProg) * foamBrush * 0.82;
        }

        // 3) Organic hand-dabbed center vermilion ink dot ringed by soft pale-white watercolor halo
        float dotR = r + fbm(vUv * 5.2 + vec2(2.3, 7.1)) * 0.024;
        float centerHalo = smoothstep(0.16, 0.06, dotR) * 0.55;
        float centerDot = 1.0 - smoothstep(0.065, 0.095, dotR);

        float whiteAlpha = clamp(max(foamRing, max(clickBurst, centerHalo)), 0.0, 0.88);
        float redAlpha = clamp(max(ensoStroke * 0.86, centerDot * 0.94), 0.0, 0.95);
        float totalAlpha = max(whiteAlpha, redAlpha) * uOpacity;
        if (totalAlpha < 0.005) discard;

        vec3 col = mix(uPaper, uVermilion, redAlpha / max(max(whiteAlpha, redAlpha), 0.001));
        gl_FragColor = vec4(col, totalAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
