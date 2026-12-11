// SITE INTRO: DARK MUSEUM GALLERY ROOM ("Perlahan, terus masuk")
// Reuses & ports the 3D gallery room stage from sayyn-kitx/shader-stage/src/gallery-engine-v2.js:
// dark museum room -> framed living wave painting under overhead spotlight + Little Keeper
// silhouette -> hold (~0.7s) -> slow continuous camera push-in (~1.4s) -> cross through the frame
// plane (~0.7s) -> land seamlessly on the real hero composition underneath (~2.95s total).
// Never a gate: pointer-events-none (except skip button), skips instantly on click/tap/key,
// once per session via sessionStorage, and completely disabled under prefers-reduced-motion.

import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NormalBlending,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Texture,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function smootherstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function hermite(p0, v0, p1, v1, t0, t1, t) {
  const dt = Math.max(1e-5, t1 - t0);
  const u = clamp01((t - t0) / dt);
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * p0 + h10 * dt * v0 + h01 * p1 + h11 * dt * v1;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FULLSCREEN_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Living wave painting pass: transitions smoothly from museum canvas framing to exact hero framing
const WAVE_FRAG = `
  precision mediump float;
  uniform sampler2D uTex;
  uniform float uWavePhase;
  uniform float uTurbulence;
  uniform float uHeroBlend;
  uniform vec2 uPointer;
  uniform vec2 uResolution;
  uniform vec2 uStageRes;
  uniform vec2 uCrossScale;
  uniform float uStageTopFrac;
  uniform vec2 uImageSize;
  varying vec2 vUv;

  vec2 fitHeroUv(vec2 uv, vec2 res, vec2 img) {
    float rRatio = res.x / max(res.y, 1.0);
    float iRatio = img.x / max(img.y, 1.0);
    if (rRatio >= iRatio) {
      float scale = rRatio / iRatio;
      return vec2((uv.x - 0.5) * scale + 0.5, uv.y);
    }
    float scale = iRatio / rRatio;
    return vec2((uv.x - 0.5) * mix(1.0, 1.0 / scale, 0.36) + 0.5, (uv.y - 0.08) / 0.88);
  }

  // Exact match to wave-shader.js unzoomedUv so landing on #waveCanvas is one continuous gesture
  vec2 heroUnzoomedUv(vec2 uv, vec2 res, vec2 img) {
    float rRatio = res.x / max(res.y, 1.0);
    float iRatio = img.x / max(img.y, 1.0);
    vec2 outUv = uv;
    if (rRatio >= iRatio) {
      float scale = rRatio / iRatio;
      outUv.x = (uv.x - 0.54) * scale + 0.5;
      outUv.y = (uv.y - 0.02) / 0.96;
    } else {
      float scale = iRatio / rRatio;
      outUv.x = (uv.x - 0.5) * mix(1.0, 1.0 / scale, 0.42) + 0.5;
      outUv.y = (uv.y - 0.14) / 0.84;
    }
    return outUv;
  }

  void main() {
    vec2 museumUv = fitHeroUv(vUv, uResolution, uImageSize);

    float sx = (vUv.x - 0.5) * uCrossScale.x + 0.5;
    float syScreen = (vUv.y - 0.5) * uCrossScale.y + 0.5;
    float syStage = 1.0 - (1.0 - syScreen) / max(uStageTopFrac, 0.25);
    vec2 heroUv = heroUnzoomedUv(vec2(sx, syStage), uStageRes, uImageSize);

    vec2 uv = mix(museumUv, heroUv, uHeroBlend);
    vec3 galleryWhite = vec3(0.9804, 0.9804, 0.9804);

    if (uv.x < 0.002 || uv.x > 0.998 || uv.y < 0.002 || uv.y > 0.998) {
      gl_FragColor = vec4(galleryWhite, 1.0);
      return;
    }

    vec4 baseSample = texture2D(uTex, uv);
    float luma = dot(baseSample.rgb, vec3(0.299, 0.587, 0.114));
    float inkMask = smoothstep(0.90, 0.14, luma);

    // Protect the tiny solitary figure inside the painting
    float figureZone = 1.0 - smoothstep(0.035, 0.13, length((uv - vec2(0.5, 0.13)) * vec2(1.4, 1.0)));
    float w = inkMask * (1.0 - figureZone * 0.95);

    float t = uWavePhase;
    float crestBias = smoothstep(0.18, 0.85, uv.y);
    float dx =
      sin(uv.y * 7.5 + uv.x * 4.0 + t) * 0.0068 * crestBias +
      cos(uv.x * 13.5 - uv.y * 6.0 - t * 1.45) * 0.0036;
    float dy =
      cos(uv.x * 8.5 + t * 0.95) * 0.0052 * crestBias +
      sin(uv.y * 11.0 - t * 1.1) * 0.0022;

    vec2 ptr = uPointer * 0.012 * (0.15 + inkMask * 0.85) * (1.0 - figureZone * 0.7);
    vec2 displaced = uv + vec2(dx, dy) * (1.0 + uTurbulence * 2.4) * w + ptr;

    if (displaced.x < 0.002 || displaced.x > 0.998 || displaced.y < 0.002 || displaced.y > 0.998) {
      gl_FragColor = vec4(galleryWhite, 1.0);
      return;
    }

    vec3 col = texture2D(uTex, displaced).rgb;

    float splitAmt = (uTurbulence * 0.0085) * (0.25 + inkMask * 0.75);
    if (abs(splitAmt) > 0.0006) {
      vec2 echoUv = clamp(displaced + vec2(splitAmt, 0.0), 0.002, 0.998);
      float echoLuma = dot(texture2D(uTex, echoUv).rgb, vec3(0.333));
      float edge = clamp(luma - echoLuma, 0.0, 1.0);
      col = mix(col, vec3(0.776, 0.608, 0.267), edge * 0.62);
    }

    float edgeFade =
      smoothstep(0.0, mix(0.025, 0.04, uHeroBlend), uv.x) * smoothstep(1.0, mix(0.975, 0.96, uHeroBlend), uv.x) *
      smoothstep(0.0, mix(0.022, 0.03, uHeroBlend), uv.y) * smoothstep(1.0, mix(0.978, 0.97, uHeroBlend), uv.y);
    col = mix(galleryWhite, min(col, galleryWhite), edgeFade);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// Common GLSL dithering & noise helpers ported from gallery-engine-v2.js
const GALLERY_GLSL_COMMON = `
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float triDither(vec2 fragCoord) {
    float n1 = hash12(fragCoord);
    float n2 = hash12(fragCoord + vec2(17.13, 31.71));
    return (n1 + n2 - 1.0) * (0.85 / 255.0);
  }
`;

const ROOM_VERT = `
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const BACK_WALL_FRAG = `
  precision highp float;
  uniform float uLightIntensity;
  uniform float uPaintingY;
  uniform vec2 uFrameHalf;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  ${GALLERY_GLSL_COMMON}

  void main() {
    float grain = valueNoise(vWorldPos.xy * 6.5) * 0.55 + valueNoise(vWorldPos.xy * 21.0) * 0.45;
    vec3 baseCol = vec3(0.022, 0.025, 0.032) + (grain - 0.5) * 0.008;

    vec2 spotDelta = vec2(vWorldPos.x * 0.55, (vWorldPos.y - (uPaintingY + 0.17)) * 0.46);
    float spotR = length(spotDelta);
    float spot = exp(-spotR * spotR * 1.35) * smoothstep(-1.45, 2.55, vWorldPos.y);
    float beamAngle = exp(-pow(vWorldPos.x / (0.85 + max(0.0, 2.65 - vWorldPos.y) * 0.72), 2.0) * 1.45);
    float wallLit = mix(spot, beamAngle * smoothstep(-1.35, 1.85, vWorldPos.y), 0.45);

    vec3 warmSpot = vec3(0.145, 0.150, 0.168) * wallLit * uLightIntensity;

    vec2 dFrame = abs(vWorldPos.xy - vec2(0.0, uPaintingY - 0.04)) - (uFrameHalf + vec2(0.02, 0.02));
    float frameDist = length(max(dFrame, 0.0)) + min(max(dFrame.x, dFrame.y), 0.0);
    float shadowMask = smoothstep(-0.05, 0.42, frameDist);
    float dropShadow = smoothstep(-0.08, 0.52, length(max(abs(vWorldPos.xy - vec2(0.0, uPaintingY - 0.14)) - (uFrameHalf + vec2(0.02, 0.04)), 0.0)));
    float ao = mix(0.22, 1.0, shadowMask * (0.45 + 0.55 * dropShadow));

    float baseboard = smoothstep(-1.25, -1.16, vWorldPos.y);

    vec3 col = (baseCol + warmSpot) * ao * mix(0.55, 1.0, baseboard);
    col += triDither(gl_FragCoord.xy);
    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;

const SIDE_ROOM_FRAG = `
  precision highp float;
  uniform float uLightIntensity;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  ${GALLERY_GLSL_COMMON}

  void main() {
    float grain = valueNoise(vWorldPos.xz * 4.5 + vWorldPos.y * 3.2);
    vec3 baseCol = vec3(0.015, 0.017, 0.022) + (grain - 0.5) * 0.005;

    float zProx = exp(-max(0.0, vWorldPos.z + 0.2) * 0.28);
    float spotBounce = zProx * exp(-pow((vWorldPos.y - 0.5) * 0.42, 2.0)) * 0.032 * uLightIntensity;

    float isCeiling = step(0.5, -vNormal.y);
    float fixtureDist = length(vWorldPos.xz - vec2(0.0, 0.65));
    float fixtureGlow = isCeiling * exp(-fixtureDist * fixtureDist * 6.5) * 0.09 * uLightIntensity;

    vec3 col = baseCol + vec3(spotBounce) + vec3(fixtureGlow);
    col += triDither(gl_FragCoord.xy);
    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;

const FLOOR_FRAG = `
  precision highp float;
  uniform sampler2D uPaintingTex;
  uniform float uLightIntensity;
  uniform vec3 uCamPos;
  uniform vec2 uPaintingSize;
  uniform float uPaintingY;
  varying vec3 vWorldPos;
  ${GALLERY_GLSL_COMMON}

  void main() {
    float stone = valueNoise(vWorldPos.xz * 5.2) * 0.6 + valueNoise(vWorldPos.xz * 18.0) * 0.4;
    vec3 baseCol = vec3(0.016, 0.018, 0.024) + (stone - 0.5) * 0.006;

    vec2 tile = abs(fract(vWorldPos.xz * vec2(0.5, 0.42) + 0.5) - 0.5);
    float seam = 1.0 - smoothstep(0.0, 0.008, min(tile.x, tile.y));
    baseCol *= (1.0 - seam * 0.35);

    float poolDist = length(vec2(vWorldPos.x * 0.48, (vWorldPos.z - 0.85) * 0.40));
    float floorPool = exp(-poolDist * poolDist * 1.25) * 0.072 * uLightIntensity;

    vec3 viewDir = normalize(uCamPos - vWorldPos);
    float fresnel = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 2.4);
    float reflStrength = (0.07 + 0.16 * fresnel) * uLightIntensity;

    vec3 reflDir = reflect(-viewDir, vec3(0.0, 1.0, 0.0));
    vec3 reflCol = vec3(0.0);
    if (reflDir.z < -0.01) {
      float tHit = (-0.22 - vWorldPos.z) / reflDir.z;
      if (tHit > 0.0 && tHit < 14.0) {
        vec3 hit = vWorldPos + reflDir * tHit;
        vec2 halfP = uPaintingSize * 0.5;
        vec2 pUv = vec2((hit.x + halfP.x) / uPaintingSize.x, (hit.y - (uPaintingY - halfP.y)) / uPaintingSize.y);
        if (pUv.x > 0.0 && pUv.x < 1.0 && pUv.y > 0.0 && pUv.y < 1.0) {
          float edgeSoft = smoothstep(0.0, 0.06, pUv.x) * smoothstep(1.0, 0.94, pUv.x) *
                           smoothstep(0.0, 0.08, pUv.y) * smoothstep(1.0, 0.92, pUv.y);
          vec2 blur = vec2(0.014, 0.024);
          vec3 s0 = texture2D(uPaintingTex, pUv).rgb;
          vec3 s1 = texture2D(uPaintingTex, clamp(pUv + vec2(blur.x, 0.0), 0.002, 0.998)).rgb;
          vec3 s2 = texture2D(uPaintingTex, clamp(pUv - vec2(blur.x, 0.0), 0.002, 0.998)).rgb;
          vec3 s3 = texture2D(uPaintingTex, clamp(pUv + vec2(0.0, blur.y), 0.002, 0.998)).rgb;
          vec3 s4 = texture2D(uPaintingTex, clamp(pUv - vec2(0.0, blur.y), 0.002, 0.998)).rgb;
          vec3 avgRefl = (s0 * 0.36 + (s1 + s2 + s3 + s4) * 0.16);
          float distFade = exp(-max(0.0, vWorldPos.z + 0.2) * 0.34);
          reflCol = avgRefl * reflStrength * edgeSoft * distFade;
        }
      }
    }

    vec2 kDelta = vec2((vWorldPos.x - 0.0) * 2.3, (vWorldPos.z - 0.80) * 1.45);
    float keeperShadow = 1.0 - 0.72 * exp(-dot(kDelta, kDelta) * 5.2);

    vec3 col = (baseCol + vec3(floorPool) + reflCol) * keeperShadow;
    col += triDither(gl_FragCoord.xy);
    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;

const FRAME_FRAG = `
  precision highp float;
  uniform float uLightIntensity;
  uniform vec3 uCamPos;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  ${GALLERY_GLSL_COMMON}

  void main() {
    float woodGrain = valueNoise(vWorldPos.xy * 18.0 + vWorldPos.z * 12.0);
    vec3 albedo = vec3(0.048, 0.052, 0.064) + (woodGrain - 0.5) * 0.010;

    vec3 N = normalize(vNormal);
    vec3 L = normalize(vec3(0.0, 2.55, 0.85) - vWorldPos);
    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 H = normalize(L + V);

    float diff = max(dot(N, L), 0.0);
    float spec = pow(max(dot(N, H), 0.0), 42.0) * 0.16;
    float rimTop = max(N.y, 0.0) * 0.14;

    float recessAO = smoothstep(-0.24, 0.14, vWorldPos.z);
    float ao = mix(0.38, 1.0, recessAO);

    vec3 col = albedo * (0.28 + (diff * 0.95 + rimTop) * uLightIntensity) * ao + vec3(spec * uLightIntensity);
    col += triDither(gl_FragCoord.xy);
    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;

const PAINTING_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PAINTING_FRAG = `
  precision highp float;
  uniform sampler2D uPaintingTex;
  uniform float uLightIntensity;
  uniform float uEnterProgress;
  varying vec2 vUv;
  ${GALLERY_GLSL_COMMON}

  void main() {
    vec3 texCol = texture2D(uPaintingTex, vUv).rgb;

    vec2 centerDelta = vec2((vUv.x - 0.5) * 1.15, (vUv.y - 0.56) * 1.05);
    float spotFalloff = exp(-dot(centerDelta, centerDelta) * 0.65);

    float edgeX = smoothstep(0.0, 0.045, vUv.x) * smoothstep(1.0, 0.955, vUv.x);
    float edgeY = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
    float topShadow = smoothstep(1.0, 0.89, vUv.y);
    float innerAO = mix(0.66, 1.0, edgeX * edgeY) * mix(0.84, 1.0, topShadow);

    // As the camera crosses the frame plane, museum spotlight & inner AO dissolve smoothly into pure gallery #FAFAFA
    float litRoom = uLightIntensity * (0.80 + 0.24 * spotFalloff) * innerAO;
    float lit = mix(litRoom, 1.0, uEnterProgress);
    vec3 warmPaper = mix(vec3(1.00, 0.995, 0.985), vec3(1.0), uEnterProgress);
    vec3 col = texCol * warmPaper * lit;

    col += triDither(gl_FragCoord.xy) * (1.0 - uEnterProgress);
    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;

const BEAM_VERT = `
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const BEAM_FRAG = `
  precision highp float;
  uniform float uLightIntensity;
  uniform float uEnterProgress;
  uniform vec3 uCamPos;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  ${GALLERY_GLSL_COMMON}

  void main() {
    vec3 V = normalize(uCamPos - vWorldPos);
    float edgeSoft = pow(abs(dot(normalize(vNormal), V)), 2.2);
    float verticalFade = smoothstep(0.04, 0.42, vUv.y) * smoothstep(1.0, 0.58, vUv.y);
    float wallClear = smoothstep(-0.24, 0.35, vWorldPos.z);
    float alpha = edgeSoft * verticalFade * wallClear * 0.058 * uLightIntensity * (1.0 - uEnterProgress);
    vec3 beamCol = vec3(0.84, 0.87, 0.94);
    gl_FragColor = vec4(beamCol * alpha + triDither(gl_FragCoord.xy) * 0.4 * (1.0 - uEnterProgress), 1.0);
  }
`;

const KEEPER_VERT = `
  uniform float uBreath;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 pos = position;
    float hFactor = vUv.y;
    pos.y = -0.28 + (pos.y + 0.28) * (1.0 + uBreath * 0.0055);
    pos.x *= 1.0 - uBreath * 0.0025 * hFactor;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const KEEPER_FRAG = `
  precision highp float;
  uniform sampler2D uKeeperTex;
  uniform float uTime;
  uniform float uLightIntensity;
  uniform float uEnterProgress;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uKeeperTex, vUv);

    vec2 bandCenter = vec2(0.50, 0.875);
    float inBandY = smoothstep(0.010, 0.002, abs(vUv.y - bandCenter.y));
    float inBandX = smoothstep(0.088, 0.068, abs(vUv.x - bandCenter.x));
    float headband = inBandY * inBandX * tex.a;

    float t = uTime * 1.45;
    float tail1Len = smoothstep(0.875, 0.870, vUv.y) * smoothstep(0.765, 0.785, vUv.y);
    float dy1 = max(0.0, 0.873 - vUv.y);
    float curve1 = 0.528 + dy1 * 0.42 + sin(t - dy1 * 38.0) * (0.004 + dy1 * 0.09);
    float tail1 = tail1Len * smoothstep(0.011, 0.003, abs(vUv.x - curve1));

    float tail2Len = smoothstep(0.872, 0.867, vUv.y) * smoothstep(0.790, 0.808, vUv.y);
    float dy2 = max(0.0, 0.870 - vUv.y);
    float curve2 = 0.524 + dy2 * 0.25 + sin(t * 1.18 - dy2 * 44.0 + 1.1) * (0.003 + dy2 * 0.075);
    float tail2 = tail2Len * smoothstep(0.009, 0.0025, abs(vUv.x - curve2));

    float ribbonAlpha = clamp(max(tail1, tail2) * 0.92, 0.0, 1.0);
    float totalAlpha = max(tex.a, ribbonAlpha) * (1.0 - smoothstep(0.35, 0.85, uEnterProgress));
    if (totalAlpha <= 0.01) discard;

    vec3 keeperCol = tex.rgb * (0.28 + 0.72 * uLightIntensity);
    vec3 indigo = vec3(0.776, 0.608, 0.267) * (0.55 + 0.45 * uLightIntensity);

    vec3 outCol = mix(keeperCol, indigo, clamp(headband * 0.95 + ribbonAlpha, 0.0, 1.0));
    gl_FragColor = vec4(outCol, totalAlpha);
  }
`;

const PT_VERT = `
  attribute float aSize;
  attribute float aSeed;
  attribute float aIndigo;
  uniform float uPtPhase;
  uniform float uPtRise;
  uniform float uMistAlpha;
  uniform vec2 uPointer;
  varying float vAlpha;
  varying float vIndigo;

  void main() {
    vec3 p = position;
    float t = uPtPhase + aSeed * 6.2831;
    p.x += sin(t * 0.85 + p.y * 0.7) * 0.16 + uPointer.x * (0.08 + aSeed * 0.10);
    p.y += mod(uPtRise * (0.06 + aSeed * 0.05) + aSeed * 1.9, 2.0) - 1.0;
    p.z += cos(t * 0.65) * 0.08;

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = aSize * (4.6 / max(1.0, -mvPos.z));
    vAlpha = (0.18 + aSeed * 0.34) * uMistAlpha;
    vIndigo = aIndigo;
  }
`;

const PT_FRAG = `
  precision mediump float;
  varying float vAlpha;
  varying float vIndigo;

  void main() {
    if (vAlpha <= 0.002) discard;
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float soft = smoothstep(0.5, 0.08, d);
    vec3 col = mix(vec3(0.08, 0.09, 0.11), vec3(0.776, 0.608, 0.267), vIndigo);
    gl_FragColor = vec4(col, soft * vAlpha);
  }
`;

const DUST_VERT = `
  attribute float aSize;
  attribute float aSeed;
  uniform float uTime;
  uniform float uLightIntensity;
  uniform float uEnterProgress;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    float t = uTime * (0.28 + aSeed * 0.25) + aSeed * 6.2831;
    p.x += sin(t + p.y * 0.8) * 0.14;
    p.y += cos(t * 0.72 + p.x * 0.6) * 0.10 + uTime * 0.018 * (0.5 + aSeed);
    p.z += sin(t * 0.55) * 0.08;

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = aSize * (6.0 / max(0.8, -mvPos.z));
    float flicker = 0.65 + 0.35 * sin(t * 1.6);
    vAlpha = (0.14 + aSeed * 0.24) * flicker * uLightIntensity * (1.0 - uEnterProgress);
  }
`;

const DUST_FRAG = `
  precision mediump float;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.002) discard;
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float soft = smoothstep(0.5, 0.05, d);
    gl_FragColor = vec4(vec3(0.76, 0.80, 0.88), soft * vAlpha);
  }
`;

function createKeeperTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 1024);

  const cx = 256;
  const drawBodyPath = () => {
    ctx.beginPath();
    ctx.moveTo(cx - 24, 146);
    ctx.bezierCurveTo(cx - 34, 118, cx - 22, 84, cx - 6, 80);
    ctx.lineTo(cx - 8, 60);
    ctx.bezierCurveTo(cx - 12, 46, cx + 10, 44, cx + 11, 58);
    ctx.lineTo(cx + 8, 80);
    ctx.bezierCurveTo(cx + 24, 84, cx + 34, 118, cx + 24, 146);
    ctx.lineTo(cx + 18, 174);
    ctx.bezierCurveTo(cx + 46, 184, cx + 88, 206, cx + 102, 246);
    ctx.bezierCurveTo(cx + 108, 326, cx + 98, 420, cx + 84, 510);
    ctx.lineTo(cx + 76, 540);
    ctx.bezierCurveTo(cx + 88, 670, cx + 96, 840, cx + 88, 998);
    ctx.lineTo(cx + 96, 1018);
    ctx.lineTo(cx + 24, 1018);
    ctx.lineTo(cx + 14, 780);
    ctx.lineTo(cx - 12, 780);
    ctx.lineTo(cx - 24, 1018);
    ctx.lineTo(cx - 94, 1018);
    ctx.lineTo(cx - 86, 998);
    ctx.bezierCurveTo(cx - 94, 840, cx - 84, 670, cx - 74, 540);
    ctx.lineTo(cx - 86, 510);
    ctx.bezierCurveTo(cx - 102, 420, cx - 108, 326, cx - 102, 246);
    ctx.bezierCurveTo(cx - 88, 206, cx - 46, 184, cx - 18, 174);
    ctx.closePath();
  };

  drawBodyPath();
  ctx.fillStyle = '#0B0D12';
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - 155, 435);
  ctx.lineTo(cx - 148, 424);
  ctx.lineTo(cx + 132, 650);
  ctx.lineTo(cx + 124, 661);
  ctx.closePath();
  ctx.fillStyle = '#090B10';
  ctx.fill();

  ctx.translate(cx - 88, 483);
  ctx.rotate(0.69);
  ctx.fillRect(-4, -14, 8, 28);
  ctx.restore();

  ctx.save();
  drawBodyPath();
  ctx.clip();
  const rimGrad = ctx.createLinearGradient(0, 45, 0, 620);
  rimGrad.addColorStop(0.0, 'rgba(225, 232, 248, 0.58)');
  rimGrad.addColorStop(0.35, 'rgba(190, 204, 230, 0.28)');
  rimGrad.addColorStop(0.75, 'rgba(140, 155, 185, 0.10)');
  rimGrad.addColorStop(1.0, 'rgba(10, 12, 18, 0.0)');
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 8;
  drawBodyPath();
  ctx.stroke();
  ctx.restore();

  const tex = new CanvasTexture(canvas);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

/**
 * Initialize and play the ~2.95s 3D Dark Gallery Room museum push-in intro.
 * Returns `{ skip }` so external listeners (including early skip before dynamic import) can abort cleanly.
 */
export function initGalleryIntro({
  canvas,
  veil,
  hudEl,
  skipBtn,
  stageEl,
  earlySkipped = false,
  waitForReady = null,
  onRevealHero,
  onDone,
}) {
  const root = document.documentElement;
  const startedAt = performance.now();

  if (earlySkipped || !canvas || !veil) {
    root.dataset.introState = 'skipped';
    root.classList.remove('intro-pending');
    if (veil) {
      veil.classList.remove('is-active', 'is-entering');
      veil.hidden = true;
      veil.setAttribute('aria-hidden', 'true');
    }
    onRevealHero?.({ immediate: true });
    onDone?.('skipped');
    return { skip() {} };
  }

  let renderer;
  try {
    renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch {
    root.dataset.introState = 'skipped';
    root.classList.remove('intro-pending');
    veil.classList.remove('is-active', 'is-entering');
    veil.hidden = true;
    veil.setAttribute('aria-hidden', 'true');
    onRevealHero?.({ immediate: true });
    onDone?.('skipped');
    return { skip() {} };
  }

  let active = true;
  let rafId = 0;
  let heroRevealed = false;
  let timelineStart = 0;
  let safetyTimer = 0;
  let ptrTargetX = 0;
  let ptrTargetY = 0;
  let ptrCurX = 0;
  let ptrCurY = 0;

  const disposables = [];
  const track = (item) => {
    if (item) disposables.push(item);
    return item;
  };

  let vpW = Math.max(1, window.innerWidth || 1440);
  let vpH = Math.max(1, window.innerHeight || 900);
  const isPortrait = vpW / vpH < 1.15;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

  renderer.setPixelRatio(dpr);
  renderer.setSize(vpW, vpH, false);
  renderer.setClearColor(0x050608, 1);
  renderer.autoClear = false;

  const isWebGL2 = renderer.capabilities.isWebGL2;
  const maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;

  // Offscreen wave painting target sized cleanly for crisp museum frame + high frame rate
  const rtW = isPortrait ? 768 : 1280;
  const rtH = isPortrait ? 576 : 720;
  const rtWave = track(
    new WebGLRenderTarget(rtW, rtH, {
      minFilter: isWebGL2 ? LinearMipmapLinearFilter : LinearFilter,
      magFilter: LinearFilter,
      format: RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: isWebGL2,
      anisotropy: isWebGL2 ? Math.min(8, maxAniso) : 1,
    })
  );

  // Responsive museum proportions: fits entire frame + Keeper on both 1440x900 desktop & 390x844 mobile
  const fov = isPortrait ? 44 : 38;
  const P_W = isPortrait ? 2.48 : 3.56;
  const P_H = isPortrait ? 1.86 : 2.00;
  const P_Y = isPortrait ? 0.54 : 0.48;
  const P_Z = -0.22;
  const barThick = isPortrait ? 0.12 : 0.14;

  const startZ = isPortrait ? 8.10 : 6.45;
  const startY = isPortrait ? 0.16 : 0.14;
  const startLookY = isPortrait ? 0.26 : 0.24;
  const startX = isPortrait ? 0.0 : -0.04;

  const tanHalfFov = Math.tan((fov * Math.PI) / 360);

  const computeViewportMetrics = () => {
    vpW = Math.max(1, window.innerWidth || 1440);
    vpH = Math.max(1, window.innerHeight || 900);
    const aspect = vpW / vpH;
    const dFitH = P_H / (2 * tanHalfFov);
    const dFitW = P_W / (2 * tanHalfFov * aspect);
    const dCross = Math.min(dFitH, dFitW) * 0.94;
    const crossZ = P_Z + dCross;
    const visHAtCross = 2 * dCross * tanHalfFov;
    const visWAtCross = visHAtCross * aspect;

    const stageRect = stageEl?.getBoundingClientRect();
    const stageW = Math.max(1, stageRect?.width || vpW);
    const stageH = Math.max(1, stageRect?.height || vpH);
    const stageTopFrac = Math.max(0.35, Math.min(1.0, stageH / vpH));

    return {
      aspect,
      crossZ,
      crossScaleX: P_W / Math.max(0.01, visWAtCross),
      crossScaleY: P_H / Math.max(0.01, visHAtCross),
      stageW,
      stageH,
      stageTopFrac,
    };
  };

  let metrics = computeViewportMetrics();

  const orthoCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = track(new PlaneGeometry(2, 2));

  const waveUniforms = {
    uTex: { value: null },
    uWavePhase: { value: 0 },
    uTurbulence: { value: 0.22 },
    uHeroBlend: { value: 0.0 },
    uPointer: { value: new Vector2(0, 0) },
    uResolution: { value: new Vector2(rtW, rtH) },
    uStageRes: { value: new Vector2(metrics.stageW, metrics.stageH) },
    uCrossScale: { value: new Vector2(metrics.crossScaleX, metrics.crossScaleY) },
    uStageTopFrac: { value: metrics.stageTopFrac },
    uImageSize: { value: new Vector2(1600, 900) },
  };

  const waveScene = new Scene();
  const waveMat = track(
    new ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: WAVE_FRAG,
      uniforms: waveUniforms,
      depthWrite: false,
      depthTest: false,
    })
  );
  waveScene.add(new Mesh(quadGeo, waveMat));

  // 3D Dark Museum Room Scene
  const roomScene = new Scene();
  const roomCamera = new PerspectiveCamera(fov, metrics.aspect, 0.1, 45);

  const sharedRoomUniforms = {
    uLightIntensity: { value: 0.92 },
    uEnterProgress: { value: 0.0 },
    uCamPos: { value: new Vector3(startX, startY, startZ) },
    uTime: { value: 0.0 },
  };

  const backWallMat = track(
    new ShaderMaterial({
      vertexShader: ROOM_VERT,
      fragmentShader: BACK_WALL_FRAG,
      uniforms: {
        uLightIntensity: sharedRoomUniforms.uLightIntensity,
        uPaintingY: { value: P_Y },
        uFrameHalf: { value: new Vector2(P_W * 0.5 + barThick, P_H * 0.5 + barThick) },
      },
    })
  );
  const backWall = new Mesh(track(new PlaneGeometry(isPortrait ? 18.0 : 16.0, isPortrait ? 14.0 : 10.0)), backWallMat);
  backWall.position.set(0, isPortrait ? 1.8 : 1.0, -0.28);
  roomScene.add(backWall);

  const sideRoomMat = track(
    new ShaderMaterial({
      vertexShader: ROOM_VERT,
      fragmentShader: SIDE_ROOM_FRAG,
      uniforms: {
        uLightIntensity: sharedRoomUniforms.uLightIntensity,
      },
      side: DoubleSide,
    })
  );
  const wallX = isPortrait ? 6.5 : 5.5;
  const wallGeo = track(new PlaneGeometry(22.0, 14.0));
  const leftWall = new Mesh(wallGeo, sideRoomMat);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-wallX, 1.8, 8.5);
  roomScene.add(leftWall);

  const rightWall = new Mesh(wallGeo, sideRoomMat);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.set(wallX, 1.8, 8.5);
  roomScene.add(rightWall);

  const ceiling = new Mesh(track(new PlaneGeometry(18.0, 22.0)), sideRoomMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, isPortrait ? 5.4 : 3.6, 8.5);
  roomScene.add(ceiling);

  const floorMat = track(
    new ShaderMaterial({
      vertexShader: ROOM_VERT,
      fragmentShader: FLOOR_FRAG,
      uniforms: {
        uPaintingTex: { value: rtWave.texture },
        uLightIntensity: sharedRoomUniforms.uLightIntensity,
        uCamPos: sharedRoomUniforms.uCamPos,
        uPaintingSize: { value: new Vector2(P_W, P_H) },
        uPaintingY: { value: P_Y },
      },
    })
  );
  const floor = new Mesh(track(new PlaneGeometry(18.0, 24.0)), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -1.25, 9.5);
  roomScene.add(floor);

  // Recessed living painting canvas
  const paintingMat = track(
    new ShaderMaterial({
      vertexShader: PAINTING_VERT,
      fragmentShader: PAINTING_FRAG,
      uniforms: {
        uPaintingTex: { value: rtWave.texture },
        uLightIntensity: sharedRoomUniforms.uLightIntensity,
        uEnterProgress: sharedRoomUniforms.uEnterProgress,
      },
    })
  );
  const paintingMesh = new Mesh(track(new PlaneGeometry(P_W, P_H)), paintingMat);
  paintingMesh.position.set(0, P_Y, P_Z);
  roomScene.add(paintingMesh);

  // 3D smoked ebony museum box frame
  const frameMat = track(
    new ShaderMaterial({
      vertexShader: ROOM_VERT,
      fragmentShader: FRAME_FRAG,
      uniforms: {
        uLightIntensity: sharedRoomUniforms.uLightIntensity,
        uCamPos: sharedRoomUniforms.uCamPos,
      },
    })
  );
  const frameDepth = 0.44;
  const frameZ = -0.04;
  const outerW = P_W + barThick * 2;
  const topBotGeo = track(new BoxGeometry(outerW, barThick, frameDepth));
  const sideBarGeo = track(new BoxGeometry(barThick, P_H, frameDepth));

  const topRail = new Mesh(topBotGeo, frameMat);
  topRail.position.set(0, P_Y + P_H * 0.5 + barThick * 0.5, frameZ);
  const botRail = new Mesh(topBotGeo, frameMat);
  botRail.position.set(0, P_Y - P_H * 0.5 - barThick * 0.5, frameZ);
  const leftRail = new Mesh(sideBarGeo, frameMat);
  leftRail.position.set(-P_W * 0.5 - barThick * 0.5, P_Y, frameZ);
  const rightRail = new Mesh(sideBarGeo, frameMat);
  rightRail.position.set(P_W * 0.5 + barThick * 0.5, P_Y, frameZ);
  roomScene.add(topRail, botRail, leftRail, rightRail);

  const matteTBGeo = track(new BoxGeometry(P_W + 0.04, 0.025, 0.05));
  const matteLRGeo = track(new BoxGeometry(0.025, P_H, 0.05));
  const innerMatteTop = new Mesh(matteTBGeo, frameMat);
  innerMatteTop.position.set(0, P_Y + P_H * 0.5 - 0.005, -0.20);
  const innerMatteBot = new Mesh(matteTBGeo, frameMat);
  innerMatteBot.position.set(0, P_Y - P_H * 0.5 + 0.005, -0.20);
  const innerMatteLeft = new Mesh(matteLRGeo, frameMat);
  innerMatteLeft.position.set(-P_W * 0.5 + 0.005, P_Y, -0.20);
  const innerMatteRight = new Mesh(matteLRGeo, frameMat);
  innerMatteRight.position.set(P_W * 0.5 - 0.005, P_Y, -0.20);
  roomScene.add(innerMatteTop, innerMatteBot, innerMatteLeft, innerMatteRight);

  // Overhead volumetric spotlight cone
  const beamMat = track(
    new ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: {
        uLightIntensity: sharedRoomUniforms.uLightIntensity,
        uEnterProgress: sharedRoomUniforms.uEnterProgress,
        uCamPos: sharedRoomUniforms.uCamPos,
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
    })
  );
  const beamMesh = new Mesh(track(new ConeGeometry(2.65, 3.85, 40, 1, true)), beamMat);
  beamMesh.position.set(0, 1.15, 0.24);
  beamMesh.rotation.x = 0.34;
  roomScene.add(beamMesh);

  // Little Keeper silhouette standing before the painting
  const keeperTex = track(createKeeperTexture());
  const keeperMat = track(
    new ShaderMaterial({
      vertexShader: KEEPER_VERT,
      fragmentShader: KEEPER_FRAG,
      uniforms: {
        uKeeperTex: { value: keeperTex },
        uTime: sharedRoomUniforms.uTime,
        uLightIntensity: sharedRoomUniforms.uLightIntensity,
        uEnterProgress: sharedRoomUniforms.uEnterProgress,
        uBreath: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
    })
  );
  const keeperMesh = new Mesh(track(new PlaneGeometry(0.28, 0.56)), keeperMat);
  keeperMesh.position.set(0, -0.97, 0.80);
  roomScene.add(keeperMesh);

  // 3D Sumi-e Ink & Indigo Mist floating right in front of the painting plane
  const rng = mulberry32(20261210);
  const ptCount = isPortrait ? 52 : 110;
  const ptPos = new Float32Array(ptCount * 3);
  const ptSizes = new Float32Array(ptCount);
  const ptSeeds = new Float32Array(ptCount);
  const ptIndigos = new Float32Array(ptCount);
  for (let i = 0; i < ptCount; i++) {
    ptPos[i * 3 + 0] = (rng() - 0.5) * (P_W * 0.94);
    ptPos[i * 3 + 1] = P_Y + (rng() - 0.5) * (P_H * 0.92);
    ptPos[i * 3 + 2] = -0.14 + rng() * 0.44;
    ptSizes[i] = 2.0 + rng() * 4.4;
    ptSeeds[i] = rng();
    ptIndigos[i] = rng() < 0.20 ? 1.0 : 0.0;
  }
  const ptGeo = track(new BufferGeometry());
  ptGeo.setAttribute('position', new BufferAttribute(ptPos, 3));
  ptGeo.setAttribute('aSize', new BufferAttribute(ptSizes, 1));
  ptGeo.setAttribute('aSeed', new BufferAttribute(ptSeeds, 1));
  ptGeo.setAttribute('aIndigo', new BufferAttribute(ptIndigos, 1));
  const ptUniforms = {
    uPtPhase: { value: 0 },
    uPtRise: { value: 0 },
    uMistAlpha: { value: 0.85 },
    uPointer: waveUniforms.uPointer,
  };
  const ptMat = track(
    new ShaderMaterial({
      vertexShader: PT_VERT,
      fragmentShader: PT_FRAG,
      uniforms: ptUniforms,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
    })
  );
  roomScene.add(new Points(ptGeo, ptMat));

  // Foreground museum spotlight dust motes
  const dustRng = mulberry32(991024);
  const dustCount = isPortrait ? 28 : 55;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSizes = new Float32Array(dustCount);
  const dustSeeds = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3 + 0] = (dustRng() - 0.5) * 3.8;
    dustPos[i * 3 + 1] = -0.9 + dustRng() * 2.8;
    dustPos[i * 3 + 2] = 0.30 + dustRng() * 3.50;
    dustSizes[i] = 1.6 + dustRng() * 3.2;
    dustSeeds[i] = dustRng();
  }
  const dustGeo = track(new BufferGeometry());
  dustGeo.setAttribute('position', new BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('aSize', new BufferAttribute(dustSizes, 1));
  dustGeo.setAttribute('aSeed', new BufferAttribute(dustSeeds, 1));
  const dustMat = track(
    new ShaderMaterial({
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      uniforms: {
        uTime: sharedRoomUniforms.uTime,
        uLightIntensity: sharedRoomUniforms.uLightIntensity,
        uEnterProgress: sharedRoomUniforms.uEnterProgress,
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    })
  );
  roomScene.add(new Points(dustGeo, dustMat));

  const TOTAL_SEC = 2.95;

  const evaluateTimeline = (t) => {
    const cZ = metrics.crossZ;
    const holdEndZ = startZ - 0.14;
    const pushEndZ = cZ + (isPortrait ? 1.15 : 0.85);
    const landEndZ = cZ - 0.14;

    let camZ;
    let camY;
    let lookY;
    let camX;

    if (t < 0.70) {
      const u = smootherstep(0.0, 0.70, t);
      camZ = startZ + (holdEndZ - startZ) * u;
      camY = startY;
      lookY = startLookY;
      camX = startX * (1.0 - 0.15 * u);
    } else if (t < 2.10) {
      // Slow start ("perlahan"), continuous unbroken push toward the frame
      camZ = hermite(holdEndZ, -0.25, pushEndZ, -2.50, 0.70, 2.10, t);
      const p = smootherstep(0.70, 2.10, t);
      camY = startY + (P_Y - 0.04 - startY) * p;
      lookY = startLookY + (P_Y - 0.01 - startLookY) * p;
      camX = startX * 0.85 * (1.0 - p);
    } else {
      // Smooth continuous crossing through the frame plane onto the hero plane
      camZ = hermite(pushEndZ, -2.50, landEndZ, -0.35, 2.10, TOTAL_SEC, t);
      const p = smootherstep(2.10, 2.48, t);
      camY = P_Y - 0.04 + 0.04 * p;
      lookY = P_Y - 0.01 + 0.01 * p;
      camX = 0.0;
    }

    const lightIntensity = t < 0.22 ? 0.86 + 0.14 * smootherstep(0.0, 0.22, t) : 1.0;
    const heroBlend = smootherstep(1.55, 2.38, t);
    const enterProgress = smootherstep(2.00, 2.46, t);
    const canvasOpacity = t < 2.42 ? 1.0 : 1.0 - smootherstep(2.42, TOTAL_SEC, t);
    const hudOpacity = t < 2.02 ? 1.0 : 1.0 - smootherstep(2.02, 2.32, t);
    const mistAlpha = 0.85 * (1.0 - enterProgress);

    let phase = 'room';
    if (t >= 2.42) phase = 'landing';
    else if (t >= 2.10) phase = 'crossing';
    else if (t >= 0.70) phase = 'push';

    return {
      t,
      phase,
      camX,
      camY,
      camZ,
      lookY,
      lightIntensity,
      heroBlend,
      enterProgress,
      canvasOpacity,
      hudOpacity,
      mistAlpha,
    };
  };

  let lastHudOp = '';
  let lastCanvasOp = '';
  const emblemEl = document.getElementById('introEmblem');

  const renderAtTime = (t, { syncState = true } = {}) => {
    const s = evaluateTimeline(t);
    if (syncState && root.dataset.introState !== s.phase) {
      root.dataset.introState = s.phase;
    }

    if (emblemEl) {
      if (t >= 1.15) {
        if (emblemEl.style.opacity !== '0') {
          emblemEl.style.opacity = '0';
          emblemEl.style.visibility = 'hidden';
        }
      } else {
        const rotDeg = smootherstep(0.0, 1.05, t) * 180.0;
        const fade = t < 0.58 ? 1.0 : 1.0 - smootherstep(0.58, 1.08, t);
        const sc = 1.0 + smootherstep(0.55, 1.08, t) * 0.14;
        emblemEl.style.visibility = 'visible';
        emblemEl.style.opacity = fade.toFixed(4);
        emblemEl.style.transform = `translate3d(-50%, -50%, 0) rotate(${rotDeg.toFixed(2)}deg) scale(${sc.toFixed(4)})`;
      }
    }

    waveUniforms.uWavePhase.value = s.t * 1.06;
    waveUniforms.uHeroBlend.value = s.heroBlend;
    waveUniforms.uPointer.value.set(ptrCurX * (1.0 - s.enterProgress * 0.4), ptrCurY * (1.0 - s.enterProgress * 0.4));

    ptUniforms.uPtPhase.value = s.t * 0.62;
    ptUniforms.uPtRise.value = s.t * 1.12;
    ptUniforms.uMistAlpha.value = s.mistAlpha;

    sharedRoomUniforms.uLightIntensity.value = s.lightIntensity;
    sharedRoomUniforms.uEnterProgress.value = s.enterProgress;
    sharedRoomUniforms.uTime.value = s.t;
    sharedRoomUniforms.uCamPos.value.set(s.camX, s.camY, s.camZ);

    keeperMat.uniforms.uBreath.value = Math.sin(s.t * 1.35);

    roomCamera.position.set(s.camX, s.camY, s.camZ);
    roomCamera.lookAt(0, s.lookY, P_Z);
    roomCamera.updateMatrixWorld();

    if (hudEl) {
      const nextHudOp = s.hudOpacity.toFixed(4);
      if (nextHudOp !== lastHudOp) {
        hudEl.style.opacity = nextHudOp;
        lastHudOp = nextHudOp;
      }
      if (s.t >= 2.06 && skipBtn && skipBtn.style.pointerEvents !== 'none') {
        skipBtn.style.pointerEvents = 'none';
      }
    }

    if (s.t >= 2.42 && !heroRevealed) {
      heroRevealed = true;
      veil.classList.add('is-entering');
      onRevealHero?.({ immediate: false });
    }

    const nextCanvasOp = s.canvasOpacity.toFixed(4);
    if (nextCanvasOp !== lastCanvasOp) {
      canvas.style.opacity = nextCanvasOp;
      lastCanvasOp = nextCanvasOp;
    }

    renderer.setRenderTarget(rtWave);
    renderer.setClearColor(0xfafafa, 1);
    renderer.clear();
    renderer.render(waveScene, orthoCam);

    renderer.setRenderTarget(null);
    renderer.setClearColor(0x050608, s.t >= 2.42 ? 0 : 1);
    renderer.clear(true, true, true);
    renderer.render(roomScene, roomCamera);
  };

  const handleResize = () => {
    if (!active) return;
    metrics = computeViewportMetrics();
    renderer.setSize(vpW, vpH, false);
    roomCamera.aspect = metrics.aspect;
    roomCamera.updateProjectionMatrix();
    waveUniforms.uStageRes.value.set(metrics.stageW, metrics.stageH);
    waveUniforms.uCrossScale.value.set(metrics.crossScaleX, metrics.crossScaleY);
    waveUniforms.uStageTopFrac.value = metrics.stageTopFrac;
  };

  const handlePointerMove = (e) => {
    if (!active) return;
    ptrTargetX = (e.clientX / Math.max(vpW, 1) - 0.5) * 2;
    ptrTargetY = (e.clientY / Math.max(vpH, 1) - 0.5) * -2;
  };

  const cleanup = () => {
    clearTimeout(safetyTimer);
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    window.removeEventListener('resize', handleResize);
    window.removeEventListener('pointermove', handlePointerMove);
    window.removeEventListener('pointerdown', onWindowPointerDown);
    window.removeEventListener('keydown', onWindowKeyDown);
    skipBtn?.removeEventListener('click', onSkipClick);

    for (const d of disposables) {
      try {
        d.dispose?.();
      } catch {}
    }
    try {
      renderer.dispose();
    } catch {}
  };

  const finish = (state) => {
    if (!active) return;
    active = false;
    cleanup();
    root.dataset.introDurationMs = String(Math.round(performance.now() - startedAt));
    root.dataset.introState = state;
    root.classList.remove('intro-pending');
    veil.classList.remove('is-active', 'is-entering', 'is-canvas-ready');
    veil.hidden = true;
    veil.setAttribute('aria-hidden', 'true');
    if (emblemEl) {
      emblemEl.style.opacity = '0';
      emblemEl.style.visibility = 'hidden';
    }
    if (state === 'skipped') {
      onRevealHero?.({ immediate: true });
    }
    onDone?.(state);
  };

  const skip = () => finish('skipped');

  const onSkipClick = (e) => {
    e.stopPropagation();
    skip();
  };
  const onWindowPointerDown = (e) => {
    if (!active) return;
    if (e.target instanceof Element && e.target.closest('#introSkipBtn')) return;
    skip();
  };
  const onWindowKeyDown = (e) => {
    if (!active) return;
    if (e.key === 'Escape') e.preventDefault();
    skip();
  };

  veil.hidden = false;
  veil.setAttribute('aria-hidden', 'false');
  veil.classList.add('is-active');

  skipBtn?.addEventListener('click', onSkipClick);
  window.addEventListener('resize', handleResize, { passive: true });
  window.addEventListener('pointermove', handlePointerMove, { passive: true });
  window.addEventListener('pointerdown', onWindowPointerDown, { passive: true });
  window.addEventListener('keydown', onWindowKeyDown);

  const tick = (now) => {
    if (!active) return;
    if (!timelineStart) timelineStart = now;
    const elapsed = (now - timelineStart) * 0.001;
    ptrCurX += (ptrTargetX - ptrCurX) * 0.08;
    ptrCurY += (ptrTargetY - ptrCurY) * 0.08;

    if (elapsed >= TOTAL_SEC) {
      renderAtTime(TOTAL_SEC);
      finish('complete');
      return;
    }
    renderAtTime(elapsed);
    rafId = requestAnimationFrame(tick);
  };

  // Load the exact hero texture already in the site's asset set
  const texUrl = isPortrait ? '/img/wave-hero-sm.webp' : '/img/wave-hero.webp';

  safetyTimer = setTimeout(() => {
    if (active && !timelineStart) {
      skip();
    }
  }, 1800);

  const onTextureReady = (tex) => {
    if (!active) {
      tex.dispose();
      return;
    }
    track(tex);
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.generateMipmaps = false;
    waveUniforms.uTex.value = tex;
    if (tex.image?.width && tex.image?.height) {
      waveUniforms.uImageSize.value.set(tex.image.width, tex.image.height);
    }

    // Pre-compile shaders & paint frame 0 before revealing canvas/starting timeline
    renderer.compile(waveScene, orthoCam);
    renderer.compile(roomScene, roomCamera);
    renderAtTime(0, { syncState: false });
    veil.classList.add('is-canvas-ready');

    const readyGate = waitForReady
      ? Promise.race([
          Promise.resolve(waitForReady).catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 350)),
        ])
      : Promise.resolve();

    readyGate.then(() => {
      if (!active) return;
      const settleStart = performance.now();
      let settleCount = 0;
      let cleanRun = 0;
      let prevNow = settleStart;

      const waitGpuSettle = (now) => {
        if (!active) return;
        const dt = now - prevNow;
        prevNow = now;
        settleCount++;
        cleanRun = dt < 24 ? cleanRun + 1 : 0;

        if ((settleCount >= 3 && cleanRun >= 2) || now - settleStart >= 450) {
          clearTimeout(safetyTimer);
          root.dataset.introState = 'room';
          timelineStart = performance.now();
          renderAtTime(0);
          rafId = requestAnimationFrame(tick);
          return;
        }

        renderAtTime(0, { syncState: false });
        rafId = requestAnimationFrame(waitGpuSettle);
      };

      renderAtTime(0, { syncState: false });
      rafId = requestAnimationFrame(waitGpuSettle);
    });
  };

  const img = new Image();
  img.decoding = 'async';
  img.src = texUrl;
  const decodeTex = typeof img.decode === 'function' ? img.decode() : Promise.reject(new Error('no-decode'));
  decodeTex
    .then(() => {
      const tex = new Texture(img);
      tex.needsUpdate = true;
      onTextureReady(tex);
    })
    .catch(() => {
      new TextureLoader().load(
        texUrl,
        onTextureReady,
        undefined,
        () => {
          if (active) skip();
        }
      );
    });

  return { skip };
}
