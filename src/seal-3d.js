// UNBOUNDED FULL-VIEWPORT 3D HOROLOGICAL MERIDIAN YIN-YANG SEAL (GLB)
// Floats freely across the full 100vw x 100vh protocol stage with zero frame/box/clipping.
// Uses RoomEnvironment PMREM IBL studio reflections, brushed-metal grain bump,
// counter-rotating dual gimbal rings & filigree core cages, and soft contact shadow.
// Updates section data-seal-focus ('wide' | 'meridian' | 'core') so surrounding text avoids the seal as it expands.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

function createBrushedGrainTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const tone = 112 + ((Math.sin(y * 1.9) * 14 + Math.cos(y * 0.7) * 12) | 0);
    ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createContactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  g.addColorStop(0.0, 'rgba(14, 14, 16, 0.24)');
  g.addColorStop(0.55, 'rgba(14, 14, 16, 0.08)');
  g.addColorStop(1.0, 'rgba(14, 14, 16, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

const STEP_STATES = [
  {
    focus: 'wide',
    camPos: new THREE.Vector3(0.0, 2.24, 4.55),
    camLook: new THREE.Vector3(0.0, 0.02, 0.0),
    sealPos: new THREE.Vector3(0.98, 0.34, 0.0),
    sealScale: 0.94,
  },
  {
    focus: 'meridian',
    camPos: new THREE.Vector3(1.75, 1.56, 3.85),
    camLook: new THREE.Vector3(0.04, 0.02, 0.0),
    sealPos: new THREE.Vector3(0.86, 0.30, 0.0),
    sealScale: 1.08,
  },
  {
    focus: 'core',
    camPos: new THREE.Vector3(0.22, 1.48, 3.32),
    camLook: new THREE.Vector3(0.0, 0.02, 0.0),
    sealPos: new THREE.Vector3(0.64, 0.24, 0.0),
    sealScale: 1.24,
  },
  {
    focus: 'meridian',
    camPos: new THREE.Vector3(-1.62, 1.58, 3.78),
    camLook: new THREE.Vector3(-0.04, 0.02, 0.0),
    sealPos: new THREE.Vector3(0.84, 0.30, 0.0),
    sealScale: 1.12,
  },
  {
    focus: 'wide',
    camPos: new THREE.Vector3(0.32, 2.48, 4.30),
    camLook: new THREE.Vector3(0.0, 0.02, 0.0),
    sealPos: new THREE.Vector3(0.94, 0.34, 0.0),
    sealScale: 0.98,
  },
];

const PRESET_TO_STEP = {
  wide: 0,
  meridian: 1,
  core: 2,
};

export function initSeal3D({ canvas, sectionEl }) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const angleEl = document.getElementById('sealAngleReadout');
  const camBtns = document.querySelectorAll('[data-seal-cam]');
  const noop = {
    setStep() {},
    setReceipt() {},
    setCameraPreset() {},
    resize() {},
  };
  if (!canvas) return noop;

  let renderer = null;
  let scene = null;
  let camera = null;
  let sealGroup = null;
  let gimbalOuter = null;
  let gimbalInner = null;
  let coreCageA = null;
  let coreCageB = null;
  let modelLoaded = false;
  let isVisible = false;
  let targetRotY = 0;
  let currentStep = 0;
  let activeFocus = 'wide';
  let ptrTilt = { x: 0, y: 0, tx: 0, ty: 0 };
  let rafId = 0;

  const targetCamPos = STEP_STATES[0].camPos.clone();
  const targetCamLook = STEP_STATES[0].camLook.clone();
  const targetSealPos = STEP_STATES[0].sealPos.clone();
  let targetSealScale = STEP_STATES[0].sealScale;

  function applyState(stateIdx) {
    const idx = Math.max(0, Math.min(4, Number(stateIdx) || 0));
    const st = STEP_STATES[idx];
    activeFocus = st.focus;
    if (sectionEl) {
      sectionEl.dataset.sealFocus = activeFocus;
    }

    const rect = canvas.getBoundingClientRect();
    const isPortrait = rect.width > 0 && rect.height > 0 ? rect.width / rect.height < 1.12 : window.innerWidth < 1024;

    if (isPortrait) {
      targetCamPos.set(st.camPos.x * 0.2, 2.38, 4.95);
      targetCamLook.set(0.0, 0.04, 0.0);
      targetSealPos.set(0.0, 0.06, 0.0);
      targetSealScale = activeFocus === 'core' ? 0.90 : 0.80;
    } else {
      targetCamPos.copy(st.camPos);
      targetCamLook.copy(st.camLook);
      targetSealPos.copy(st.sealPos);
      targetSealScale = st.sealScale;
    }

    camBtns.forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-seal-cam') === activeFocus));
  }

  function setupThree() {
    if (renderer) return;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      renderer = null;
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;

    scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 1.18;
    pmrem.dispose();

    camera = new THREE.PerspectiveCamera(34, 1.6, 0.1, 35);
    camera.position.copy(targetCamPos);
    camera.lookAt(targetCamLook);

    scene.add(new THREE.AmbientLight(0xfaf8f2, 0.45));
    scene.add(new THREE.HemisphereLight(0xffffff, 0x3b342b, 0.58));

    const key = new THREE.DirectionalLight(0xfff9ee, 2.45);
    key.position.set(2.8, 4.4, 3.2);
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xf4f2eb, 1.15);
    fill.position.set(-2.6, 2.4, 3.6);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0xd4af5a, 1.9);
    rim.position.set(-2.4, 1.2, -3.2);
    scene.add(rim);

    sealGroup = new THREE.Group();
    scene.add(sealGroup);

    // Contact shadow moves directly beneath the Seal inside sealGroup so it stays aligned when panning
    const shadowGeo = new THREE.PlaneGeometry(2.7, 2.7);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.34,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI * 0.5;
    shadowMesh.position.y = -0.36;
    sealGroup.add(shadowMesh);

    const brushMap = createBrushedGrainTexture();
    const loader = new GLTFLoader();
    loader.load('/models/sayyn-seal-v5.glb', (gltf) => {
      gltf.scene.rotation.x = 0.24;
      gltf.scene.traverse((obj) => {
        if (obj.name === 'GimbalOuter') gimbalOuter = obj;
        else if (obj.name === 'GimbalInner') gimbalInner = obj;
        else if (obj.name === 'CoreCageA') coreCageA = obj;
        else if (obj.name === 'CoreCageB') coreCageB = obj;
        if (obj.isMesh && obj.material && obj.material.metalness > 0.5) {
          obj.material.bumpMap = brushMap;
          obj.material.bumpScale = 0.0025;
          obj.material.needsUpdate = true;
        }
      });
      sealGroup.add(gltf.scene);
      applyState(currentStep);
      sealGroup.position.copy(targetSealPos);
      sealGroup.scale.setScalar(targetSealScale);
      modelLoaded = true;
      renderOnce();
      if (!reducedMotion && isVisible && !rafId) {
        rafId = requestAnimationFrame(loop);
      }
    });
  }

  function renderOnce() {
    if (!renderer || !scene || !camera) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (w > 0 && h > 0) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    renderer.render(scene, camera);
  }

  if (!reducedMotion && window.matchMedia('(pointer: fine)').matches && sectionEl) {
    sectionEl.addEventListener(
      'pointermove',
      (e) => {
        const r = sectionEl.getBoundingClientRect();
        ptrTilt.tx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 0.24;
        ptrTilt.ty = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 0.14;
      },
      { passive: true }
    );
    sectionEl.addEventListener('pointerleave', () => {
      ptrTilt.tx = 0;
      ptrTilt.ty = 0;
    });
  }

  function loop(now) {
    if (reducedMotion || !isVisible || document.hidden) {
      rafId = 0;
      return;
    }
    const sec = now * 0.001;
    ptrTilt.x += (ptrTilt.tx - ptrTilt.x) * 0.08;
    ptrTilt.y += (ptrTilt.ty - ptrTilt.y) * 0.08;

    if (sealGroup) {
      const idleSpin = Math.sin(sec * 0.65) * 0.06;
      sealGroup.rotation.y += ((targetRotY + idleSpin + ptrTilt.x) - sealGroup.rotation.y) * 0.08;
      sealGroup.rotation.x += (ptrTilt.y - sealGroup.rotation.x) * 0.08;
      sealGroup.position.x += (targetSealPos.x - sealGroup.position.x) * 0.08;
      sealGroup.position.y += ((targetSealPos.y + Math.sin(sec * 1.1) * 0.025) - sealGroup.position.y) * 0.08;
      sealGroup.position.z += (targetSealPos.z - sealGroup.position.z) * 0.08;
      const nextS = sealGroup.scale.x + (targetSealScale - sealGroup.scale.x) * 0.08;
      sealGroup.scale.setScalar(nextS);
    }

    if (gimbalOuter) gimbalOuter.rotation.z = sec * 0.14;
    if (gimbalInner) gimbalInner.rotation.z = -sec * 0.20;
    if (coreCageA) coreCageA.rotation.y = sec * 0.36;
    if (coreCageB) coreCageB.rotation.x = -sec * 0.30;

    if (camera) {
      camera.position.lerp(targetCamPos, 0.08);
      camera.lookAt(targetCamLook);
    }

    renderOnce();
    rafId = requestAnimationFrame(loop);
  }

  const obs = new IntersectionObserver(
    (entries) => {
      isVisible = Boolean(entries[0]?.isIntersecting);
      if (isVisible) {
        setupThree();
        applyState(currentStep);
        renderOnce();
        if (!reducedMotion && modelLoaded && !rafId) {
          rafId = requestAnimationFrame(loop);
        }
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
    { threshold: 0.01 }
  );
  obs.observe(sectionEl || canvas);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && isVisible && !reducedMotion && modelLoaded && !rafId) {
      rafId = requestAnimationFrame(loop);
    }
  });

  window.addEventListener(
    'resize',
    () => {
      applyState(currentStep);
      if (isVisible) renderOnce();
    },
    { passive: true }
  );

  camBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.getAttribute('data-seal-cam') || 'wide';
      currentStep = PRESET_TO_STEP[preset] ?? 0;
      applyState(currentStep);
      if (reducedMotion && camera && sealGroup) {
        sealGroup.position.copy(targetSealPos);
        sealGroup.scale.setScalar(targetSealScale);
        camera.position.copy(targetCamPos);
        camera.lookAt(targetCamLook);
        renderOnce();
      }
    });
  });

  return {
    setStep(stepIdx) {
      currentStep = Math.max(0, Math.min(4, Number(stepIdx) || 0));
      applyState(currentStep);
      if (reducedMotion && camera && sealGroup) {
        sealGroup.position.copy(targetSealPos);
        sealGroup.scale.setScalar(targetSealScale);
        camera.position.copy(targetCamPos);
        camera.lookAt(targetCamLook);
        renderOnce();
      }
    },
    setReceipt(receipt) {
      const val = Number(receipt?.rawUint16 ?? 0);
      targetRotY = (val / 65535) * Math.PI * 2;
      if (angleEl) {
        const deg = Math.round((val / 65535) * 360);
        angleEl.textContent = `${receipt?.rawHex || '0x0000'} · ${deg}° MERIDIAN`;
      }
      if (reducedMotion && sealGroup) {
        sealGroup.rotation.y = targetRotY;
        renderOnce();
      }
    },
    resize: renderOnce,
  };
}
