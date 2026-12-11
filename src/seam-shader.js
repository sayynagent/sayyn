// WEBGL SUMI-E CAPILLARY INK-WASH DISSOLUTION & HORIZON APERTURE SEAMS (THREE.JS)
// Museum-grade, non-slop organic transition between Gallery White (#FAFAFA) and The Vacuum Abyss (#09090B):
//   - Double-domain-warped 5-octave fBm simulates liquid sumi-e ink bleeding & dissolving through washi paper.
//   - Zero cartoonish sine/wavy SVG dividers; edges mathematically lock to exact #FAFAFA and #09090B.
//   - Features authentic wet-ink capillary rims, Prussian Indigo phase-boundary shimmer, washi micro-fiber grain,
//     scroll-scrubbed aperture breathing, velocity turbulence, and interactive pointer mist eddies.
//   - Auto-pauses via IntersectionObserver when off-screen; 0 rAF under prefers-reduced-motion.

import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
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
  precision highp float;
  uniform float uTime;
  uniform float uScroll;
  uniform float uVelocity;
  uniform float uDirection; // 0.0 = Light->Dark (top), 1.0 = Dark->Light (bottom)
  uniform vec2 uPointer;
  uniform float uPointerActive;
  uniform vec2 uResolution;
  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = rot * p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 galleryWhite = vec3(0.9804, 0.9804, 0.9804); // #FAFAFA
    vec3 abyssBlack   = vec3(0.0353, 0.0353, 0.0431); // #09090B
    vec3 sumiMist     = vec3(0.155, 0.165, 0.195);
    vec3 indigoLive   = vec3(0.776, 0.608, 0.267);      // #B68B35
    vec3 indigoGlow   = vec3(0.878, 0.753, 0.439);      // #E0C070

    float aspect = uResolution.x / max(uResolution.y, 1.0);
    // Vertical coordinate normalized so 0.0 = Light side, 1.0 = Dark side
    float tVert = mix(1.0 - vUv.y, vUv.y, uDirection);

    // Subtle pointer mist eddy
    vec2 aspectUv = vec2(vUv.x * aspect, vUv.y);
    vec2 aspectPtr = vec2(uPointer.x * aspect, uPointer.y);
    vec2 toPtr = aspectUv - aspectPtr;
    float ptrDist = length(toPtr);
    vec2 eddy = normalize(toPtr + 1e-4) * exp(-ptrDist * 3.8) * 0.14 * uPointerActive;

    // Aspect-scaled coordinates for organic liquid sumi-e flow
    vec2 p = vec2((vUv.x - 0.5) * aspect * 0.82, vUv.y * 1.15) + eddy;
    float t = uTime * (0.22 + uVelocity * 0.35);

    // Double domain warping: simulates capillary fluid tendrils of sumi ink in water
    vec2 q = vec2(
      fbm(p * 1.85 + vec2(t * 0.55, -t * 0.32)),
      fbm(p * 1.85 + vec2(5.2 - t * 0.38, 1.3 + t * 0.44))
    );
    vec2 r = vec2(
      fbm(p * 2.85 + 1.55 * q + vec2(1.7 + t * 0.42, 9.2 - uScroll * 0.45)),
      fbm(p * 2.85 + 1.55 * q + vec2(8.3 - uScroll * 0.35, 2.8 - t * 0.38))
    );
    float inkField = fbm(p * 2.4 + 1.4 * r);

    // Fine capillary feathering on the boundary
    float fineGrain = noise(vec2(vUv.x * aspect * 18.0, vUv.y * 14.0) + r * 2.4);

    // Envelope strictly locks top & bottom 8% to pure #FAFAFA and #09090B (zero harsh cut!)
    float midEnv = sin(clamp(tVert, 0.0, 1.0) * 3.14159265);
    float edgeLock = smoothstep(0.03, 0.97, tVert);

    // Scroll shifts the living ink front smoothly across the threshold
    float scrollShift = (uScroll - 0.5) * 0.24 * (1.0 - 2.0 * uDirection);
    float bleed = (inkField - 0.48) * (0.72 + uVelocity * 0.22) + (fineGrain - 0.5) * 0.12;
    float density = clamp(edgeLock + (bleed + scrollShift) * midEnv, 0.0, 1.0);

    // Multi-stage painterly Sumi-e ink dilution curve
    float softInk = smoothstep(0.16, 0.84, density);
    float deepInk = smoothstep(0.42, 0.90, density);
    vec3 col = mix(galleryWhite, sumiMist, smoothstep(0.14, 0.56, density) * 0.52);
    col = mix(col, abyssBlack, deepInk);

    // Authentic sumi-e wet-ink capillary pooling edge along the exact dissolution front
    float frontBand = exp(-pow((density - 0.47) * 9.5, 2.0)) * midEnv;
    float capillary = frontBand * (0.45 + 0.55 * smoothstep(0.32, 0.78, inkField));
    col = mix(col, abyssBlack * 0.85, capillary * 0.28);

    // Prussian Indigo quantum phase refraction along the active frontier
    float phaseRibbon = exp(-pow((density - 0.51) * 14.0, 2.0)) * midEnv;
    float shimmer = 0.55 + 0.45 * sin(uTime * 1.4 + vUv.x * 7.5 + inkField * 6.0);
    vec3 phaseTint = mix(indigoLive, indigoGlow, softInk);
    col = mix(col, phaseTint, phaseRibbon * (0.28 + uVelocity * 0.22) * shimmer);

    // Optical Horizon Aperture (luminous breath parting darkness into Plate IV)
    float horizonDist = abs(vUv.y - (0.5 + (uScroll - 0.5) * 0.14));
    float horizonOpen = 0.45 + 0.55 * sin(clamp(uScroll, 0.0, 1.0) * 3.14159265);
    float centerFocus = exp(-pow((vUv.x - 0.5) * 2.1, 2.0));
    float slit = exp(-horizonDist * mix(115.0, 75.0, uDirection)) * centerFocus * horizonOpen;
    vec3 slitColor = mix(indigoGlow, galleryWhite, 0.55);
    col = mix(col, slitColor, slit * mix(0.24, 0.42, uDirection));

    // Delicate washi rice-paper micro-fiber grain (tactile gallery finish)
    float washi = (hash(floor(gl_FragCoord.xy * 0.75)) - 0.5) * 0.022 * midEnv;
    col += washi;

    // Final exact boundary clamp for mathematically invisible section join
    float topClamp = smoothstep(0.0, 0.075, tVert);
    float botClamp = smoothstep(0.925, 1.0, tVert);
    col = mix(galleryWhite, col, topClamp);
    col = mix(col, abyssBlack, botClamp);

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

export function initSumiSeamShader({ canvas, wrapperEl, direction = 'to-dark' }) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !canvas || !wrapperEl) {
    return { setScroll() {}, setVelocity() {} };
  }

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, alpha: false, antialias: false, powerPreference: 'low-power' });
  } catch {
    return { setScroll() {}, setVelocity() {} };
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const uniforms = {
    uTime: { value: direction === 'to-dark' ? 0.0 : 17.3 },
    uScroll: { value: 0.5 },
    uVelocity: { value: 0.0 },
    uDirection: { value: direction === 'to-dark' ? 0.0 : 1.0 },
    uPointer: { value: new Vector2(0.5, 0.5) },
    uPointerActive: { value: 0.0 },
    uResolution: { value: new Vector2(1440, 280) },
  };

  const material = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });

  scene.add(new Mesh(new PlaneGeometry(2, 2), material));

  function resize() {
    const r = wrapperEl.getBoundingClientRect();
    const w = Math.max(1, Math.floor(r.width));
    const h = Math.max(1, Math.floor(r.height));
    renderer.setSize(w, h, false);
    uniforms.uResolution.value.set(w, h);
  }
  resize();
  window.addEventListener('resize', resize, { passive: true });

  let visible = false;
  let raf = 0;
  let last = performance.now();
  let targetScroll = 0.5;
  let targetVel = 0.0;
  let targetPtrX = 0.5;
  let targetPtrY = 0.5;
  let targetPtrActive = 0.0;

  wrapperEl.addEventListener(
    'pointermove',
    (e) => {
      const r = wrapperEl.getBoundingClientRect();
      targetPtrX = (e.clientX - r.left) / Math.max(r.width, 1);
      targetPtrY = 1.0 - (e.clientY - r.top) / Math.max(r.height, 1);
      targetPtrActive = 1.0;
    },
    { passive: true }
  );
  wrapperEl.addEventListener(
    'pointerleave',
    () => {
      targetPtrActive = 0.0;
    },
    { passive: true }
  );

  function frame(now) {
    if (!visible || document.hidden) {
      raf = 0;
      return;
    }
    const dt = Math.min(0.05, (now - last) * 0.001);
    last = now;

    uniforms.uTime.value += dt;
    uniforms.uScroll.value += (targetScroll - uniforms.uScroll.value) * 0.1;
    uniforms.uVelocity.value += (targetVel - uniforms.uVelocity.value) * 0.14;
    uniforms.uPointer.value.x += (targetPtrX - uniforms.uPointer.value.x) * 0.1;
    uniforms.uPointer.value.y += (targetPtrY - uniforms.uPointer.value.y) * 0.1;
    uniforms.uPointerActive.value += (targetPtrActive - uniforms.uPointerActive.value) * 0.08;

    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  new IntersectionObserver(
    (es) => {
      visible = es[0]?.isIntersecting ?? false;
      if (visible) {
        canvas.classList.add('ready');
        if (!raf) {
          last = performance.now();
          raf = requestAnimationFrame(frame);
        }
      }
    },
    { threshold: 0.01, rootMargin: '120px 0px' }
  ).observe(wrapperEl);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && visible && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  });

  // Render 1 initial frame cleanly
  renderer.render(scene, camera);
  canvas.classList.add('ready');

  return {
    setScroll(p) {
      targetScroll = Math.max(0, Math.min(1, p));
    },
    setVelocity(v) {
      targetVel = Math.max(0, Math.min(1, v));
    },
  };
}
