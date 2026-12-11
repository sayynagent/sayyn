// PLATE III · LIVE NOCTURNAL "VACUUM ABYSS" WEBGL SHADER (THREE.JS)
// Replaces the static background painting behind #beacon with a calm, abyss-like living liquid ink current:
//   - Continuous slow drift + scroll-driven vertical & counter-horizontal parallax (zero blank edges via 1.16x cover headroom).
//   - Autonomous dual-octave organic undulation concentrated on the luminous silver-white water ridges.
//   - Subtle counter-drifting second depth layer tinted toward nocturnal Prussian Indigo (#E0C070).
//   - Concentric vacuum interference shimmer + pulse() response on beacon refresh/collapse.
//   - Paused off-screen via IntersectionObserver, paused on document.hidden, ~40fps cap, 0 WebGL/0 rAF under prefers-reduced-motion.

import {
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  TextureLoader,
  Vector2,
  WebGLRenderer,
} from 'three';

const VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAG = `
  precision mediump float;
  uniform sampler2D uTex;
  uniform float uTime;
  uniform float uScroll;
  uniform float uVelocity;
  uniform float uPulse;
  uniform vec2 uPointer;
  uniform vec2 uResolution;
  uniform vec2 uImageSize;
  varying vec2 vUv;

  vec2 coverUv(vec2 uv, vec2 res, vec2 img, float zoom) {
    float rRatio = res.x / max(res.y, 1.0);
    float iRatio = img.x / max(img.y, 1.0);
    vec2 outUv = uv - 0.5;
    if (rRatio > iRatio) {
      outUv.y /= (rRatio / iRatio);
    } else {
      outUv.x *= (rRatio / iRatio);
    }
    return (outUv / zoom) + 0.5;
  }

  void main() {
    vec3 abyssBlack = vec3(0.0353, 0.0353, 0.0431); // #09090B
    vec3 indigoGlow = vec3(0.878, 0.753, 0.439);      // #E0C070
    vec3 indigoLive = vec3(0.776, 0.608, 0.267);      // #B68B35

    vec2 baseUv = coverUv(vUv, uResolution, uImageSize, 1.22);

    // Scroll parallax + slow continuous abyssal drift
    float scrollCentered = uScroll - 0.5;
    vec2 scrollOffset = vec2(scrollCentered * 0.065, scrollCentered * 0.18);
    vec2 idleDrift = vec2(sin(uTime * 0.34) * 0.036, cos(uTime * 0.26) * 0.020);
    vec2 ptrOffset = uPointer * 0.012;
    vec2 uv = clamp(baseUv + scrollOffset + idleDrift + ptrOffset, 0.01, 0.99);

    vec4 baseSample = texture2D(uTex, uv);
    float luma = dot(baseSample.rgb, vec3(0.299, 0.587, 0.114));
    float waterMask = smoothstep(0.04, 0.36, luma);

    // Autonomous organic liquid undulation on the painted silver-white water strokes
    float t = uTime * (1.05 + uVelocity * 0.85);
    float dx = sin(uv.y * 6.5 + t * 0.92) * 0.017 + cos(uv.x * 5.0 - t * 0.68) * 0.009;
    float dy = cos(uv.x * 7.2 + t * 0.82) * 0.012 + sin(uv.y * 8.6 + uv.x * 3.6 - t * 0.62) * 0.006;
    float amp = (0.35 + 0.65 * waterMask) * (1.0 + uVelocity * 0.95 + uPulse * 0.9);
    vec2 displacedUv = clamp(uv + vec2(dx, dy) * amp, 0.005, 0.995);

    vec3 primaryCol = texture2D(uTex, displacedUv).rgb;

    // Second counter-drifting depth-parallax ink layer tinted toward nocturnal Prussian Indigo
    vec2 uv2 = clamp(
      baseUv + vec2(-sin(uTime * 0.38) * 0.048, scrollCentered * 0.09) + vec2(dx * 0.65, -dy * 0.65),
      0.005,
      0.995
    );
    float layer2Luma = dot(texture2D(uTex, uv2).rgb, vec3(0.299, 0.587, 0.114));
    float layer2Ridge = smoothstep(0.06, 0.42, layer2Luma);
    vec3 layer2Tint = mix(abyssBlack, indigoGlow * 0.78, layer2Ridge);

    vec3 col = mix(primaryCol, max(primaryCol, layer2Tint), 0.34);

    // Subtle concentric vacuum ripple phase shimmer around the painting's ripple focal zone
    float dist = length((uv - vec2(0.58, 0.48)) * vec2(1.15, 1.0));
    float wavePhase = 0.5 + 0.5 * sin(dist * 24.0 - uTime * 1.65);
    float rippleGlow = wavePhase * exp(-dist * 2.8) * (0.32 + uPulse * 0.72);
    vec3 phaseTint = mix(indigoLive, indigoGlow, 0.68);
    col = mix(col, phaseTint, rippleGlow * (0.18 + waterMask * 0.38));

    // Gentle luminance lift on silver ridges so living currents read clearly behind translucent cards
    col = abyssBlack + max(col - abyssBlack, vec3(0.0)) * (1.28 + uPulse * 0.30);

    // Seamless edge feather locking top & bottom 8% to exact #09090B
    float edgeMask = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
    col = mix(abyssBlack, col, edgeMask);

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

export function initAbyssShader({ canvas, sectionEl, fallbackImg }) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !canvas) {
    return { setScroll() {}, setScrollVelocity() {}, pulse() {} };
  }

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, alpha: false, antialias: false, powerPreference: 'low-power' });
  } catch {
    return { setScroll() {}, setScrollVelocity() {}, pulse() {} };
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x09090b, 1);

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const uniforms = {
    uTex: { value: null },
    uTime: { value: 0 },
    uScroll: { value: 0.5 },
    uVelocity: { value: 0.0 },
    uPulse: { value: 0.0 },
    uPointer: { value: new Vector2(0, 0) },
    uResolution: { value: new Vector2(1440, 900) },
    uImageSize: { value: new Vector2(1600, 900) },
  };

  scene.add(
    new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms,
        depthWrite: false,
        depthTest: false,
      })
    )
  );

  let targetScroll = 0.5;
  let targetVel = 0.0;
  let pulseEnergy = 0.0;
  let ptrX = 0;
  let ptrY = 0;
  let visible = false;
  let ready = false;
  let rafId = 0;
  let last = 0;

  const isMobile = window.innerWidth < 768;
  new TextureLoader().load(isMobile ? '/img/vacuum-abyss-sm.webp' : '/img/vacuum-abyss.webp', (tex) => {
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.generateMipmaps = false;
    uniforms.uTex.value = tex;
    if (tex.image?.width && tex.image?.height) {
      uniforms.uImageSize.value.set(tex.image.width, tex.image.height);
    }
    ready = true;
    canvas.classList.add('ready');
    if (fallbackImg) fallbackImg.classList.add('shader-active');
    resize();
    renderer.render(scene, camera);
    if (visible) start();
  });

  function resize() {
    const parent = canvas.parentElement;
    if (!parent) return;
    const r = parent.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    renderer.setSize(w, h, false);
    uniforms.uResolution.value.set(w, h);
  }

  window.addEventListener('resize', resize, { passive: true });
  sectionEl?.addEventListener(
    'pointermove',
    (e) => {
      if (!visible) return;
      const r = sectionEl.getBoundingClientRect();
      ptrX = ((e.clientX - r.left) / Math.max(r.width, 1) - 0.5) * 2;
      ptrY = ((e.clientY - r.top) / Math.max(r.height, 1) - 0.5) * -2;
    },
    { passive: true }
  );

  const io = new IntersectionObserver(
    (entries) => {
      visible = entries[0]?.isIntersecting ?? false;
      if (visible && ready) start();
    },
    { threshold: 0.01, rootMargin: '120px 0px' }
  );
  if (sectionEl) io.observe(sectionEl);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && visible && ready) start();
  });

  function start() {
    if (rafId) return;
    last = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  function loop(now) {
    if (!visible || document.hidden || !ready) {
      rafId = 0;
      return;
    }
    const dt = now - last;
    if (dt >= 24) {
      last = now;
      const step = Math.min(dt, 64) * 0.001;
      uniforms.uTime.value += step;
      uniforms.uScroll.value += (targetScroll - uniforms.uScroll.value) * 0.1;
      uniforms.uVelocity.value += (targetVel - uniforms.uVelocity.value) * 0.12;
      pulseEnergy = Math.max(0, pulseEnergy - step * 1.15);
      uniforms.uPulse.value = pulseEnergy;
      uniforms.uPointer.value.x += (ptrX - uniforms.uPointer.value.x) * 0.06;
      uniforms.uPointer.value.y += (ptrY - uniforms.uPointer.value.y) * 0.06;
      renderer.render(scene, camera);
    }
    rafId = requestAnimationFrame(loop);
  }

  return {
    setScroll(p) {
      targetScroll = Math.max(0, Math.min(1, p));
    },
    setScrollVelocity(v) {
      targetVel = Math.max(0, Math.min(1, v));
    },
    pulse() {
      pulseEnergy = 1.0;
    },
  };
}
