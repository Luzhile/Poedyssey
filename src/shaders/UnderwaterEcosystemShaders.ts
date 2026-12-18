import * as THREE from 'three';

const UNDERWATER_OPTICS_GLSL = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.12);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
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

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.03 + vec2(11.3, 5.7);
    a *= 0.48;
  }
  return v;
}

float voronoiRidge(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + (0.5 + 0.42 * sin(o * 6.2831)) - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  return sqrt(d2) - sqrt(d1);
}

// Dual-layer animated underwater Voronoi light-web caustics
float evalCaustics(vec2 xz, float t) {
  float c1 = voronoiRidge(xz * 0.52 + vec2(t * 0.24, -t * 0.14));
  float c2 = voronoiRidge(xz * 0.68 + vec2(-t * 0.19, t * 0.22) + vec2(4.2, 7.9));
  float net1 = 1.0 - smoothstep(0.015, 0.23, c1);
  float net2 = 1.0 - smoothstep(0.015, 0.25, c2);
  return clamp((net1 * 0.66 + net2 * 0.66) + min(net1, net2) * 0.52, 0.0, 1.0);
}

// Beer-Lambert wavelength-dependent water absorption + moody deep-ocean scattering
vec3 evalWaterScatter(vec3 worldPos) {
  float hNorm = smoothstep(-7.5, 6.8, worldPos.y);
  vec3 abyssCol = vec3(0.014, 0.082, 0.220);   // deep twilight cobalt
  vec3 midCol = vec3(0.036, 0.190, 0.385);     // moody cerulean
  vec3 upperCol = vec3(0.082, 0.360, 0.560);   // sunlit turquoise near Snell window
  vec3 base = mix(abyssCol, midCol, smoothstep(0.0, 0.55, hNorm));
  base = mix(base, upperCol, smoothstep(0.45, 1.0, hNorm));

  vec2 toCenter = (worldPos.xz - vec2(1.0, -6.0)) * vec2(0.045, 0.035);
  float sunColumn = exp(-dot(toCenter, toCenter)) * (0.35 + 0.65 * hNorm);
  return base + vec3(0.035, 0.125, 0.175) * sunColumn;
}

vec3 applyBeerLambert(vec3 col, vec3 worldPos, vec3 camPos) {
  float dist = length(camPos - worldPos);
  float hazeDist = max(dist - 14.5, 0.0);
  // Red attenuates fastest, then green, blue carries furthest
  vec3 transmittance = exp(-hazeDist * vec3(0.052, 0.020, 0.010));
  vec3 absorbed = col * mix(vec3(1.0), transmittance, 0.62);
  float fogAmt = clamp(1.0 - exp(-hazeDist * 0.029), 0.0, 0.90);
  vec3 scatter = evalWaterScatter(worldPos);
  return mix(absorbed, scatter, fogAmt);
}
`;

/**
 * 1. Enclosing Deep-Ocean Water Volume Dome (eliminates any flat dark navy backdrop)
 */
export function createUnderwaterBackdropMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldPos;

      ${UNDERWATER_OPTICS_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 dir = normalize(vWorldPos - vec3(0.0, -1.5, 12.0));
        float elev = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);

        vec3 deepCol = vec3(0.013, 0.075, 0.205);
        vec3 midCol = vec3(0.036, 0.195, 0.395);
        vec3 topCol = vec3(0.095, 0.390, 0.590);

        vec3 col = mix(deepCol, midCol, smoothstep(0.32, 0.55, elev));
        col = mix(col, topCol, smoothstep(0.55, 0.88, elev));

        // Soft volumetric shafts in background mist
        float shaftAngle = atan(dir.x, -dir.z);
        float beam = sin(shaftAngle * 9.0 + t * 0.18 + dir.y * 3.0) * 0.5 + 0.5;
        float beam2 = sin(shaftAngle * 16.0 - t * 0.14 - dir.y * 2.0) * 0.5 + 0.5;
        float mistRays = pow(max(beam * beam2, 0.0001), 1.6) * smoothstep(0.35, 0.78, elev);
        col += vec3(0.09, 0.28, 0.36) * mistRays * 0.55;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 2. Continuous Rippled Sandy Seabed, Marching-Tetrahedra Caves, Arches & Reef Terrain
 */
export function createReefTerrainMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${UNDERWATER_OPTICS_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 baseN = normalize(vWorldNormal);

        // Distinguish sandy floor slopes from steeper rocky cave/arch walls (rock tops stay stone)
        float upward = smoothstep(0.56, 0.88, baseN.y);
        float isFloorBand = 1.0 - smoothstep(-4.35, -3.55, vWorldPos.y);
        float sandMask = upward * isFloorBand;

        // Procedural sand ripples driven by Wind Island underwater current
        vec2 sandUv = vWorldPos.xz;
        float warp = fbm3(sandUv * 0.24) * 2.4;
        float ripplePhase = sandUv.x * 2.35 + sandUv.y * 0.95 + warp;
        float ripple = sin(ripplePhase);
        float fineRipple = sin(sandUv.x * 4.9 - sandUv.y * 1.4 + warp * 1.3) * 0.35;
        float rippleSlope = (cos(ripplePhase) * 0.22 + cos(sandUv.x * 4.9 - sandUv.y * 1.4 + warp * 1.3) * 0.08) * sandMask;

        vec3 n = normalize(baseN + vec3(rippleSlope, 0.0, rippleSlope * 0.45));

        vec3 lightDir = normalize(vec3(0.28, 0.92, 0.22));
        float ndl = max(dot(n, lightDir), 0.0);
        float wrapLight = dot(n, lightDir) * 0.5 + 0.5;

        // Deep Prussian/cerulean reef sand with painterly pigment variation for Kuwahara brush alignment
        vec3 sandCrest = vec3(0.17, 0.39, 0.50);
        vec3 sandTrough = vec3(0.05, 0.16, 0.28);
        float sandDab = floor(fbm3(sandUv * 0.65) * 4.0) / 4.0;
        float sandTone = clamp(0.46 + 0.36 * ripple + 0.14 * fineRipple + (sandDab - 0.5) * 0.16, 0.0, 1.0);
        vec3 sandCol = mix(sandTrough, sandCrest, sandTone);
        sandCol *= (0.50 + 0.52 * wrapLight);

        // Layered sedimentary limestone reef rock with geological bedding planes & stepped gouache strata
        float bedWarp = fbm3(vWorldPos.xz * 0.22) * 0.85;
        float bedding = sin((vWorldPos.y + bedWarp) * 3.4) * 0.5 + 0.5;
        float strataRaw = fbm3(vec2(vWorldPos.x * 0.36 + vWorldPos.z * 0.20, vWorldPos.y * 1.35));
        float strata = mix(strataRaw, floor(strataRaw * 5.0) / 5.0, 0.52);
        float strataComposite = clamp(strata * 0.68 + bedding * 0.32, 0.0, 1.0);
        float shelfTop = smoothstep(0.32, 0.78, baseN.y);
        float mossNoise = smoothstep(0.40, 0.72, fbm3(vWorldPos.xz * 0.58 + vec2(3.1, 8.7)));
        float lichenPatch = mossNoise * shelfTop;

        vec3 rockDark = vec3(0.030, 0.135, 0.280);
        vec3 rockMid = vec3(0.098, 0.305, 0.475);
        vec3 rockHi = vec3(0.225, 0.515, 0.635);
        vec3 rockMoss = vec3(0.145, 0.465, 0.455);

        float rockShade = clamp(wrapLight * 0.78 + strataComposite * 0.32, 0.0, 1.0);
        float rockStepped = mix(rockShade, floor(rockShade * 4.5) / 4.5, 0.45);
        vec3 rockCol = mix(rockDark, rockMid, smoothstep(0.15, 0.58, rockStepped));
        rockCol = mix(rockCol, rockHi, smoothstep(0.58, 0.94, ndl * 0.75 + strataComposite * 0.28));
        rockCol = mix(rockCol, rockMoss, lichenPatch * 0.68);

        vec3 baseCol = mix(rockCol, sandCol, sandMask);

        // Restrained Voronoi caustics so floor stays moody beneath focal anomalies
        float depthAtten = exp(-max(0.0, 6.8 - vWorldPos.y) * 0.052);
        float caustic = evalCaustics(vWorldPos.xz + vec2(vWorldPos.y * 0.18, 0.0), t);
        float causticLit = caustic * smoothstep(0.05, 0.65, wrapLight) * depthAtten;
        vec3 causticGlow = mix(vec3(0.20, 0.64, 0.78), vec3(0.68, 0.90, 0.96), caustic);
        baseCol += causticGlow * causticLit * mix(0.22, 0.38, sandMask);

        vec3 finalCol = applyBeerLambert(baseCol, vWorldPos, cameraPosition);
        gl_FragColor = vec4(finalCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 2b. Dedicated Marine Basalt & Mossy Reef Boulder Material (stands out clearly against sandy floor)
 */
export function createBoulderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${UNDERWATER_OPTICS_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 n = normalize(vWorldNormal);
        vec3 lightDir = normalize(vec3(0.28, 0.92, 0.24));
        float wrap = dot(n, lightDir) * 0.5 + 0.5;
        float strataRaw = fbm3(vWorldPos.xz * 0.85 + vec2(vWorldPos.y * 1.4, 2.3));
        float strata = mix(strataRaw, floor(strataRaw * 4.0) / 4.0, 0.52);

        vec3 basaltDark = vec3(0.030, 0.125, 0.260);
        vec3 basaltMid = vec3(0.085, 0.255, 0.420);
        vec3 mossCap = vec3(0.140, 0.435, 0.455);

        vec3 col = mix(basaltDark, basaltMid, smoothstep(0.15, 0.88, wrap + strata * 0.24));
        float topMoss = smoothstep(0.45, 0.85, n.y) * smoothstep(0.35, 0.72, strata);
        col = mix(col, mossCap, topMoss * 0.75);

        float caust = evalCaustics(vWorldPos.xz, t);
        col += vec3(0.24, 0.74, 0.84) * caust * smoothstep(0.1, 0.85, n.y) * 0.28;

        vec3 finalCol = applyBeerLambert(col, vWorldPos, cameraPosition);
        gl_FragColor = vec4(finalCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 3. Overhead Water Ceiling with Snell's Window (~48.6° Critical Cone) & TIR Wave Ripples
 */
export function createOceanUndersideMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldPos;
      varying vec3 vSurfaceNormal;

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w1 = sin(wp.x * 0.38 + wp.z * 0.24 - t * 1.45) * 0.16;
        float w2 = cos(wp.x * 0.74 - wp.z * 0.52 + t * 1.15) * 0.09;
        wp.y += w1 + w2;

        float dx = cos(wp.x * 0.38 + wp.z * 0.24 - t * 1.45) * 0.06 - sin(wp.x * 0.74 - wp.z * 0.52 + t * 1.15) * 0.065;
        float dz = cos(wp.x * 0.38 + wp.z * 0.24 - t * 1.45) * 0.038 + sin(wp.x * 0.74 - wp.z * 0.52 + t * 1.15) * 0.045;
        vSurfaceNormal = normalize(vec3(-dx, -1.0, -dz));
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldPos;
      varying vec3 vSurfaceNormal;

      ${UNDERWATER_OPTICS_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vSurfaceNormal);
        float n1 = vnoise(vWorldPos.xz * 0.55 + vec2(t * 0.25, -t * 0.18));
        N = normalize(N + vec3((n1 - 0.5) * 0.24, 0.0, (n1 - 0.5) * 0.24));

        // Snell's critical angle inside water (~48.6° -> cos ~ 0.66)
        float cosTheta = abs(dot(V, N));
        float snellMask = smoothstep(0.46, 0.72, cosTheta);
        float caust = evalCaustics(vWorldPos.xz * 0.75, t * 1.15);

        vec3 tirCol = vec3(0.065, 0.285, 0.515) + vec3(0.08, 0.22, 0.32) * caust;
        vec3 snellSky = vec3(0.62, 0.93, 0.98) + vec3(0.28, 0.16, 0.06) * caust;
        vec3 col = mix(tirCol, snellSky, snellMask);

        float dist = length(cameraPosition - vWorldPos);
        float edgeFade = 1.0 - smoothstep(32.0, 82.0, dist);
        float alpha = mix(0.55, 0.90, snellMask) * edgeFade;

        col = applyBeerLambert(col, vWorldPos, cameraPosition);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 4. Henyey-Greenstein Modulated Volumetric God-Ray Curtains
 */
export function createVolumetricGodRaysMaterial(spotlight = 1.0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uSpotlight: { value: spotlight },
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
      uniform float uSpotlight;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hgPhase(float cosTheta, float g) {
        float g2 = g * g;
        return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.05), 1.5));
      }

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float beam1 = sin((vUv.x * 16.0 - vUv.y * 2.8) + t * 0.34) * 0.5 + 0.5;
        float beam2 = sin((vUv.x * 27.0 + vUv.y * 1.4) - t * 0.26) * 0.5 + 0.5;
        float shafts = pow(max(beam1 * beam2, 0.0001), 1.45);

        float edgeFade = smoothstep(0.0, 0.24, vUv.x) * (1.0 - smoothstep(0.76, 1.0, vUv.x));
        float vertFade = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.45, vUv.y);

        vec3 sunDir = normalize(vec3(0.22, 0.94, 0.24));
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float phase = 0.65 + 0.95 * hgPhase(dot(-viewDir, sunDir), 0.38);

        float dist = length(cameraPosition - vWorldPos);
        float distFade = exp(-max(dist - 22.0, 0.0) * 0.024);

        float alpha = shafts * edgeFade * vertFade * phase * distFade * 0.14 * uSpotlight;
        vec3 col = mix(vec3(0.24, 0.78, 0.92), vec3(0.84, 0.98, 1.0), shafts);
        gl_FragColor = vec4(col * alpha, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 5. Swaying Seagrass Meadow Carpet Material (InstancedMesh)
 */
export function createSeagrassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying float vHeight;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float h = clamp(position.y, 0.0, 1.0);
        vHeight = h;

        vec4 localPos = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          vec3 instOrigin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vec3 instOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #endif

        float sway = sin(t * 1.35 + instOrigin.x * 0.42 + instOrigin.z * 0.36 + h * 2.1) * 0.16 * h * h;
        localPos.x -= (0.20 * h * h - sway);
        localPos.z += cos(t * 1.05 + instOrigin.z * 0.48 + h * 1.2) * 0.08 * h * h;

        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * localPos;
          vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * localPos;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying float vHeight;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${UNDERWATER_OPTICS_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 lightDir = normalize(vec3(0.25, 0.92, 0.28));
        float translucency = pow(max(dot(-V, lightDir), 0.0), 2.0) * 0.24;

        vec3 rootCol = vec3(0.03, 0.16, 0.24);
        vec3 midCol = vec3(0.08, 0.36, 0.40);
        vec3 tipCol = vec3(0.22, 0.58, 0.54);
        vec3 baseCol = mix(rootCol, midCol, smoothstep(0.05, 0.52, vHeight));
        baseCol = mix(baseCol, tipCol, smoothstep(0.52, 1.0, vHeight));
        baseCol += vec3(0.18, 0.52, 0.46) * translucency * (0.35 + 0.65 * vHeight);

        float caust = evalCaustics(vWorldPos.xz, t);
        baseCol += vec3(0.22, 0.58, 0.56) * caust * (0.18 + 0.26 * vHeight);

        vec3 finalCol = applyBeerLambert(baseCol, vWorldPos, cameraPosition);
        gl_FragColor = vec4(finalCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 6. Tall Ribbon Kelp Forest Material (horizontal current sway)
 */
export function createKelpRibbonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vUv = uv;
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float h = clamp(position.y / 4.4, 0.0, 1.0);

        #ifdef USE_INSTANCING
          vec3 instOrigin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vec3 instOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #endif

        float currentDir = -1.0;
        float wave = sin(h * 6.4 - t * 1.65 + instOrigin.x * 0.38 + instOrigin.z * 0.32);

        vec3 displaced = position;
        displaced.x += currentDir * pow(h, 1.45) * 0.52 + wave * 0.17 * h;
        displaced.z += cos(h * 4.8 - t * 1.3 + instOrigin.z * 0.42) * 0.10 * h;

        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(displaced, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(displaced, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif

        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${UNDERWATER_OPTICS_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 n = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 lightDir = normalize(vec3(0.25, 0.92, 0.25));
        float ndl = abs(dot(n, lightDir));
        float depthDark = smoothstep(-5.5, 2.5, vWorldPos.y);
        float translucency = pow(max(dot(-V, lightDir), 0.0), 2.0) * 0.24;

        vec3 rootCol = vec3(0.03, 0.16, 0.24);
        vec3 midCol = vec3(0.08, 0.36, 0.40);
        vec3 tipCol = vec3(0.22, 0.58, 0.54);
        vec3 col = mix(rootCol, midCol, smoothstep(0.05, 0.55, vUv.y));
        col = mix(col, tipCol, smoothstep(0.55, 1.0, vUv.y));
        col *= (0.60 + 0.44 * ndl) * (0.74 + 0.34 * depthDark);
        col += vec3(0.20, 0.56, 0.48) * translucency * (0.35 + 0.65 * vUv.y);

        float caust = evalCaustics(vWorldPos.xz, t);
        col += vec3(0.22, 0.58, 0.56) * caust * 0.24 * (0.4 + 0.6 * vUv.y);

        vec3 finalCol = applyBeerLambert(col, vWorldPos, cameraPosition);
        gl_FragColor = vec4(finalCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 7a. Diegetic Proximity Resonance Whisper + Discovery Shockwave Bloom
 */
export function createAnomalyPulseMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uPhaseOffset: { value: 0 },
      uStrength: { value: 0 },
      uBloom: { value: 0 },
      uColor: { value: new THREE.Color('#9AEFFF') },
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
      uniform float uPhaseOffset;
      uniform float uStrength;
      uniform float uBloom;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        float t = uReducedMotion > 0.5 ? 0.35 : uTime;
        float r = length(vUv);
        float angle = atan(vUv.y, vUv.x);

        // Gentle proximity-gated acoustic shimmer before scan (0 when far away)
        float cycle = fract(t * 0.38 + uPhaseOffset);
        float dash = smoothstep(-0.15, 0.25, sin(angle * 14.0));
        float ring = 1.0 - smoothstep(0.0, 0.048, abs(r - (0.14 + cycle * 0.68)));
        float fade = sin(cycle * 3.14159265);
        float proxAlpha = ring * dash * fade * uStrength * 0.48;

        // Rewarding expanding luminous shockwave bloom upon sonar discovery (uBloom 0 -> 1)
        float bloomAlpha = 0.0;
        if (uBloom > 0.005 && uBloom < 0.995) {
          float bloomRing = 1.0 - smoothstep(0.0, 0.095, abs(r - uBloom * 0.92));
          float bloomFade = sin(uBloom * 3.14159265);
          bloomAlpha = bloomRing * bloomFade * 0.85;
        }

        float totalAlpha = clamp(proxAlpha + bloomAlpha, 0.0, 0.92);
        if (totalAlpha < 0.005) discard;

        vec3 col = mix(uColor, vec3(0.95, 0.98, 0.88), clamp(bloomAlpha * 1.2, 0.0, 1.0));
        gl_FragColor = vec4(col * totalAlpha, totalAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 7b. Luminous Horizontal Flow / Stratum Trail Material (revealed smoothly on discovery)
 */
export function createStratumTrailMaterial(dir = 1.0, initialOpacity = 0.0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uDir: { value: dir },
      uOpacity: { value: initialOpacity },
      uColor: { value: new THREE.Color('#D6F6FF') },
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
      uniform float uReducedMotion;
      uniform float uDir;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.005) discard;
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float ends = smoothstep(0.0, 0.16, vUv.x) * (1.0 - smoothstep(0.84, 1.0, vUv.x));
        float ribbon = sin(vUv.y * 3.14159265);
        float streak = 0.45 + 0.55 * (sin(vUv.x * 22.0 - t * 2.8 * uDir) * 0.5 + 0.5);
        float alpha = ends * ribbon * streak * 0.58 * uOpacity;
        gl_FragColor = vec4(uColor * alpha, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 7c. Weathered Faded-Vermilion Tattered Sailcloth Material (Shipwreck Focal Trim)
 */
export function createShipwreckSailMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vUv = uv;
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 p = position;
        float billow = sin(uv.x * 5.2 - t * 1.45) * 0.16 * uv.x;
        p.z += billow;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${UNDERWATER_OPTICS_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 n = normalize(vWorldNormal);
        float wrap = abs(dot(n, normalize(vec3(0.25, 0.90, 0.35))));
        float wear = fbm3(vUv * 6.5);
        float seam = smoothstep(0.90, 0.98, abs(sin(vUv.y * 20.0)));

        vec3 fadedRed = vec3(0.78, 0.24, 0.17);
        vec3 deepWine = vec3(0.38, 0.12, 0.13);
        vec3 saltTrim = vec3(0.76, 0.72, 0.68);

        vec3 col = mix(deepWine, fadedRed, clamp(0.48 + wrap * 0.52, 0.0, 1.0));
        col = mix(col, deepWine * 0.85, seam * 0.32);
        col = mix(col, saltTrim, smoothstep(0.68, 0.90, wear) * 0.34);

        float caust = evalCaustics(vWorldPos.xz, t);
        col += vec3(0.30, 0.72, 0.80) * caust * 0.20;

        // Preserve muted vermilion clarity underwater
        float dist = length(cameraPosition - vWorldPos);
        float hazeDist = max(dist - 16.0, 0.0);
        float fogAmt = clamp(1.0 - exp(-hazeDist * 0.016), 0.0, 0.48);
        col = mix(col, evalWaterScatter(vWorldPos), fogAmt);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 8. Multi-Species 3D Reef Coral Material (with optional sea-fan sway, caustics & Beer-Lambert)
 */
export function createCoralMaterial(sway = 0.0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: sway > 0.5 ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uSway: { value: sway },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      uniform float uSway;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vInstColor;

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(0.45, 0.78, 0.82);
        #endif

        vec3 localPos = position;
        #ifdef USE_INSTANCING
          vec3 instOrigin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vec3 instOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #endif

        if (uSway > 0.5) {
          float h = clamp(localPos.y / 1.25, 0.0, 1.0);
          localPos.x += sin(t * 1.35 + instOrigin.x * 0.55 + instOrigin.z * 0.45 + h * 1.9) * 0.11 * h * h;
          localPos.z += cos(t * 1.05 + instOrigin.z * 0.5) * 0.06 * h * h;
        }

        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(localPos, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(localPos, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif

        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vInstColor;

      ${UNDERWATER_OPTICS_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 n = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float wrap = dot(n, normalize(vec3(0.25, 0.92, 0.28))) * 0.5 + 0.5;
        float steppedWrap = mix(wrap, floor(wrap * 4.0) / 4.0, 0.42);
        float fresnel = pow(max(1.0 - abs(dot(n, V)), 0.0001), 2.3);

        vec3 shadowTint = vInstColor * vec3(0.36, 0.48, 0.64);
        vec3 col = mix(shadowTint, vInstColor, smoothstep(0.14, 0.92, steppedWrap));
        col += vInstColor * fresnel * 0.34;

        float caust = evalCaustics(vWorldPos.xz, t);
        col += vec3(0.55, 0.92, 0.98) * caust * (0.16 + 0.32 * max(n.y, 0.0));

        vec3 finalCol = mix(col, applyBeerLambert(col, vWorldPos, cameraPosition), 0.72);
        gl_FragColor = vec4(finalCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 9. Animated 3D Undulating Schooling Fish Material (InstancedMesh)
 */
export function createFishSchoolMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vAlong;
      varying vec3 vInstColor;

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vAlong = position.x;

        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(0.55, 0.88, 0.96);
        #endif

        #ifdef USE_INSTANCING
          vec3 instPos = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vec3 instPos = vec3(0.0);
        #endif

        float phase = instPos.x * 1.9 + instPos.y * 2.4 + instPos.z * 1.3;
        float tailMask = smoothstep(0.18, -0.45, position.x);
        vec3 animated = position;
        animated.z += sin(t * 7.8 + phase - position.x * 6.5) * 0.14 * tailMask;

        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(animated, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(animated, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif

        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vAlong;
      varying vec3 vInstColor;

      ${UNDERWATER_OPTICS_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 n = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndl = dot(n, normalize(vec3(0.2, 0.92, 0.35))) * 0.5 + 0.5;
        float rim = pow(max(1.0 - abs(dot(n, V)), 0.0001), 2.1);

        vec3 belly = mix(vInstColor, vec3(0.96, 0.99, 1.0), 0.65);
        vec3 back = mix(vInstColor, vec3(0.75, 0.92, 0.98), 0.45);
        vec3 col = mix(back, belly, smoothstep(-0.35, 0.55, n.y)) * (0.78 + 0.42 * ndl);
        col += vec3(0.86, 0.97, 1.0) * rim * 0.52;

        // Bright caudal fin accent
        float tailHighlight = smoothstep(-0.12, -0.36, vAlong);
        col = mix(col, vec3(0.98, 1.0, 1.0), tailHighlight * 0.45);

        float caust = evalCaustics(vWorldPos.xz, t);
        col += vec3(0.32, 0.72, 0.82) * caust * 0.24;

        // Preserve luminous silver-white readability against dark left arch
        vec3 scatter = applyBeerLambert(col, vWorldPos, cameraPosition);
        vec3 finalCol = mix(col, scatter, 0.35);
        gl_FragColor = vec4(finalCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 10. Submerged Cedar & Oak Shipwreck Timber Material (plank seams locked in hull local space)
 */
export function createShipwreckWoodMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;

      ${UNDERWATER_OPTICS_GLSL}

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        vec3 n = normalize(vWorldNormal);
        float ndl = dot(n, normalize(vec3(0.28, 0.90, 0.30))) * 0.5 + 0.5;
        float plankSeam = smoothstep(0.88, 0.97, abs(sin(vLocalPos.y * 28.0 + vLocalPos.z * 6.0)));
        float grainRaw = fbm3(vec2(vLocalPos.x * 2.8, vLocalPos.y * 4.5 + vLocalPos.z * 3.2));
        float grain = mix(grainRaw, floor(grainRaw * 4.5) / 4.5, 0.48);
        float mossPatch = smoothstep(0.45, 0.85, n.y) * smoothstep(0.44, 0.74, grain);

        vec3 darkOak = vec3(0.18, 0.14, 0.15);
        vec3 sunOak = vec3(0.48, 0.34, 0.25);
        vec3 mossCol = vec3(0.16, 0.46, 0.44);
        vec3 col = mix(darkOak, sunOak, clamp(ndl * 0.85 + grain * 0.28, 0.0, 1.0));
        col = mix(col, darkOak * 0.62, plankSeam * 0.45);
        col = mix(col, mossCol, mossPatch * 0.52);

        float caust = evalCaustics(vWorldPos.xz, t);
        col += vec3(0.36, 0.82, 0.90) * caust * smoothstep(0.05, 0.85, n.y) * 0.38;

        vec3 finalCol = mix(col, applyBeerLambert(col, vWorldPos, cameraPosition), 0.58);
        gl_FragColor = vec4(finalCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 11. Bioluminescent Central Water-Current Vortex Ribbon Material
 */
export function createCurrentVortexMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uIntensity: { value: 0.45 },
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
      uniform float uReducedMotion;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float pulse = 0.55 + 0.45 * sin(vUv.x * 18.8495 - t * 2.6);
        float edge = sin(vUv.y * 3.14159265);
        float alpha = edge * pulse * uIntensity;
        vec3 col = mix(vec3(0.24, 0.78, 0.96), vec3(0.90, 0.99, 1.0), pulse * 0.68);
        gl_FragColor = vec4(col * alpha, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 12. Soft Volumetric Submarine Headlamp Beam Material
 */
export function createSubHeadlampMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {},
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;

      void main() {
        float lengthFade = smoothstep(0.0, 0.95, vUv.y);
        float edgeSoft = pow(max(abs(vNormalView.z), 0.0001), 1.4);
        float alpha = lengthFade * edgeSoft * 0.42;
        vec3 col = vec3(0.68, 0.94, 1.0);
        gl_FragColor = vec4(col * alpha, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 13. Diegetic Sunlit Ascent Light-Column Shader (replaces red UI exit rings on the left)
 */
export function createAscentColumnMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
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
      uniform float uReducedMotion;
      varying vec2 vUv;

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float horiz = sin(vUv.x * 3.14159265);
        horiz = horiz * horiz;
        float vert = smoothstep(0.0, 0.20, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
        float ribbon1 = 0.5 + 0.5 * sin(vUv.x * 18.0 + vUv.y * 6.0 - t * 2.1);
        float ribbon2 = 0.5 + 0.5 * sin(vUv.x * 11.0 - vUv.y * 10.0 - t * 1.45);
        float core = exp(-pow((vUv.x - 0.5) * 4.2, 2.0));
        float streaks = pow(max(ribbon1 * ribbon2, 0.0001), 1.35);

        float alpha = horiz * vert * (0.26 + 0.36 * core + 0.30 * streaks) * 0.56;
        vec3 col = mix(vec3(0.68, 0.94, 1.0), vec3(1.0, 0.99, 0.96), core * 0.65 + streaks * 0.25);
        gl_FragColor = vec4(col * alpha, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 14. Subtle Pearl-White Diegetic Clickable Hotspot Shader (appears on anomalies after sonar detection)
 */
export function createWhiteHotspotMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uOpacity: { value: 0 },
      uHover: { value: 0 },
      uInspected: { value: 0 },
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
      uniform float uHover;
      uniform float uInspected;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.005) discard;
        float t = uReducedMotion > 0.5 ? 0.35 : uTime;
        float r = length(vUv);

        // Soft misty pearl-white translucent center glint
        float coreDot = smoothstep(0.115, 0.0, r) * (0.68 + 0.32 * uHover);

        // Thin breathing halo ring (~0.26..0.30 when uninspected, tightening gently on hover)
        float breathe = 0.5 + 0.5 * sin(t * 2.6);
        float baseRingR = mix(0.28 + 0.02 * breathe, 0.24, uHover);
        float ring = (1.0 - smoothstep(0.0, 0.032, abs(r - baseRingR))) * (0.72 + 0.28 * uHover);

        // Delicate outer ambient glint ripple before first inspection
        float ripplePhase = fract(t * 0.48);
        float rippleR = 0.26 + ripplePhase * 0.52;
        float ripple = (1.0 - smoothstep(0.0, 0.035, abs(r - rippleR))) * sin(ripplePhase * 3.14159265) * 0.14 * (1.0 - uInspected);

        // Subtle atmospheric mist halo around center
        float mist = exp(-r * r * 14.0) * (0.18 + 0.14 * uHover);

        float alpha = clamp((coreDot + ring + mist) * uOpacity + ripple * uOpacity, 0.0, 0.95);
        if (alpha < 0.004) discard;

        vec3 pearlWhite = vec3(0.95, 0.99, 1.0);
        gl_FragColor = vec4(pearlWhite * alpha, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
