import * as THREE from 'three';
import { makeColor } from '../theme/palette';

/**
 * Bathymetric Topographic Contour + Hillshading + Impasto Gouache Shader
 * Combines Made-by-Evan `fwidth` screen-space AA isolines, linad3d/contourlines
 * hypsometric depth strata + hillshading + every-5th major contour index hierarchy,
 * Godot anti-moire distance gating, and deep abyssal Z-fog.
 */
export function createUnderwaterTerrainMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uAbyss: { value: makeColor('abyss') },
      uAbyssLight: { value: makeColor('abyssLight') },
      uPaper: { value: makeColor('paper') },
      uMist: { value: makeColor('mist') },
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
      uniform vec3 uAbyss;
      uniform vec3 uAbyssLight;
      uniform vec3 uPaper;
      uniform vec3 uMist;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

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

      float rockFbm(vec2 p) {
        float v = 0.0;
        float a = 0.55;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = rot * p * 2.04 + vec2(9.2, 5.7);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 n = normalize(vWorldNormal);
        vec3 lightDir = normalize(vec3(-0.48, 0.78, 0.42));
        float hill = clamp(dot(n, lightDir), -1.0, 1.0);

        // Hypsometric bathymetry strata across depth (linad3d/contourlines style)
        float h = vWorldPos.y;
        vec3 colTrench   = vec3(0.016, 0.094, 0.243); // #04183E
        vec3 colMidBasin = vec3(0.031, 0.161, 0.384); // #082962
        vec3 colBathyal  = vec3(0.051, 0.243, 0.518); // #0D3E84
        vec3 colShelf    = vec3(0.086, 0.361, 0.659); // #165CA8
        vec3 colRim      = vec3(0.169, 0.494, 0.788); // #2B7EC9
        vec3 colShadow   = vec3(0.012, 0.071, 0.188); // #031230

        vec3 col = colTrench;
        col = mix(col, colMidBasin, smoothstep(-4.8, -3.2, h));
        col = mix(col, colBathyal,  smoothstep(-2.0, -0.4, h));
        col = mix(col, colShelf,    smoothstep(1.2, 3.2, h));

        // Impasto mineral brushwork variation & 3D terrain hillshading
        float mineral = rockFbm(vWorldPos.xy * 0.48 + vec2(vWorldPos.z * 0.25, 0.0));
        float hillShade = clamp(hill * 0.72 + (mineral - 0.5) * 0.28, -1.0, 1.0);
        col = mix(col, colShadow, smoothstep(-0.05, -0.58, hillShade) * 0.82);
        col = mix(col, colRim,    smoothstep(0.28, 0.75, hillShade) * 0.68);

        // Made-by-Evan fwidth AA bathymetry contours hugging real 3D terrain elevation
        float zElev = vWorldPos.y;
        float coordMinor = zElev / 0.45;
        float fwMinor = max(fwidth(coordMinor), 1e-4);
        float dMinor = abs(fract(coordMinor - 0.5) - 0.5) / fwMinor;
        float lineMinor = (1.0 - smoothstep(0.0, 1.15, dMinor)) * smoothstep(0.70, 0.25, fwMinor);

        // Every 5th major bathymetry index contour
        float coordMajor = zElev / 2.25;
        float fwMajor = max(fwidth(coordMajor), 1e-4);
        float dMajor = abs(fract(coordMajor - 0.5) - 0.5) / fwMajor;
        float lineMajor = (1.0 - smoothstep(0.0, 1.55, dMajor)) * smoothstep(0.85, 0.30, fwMajor);

        vec3 minorColor = vec3(0.420, 0.722, 0.910); // #6BB8E8
        vec3 majorColor = vec3(0.949, 0.976, 1.000); // #F2F9FF

        // Exponential abyssal Z-depth fog receding into background seamounts
        float abyssFog = smoothstep(-2.0, -9.5, vWorldPos.z);
        col = mix(col, minorColor, clamp(lineMinor * 0.44 * (1.0 - abyssFog * 0.6), 0.0, 1.0));
        col = mix(col, majorColor, clamp(lineMajor * 0.90 * (1.0 - abyssFog * 0.45), 0.0, 1.0));
        col = mix(col, uAbyss, abyssFog * 0.78);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Smooth full-height deep-water gradient backdrop with upper-left sunlit radiance,
 * eliminating flat horizontal background seams.
 */
export function createAbyssBackdropMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#0B3B82') },
      uMidColor: { value: new THREE.Color('#062458') },
      uBotColor: { value: new THREE.Color('#04183E') },
      uGlowColor: { value: new THREE.Color('#185BA6') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uBotColor;
      uniform vec3 uGlowColor;
      varying vec2 vUv;

      void main() {
        vec3 col = mix(uBotColor, uMidColor, smoothstep(0.08, 0.58, vUv.y));
        col = mix(col, uTopColor, smoothstep(0.55, 0.98, vUv.y));
        // Subtle sunlit radiance near upper-left waterline
        float glow = exp(-pow((vUv.x - 0.25) / 0.34, 2.0)) * smoothstep(0.35, 0.95, vUv.y);
        col = mix(col, uGlowColor, glow * 0.35);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Diagonal volumetric god-ray beam descending from upper-left waterline.
 */
export function createGodRayMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uAbyssLight: { value: makeColor('abyssLight') },
      uMist: { value: makeColor('mist') },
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
      uniform vec3 uAbyssLight;
      uniform vec3 uMist;
      varying vec2 vUv;

      void main() {
        float t = uReducedMotion > 0.5 ? 0.0 : uTime;
        float xFade = sin(vUv.x * 3.14159265);
        xFade = pow(max(xFade, 0.0), 1.8);
        float yFade = smoothstep(0.0, 0.78, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
        float pulse = 0.85 + 0.15 * sin(t * 0.8 + vUv.x * 4.0);
        float alpha = xFade * yFade * 0.22 * pulse;
        vec3 col = mix(uAbyssLight, uMist, vUv.y * 0.28);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createSonarRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uProgress: { value: 0 },
      uMaxRadius: { value: 3.8 },
      uVermilion: { value: makeColor('vermilion') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vLocalPos;

      void main() {
        vLocalPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform float uMaxRadius;
      uniform vec3 uVermilion;

      varying vec2 vLocalPos;

      void main() {
        if (uProgress <= 0.001 || uProgress >= 1.0) discard;
        float r = length(vLocalPos);
        float head = uProgress * uMaxRadius;
        float angle = atan(vLocalPos.y, vLocalPos.x);
        float lifeFade = smoothstep(0.0, 0.08, uProgress) * (1.0 - uProgress * 0.86);

        // 1 crisp leading vermilion wavefront
        float dLead = abs(r - head);
        float leadDash = smoothstep(0.08, 0.32, fract(angle * 4.46));
        float leadRing = (1.0 - smoothstep(0.015, 0.065, dLead)) * (0.45 + 0.55 * leadDash);

        // 2 gossamer trailing pale-aqua acoustic echo ripples
        float echoAlpha = 0.0;
        for (int i = 1; i <= 2; i++) {
          float ringR = head - float(i) * 0.68;
          if (ringR > 0.15) {
            float d = abs(r - ringR);
            float dash = smoothstep(0.15, 0.45, fract(angle * 3.82 + float(i) * 0.37));
            float ring = (1.0 - smoothstep(0.01, 0.055, d)) * dash;
            echoAlpha += ring * (0.48 - float(i) * 0.15);
          }
        }

        vec3 leadCol = uVermilion * leadRing * 0.85;
        vec3 echoCol = vec3(0.65, 0.93, 1.0) * echoAlpha;
        float totalAlpha = clamp((leadRing * 0.72 + echoAlpha) * lifeFade, 0.0, 0.88);
        if (totalAlpha < 0.01) discard;

        gl_FragColor = vec4((leadCol + echoCol) * lifeFade, totalAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
