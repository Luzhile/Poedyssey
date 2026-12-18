import * as THREE from 'three';
import { makeColor } from '../../theme/palette';

/**
 * 3-Tone Painterly Gouache Vermilion Material (light / mid / deep shadow + subtle sky rim)
 * Designed to pair cleanly with the Anisotropic Kuwahara & Moebius Cross-Hatch composer.
 */
export function createToonVermilionMaterial(
  lightDir = new THREE.Vector3(0.6, 0.85, 0.5)
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uColorHighlight: { value: new THREE.Color('#F43E28') },
      uColorMid: { value: makeColor('vermilion') },
      uColorDark: { value: new THREE.Color('#8A140E') },
      uSkyRim: { value: makeColor('mist') },
      uLightDir: { value: lightDir.clone().normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;

      void main() {
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorHighlight;
      uniform vec3 uColorMid;
      uniform vec3 uColorDark;
      uniform vec3 uSkyRim;
      uniform vec3 uLightDir;

      varying vec3 vWorldNormal;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;

      void main() {
        vec3 n = normalize(vWorldNormal);
        float ndl = dot(n, normalize(uLightDir));

        // 3-tone gouache step bands for painterly hull & sail volume
        vec3 col = uColorMid;
        if (ndl > 0.42) {
          col = mix(uColorMid, uColorHighlight, smoothstep(0.42, 0.72, ndl));
        } else if (ndl < -0.05) {
          col = mix(uColorMid, uColorDark, smoothstep(-0.05, -0.45, ndl));
        }

        // Subtle cool sea-sky rim along grazing silhouette edges
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - max(dot(normalize(vViewNormal), viewDir), 0.0), 3.0);
        float skyBounce = smoothstep(0.35, 0.85, max(n.y, 0.0)) * 0.14;
        col = mix(col, uSkyRim, skyBounce * (1.0 - smoothstep(0.2, 0.7, ndl)) + fresnel * 0.04);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
