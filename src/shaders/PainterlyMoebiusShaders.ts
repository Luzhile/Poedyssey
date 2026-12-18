import * as THREE from 'three';

const FULLSCREEN_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Pass 1: Structure Tensor (Sobel gradient product E, G, F)
 * Reads beauty render target and encodes (E, G, F) for anisotropic Kuwahara filtering.
 */
export function createStructureTensorMaterial(tensorSigned: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uTensorSigned: { value: tensorSigned ? 1.0 : 0.0 },
    },
    vertexShader: FULLSCREEN_VERTEX_SHADER,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uTensorSigned;

      varying vec2 vUv;

      void main() {
        vec2 texel = 1.0 / max(uResolution, vec2(1.0));

        vec3 tl = texture2D(tDiffuse, vUv + vec2(-1.0,  1.0) * texel).rgb;
        vec3 tc = texture2D(tDiffuse, vUv + vec2( 0.0,  1.0) * texel).rgb;
        vec3 tr = texture2D(tDiffuse, vUv + vec2( 1.0,  1.0) * texel).rgb;
        vec3 ml = texture2D(tDiffuse, vUv + vec2(-1.0,  0.0) * texel).rgb;
        vec3 mr = texture2D(tDiffuse, vUv + vec2( 1.0,  0.0) * texel).rgb;
        vec3 bl = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * texel).rgb;
        vec3 bc = texture2D(tDiffuse, vUv + vec2( 0.0, -1.0) * texel).rgb;
        vec3 br = texture2D(tDiffuse, vUv + vec2( 1.0, -1.0) * texel).rgb;

        // Normalized 3x3 Sobel partial derivatives across RGB channels
        vec3 Sx = (-tl - 2.0 * ml - bl + tr + 2.0 * mr + br) * 0.25;
        vec3 Sy = (-bl - 2.0 * bc - br + tl + 2.0 * tc + tr) * 0.25;

        float E = dot(Sx, Sx);
        float G = dot(Sy, Sy);
        float F = dot(Sx, Sy);

        if (uTensorSigned > 0.5) {
          gl_FragColor = vec4(E, G, F, 1.0);
        } else {
          // Bias F into [0, 1] when HalfFloat RT is unavailable
          gl_FragColor = vec4(
            clamp(E * 2.0, 0.0, 1.0),
            clamp(G * 2.0, 0.0, 1.0),
            clamp(F + 0.5, 0.0, 1.0),
            1.0
          );
        }
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
}

/**
 * Pass 2: Maxime Heckel 8-Sector Polynomial Anisotropic Kuwahara Filter
 * Produces painterly directional gouache brush strokes aligned along dominant edges/waves,
 * while skipping background sky pixels and guarding zero-variance regions from NaN.
 */
export function createAnisotropicKuwaharaMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      tTensor: { value: null },
      tDepth: { value: null },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uTensorSigned: { value: 1.0 },
      uPainterlyBlend: { value: 0.86 },
      uSharpness: { value: 8.5 },
      uHardness: { value: 9.0 },
      uAlpha: { value: 1.0 },
      uSkipSky: { value: 1.0 },
      uMode: { value: 0.0 },
      uBrushScale: { value: 1.85 },
    },
    vertexShader: FULLSCREEN_VERTEX_SHADER,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tTensor;
      uniform sampler2D tDepth;
      uniform vec2 uResolution;
      uniform float uTensorSigned;
      uniform float uPainterlyBlend;
      uniform float uSharpness;
      uniform float uHardness;
      uniform float uAlpha;
      uniform float uSkipSky;
      uniform float uMode;
      uniform float uBrushScale;

      varying vec2 vUv;

      vec3 decodeTensor(vec3 raw) {
        if (uTensorSigned > 0.5) {
          return raw;
        }
        return vec3(raw.x * 0.5, raw.y * 0.5, raw.z - 0.5);
      }

      void main() {
        vec4 beauty = texture2D(tDiffuse, vUv);
        float rawDepth = texture2D(tDepth, vUv).r;

        // Keep pure background sky crisp without painterly smudging
        if (uSkipSky > 0.5 && rawDepth >= 0.9997) {
          gl_FragColor = beauty;
          return;
        }

        vec2 texel = 1.0 / max(uResolution, vec2(1.0));
        float resScale = clamp(uResolution.y / 720.0, 0.85, 2.2);

        // 5-tap Gaussian smoothing of the Structure Tensor for coherent painterly brush flow
        float tensorStep = 3.2 * resScale;
        vec3 st0 = decodeTensor(texture2D(tTensor, vUv).xyz) * 0.36;
        vec3 st1 = decodeTensor(texture2D(tTensor, vUv + vec2( tensorStep,  0.0) * texel).xyz) * 0.16;
        vec3 st2 = decodeTensor(texture2D(tTensor, vUv + vec2(-tensorStep,  0.0) * texel).xyz) * 0.16;
        vec3 st3 = decodeTensor(texture2D(tTensor, vUv + vec2( 0.0,  tensorStep) * texel).xyz) * 0.16;
        vec3 st4 = decodeTensor(texture2D(tTensor, vUv + vec2( 0.0, -tensorStep) * texel).xyz) * 0.16;
        vec3 st = st0 + st1 + st2 + st3 + st4;

        float E = max(st.x, 0.0);
        float G = max(st.y, 0.0);
        float F = st.z;

        float trace = E + G;
        float disc = sqrt(max((E - G) * (E - G) + 4.0 * F * F, 0.0));
        float lambda1 = 0.5 * (trace + disc);
        float lambda2 = 0.5 * (trace - disc);

        vec2 eig = vec2(lambda1 - E, -F);
        vec2 tDir = length(eig) > 1e-5 ? normalize(eig) : vec2(1.0, 0.0);
        float phi = -atan(tDir.y, tDir.x);

        float A = (lambda1 + lambda2 > 1e-5) ? (lambda1 - lambda2) / (lambda1 + lambda2) : 0.0;

        const int RADIUS = 4;
        float rFloat = float(RADIUS);
        bool isUnderwater = (uMode > 0.5 && uMode < 1.5);
        float effAlpha = isUnderwater ? 0.78 : uAlpha;
        float a = rFloat * clamp((effAlpha + A) / effAlpha, 0.30, 2.15);
        float b = rFloat * clamp(effAlpha / (effAlpha + A), 0.30, 2.15);

        float cosPhi = cos(phi);
        float sinPhi = sin(phi);
        mat2 SR = mat2(
          cosPhi / a, -sinPhi / b,
          sinPhi / a,  cosPhi / b
        );

        vec4 m[8];
        vec3 s[8];
        for (int k = 0; k < 8; k++) {
          m[k] = vec4(0.0);
          s[k] = vec3(0.0);
        }

        float zeta = 2.0 / rFloat;
        float zeroCross = 0.58;
        float sinZeroCross = sin(zeroCross);
        float eta = (zeta + cos(zeroCross)) / (sinZeroCross * sinZeroCross);

        float stepScale = uBrushScale * resScale;

        for (int y = -RADIUS; y <= RADIUS; y++) {
          for (int x = -RADIUS; x <= RADIUS; x++) {
            vec2 offset = vec2(float(x), float(y));
            vec2 v = SR * offset;
            float r2 = dot(v, v);
            if (r2 <= 1.0) {
              vec3 c = texture2D(tDiffuse, clamp(vUv + offset * stepScale * texel, vec2(0.001), vec2(0.999))).rgb;

              float w[8];
              float vxx = zeta - eta * v.x * v.x;
              float vyy = zeta - eta * v.y * v.y;

              float z = max(0.0, v.y + vxx);
              w[0] = z * z;
              float sum = w[0];

              z = max(0.0, -v.x + vyy);
              w[2] = z * z;
              sum += w[2];

              z = max(0.0, -v.y + vxx);
              w[4] = z * z;
              sum += w[4];

              z = max(0.0, v.x + vyy);
              w[6] = z * z;
              sum += w[6];

              vec2 vr = 0.70710678 * vec2(v.x - v.y, v.x + v.y);
              vxx = zeta - eta * vr.x * vr.x;
              vyy = zeta - eta * vr.y * vr.y;

              z = max(0.0, vr.y + vxx);
              w[1] = z * z;
              sum += w[1];

              z = max(0.0, -vr.x + vyy);
              w[3] = z * z;
              sum += w[3];

              z = max(0.0, -vr.y + vxx);
              w[5] = z * z;
              sum += w[5];

              z = max(0.0, vr.x + vyy);
              w[7] = z * z;
              sum += w[7];

              float g = exp(-3.125 * r2) / max(sum, 1e-4);

              for (int k = 0; k < 8; k++) {
                float wk = w[k] * g;
                m[k] += vec4(c * wk, wk);
                s[k] += (c * c) * wk;
              }
            }
          }
        }

        vec4 outAccum = vec4(0.0);
        for (int k = 0; k < 8; k++) {
          if (m[k].w > 1e-5) {
            vec3 mean = m[k].rgb / m[k].w;
            vec3 var = abs(s[k] / m[k].w - mean * mean);
            float sigma2 = max(var.r + var.g + var.b, 1e-4);
            // Bounded inverse variance weight prevents Inf/NaN in flat regions
            float weight = 1.0 / (1.0 + pow(clamp(uHardness * 180.0 * sigma2, 0.0, 1e5), 0.5 * uSharpness));
            outAccum += vec4(mean * weight, weight);
          }
        }

        vec3 kuwahara = outAccum.w > 1e-5 ? (outAccum.rgb / outAccum.w) : beauty.rgb;
        float beautyLuma = dot(beauty.rgb, vec3(0.299, 0.587, 0.114));
        float brightAnomalyKeep = isUnderwater ? smoothstep(0.64, 0.86, beautyLuma) : 0.0;
        float effectiveBlend = mix(uPainterlyBlend, 0.18, brightAnomalyKeep);
        vec3 blended = mix(beauty.rgb, kuwahara, effectiveBlend);
        gl_FragColor = vec4(blended, beauty.a);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
}

/**
 * Pass 3: Maxime Heckel Moebius Composite Pass
 * Applies 10fps wobbly UV sampling, Depth+Normal Sobel ink outlines,
 * 3-tier tonal cross-hatching (masked off pure background sky & bright red hero highlights),
 * and subtle warm paper print lift + Three.js final tonemapping/colorspace conversion.
 */
export function createMoebiusCompositeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      tKuwahara: { value: null },
      tBeauty: { value: null },
      tNormal: { value: null },
      tDepth: { value: null },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uCameraNear: { value: 0.1 },
      uCameraFar: { value: 300.0 },
      uTime: { value: 0.0 },
      uReducedMotion: { value: 0.0 },
      // 0 = surface, 1 = underwater, 2 = composing
      uMode: { value: 0.0 },
      uHatchStrength: { value: 0.34 },
      uOutlineStrength: { value: 0.85 },
      uOutlineColor: { value: new THREE.Color('#072C6E') },
      uHatchColor: { value: new THREE.Color('#093C96') },
      uMistStrength: { value: 0.0 },
      uMistNear: { value: 36.0 },
      uMistFar: { value: 86.0 },
    },
    vertexShader: FULLSCREEN_VERTEX_SHADER,
    fragmentShader: /* glsl */ `
      #include <packing>

      uniform sampler2D tKuwahara;
      uniform sampler2D tBeauty;
      uniform sampler2D tNormal;
      uniform sampler2D tDepth;
      uniform vec2 uResolution;
      uniform float uCameraNear;
      uniform float uCameraFar;
      uniform float uTime;
      uniform float uReducedMotion;
      uniform float uMode;
      uniform float uHatchStrength;
      uniform float uOutlineStrength;
      uniform vec3 uOutlineColor;
      uniform vec3 uHatchColor;
      uniform float uMistStrength;
      uniform float uMistNear;
      uniform float uMistFar;

      varying vec2 vUv;

      float vhash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.12);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(vhash(i + vec2(0.0, 0.0)), vhash(i + vec2(1.0, 0.0)), u.x),
          mix(vhash(i + vec2(0.0, 1.0)), vhash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float readLinearDepth(vec2 uv) {
        float fragCoordZ = texture2D(tDepth, clamp(uv, vec2(0.001), vec2(0.999))).r;
        float viewZ = perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
        return -viewZ;
      }

      vec3 readNormal(vec2 uv) {
        return texture2D(tNormal, clamp(uv, vec2(0.001), vec2(0.999))).rgb * 2.0 - 1.0;
      }

      void main() {
        vec2 texel = 1.0 / max(uResolution, vec2(1.0));
        float resScale = clamp(uResolution.y / 720.0, 0.85, 2.2);
        vec3 baseColor = texture2D(tKuwahara, vUv).rgb;
        float centerRawDepth = texture2D(tDepth, vUv).r;

        // Preserve pure white background sky completely clean on surface / composing scenes
        bool isUnderwater = (uMode > 0.5 && uMode < 1.5);
        bool isSky = (uMode < 0.5 || uMode > 1.5) && centerRawDepth >= 0.9997;

        // 10fps discrete hand-drawn fountain-pen UV wobble (subtler in underwater & composing)
        float stepTime = uReducedMotion > 0.5 ? 0.0 : floor(uTime * 10.0) / 10.0;
        float wobbleAmp = uMode > 1.5 ? 0.65 : isUnderwater ? 0.78 : 2.1;
        vec2 disp = (
          vec2(
            vnoise(vUv * 46.0 + stepTime * 1.4),
            vnoise(vUv * 46.0 + 19.7 - stepTime * 1.1)
          ) - 0.5
        ) * wobbleAmp * resScale * texel;

        vec2 sUv = clamp(vUv + disp, vec2(0.002), vec2(0.998));

        // 3x3 Sobel on linear depth and view-space normals
        float dTL = readLinearDepth(sUv + vec2(-1.0,  1.0) * texel);
        float dTC = readLinearDepth(sUv + vec2( 0.0,  1.0) * texel);
        float dTR = readLinearDepth(sUv + vec2( 1.0,  1.0) * texel);
        float dML = readLinearDepth(sUv + vec2(-1.0,  0.0) * texel);
        float dMC = readLinearDepth(sUv);
        float dMR = readLinearDepth(sUv + vec2( 1.0,  0.0) * texel);
        float dBL = readLinearDepth(sUv + vec2(-1.0, -1.0) * texel);
        float dBC = readLinearDepth(sUv + vec2( 0.0, -1.0) * texel);
        float dBR = readLinearDepth(sUv + vec2( 1.0, -1.0) * texel);

        float dGx = -dTL - 2.0 * dML - dBL + dTR + 2.0 * dMR + dBR;
        float dGy = -dBL - 2.0 * dBC - dBR + dTL + 2.0 * dTC + dTR;
        float depthGrad = length(vec2(dGx, dGy)) / max(dMC, 1.0);
        float depthEdge = smoothstep(0.16, 0.48, depthGrad);

        vec3 nTL = readNormal(sUv + vec2(-1.0,  1.0) * texel);
        vec3 nTC = readNormal(sUv + vec2( 0.0,  1.0) * texel);
        vec3 nTR = readNormal(sUv + vec2( 1.0,  1.0) * texel);
        vec3 nML = readNormal(sUv + vec2(-1.0,  0.0) * texel);
        vec3 nMR = readNormal(sUv + vec2( 1.0,  0.0) * texel);
        vec3 nBL = readNormal(sUv + vec2(-1.0, -1.0) * texel);
        vec3 nBC = readNormal(sUv + vec2( 0.0, -1.0) * texel);
        vec3 nBR = readNormal(sUv + vec2( 1.0, -1.0) * texel);

        vec3 nGx = -nTL - 2.0 * nML - nBL + nTR + 2.0 * nMR + nBR;
        vec3 nGy = -nBL - 2.0 * nBC - nBR + nTL + 2.0 * nTC + nTR;
        float normalGrad = length(nGx) + length(nGy);
        float normalEdge = isSky ? 0.0 : smoothstep(0.45, 1.15, normalGrad);

        // Distance attenuation prevents far-field ink noise on surface & deep underwater canyons
        float surfaceDistFade = uMode < 0.5
          ? (1.0 - smoothstep(55.0, 88.0, dMC))
          : isUnderwater
            ? (1.0 - smoothstep(38.0, 76.0, dMC))
            : 1.0;
        float normalDistFade = uMode < 0.5
          ? (1.0 - smoothstep(28.0, 74.0, dMC))
          : isUnderwater
            ? (1.0 - smoothstep(26.0, 62.0, dMC))
            : 1.0;
        depthEdge *= surfaceDistFade;
        normalEdge *= normalDistFade;

        // Protect crisp white/mist blueprint lines on underwater scene from dark outline darkening
        float baseLuma = dot(baseColor, vec3(0.299, 0.587, 0.114));
        float brightProtect = (uMode > 0.5 && uMode < 1.5) ? smoothstep(0.62, 0.82, baseLuma) : 0.0;

        float outline = clamp(max(depthEdge, normalEdge * 0.82) * uOutlineStrength, 0.0, 1.0);
        outline *= (1.0 - brightProtect);

        vec3 col = baseColor;

        // 3-Tier Tonal Cross-Hatching (leeward wave troughs, shaded boat hulls, rocky cliffs)
        if (!isSky && uHatchStrength > 0.001) {
          vec3 n = normalize(readNormal(vUv) + vec3(0.0, 0.0, 0.001));
          vec3 sunDir = normalize(vec3(0.42, 0.72, 0.52));
          float nDotL = clamp(dot(n, sunDir), 0.0, 1.0);
          float luma = dot(col, vec3(0.299, 0.587, 0.114));

          // Protect crisp white foam/wake highlights and saturated vermilion boat highlights
          float highlightKeep = smoothstep(0.76, 0.94, luma);
          float redChroma = clamp((col.r - max(col.g, col.b)) * 1.4, 0.0, 1.0);
          float shadowAmount = (1.0 - nDotL) * 0.62 + (1.0 - luma) * 0.38;
          shadowAmount *= (1.0 - highlightKeep * 0.88) * (1.0 - redChroma * 0.65);

          vec2 px = gl_FragCoord.xy + disp * uResolution;
          px += (vec2(vnoise(px * 0.045), vnoise(px * 0.045 + 11.3)) - 0.5) * 2.4 * resScale;
          float strokeBreak = smoothstep(0.16, 0.44, vnoise(px * 0.028 + vec2(4.1, 1.9)));

          float h1 = step(mod(px.x + px.y, 7.5 * resScale), 1.35 * resScale);
          float h2 = step(mod(px.x - px.y + 3.0, 7.5 * resScale), 1.3 * resScale);
          float h3 = step(mod(px.x + 1.5, 5.2 * resScale), 1.15 * resScale);

          float t1 = isUnderwater ? 0.46 : 0.34;
          float t2 = isUnderwater ? 0.66 : 0.54;
          float t3 = isUnderwater ? 0.82 : 0.74;

          float hatchMask = 0.0;
          if (shadowAmount > t1) hatchMask = max(hatchMask, h1 * 0.68);
          if (shadowAmount > t2) hatchMask = max(hatchMask, h2 * 0.84);
          if (shadowAmount > t3) hatchMask = max(hatchMask, h3 * 0.95);

          hatchMask *= strokeBreak * surfaceDistFade * (1.0 - brightProtect);
          col = mix(col, uHatchColor, hatchMask * uHatchStrength);
        }

        // Tactile gouache pigment vibrancy + cold-press paper tooth (keep pure sky spotless)
        if (!isSky) {
          float pLuma = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(vec3(pLuma), col, isUnderwater ? 1.12 : 1.08);
          float paperAmp = isUnderwater ? 0.072 : 0.055;
          float paperTooth = (vnoise(gl_FragCoord.xy * 0.32) * 0.65 + vnoise(gl_FragCoord.xy * 0.85) * 0.35 - 0.5) * paperAmp;
          col = clamp(col + paperTooth * (1.0 - brightProtect * (isUnderwater ? 0.85 : 0.80)), 0.0, 1.0);
        }

        // Apply hand-inked Moebius outline
        col = mix(col, uOutlineColor, outline);

        // Pure physical far-horizon atmospheric perspective (no mid-range artificial fade-in)
        if (!isSky && uMistStrength > 0.001) {
          float depthFog = smoothstep(uMistNear, uMistFar, dMC);
          float mistTime = uReducedMotion > 0.5 ? 0.0 : uTime;
          float mistWisp = 0.90 + 0.10 * vnoise(vUv * vec2(7.0, 4.5) + vec2(mistTime * 0.045, -mistTime * 0.015));
          float midMist = clamp(pow(depthFog, 1.15) * mistWisp * uMistStrength, 0.0, 0.82);
          float farVanish = smoothstep(uMistFar - 2.0, uMistFar + 24.0, dMC) * uMistStrength;
          float mistFactor = clamp(max(midMist, farVanish), 0.0, 1.0);
          vec3 paperMistCol = mix(vec3(0.94, 0.976, 1.0), vec3(1.0, 1.0, 1.0), smoothstep(0.35, 0.90, max(depthFog, farVanish)));
          col = mix(col, paperMistCol, mistFactor);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
}
