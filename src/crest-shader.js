// PLATE II · LIVE DUAL-WAVE SPLIT-CREST WEBGL ENGINE (THREE.JS)
// Replaces static split-crest image with TWO independently surging, living Sumi-e waves:
//   - Left half (|0> NO) and Right half (|1> YES) churn with opposing organic ink displacement.
//   - As the visitor scrolls through Plate II (uScroll 0..1), the two waves physically PART APART
//     opening a luminous white meridian corridor while Prussian indigo energy shimmers at both crests!
//   - Off-screen paused via IntersectionObserver; 0 rAF under prefers-reduced-motion.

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
  uniform vec2 uPointer;
  uniform vec2 uResolution;
  uniform vec2 uImageSize;
  varying vec2 vUv;

  vec2 fitUv(vec2 uv, vec2 res, vec2 img) {
    float rRatio = res.x / max(res.y, 1.0);
    float iRatio = img.x / max(img.y, 1.0);
    vec2 outUv = uv;
    if (rRatio > iRatio) {
      float scale = rRatio / iRatio;
      outUv.x = (uv.x - 0.5) * scale + 0.5;
    } else {
      float scale = iRatio / rRatio;
      outUv.x = (uv.x - 0.5) / scale + 0.5;
    }
    return outUv;
  }

  void main() {
    vec3 galleryWhite = vec3(0.9804, 0.9804, 0.9804);
    vec2 uv = fitUv(vUv, uResolution, uImageSize);

    // Determine which wave side: -1.0 = left (|0> NO), +1.0 = right (|1> YES)
    float side = uv.x < 0.5 ? -1.0 : 1.0;
    float distCenter = abs(uv.x - 0.5);

    // Scroll-driven parting of the two waves!
    // At scroll 0.0 -> waves press closer together; as scroll reaches 0.5..1.0 -> they heave dramatically apart
    float partShift = (uScroll - 0.35) * 0.085;
    vec2 shiftedUv = vec2(uv.x - side * partShift, uv.y);

    // Keep clean central white meridian corridor razor-pure
    float corridorHalf = 0.012 + max(0.0, uScroll - 0.25) * 0.022;
    if (distCenter < corridorHalf || shiftedUv.x < 0.002 || shiftedUv.x > 0.998 || shiftedUv.y < 0.002 || shiftedUv.y > 0.998) {
      // Luminous antique gold energy glow hugging the exact center meridian
      float glow = exp(-distCenter * 180.0) * (0.28 + 0.35 * sin(uTime * 2.2 + uv.y * 8.0) * 0.5 + 0.2);
      gl_FragColor = vec4(mix(galleryWhite, vec3(0.776, 0.608, 0.267), glow * 0.38), 1.0);
      return;
    }

    vec4 base = texture2D(uTex, shiftedUv);
    float luma = dot(base.rgb, vec3(0.299, 0.587, 0.114));
    float ink = smoothstep(0.91, 0.16, luma);

    // Opposing surging fluid wave currents on left vs right crest!
    float t = uTime * 0.95;
    float flowX = sin(shiftedUv.y * 9.0 + side * t * 1.15) * 0.0075 * ink
                + cos(shiftedUv.x * 14.0 - t * 1.3) * 0.0035 * ink;
    float flowY = cos(shiftedUv.x * 10.0 * side + t * 0.9) * 0.0068 * ink
                + sin(shiftedUv.y * 12.0 - t) * 0.0025 * ink;

    // Gentle pointer push
    vec2 ptr = uPointer * 0.01 * (0.2 + ink * 0.8);
    vec2 finalUv = clamp(shiftedUv + vec2(flowX, flowY) + ptr, 0.002, 0.998);

    // Prevent sampling across the split center seam
    if (side < 0.0) finalUv.x = min(finalUv.x, 0.485);
    else finalUv.x = max(finalUv.x, 0.515);

    // Optical depth-of-field sweep (Postshor-inspired blur-in -> calm sharp center pause -> blur-out)
    float edgeBlurIn = 1.0 - smoothstep(0.06, 0.28, uScroll);
    float edgeBlurOut = smoothstep(0.72, 0.96, uScroll);
    float dofRadius = (edgeBlurIn + edgeBlurOut) * 0.0052;
    vec3 col = texture2D(uTex, finalUv).rgb;
    if (dofRadius > 0.0004) {
      vec3 s1 = texture2D(uTex, clamp(finalUv + vec2(dofRadius, dofRadius * 0.6), 0.002, 0.998)).rgb;
      vec3 s2 = texture2D(uTex, clamp(finalUv - vec2(dofRadius, dofRadius * 0.6), 0.002, 0.998)).rgb;
      vec3 s3 = texture2D(uTex, clamp(finalUv + vec2(-dofRadius * 0.7, dofRadius), 0.002, 0.998)).rgb;
      vec3 s4 = texture2D(uTex, clamp(finalUv + vec2(dofRadius * 0.7, -dofRadius), 0.002, 0.998)).rgb;
      col = mix(col, (col * 0.36 + (s1 + s2 + s3 + s4) * 0.16), 0.85);
    }

    // Subtle antique gold shimmer on the inner curling tips facing the meridian
    float innerCrest = smoothstep(0.32, 0.04, distCenter) * ink;
    float shimmer = (0.5 + 0.5 * sin(uTime * 1.8 + uv.y * 10.0)) * innerCrest;
    col = mix(col, vec3(0.776, 0.608, 0.267), shimmer * (0.42 + uScroll * 0.14));

    float edgeFade = smoothstep(0.0, 0.035, uv.x) * smoothstep(1.0, 0.965, uv.x);
    col = mix(galleryWhite, min(col, galleryWhite), edgeFade);

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function initSplitCrestShader({ canvas, sectionEl, fallbackImg }) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !canvas) {
    return { setScroll() {} };
  }

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, alpha: false, antialias: false, powerPreference: 'low-power' });
  } catch {
    return { setScroll() {} };
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0xfafafa, 1);

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const uniforms = {
    uTex: { value: null },
    uTime: { value: 0 },
    uScroll: { value: 0.35 },
    uPointer: { value: new Vector2(0, 0) },
    uResolution: { value: new Vector2(1440, 800) },
    uImageSize: { value: new Vector2(1600, 900) },
  };

  scene.add(
    new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms })
    )
  );

  let targetScroll = 0.35;
  let scrollVel = 0;
  let ptrX = 0;
  let ptrY = 0;
  let visible = false;
  let ready = false;
  let rafId = 0;
  let last = 0;

  const isMobile = window.innerWidth < 768;
  new TextureLoader().load(isMobile ? '/img/split-crest-sm.webp' : '/img/split-crest.webp', (tex) => {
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
    const r = canvas.parentElement.getBoundingClientRect();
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
    { threshold: 0.01 }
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
      uniforms.uTime.value += Math.min(dt, 64) * 0.001 * (1 + scrollVel * 1.6);
      uniforms.uScroll.value += (targetScroll - uniforms.uScroll.value) * 0.1;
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
      scrollVel = v;
    },
  };
}
