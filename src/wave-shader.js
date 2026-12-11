// PLATE I · FULL UN-ZOOMED 100vh LIVING SUMI-E WAVE + 3D INK MIST ENGINE
// Preserves the ENTIRE un-cropped painting composition (giant crashing wave AND tiny solitary figure
// standing in open gallery white below) — zero awkward zooming — while making every brushstroke
// breathe, surge, react to typing, and collapse with a dramatic shockwave & stillness freeze.

import {
  BufferAttribute,
  BufferGeometry,
  LinearFilter,
  Mesh,
  NormalBlending,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  Texture,
  TextureLoader,
  Vector2,
  WebGLRenderer,
} from 'three';

const BG_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BG_FRAG = `
  precision mediump float;
  uniform sampler2D uTex;
  uniform float uTime;
  uniform float uTurbulence;
  uniform float uCollapse;
  uniform float uShock;
  uniform float uShockStrength;
  uniform float uScroll;
  uniform vec2 uPointer;
  uniform vec2 uResolution;
  uniform vec2 uImageSize;
  varying vec2 vUv;

  // Un-zoomed full panoramic framing on pure #FAFAFA gallery canvas:
  // Shows the ENTIRE wave arch AND the tiny lone figure below with zero clipping!
  vec2 unzoomedUv(vec2 uv, vec2 res, vec2 img) {
    float rRatio = res.x / max(res.y, 1.0);
    float iRatio = img.x / max(img.y, 1.0);
    vec2 outUv = uv;

    if (rRatio >= iRatio) {
      // Wide desktop: fit full height (100% un-cropped top to bottom), seamless #FAFAFA margins left/right
      // Shift gently right (+0.05) on desktop so top-left white sky opens wide for quiet headline
      float scale = rRatio / iRatio;
      outUv.x = (uv.x - 0.54) * scale + 0.5;
      outUv.y = (uv.y - 0.02) / 0.96;
    } else {
      // Portrait/narrow: fit cleanly showing full wave crest & solitary figure
      float scale = iRatio / rRatio;
      outUv.x = (uv.x - 0.5) * mix(1.0, 1.0 / scale, 0.42) + 0.5;
      outUv.y = (uv.y - 0.14) / 0.84;
    }
    return outUv;
  }

  void main() {
    vec2 uv = unzoomedUv(vUv, uResolution, uImageSize);
    uv.y -= uScroll * 0.085;
    vec3 galleryWhite = vec3(0.9804, 0.9804, 0.9804);

    if (uv.x < 0.002 || uv.x > 0.998 || uv.y < 0.002 || uv.y > 0.998) {
      gl_FragColor = vec4(galleryWhite, 1.0);
      return;
    }

    vec4 baseSample = texture2D(uTex, uv);
    float luma = dot(baseSample.rgb, vec3(0.299, 0.587, 0.114));
    float inkMask = smoothstep(0.90, 0.14, luma);

    // Protect the tiny solitary figure standing at bottom-center (~0.5, 0.14) so it remains crisp & grounded
    float figureZone = 1.0 - smoothstep(0.035, 0.13, length((uv - vec2(0.5, 0.13)) * vec2(1.4, 1.0)));
    float live = 1.0 - uCollapse;
    float w = inkMask * (1.0 - figureZone * 0.95) * live;

    // Dramatic multi-layered liquid sumi-e wave surge (clearly alive, graceful & cinematic!)
    float t = uTime * (0.78 + uTurbulence * 1.25 + uScroll * 0.22);
    float crestBias = smoothstep(0.18, 0.85, uv.y);
    float dx =
      sin(uv.y * 7.5 + uv.x * 4.0 + t) * 0.0068 * crestBias +
      cos(uv.x * 13.5 - uv.y * 6.0 - t * 1.45) * 0.0036;
    float dy =
      cos(uv.x * 8.5 + t * 0.95) * 0.0052 * crestBias +
      sin(uv.y * 11.0 - t * 1.1) * 0.0022;

    // Radial Collapse shockwave ripple
    vec2 fromCenter = vUv - vec2(0.5, 0.52);
    float dist = length(fromCenter);
    float ring = sin((dist - uShock * 1.15) * 32.0)
      * exp(-abs(dist - uShock * 1.15) * 9.0)
      * step(0.01, uShock) * (1.0 - uShock);
    vec2 shockOffset = normalize(fromCenter + vec2(0.0001)) * ring * 0.022 * uShockStrength;

    // Smooth atmospheric pointer depth parallax
    vec2 ptr = uPointer * 0.012 * (0.15 + inkMask * 0.85) * (1.0 - figureZone * 0.7) * live;
    vec2 displaced = uv + vec2(dx, dy) * (1.0 + uTurbulence * 2.4) * w + ptr + shockOffset;

    if (displaced.x < 0.002 || displaced.x > 0.998 || displaced.y < 0.002 || displaced.y > 0.998) {
      gl_FragColor = vec4(galleryWhite, 1.0);
      return;
    }

    vec3 col = texture2D(uTex, displaced).rgb;

    // Subtle antique gold superposition ghost split along surging crests when typing / shocking
    float splitAmt = (uTurbulence * 0.0085 + ring * 0.014 * uShockStrength) * (0.25 + inkMask * 0.75);
    if (abs(splitAmt) > 0.0006) {
      vec2 echoUv = clamp(displaced + vec2(splitAmt, 0.0), 0.002, 0.998);
      float echoLuma = dot(texture2D(uTex, echoUv).rgb, vec3(0.333));
      float edge = clamp(luma - echoLuma, 0.0, 1.0);
      col = mix(col, vec3(0.776, 0.608, 0.267), edge * 0.62);
    }

    // Softly feather painting outer edges into seamless #FAFAFA
    float edgeFade =
      smoothstep(0.0, 0.04, uv.x) * smoothstep(1.0, 0.96, uv.x) *
      smoothstep(0.0, 0.03, uv.y) * smoothstep(1.0, 0.97, uv.y);
    col = mix(galleryWhite, min(col, galleryWhite), edgeFade);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const PT_VERT = `
  attribute float aSize;
  attribute float aSeed;
  attribute float aIndigo;
  uniform float uTime;
  uniform float uTurbulence;
  uniform float uCollapse;
  uniform float uScroll;
  uniform float uDpr;
  uniform vec2 uPointer;
  varying float vAlpha;
  varying float vIndigo;

  void main() {
    vec3 p = position;
    float live = 1.0 - uCollapse;
    float t = uTime * (0.42 + uTurbulence * 0.95) + aSeed * 6.2831;

    p.x += sin(t * 0.85 + p.y * 0.7) * (0.34 + uTurbulence * 0.5) * live + uPointer.x * (0.3 + aSeed * 0.4) * live;
    p.y += mod(uTime * (0.11 + aSeed * 0.09) * (1.0 + uTurbulence * 1.4) * live + aSeed * 4.6, 4.8) - 2.4 + uScroll * 1.15;
    p.z += cos(t * 0.65) * 0.22 * live;
    p.xy = mix(p.xy, vec2(p.x * 0.82, p.y * 0.42), uCollapse * 0.5);

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = aSize * uDpr * (4.4 / max(1.0, -mvPos.z));
    vAlpha = (0.18 + aSeed * 0.42) * (1.0 - uCollapse * 0.4);
    vIndigo = aIndigo;
  }
`;

const PT_FRAG = `
  precision mediump float;
  varying float vAlpha;
  varying float vIndigo;

  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float soft = smoothstep(0.5, 0.06, d);
    vec3 col = mix(vec3(0.04, 0.04, 0.05), vec3(0.776, 0.608, 0.267), vIndigo);
    gl_FragColor = vec4(col, soft * vAlpha);
  }
`;

export function initHeroWaveShader({ canvas, stageEl, fallbackImg, paused = false }) {
  const noopCtrl = {
    ready: Promise.resolve(),
    setPaused() {},
    setCalmMode() {},
    setInputEnergy() {},
    setScrollVelocity() {},
    setScroll() {},
    triggerCollapse() {},
    resetWave() {},
  };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !canvas) {
    return noopCtrl;
  }

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, alpha: false, antialias: false, powerPreference: 'high-performance' });
  } catch {
    return noopCtrl;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0xfafafa, 1);
  renderer.autoClear = false;

  const bgScene = new Scene();
  const bgCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const bgUniforms = {
    uTex: { value: null },
    uTime: { value: 0 },
    uTurbulence: { value: 0.22 },
    uCollapse: { value: 0.0 },
    uShock: { value: 0.0 },
    uShockStrength: { value: 1.0 },
    uScroll: { value: 0.0 },
    uPointer: { value: new Vector2(0, 0) },
    uResolution: { value: new Vector2(1440, 900) },
    uImageSize: { value: new Vector2(1600, 900) },
  };

  bgScene.add(
    new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        vertexShader: BG_VERT,
        fragmentShader: BG_FRAG,
        uniforms: bgUniforms,
        depthWrite: false,
        depthTest: false,
      })
    )
  );

  // 3D Floating Sumi-e ink spray & indigo droplets
  const ptScene = new Scene();
  const ptCamera = new PerspectiveCamera(48, 16 / 9, 0.1, 20);
  ptCamera.position.z = 5;

  const isMobile = window.innerWidth < 768;
  const count = isMobile ? 60 : 155;
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const seeds = new Float32Array(count);
  const indigos = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3 + 0] = (Math.random() - 0.5) * 10.0;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 4.8;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 2.8;
    sizes[i] = 2.4 + Math.random() * 6.8;
    seeds[i] = Math.random();
    indigos[i] = Math.random() < 0.16 ? 1.0 : 0.0;
  }

  const ptGeo = new BufferGeometry();
  ptGeo.setAttribute('position', new BufferAttribute(positions, 3));
  ptGeo.setAttribute('aSize', new BufferAttribute(sizes, 1));
  ptGeo.setAttribute('aSeed', new BufferAttribute(seeds, 1));
  ptGeo.setAttribute('aIndigo', new BufferAttribute(indigos, 1));

  ptScene.add(
    new Points(
      ptGeo,
      new ShaderMaterial({
        vertexShader: PT_VERT,
        fragmentShader: PT_FRAG,
        uniforms: {
          uTime: bgUniforms.uTime,
          uTurbulence: bgUniforms.uTurbulence,
          uCollapse: bgUniforms.uCollapse,
          uScroll: bgUniforms.uScroll,
          uDpr: { value: dpr },
          uPointer: bgUniforms.uPointer,
        },
        transparent: true,
        depthWrite: false,
        blending: NormalBlending,
      })
    )
  );

  let targetTurb = 0.22;
  let calmFactor = 1.0;
  let scrollBoost = 0.0;
  let targetScroll = 0.0;
  let targetCollapse = 0.0;
  let collapseFreezeTimer = 0;
  let collapseReleaseTimer = 0;
  let shockActive = false;
  let shockStart = 0;
  let shockDur = 950;
  let ptrTargetX = 0;
  let ptrTargetY = 0;
  let inView = true;
  let ready = false;
  let isPaused = Boolean(paused);
  let rafId = 0;
  let lastFrame = 0;
  let resolveReady;
  const readyPromise = new Promise((resolve) => {
    resolveReady = resolve;
  });

  const src = isMobile ? '/img/wave-hero-sm.webp' : '/img/wave-hero.webp';
  const onTextureReady = (tex) => {
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.generateMipmaps = false;
    bgUniforms.uTex.value = tex;
    if (tex.image?.width && tex.image?.height) {
      bgUniforms.uImageSize.value.set(tex.image.width, tex.image.height);
    }
    renderer.compile(bgScene, bgCamera);
    renderer.compile(ptScene, ptCamera);
    ready = true;
    canvas.classList.add('ready');
    if (fallbackImg) fallbackImg.classList.add('shader-active');
    resize();
    renderFrame();
    resolveReady?.();
    if (!isPaused) startLoop();
  };

  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  const decodeTex = typeof img.decode === 'function' ? img.decode() : Promise.reject(new Error('no-decode'));
  decodeTex
    .then(() => {
      const tex = new Texture(img);
      tex.needsUpdate = true;
      onTextureReady(tex);
    })
    .catch(() => {
      new TextureLoader().load(
        src,
        onTextureReady,
        undefined,
        () => resolveReady?.()
      );
    });

  function resize() {
    if (!stageEl) return;
    const r = stageEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    renderer.setSize(w, h, false);
    bgUniforms.uResolution.value.set(w, h);
    ptCamera.aspect = w / h;
    ptCamera.updateProjectionMatrix();
  }

  function renderFrame() {
    renderer.clear();
    renderer.render(bgScene, bgCamera);
    renderer.clearDepth();
    renderer.render(ptScene, ptCamera);
  }

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!inView) return;
      ptrTargetX = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      ptrTargetY = (e.clientY / Math.max(window.innerHeight, 1) - 0.5) * -2;
    },
    { passive: true }
  );

  const io = new IntersectionObserver(
    (entries) => {
      const wasInView = inView;
      inView = entries[0]?.isIntersecting ?? true;
      if (inView && ready) {
        // When returning to Hero after reading a collapse receipt, always re-awaken the wave
        if (!wasInView && targetCollapse > 0.01) {
          clearTimeout(collapseFreezeTimer);
          clearTimeout(collapseReleaseTimer);
          targetCollapse = 0.0;
          targetTurb = 0.22;
        }
        startLoop();
      }
    },
    { threshold: 0.01 }
  );
  if (stageEl) io.observe(stageEl);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && inView && ready) startLoop();
  });

  function startLoop() {
    if (rafId || isPaused) return;
    lastFrame = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function tick(now) {
    if (!inView || document.hidden || !ready || isPaused) {
      rafId = 0;
      return;
    }
    const dt = now - lastFrame;
    if (dt >= 22) {
      lastFrame = now;
      bgUniforms.uTime.value += Math.min(dt, 64) * 0.001;
      bgUniforms.uTurbulence.value += (targetTurb + scrollBoost * 0.55 - bgUniforms.uTurbulence.value) * 0.09;
      bgUniforms.uCollapse.value += (targetCollapse - bgUniforms.uCollapse.value) * 0.12;
      bgUniforms.uScroll.value += (targetScroll - bgUniforms.uScroll.value) * 0.12;
      bgUniforms.uPointer.value.x += (ptrTargetX - bgUniforms.uPointer.value.x) * 0.06;
      bgUniforms.uPointer.value.y += (ptrTargetY - bgUniforms.uPointer.value.y) * 0.06;

      if (shockActive) {
        const p = (now - shockStart) / shockDur;
        if (p >= 1) {
          bgUniforms.uShock.value = 0;
          shockActive = false;
        } else {
          bgUniforms.uShock.value = p;
        }
      }
      renderFrame();
    }
    rafId = requestAnimationFrame(tick);
  }

  return {
    ready: readyPromise,
    setPaused(nextPaused) {
      isPaused = Boolean(nextPaused);
      if (!isPaused && ready && inView && !document.hidden) {
        startLoop();
      }
    },
    setCalmMode(isCalm) {
      calmFactor = isCalm ? 0.38 : 1.0;
      targetTurb = Math.min(targetTurb, 0.22 * calmFactor + 0.06);
    },
    setInputEnergy(text) {
      clearTimeout(collapseFreezeTimer);
      clearTimeout(collapseReleaseTimer);
      targetCollapse = 0.0;
      if (!text) {
        targetTurb = 0.22 * calmFactor;
        return;
      }
      let hash = 0;
      for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) & 0xffff;
      targetTurb = Math.min(1.05, (0.30 + (text.length / 65) * 0.44 + (hash % 17) * 0.014) * calmFactor);
    },
    triggerCollapse() {
      clearTimeout(collapseFreezeTimer);
      clearTimeout(collapseReleaseTimer);
      bgUniforms.uTurbulence.value = 1.25;
      bgUniforms.uShockStrength.value = 1.0;
      shockDur = 950;
      targetTurb = 0.0;
      shockActive = true;
      shockStart = performance.now();
      // Dramatic stillness beat on collapse, then gently re-awakens so Hero never stays stuck frozen
      collapseFreezeTimer = setTimeout(() => {
        targetCollapse = 1.0;
      }, 420);
      collapseReleaseTimer = setTimeout(() => {
        targetCollapse = 0.0;
        targetTurb = 0.22;
      }, 2400);
    },
    setScrollVelocity(v) {
      scrollBoost = v;
    },
    setScroll(p) {
      targetScroll = Math.max(0, Math.min(1, p));
    },
    resetWave() {
      clearTimeout(collapseFreezeTimer);
      clearTimeout(collapseReleaseTimer);
      targetCollapse = 0.0;
      targetTurb = 0.22;
      shockActive = false;
      bgUniforms.uShock.value = 0;
    },
  };
}
