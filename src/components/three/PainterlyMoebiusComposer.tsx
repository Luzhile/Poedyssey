import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGameStore } from '../../store/useGameStore';
import {
  createAnisotropicKuwaharaMaterial,
  createMoebiusCompositeMaterial,
  createStructureTensorMaterial,
} from '../../shaders/PainterlyMoebiusShaders';

export type ComposerMode = 'surface' | 'underwater' | 'composing';

interface PainterlyMoebiusComposerProps {
  mode: ComposerMode;
  painterlyBlend?: number;
  hatchStrength?: number;
  outlineStrength?: number;
  mistStrengthRef?: React.MutableRefObject<number>;
  mistNear?: number;
  mistFar?: number;
}

const MODE_CONFIG: Record<
  ComposerMode,
  {
    modeId: number;
    painterlyBlend: number;
    hatchStrength: number;
    outlineStrength: number;
    brushScale: number;
    skipSky: number;
    outlineColor: string;
    hatchColor: string;
  }
> = {
  surface: {
    modeId: 0.0,
    painterlyBlend: 0.9,
    hatchStrength: 0.38,
    outlineStrength: 0.84,
    brushScale: 1.85,
    skipSky: 1.0,
    outlineColor: '#0A2A66',
    hatchColor: '#0B357A',
  },
  underwater: {
    modeId: 1.0,
    painterlyBlend: 0.94,
    hatchStrength: 0.22,
    outlineStrength: 0.78,
    brushScale: 2.35,
    skipSky: 0.0,
    outlineColor: '#041C38',
    hatchColor: '#03152E',
  },
  composing: {
    modeId: 2.0,
    painterlyBlend: 0.45,
    hatchStrength: 0.14,
    outlineStrength: 0.55,
    brushScale: 1.85,
    skipSky: 1.0,
    outlineColor: '#093C96',
    hatchColor: '#093C96',
  },
};

/**
 * 4-Pass Maxime Heckel Painterly (Structure Tensor + 8-Sector Anisotropic Kuwahara)
 * + Moebius Post-Processing (Depth & Normal Sobel Wobbly Outlines + Cross-Hatching).
 *
 * Uses priority=1 on useFrame so R3F delegates final framebuffer rendering to this composer.
 */
export function PainterlyMoebiusComposer({
  mode,
  painterlyBlend,
  hatchStrength,
  outlineStrength,
  mistStrengthRef,
  mistNear = 36.0,
  mistFar = 86.0,
}: PainterlyMoebiusComposerProps) {
  const { gl, scene, camera, size } = useThree();
  const reducedMotion = useGameStore((s) => s.settings.reducedMotion);
  const cfg = MODE_CONFIG[mode];

  const useHalfFloat = useMemo(() => {
    return gl.capabilities.isWebGL2 && Boolean(gl.extensions.get('EXT_color_buffer_half_float'));
  }, [gl]);

  const resources = useMemo(() => {
    const dpr = Math.min(gl.getPixelRatio(), 2);
    const w = Math.max(1, Math.floor(size.width * dpr));
    const h = Math.max(1, Math.floor(size.height * dpr));

    const depthTex = new THREE.DepthTexture(w, h);
    depthTex.format = THREE.DepthFormat;
    depthTex.type = gl.capabilities.isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType;
    depthTex.minFilter = THREE.NearestFilter;
    depthTex.magFilter = THREE.NearestFilter;

    const beautyRT = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: depthTex,
    });

    const normalRT = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });

    const tensorRT = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    });

    const kuwaharaRT = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    });

    const normalMaterial = new THREE.MeshNormalMaterial();
    const tensorMat = createStructureTensorMaterial(useHalfFloat);
    const kuwaharaMat = createAnisotropicKuwaharaMaterial();
    const compositeMat = createMoebiusCompositeMaterial();

    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const quadMesh = new THREE.Mesh(quadGeo, tensorMat);
    quadMesh.frustumCulled = false;

    const postScene = new THREE.Scene();
    postScene.add(quadMesh);

    const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    return {
      depthTex,
      beautyRT,
      normalRT,
      tensorRT,
      kuwaharaRT,
      normalMaterial,
      tensorMat,
      kuwaharaMat,
      compositeMat,
      quadGeo,
      quadMesh,
      postScene,
      postCamera,
    };
  }, [gl, useHalfFloat]); // eslint-disable-line react-hooks/exhaustive-deps

  // Resize targets whenever viewport or DPR changes
  useEffect(() => {
    const dpr = Math.min(gl.getPixelRatio(), 2);
    const w = Math.max(1, Math.floor(size.width * dpr));
    const h = Math.max(1, Math.floor(size.height * dpr));

    resources.beautyRT.setSize(w, h);
    resources.normalRT.setSize(w, h);
    resources.tensorRT.setSize(w, h);
    resources.kuwaharaRT.setSize(w, h);

    resources.tensorMat.uniforms.uResolution.value.set(w, h);
    resources.kuwaharaMat.uniforms.uResolution.value.set(w, h);
    resources.compositeMat.uniforms.uResolution.value.set(w, h);
  }, [gl, size.width, size.height, resources]);

  // Sync mode parameters without recreating render targets
  useEffect(() => {
    resources.kuwaharaMat.uniforms.uTensorSigned.value = useHalfFloat ? 1.0 : 0.0;
    resources.kuwaharaMat.uniforms.uPainterlyBlend.value = painterlyBlend ?? cfg.painterlyBlend;
    resources.kuwaharaMat.uniforms.uSkipSky.value = cfg.skipSky;
    resources.kuwaharaMat.uniforms.uMode.value = cfg.modeId;
    resources.kuwaharaMat.uniforms.uBrushScale.value = cfg.brushScale;

    resources.compositeMat.uniforms.uMode.value = cfg.modeId;
    resources.compositeMat.uniforms.uHatchStrength.value = hatchStrength ?? cfg.hatchStrength;
    resources.compositeMat.uniforms.uOutlineStrength.value = outlineStrength ?? cfg.outlineStrength;
    resources.compositeMat.uniforms.uOutlineColor.value.set(cfg.outlineColor);
    resources.compositeMat.uniforms.uHatchColor.value.set(cfg.hatchColor);
    resources.compositeMat.uniforms.uMistNear.value = mistNear;
    resources.compositeMat.uniforms.uMistFar.value = mistFar;
  }, [cfg, painterlyBlend, hatchStrength, outlineStrength, mistNear, mistFar, useHalfFloat, resources]);

  // Dispose GPU allocations cleanly on unmount
  useEffect(() => {
    return () => {
      resources.depthTex.dispose();
      resources.beautyRT.dispose();
      resources.normalRT.dispose();
      resources.tensorRT.dispose();
      resources.kuwaharaRT.dispose();
      resources.normalMaterial.dispose();
      resources.tensorMat.dispose();
      resources.kuwaharaMat.dispose();
      resources.compositeMat.dispose();
      resources.quadGeo.dispose();
    };
  }, [resources]);

  const savedClearColorRef = useRef(new THREE.Color());
  const hiddenSkipObjectsRef = useRef<Array<{ obj: THREE.Object3D; visible: boolean }>>([]);
  const swappedNormalMatsRef = useRef<Array<{ mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }>>([]);

  useFrame((state) => {
    const oldTarget = gl.getRenderTarget();
    const oldAutoClear = gl.autoClear;
    const oldClearAlpha = gl.getClearAlpha();
    gl.getClearColor(savedClearColorRef.current);

    gl.autoClear = true;

    // Pass 0a: Beauty + Depth pass
    gl.setRenderTarget(resources.beautyRT);
    gl.clear();
    gl.render(scene, camera);

    // Pass 0b: View-Space Normal pass (supports custom displaced normal materials & hides skipNormalPass helpers)
    const hidden = hiddenSkipObjectsRef.current;
    const swapped = swappedNormalMatsRef.current;
    hidden.length = 0;
    swapped.length = 0;

    scene.traverse((obj) => {
      if (obj.userData?.skipNormalPass && obj.visible) {
        hidden.push({ obj, visible: obj.visible });
        obj.visible = false;
        return;
      }
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.visible) {
        swapped.push({ mesh, material: mesh.material });
        mesh.material = (mesh.userData?.customNormalMaterial as THREE.Material | undefined) ?? resources.normalMaterial;
      }
    });

    gl.setRenderTarget(resources.normalRT);
    gl.setClearColor(0x8080ff, 1.0);
    gl.clear();
    gl.render(scene, camera);

    for (let i = 0; i < swapped.length; i++) {
      swapped[i].mesh.material = swapped[i].material;
    }
    for (let i = 0; i < hidden.length; i++) {
      hidden[i].obj.visible = hidden[i].visible;
    }
    swapped.length = 0;
    hidden.length = 0;
    gl.setClearColor(savedClearColorRef.current, oldClearAlpha);

    // Pass 1: Structure Tensor
    resources.tensorMat.uniforms.tDiffuse.value = resources.beautyRT.texture;
    resources.quadMesh.material = resources.tensorMat;
    gl.setRenderTarget(resources.tensorRT);
    gl.clear();
    gl.render(resources.postScene, resources.postCamera);

    // Pass 2: 8-Sector Anisotropic Kuwahara
    resources.kuwaharaMat.uniforms.tDiffuse.value = resources.beautyRT.texture;
    resources.kuwaharaMat.uniforms.tTensor.value = resources.tensorRT.texture;
    resources.kuwaharaMat.uniforms.tDepth.value = resources.beautyRT.depthTexture;
    resources.kuwaharaMat.uniforms.uMode.value = cfg.modeId;
    resources.kuwaharaMat.uniforms.uBrushScale.value = cfg.brushScale;
    resources.quadMesh.material = resources.kuwaharaMat;
    gl.setRenderTarget(resources.kuwaharaRT);
    gl.clear();
    gl.render(resources.postScene, resources.postCamera);

    // Pass 3: Moebius Composite to Screen (or target canvas)
    const persp = camera as THREE.PerspectiveCamera;
    resources.compositeMat.uniforms.tKuwahara.value = resources.kuwaharaRT.texture;
    resources.compositeMat.uniforms.tBeauty.value = resources.beautyRT.texture;
    resources.compositeMat.uniforms.tNormal.value = resources.normalRT.texture;
    resources.compositeMat.uniforms.tDepth.value = resources.beautyRT.depthTexture;
    resources.compositeMat.uniforms.uCameraNear.value = persp.near ?? 0.1;
    resources.compositeMat.uniforms.uCameraFar.value = persp.far ?? 300.0;
    resources.compositeMat.uniforms.uTime.value = state.clock.elapsedTime;
    resources.compositeMat.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;
    resources.compositeMat.uniforms.uMistStrength.value = mistStrengthRef ? mistStrengthRef.current : 0.0;

    resources.quadMesh.material = resources.compositeMat;
    gl.setRenderTarget(oldTarget);
    gl.clear();
    gl.render(resources.postScene, resources.postCamera);

    gl.autoClear = oldAutoClear;
  }, 1);

  return null;
}
