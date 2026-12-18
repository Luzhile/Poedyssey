import * as THREE from 'three';

export interface PapercraftCutoutOptions {
  borderPx?: number;
  boilAmp?: number;
  boilMinY?: number;
  windmillStutter?: boolean;
  bottomCut?: number;
  curveAmp?: number;
  meshWidth?: number;
  side?: THREE.Side;
  isBackFace?: boolean;
}

const WASHI_PAPER_GLSL = /* glsl */ `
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

  // World/UV-anchored procedural washi & cotton-rag paper fibers (no screen-space swimming)
  float washiPaperGrain(vec2 p) {
    float tooth = vnoise(p * 11.5) * 0.55 + vnoise(p * 27.0) * 0.45 - 0.5;
    float fiberA = vnoise(vec2(p.x * 18.0 + p.y * 2.4, p.y * 4.5)) - 0.5;
    float fiberB = vnoise(vec2(p.x * 5.0 - p.y * 2.2, p.y * 19.0)) - 0.5;
    return tooth * 0.055 + (fiberA * 0.65 + fiberB * 0.35) * 0.042;
  }

  // Sparse woodblock/lithographic cobalt ink dot stippling
  float washiStipple(vec2 p, float density) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float rnd = hash21(cell);
    if (rnd < 1.0 - density) return 0.0;
    vec2 dotCenter = vec2(hash21(cell + 13.7), hash21(cell + 41.3)) * 0.56 + 0.22;
    float d = length(f - dotCenter);
    float radius = mix(0.09, 0.21, hash21(cell + 79.1));
    return 1.0 - smoothstep(radius - 0.05, radius + 0.05, d);
  }
`;

const CUTOUT_DISPLACE_GLSL = /* glsl */ `
  uniform float uTime;
  uniform float uReducedMotion;
  uniform float uBoilAmp;
  uniform float uBoilMinY;
  uniform float uWindmillStutter;
  uniform float uCurveAmp;
  uniform float uMeshWidth;

  void applyCutoutDisplace(inout vec3 pos, out vec3 localNormal, vec2 uv) {
    float cx = uv.x * 2.0 - 1.0;
    pos.z += (1.0 - cx * cx) * uCurveAmp;

    float t = uReducedMotion > 0.5 ? 0.0 : uTime;
    float stepT = floor(t * 9.0) / 9.0;
    float topWeight = smoothstep(uBoilMinY, 1.0, uv.y);

    float flutter = sin(uv.y * 14.0 + stepT * 7.2 + uv.x * 5.0) * uBoilAmp * topWeight;
    pos.x += flutter;
    pos.z += cos(uv.x * 11.0 - stepT * 6.4) * (uBoilAmp * 0.65) * topWeight;

    if (uWindmillStutter > 0.5) {
      float vaneZone = smoothstep(0.60, 0.92, uv.y);
      float catchPulse = smoothstep(0.35, 0.95, sin(t * 1.15)) * sin(stepT * 9.5);
      pos.x += catchPulse * 0.032 * vaneZone;
      pos.y += abs(catchPulse) * 0.018 * vaneZone;
    }

    float dzdx = -2.0 * cx * (2.0 * uCurveAmp / max(uMeshWidth, 0.25));
    localNormal = normalize(vec3(-dzdx, 0.0, 1.0));
  }
`;

const DEFAULT_SUN_DIR = new THREE.Vector3(-11, 19, 9).normalize();

/**
 * 1. Real-time Tengami / Paper Mario Cardstock Cutout Face Shader
 *    - 16-tap radial alpha dilation for #FDFDFB die-cut cotton-rag sticker border
 *    - Gentle physical X-axis paper arch bowing + 9fps discrete boiling-line micro-flutter
 *    - Wrap soft directional lighting + washi paper fiber micro-relief
 *    - Deep #0C3B8C bottom slot Contact AO + sharp crease line
 *    - Syncs material.map & alphaTest = 0.5 so Three.js r170 casts true silhouette shadows
 */
export function createPapercraftCutoutMaterial(
  texture: THREE.Texture,
  texSize: [number, number],
  options: PapercraftCutoutOptions = {}
): THREE.ShaderMaterial {
  const {
    borderPx = 8.5,
    boilAmp = 0.016,
    boilMinY = 0.45,
    windmillStutter = false,
    bottomCut = 0.04,
    curveAmp = 0.024,
    meshWidth = 1.5,
    side = THREE.FrontSide,
    isBackFace = false,
  } = options;

  const mat = new THREE.ShaderMaterial({
    side,
    uniforms: {
      uMap: { value: texture },
      uTexSize: { value: new THREE.Vector2(texSize[0], texSize[1]) },
      uBorderPx: { value: borderPx },
      uBottomCut: { value: bottomCut },
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uBoilAmp: { value: boilAmp },
      uBoilMinY: { value: boilMinY },
      uWindmillStutter: { value: windmillStutter ? 1.0 : 0.0 },
      uCurveAmp: { value: curveAmp },
      uMeshWidth: { value: meshWidth },
      uSunDir: { value: DEFAULT_SUN_DIR.clone() },
      uIsBackFace: { value: isBackFace ? 1.0 : 0.0 },
      uHovered: { value: 0 },
      uSelected: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${CUTOUT_DISPLACE_GLSL}

      void main() {
        vUv = uv;
        vec3 pos = position;
        vec3 localNormal;
        applyCutoutDisplace(pos, localNormal, uv);

        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * localNormal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec2 uTexSize;
      uniform float uBorderPx;
      uniform float uBottomCut;
      uniform vec3 uSunDir;
      uniform float uIsBackFace;
      uniform float uHovered;
      uniform float uSelected;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${WASHI_PAPER_GLSL}

      void main() {
        if (vUv.y < uBottomCut + 0.002) discard;

        vec4 center = texture2D(uMap, vUv);
        vec2 px = uBorderPx / max(uTexSize, vec2(1.0));

        float m = center.a;
        vec2 dirs[8];
        dirs[0] = vec2( 1.0,  0.0);
        dirs[1] = vec2(-1.0,  0.0);
        dirs[2] = vec2( 0.0,  1.0);
        dirs[3] = vec2( 0.0, -1.0);
        dirs[4] = vec2( 0.7071,  0.7071);
        dirs[5] = vec2(-0.7071,  0.7071);
        dirs[6] = vec2( 0.7071, -0.7071);
        dirs[7] = vec2(-0.7071, -0.7071);

        for (int i = 0; i < 8; i++) {
          vec2 s1 = vUv + dirs[i] * px;
          vec2 s2 = vUv + dirs[i] * px * 0.55;
          if (s1.y >= uBottomCut) m = max(m, texture2D(uMap, s1).a);
          if (s2.y >= uBottomCut) m = max(m, texture2D(uMap, s2).a);
        }

        if (m < 0.28) discard;

        float highlight = max(uHovered, uSelected);
        vec2 fiberCoord = vUv * (uTexSize * 0.032);
        float grain = washiPaperGrain(fiberCoord);

        vec3 paperRag = vec3(0.992, 0.992, 0.984); // #FDFDFB warm cotton rag paper
        vec3 borderColor = mix(paperRag, vec3(1.0, 0.92, 0.90), highlight * 0.55);
        borderColor = clamp(borderColor + grain * 0.45, 0.0, 1.0);

        vec3 artCol = clamp(center.rgb + grain * 0.78, 0.0, 1.0);
        if (uIsBackFace > 0.5) {
          // Reverse face reads like printed ink pressed through #F3EFE6 warm backing cardstock
          artCol = mix(artCol, vec3(0.953, 0.937, 0.902), 0.36);
        }
        artCol = mix(artCol, artCol * 1.06 + vec3(0.04, 0.015, 0.015), highlight * 0.45);

        float artBlend = smoothstep(0.14, 0.68, center.a);
        vec3 baseCol = mix(borderColor, artCol, artBlend);

        // Leafthrough-inspired Wrap Lighting & subtle cotton fiber relief
        float gDx = washiPaperGrain(fiberCoord + vec2(0.14, 0.0)) - grain;
        float gDy = washiPaperGrain(fiberCoord + vec2(0.0, 0.14)) - grain;
        vec3 baseN = normalize(vWorldNormal);
        if (!gl_FrontFacing) baseN = -baseN;
        vec3 paperN = normalize(baseN + vec3(gDx * 2.2, gDy * 2.2, 0.0));

        float wrapDiff = clamp((dot(paperN, normalize(uSunDir)) + 0.55) / 1.55, 0.0, 1.0);
        vec3 lightTint = mix(vec3(0.84, 0.90, 0.98), vec3(1.03, 1.02, 0.99), wrapDiff);

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rimSheen = pow(1.0 - max(dot(paperN, viewDir), 0.0), 2.8) * 0.045;
        vec3 finalCol = clamp(baseCol * lightTint + vec3(rimSheen), 0.0, 1.0);

        // Deep #0C3B8C slot Contact AO + sharp fold seam where cardstock seats into terrace
        float contactAO = smoothstep(uBottomCut + 0.052, uBottomCut + 0.003, vUv.y);
        float slotCrease = smoothstep(uBottomCut + 0.014, uBottomCut + 0.002, vUv.y);
        finalCol = mix(finalCol, vec3(0.047, 0.231, 0.549), clamp(contactAO * 0.58 + slotCrease * 0.28, 0.0, 0.82));

        if (highlight > 0.05 && m < 0.75) {
          finalCol = mix(finalCol, vec3(0.890, 0.141, 0.078), highlight * 0.55);
        }

        gl_FragColor = vec4(finalCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  // Critical Three.js r170 shadow fix: WebGLShadowMap copies map, alphaTest & shadowSide from main material
  mat.alphaTest = 0.5;
  mat.shadowSide = THREE.DoubleSide;
  (mat as THREE.ShaderMaterial & { map?: THREE.Texture }).map = texture;

  return mat;
}

/**
 * 2. Extruded Cardstock Core Rim Material (#F3EFE6 warm rough pulp edge)
 *    - Matches exact vertex arch bowing & boiling flutter of the front/back faces
 *    - Computes 4-tap alpha silhouette edge normal for tactile side-rim lighting during ±25° orbit
 */
export function createCardstockCoreMaterial(
  texture: THREE.Texture,
  texSize: [number, number],
  options: PapercraftCutoutOptions = {}
): THREE.ShaderMaterial {
  const {
    borderPx = 8.5,
    boilAmp = 0.016,
    boilMinY = 0.45,
    windmillStutter = false,
    bottomCut = 0.04,
    curveAmp = 0.024,
    meshWidth = 1.5,
  } = options;

  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: texture },
      uTexSize: { value: new THREE.Vector2(texSize[0], texSize[1]) },
      uBorderPx: { value: borderPx },
      uBottomCut: { value: bottomCut },
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uBoilAmp: { value: boilAmp },
      uBoilMinY: { value: boilMinY },
      uWindmillStutter: { value: windmillStutter ? 1.0 : 0.0 },
      uCurveAmp: { value: curveAmp },
      uMeshWidth: { value: meshWidth },
      uSunDir: { value: DEFAULT_SUN_DIR.clone() },
      uHovered: { value: 0 },
      uSelected: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vLocalZ;

      ${CUTOUT_DISPLACE_GLSL}

      void main() {
        vUv = uv;
        vLocalZ = position.z;
        vec3 pos = position;
        vec3 unusedNormal;
        applyCutoutDisplace(pos, unusedNormal, uv);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec2 uTexSize;
      uniform float uBorderPx;
      uniform float uBottomCut;
      uniform vec3 uSunDir;
      uniform float uHovered;
      uniform float uSelected;

      varying vec2 vUv;
      varying float vLocalZ;

      ${WASHI_PAPER_GLSL}

      float sampleDilatedAlpha(vec2 uv, vec2 px) {
        if (uv.y < uBottomCut) return 0.0;
        float m = texture2D(uMap, uv).a;
        vec2 dirs[8];
        dirs[0] = vec2( 1.0,  0.0);
        dirs[1] = vec2(-1.0,  0.0);
        dirs[2] = vec2( 0.0,  1.0);
        dirs[3] = vec2( 0.0, -1.0);
        dirs[4] = vec2( 0.7071,  0.7071);
        dirs[5] = vec2(-0.7071,  0.7071);
        dirs[6] = vec2( 0.7071, -0.7071);
        dirs[7] = vec2(-0.7071, -0.7071);
        for (int i = 0; i < 8; i++) {
          vec2 s1 = uv + dirs[i] * px;
          vec2 s2 = uv + dirs[i] * px * 0.55;
          if (s1.y >= uBottomCut) m = max(m, texture2D(uMap, s1).a);
          if (s2.y >= uBottomCut) m = max(m, texture2D(uMap, s2).a);
        }
        return m;
      }

      void main() {
        if (vUv.y < uBottomCut + 0.002) discard;

        vec2 px = uBorderPx / max(uTexSize, vec2(1.0));
        float m = sampleDilatedAlpha(vUv, px);
        if (m < 0.28) discard;

        // 4-tap edge gradient to compute cut-edge normal around silhouette perimeter
        vec2 stepGrad = px * 0.35;
        float aR = sampleDilatedAlpha(vUv + vec2(stepGrad.x, 0.0), px);
        float aL = sampleDilatedAlpha(vUv - vec2(stepGrad.x, 0.0), px);
        float aU = sampleDilatedAlpha(vUv + vec2(0.0, stepGrad.y), px);
        float aD = sampleDilatedAlpha(vUv - vec2(0.0, stepGrad.y), px);

        vec2 edgeXY = vec2(aL - aR, aD - aU);
        float gradLen = length(edgeXY);
        vec3 edgeNormal = gradLen > 0.005 ? normalize(vec3(edgeXY, 0.15)) : vec3(0.0, 1.0, 0.0);

        float edgeLit = clamp((dot(edgeNormal, normalize(uSunDir)) + 0.45) / 1.45, 0.0, 1.0);
        float plyWave = (vnoise(vec2(vLocalZ * 185.0, vUv.y * 42.0)) - 0.5) * 0.06;
        float pulpTooth = washiPaperGrain(vUv * (uTexSize * 0.04) + vec2(vLocalZ * 26.0, 0.0));

        vec3 coreLit = vec3(1.000, 0.992, 0.973);   // #FFFDF8 sunlit cut edge
        vec3 coreBase = vec3(0.953, 0.937, 0.902);  // #F3EFE6 warm rough cream paper core
        vec3 coreShadow = vec3(0.790, 0.798, 0.828); // Cool sky bounce pulp shadow

        vec3 col = mix(coreShadow, coreBase, smoothstep(0.08, 0.58, edgeLit));
        col = mix(col, coreLit, smoothstep(0.62, 0.96, edgeLit));
        col = clamp(col + plyWave + pulpTooth * 0.9, 0.0, 1.0);

        float contactAO = smoothstep(uBottomCut + 0.052, uBottomCut + 0.003, vUv.y);
        col = mix(col, vec3(0.047, 0.231, 0.549), contactAO * 0.62);

        float highlight = max(uHovered, uSelected);
        if (highlight > 0.05) {
          col = mix(col, vec3(0.890, 0.141, 0.078), highlight * 0.35);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 3. Unified Washi Cardstock Limestone Shader (matches 2.5D cutout rag paper & ink texture)
 *    - Upward terraces (N.y > 0.62) use cotton-rag white #FDFDFB + washi grain + sparse cobalt stippling
 *    - Bevel creases highlight folded cardstock rim with #7CC4EE sky mist & ink fold accent
 *    - Steep cliff walls use #197AD6 / #0E57B5 cobalt with fwidth-crisp #0B3C8D vertical hatching + stipple tooth
 */
export function createIslandLimestoneMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: DEFAULT_SUN_DIR.clone() },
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
      uniform vec3 uSunDir;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${WASHI_PAPER_GLSL}

      void main() {
        vec3 n = normalize(vWorldNormal);
        vec3 sunDir = normalize(uSunDir);

        vec2 deckCoord = vWorldPos.xz * 2.4 + vec2(vWorldPos.y * 0.85, -vWorldPos.y * 0.65);
        vec2 cliffCoord = vec2(vWorldPos.x * 0.85 + vWorldPos.z * 0.72, vWorldPos.y) * 2.6;
        float deckGrain = washiPaperGrain(deckCoord);
        float cliffGrain = washiPaperGrain(cliffCoord);

        vec3 ragWhite   = vec3(0.992, 0.992, 0.984); // #FDFDFB
        vec3 mistBlue   = vec3(0.486, 0.769, 0.933); // #7CC4EE
        vec3 cobaltLit  = vec3(0.098, 0.478, 0.840); // #197AD6
        vec3 cobaltMid  = vec3(0.055, 0.340, 0.710); // #0E57B5
        vec3 ultraInk   = vec3(0.043, 0.235, 0.553); // #0B3C8D
        vec3 stippleCol = vec3(0.086, 0.408, 0.769); // #1668C4

        vec3 col;
        if (n.y > 0.62) {
          // Sunlit cotton-rag white terrace deck with unified washi grain + sparse cobalt stippling
          float wrap = clamp((dot(n, sunDir) + 0.65) / 1.65, 0.0, 1.0);
          col = ragWhite * mix(vec3(0.95, 0.97, 1.0), vec3(1.0), wrap);
          col = clamp(col + deckGrain * 0.88, 0.0, 1.0);

          float rimProximity = smoothstep(0.86, 0.62, n.y);
          float stippleDensity = mix(0.06, 0.22, rimProximity);
          float dots = washiStipple(deckCoord * 4.8, stippleDensity);
          col = mix(col, stippleCol, dots * mix(0.18, 0.34, rimProximity));
        } else if (n.y > 0.36) {
          // Origami bevel crease with sky mist, paper fiber, and crisp fold line
          float foldT = smoothstep(0.36, 0.62, n.y);
          col = mix(cobaltLit, mistBlue, foldT);
          float creaseLine = 1.0 - smoothstep(0.0, 0.055, abs(n.y - 0.58));
          col = mix(col, ragWhite, creaseLine * 0.45);
          float edgeInk = 1.0 - smoothstep(0.0, 0.035, abs(n.y - 0.38));
          col = mix(col, ultraInk, edgeInk * 0.38);

          float bevelDots = washiStipple(deckCoord * 5.2, 0.24);
          col = mix(col, ultraInk, bevelDots * 0.28);
          col = clamp(col + deckGrain * 0.75, 0.0, 1.0);
        } else {
          // Woodblock cobalt cliffs with crisp vertical hand-inked striations & fiber tooth breaks
          float ndl = dot(n, sunDir);
          col = mix(cobaltMid, cobaltLit, smoothstep(-0.22, 0.32, ndl));

          float warp = vnoise(vWorldPos.xy * 1.45 + vec2(vWorldPos.z * 0.9, 0.0)) * 1.5;
          float hatchCoord = (vWorldPos.x * 0.82 + vWorldPos.z * 0.58) * 3.8 + warp;
          float fw = max(fwidth(hatchCoord), 1e-4);
          float dist = abs(fract(hatchCoord) - 0.5);
          float vStroke = 1.0 - smoothstep(0.0, 1.45 * fw, dist);
          float fiberBreak = smoothstep(-0.025, 0.02, cliffGrain);

          float shadeWeight = smoothstep(0.35, -0.35, ndl);
          col = mix(col, ultraInk, vStroke * fiberBreak * (0.42 + 0.48 * shadeWeight));

          float cliffDots = washiStipple(cliffCoord * 5.4, 0.14 + shadeWeight * 0.18);
          col = mix(col, ultraInk, cliffDots * (0.28 + shadeWeight * 0.22));
          col = clamp(col + cliffGrain * 0.85, 0.0, 1.0);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 4. Unified Washi Cardstock Wooden Pier Material
 */
export function createPierWoodMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {},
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
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${WASHI_PAPER_GLSL}

      void main() {
        vec3 n = normalize(vWorldNormal);
        vec3 ragWhite  = vec3(0.975, 0.985, 0.992);
        vec3 mistBlue  = vec3(0.545, 0.788, 0.941);
        vec3 cobalt    = vec3(0.098, 0.478, 0.840);
        vec3 ink       = vec3(0.043, 0.235, 0.553);

        vec2 pierCoord = vWorldPos.xz * 3.0 + vec2(vWorldPos.y * 1.2, 0.0);
        float grain = washiPaperGrain(pierCoord);
        vec3 col = n.y > 0.6 ? mix(mistBlue, ragWhite, 0.68) : cobalt;
        float grainLine = 1.0 - smoothstep(0.0, 0.09, abs(fract(vWorldPos.z * 3.5 + vWorldPos.x * 1.4) - 0.5));
        col = mix(col, ink, grainLine * 0.35);

        float dots = washiStipple(pierCoord * 5.0, 0.14);
        col = mix(col, ink, dots * 0.24);
        col = clamp(col + grain * 0.75, 0.0, 1.0);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 5. Silhouette-Accurate Shadow Depth Material (paired with material.map + alphaTest = 0.5)
 */
export function createCutoutDepthMaterial(texture: THREE.Texture): THREE.MeshDepthMaterial {
  return new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: texture,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });
}

/**
 * 6. Localized Dry-Brush Vertical Gouache Wind Curtain
 */
export function createIslandWindCurtainMaterial(): THREE.ShaderMaterial {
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

      float dryBrushFbm(vec2 p) {
        float v = 0.0;
        float a = 0.58;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = p * vec2(2.05, 1.92) + vec2(7.3, 13.1);
          a *= 0.46;
        }
        return v;
      }

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : floor(uTime * 9.0) / 9.0;

        float n1 = dryBrushFbm(vec2(vUv.x * 46.0, vUv.y * 1.35 - t * 0.42));
        float n2 = dryBrushFbm(vec2(vUv.x * 22.0 + 7.3, vUv.y * 2.10 - t * 0.30));
        float bristle = smoothstep(0.51, 0.72, n1 * 0.65 + n2 * 0.38);

        float vFeather = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.22, vUv.y);
        float flankMask = smoothstep(0.20, 0.72, abs(sin(vUv.x * 6.2831853)));
        float alpha = bristle * vFeather * mix(0.28, 0.82, flankMask) * 0.62;
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(vec3(0.95, 0.98, 1.0) * alpha, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
