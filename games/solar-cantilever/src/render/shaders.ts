/**
 * GLSL ES 3.00 шейдеры 3D-рендера Solar Cantilever:
 * 1) Directional Shadow Map (1024×1024 DEPTH_COMPONENT24);
 * 2) Светлое дневное небо-градиент с солнечным ореолом;
 * 3) Стилизованное лазурное море с геометрической рябью, белой пеной и проекцией теней башни;
 * 4) Основной 3D-проход (MRT: цвет + view-space нормаль) с triplanar-бетоном, PCF-тенями,
 *    латунью, терракотой, гидравликой и кристаллом-призмой;
 * 5) Пост-проход архитектурной обводки Sobel по глубине и нормалям.
 */

export const MAX_SPLASHES = 8;

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID & 1) * 2, (gl_VertexID >> 1) * 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const SHADOW_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uLightMVP;
void main() {
  gl_Position = uLightMVP * vec4(aPos, 1.0);
}
`;

export const SHADOW_FRAG = `#version 300 es
precision highp float;
void main() {}
`;

export const SKY_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormal;

uniform mat4 uInvViewProj;
uniform vec3 uCamEye;
uniform vec3 uSunDir;
uniform float uWinGlow;

void main() {
  vec4 clip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 worldH = uInvViewProj * clip;
  vec3 rd = normalize(worldH.xyz / worldH.w - uCamEye);

  float h = clamp(rd.y, 0.0, 1.0);
  // Яркое ясное средиземноморское небо (радикальный контраст с тёмной пещерой Lamplight!)
  vec3 horizon = vec3(0.80, 0.93, 0.99);
  vec3 midSky = vec3(0.42, 0.76, 0.97);
  vec3 zenith = vec3(0.18, 0.54, 0.90);

  vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.11, h));
  sky = mix(sky, zenith, smoothstep(0.10, 0.45, h));

  // Мягкий тёплый солнечный ореол и диск солнца
  float sunAmt = max(dot(rd, normalize(uSunDir)), 0.0);
  sky += vec3(1.0, 0.95, 0.82) * pow(sunAmt, 8.0) * 0.24;
  sky += vec3(1.0, 0.98, 0.90) * smoothstep(0.996, 0.9994, sunAmt) * 0.55;

  // Лёгкие тонкие слоистые облачные полосы у горизонта
  float cloudBand = smoothstep(0.01, 0.055, h) * (1.0 - smoothstep(0.065, 0.15, h));
  float cloudWave = sin(rd.x * 6.5 + rd.z * 4.0) * 0.5 + 0.5;
  sky = mix(sky, vec3(0.97, 0.99, 1.0), cloudBand * smoothstep(0.45, 0.85, cloudWave) * 0.28);

  sky += vec3(0.10, 0.08, 0.02) * uWinGlow;

  outColor = vec4(sky, 1.0);
  // a = 0.0 помечает небо, чтобы Sobel-постпроход не рисовал шум на горизонте
  outNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

export const WATER_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
uniform mat4 uLightVP;
uniform mat4 uView;

out vec3 vWorldPos;
out vec4 vLightPos;
out vec3 vViewNormal;

void main() {
  vWorldPos = aPos;
  vLightPos = uLightVP * vec4(aPos, 1.0);
  vViewNormal = normalize(mat3(uView) * vec3(0.0, 1.0, 0.0));
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

export const WATER_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec4 vLightPos;
in vec3 vViewNormal;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormal;

uniform vec3 uCamEye;
uniform vec3 uSunDir;
uniform float uWavePhase;
uniform vec4 uSplashes[${MAX_SPLASHES}];
uniform int uSplashCount;
uniform sampler2D uShadowMap;

float sampleShadowWater(vec4 lp) {
  vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float sh = 0.0;
  vec2 texel = vec2(1.0 / 1024.0);
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      float d = texture(uShadowMap, p.xy + vec2(x, y) * texel).r;
      sh += (p.z - 0.0025 <= d) ? 1.0 : 0.0;
    }
  }
  return sh / 9.0;
}

float sdBox2(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

void main() {
  vec2 xz = vWorldPos.xz;
  float distCam = length(uCamEye - vWorldPos);
  vec3 viewDir = normalize(uCamEye - vWorldPos);
  vec3 sun = normalize(uSunDir);

  // Вытянутые средиземноморские волны с лёгким изгибом (без «горошка» от ортогональных синусов)
  float warp = sin(xz.x * 0.24 - xz.y * 0.14 + uWavePhase * 0.55) * 1.15;
  float swell1 = sin(xz.y * 1.05 + xz.x * 0.22 + warp + uWavePhase * 1.25);
  float swell2 = sin(xz.y * 2.15 - xz.x * 0.32 + warp * 0.6 - uWavePhase * 1.65);
  float wave = swell1 * 0.68 + swell2 * 0.32;
  float crestLine = smoothstep(0.56, 0.86, wave);
  float softBand = smoothstep(-0.30, 0.65, swell1);

  // Насыщенная лазурно-бирюзовая палитра моря с чистым переходом к светлому горизонту
  vec3 deepAzure = vec3(0.06, 0.49, 0.77);
  vec3 midAzure = vec3(0.12, 0.66, 0.88);
  vec3 brightCrest = vec3(0.44, 0.85, 0.97);
  vec3 horizonFog = vec3(0.80, 0.93, 0.99);

  float rad = length(xz);
  vec3 water = mix(midAzure, deepAzure, smoothstep(3.5, 34.0, rad));
  water = mix(water, brightCrest, softBand * 0.16 + crestLine * 0.26);

  // Резкий солнечный блик на длинных гребнях волн
  vec3 rippleN = normalize(vec3(swell2 * 0.04, 1.0, swell1 * 0.08 + swell2 * 0.04));
  vec3 halfV = normalize(sun + viewDir);
  float spec = pow(max(dot(rippleN, halfV), 0.0), 46.0);
  water += vec3(0.96, 0.99, 1.0) * smoothstep(0.20, 0.56, spec) * 0.36;

  // Тень от качающейся башни и падающего блока на поверхности моря (чистый кобальт!)
  float sh = sampleShadowWater(vLightPos);
  water = mix(water * vec3(0.44, 0.60, 0.85), water, 0.22 + 0.78 * sh);

  // Белая графичная пена вокруг центральной опоры (r≈1.87), перемычки и причала резервных блоков
  float dPier = length(xz) - 1.88;
  float dBridge = sdBox2(xz - vec2(0.0, 2.15), vec2(0.58, 0.98)) - 0.06;
  float dDock = sdBox2(xz - vec2(0.0, 3.85), vec2(2.40, 0.90)) - 0.08;
  float dShore = min(dPier, min(dBridge, dDock));
  float shoreWave = sin(uWavePhase * 2.2 - dShore * 4.5 + atan(xz.y, xz.x) * 3.0) * 0.12;
  float foamInner = 1.0 - smoothstep(0.0, 0.46 + shoreWave * 0.4, dShore);
  float foamRing = smoothstep(0.58, 0.76, dShore + shoreWave) * (1.0 - smoothstep(0.80, 1.04, dShore + shoreWave));
  float foam = clamp(foamInner * 0.94 + foamRing * 0.56, 0.0, 1.0);

  // Динамические кольца всплесков при падении в море
  for (int i = 0; i < ${MAX_SPLASHES}; i++) {
    if (i >= uSplashCount) break;
    vec4 sp = uSplashes[i];
    float ds = abs(length(xz - sp.xy) - sp.z);
    float ring = (1.0 - smoothstep(0.04, 0.24, ds)) * sp.w;
    foam = max(foam, ring);
  }

  water = mix(water, vec3(0.97, 0.99, 1.0), foam * 0.94);

  // Бесшовная атмосферная дымка: полностью растворяет край моря в цвете горизонта неба
  float fog = smoothstep(26.0, 72.0, distCam);
  water = mix(water, horizonFog, fog);

  outColor = vec4(water, 1.0);
  // Гасим alpha вдали, чтобы Sobel НИКОГДА не обводил линию горизонта
  float waterEdgeMask = 0.35 * (1.0 - smoothstep(18.0, 38.0, distCam));
  outNormal = vec4(normalize(vViewNormal) * 0.5 + 0.5, waterEdgeMask);
}
`;

export const MESH_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform mat4 uView;
uniform mat4 uLightVP;
uniform mat3 uNormalMat;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewNormal;
out vec4 vLightPos;

void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorldPos = world.xyz;
  vWorldNormal = normalize(uNormalMat * aNormal);
  vViewNormal = normalize(mat3(uView) * vWorldNormal);
  vLightPos = uLightVP * world;
  gl_Position = uViewProj * world;
}
`;

export const MESH_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewNormal;
in vec4 vLightPos;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormal;

uniform vec3 uCamEye;
uniform vec3 uSunDir;
uniform int uMaterial;
uniform float uHighlight;
uniform float uOpacity;
uniform float uWinGlow;
uniform sampler2D uShadowMap;
uniform sampler2D uConcreteTex;

float sampleShadowPCF(vec4 lp, float ndl) {
  vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float bias = max(0.0018 * (1.0 - ndl), 0.0008);
  float sh = 0.0;
  vec2 texel = vec2(1.0 / 1024.0);
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      float d = texture(uShadowMap, p.xy + vec2(x, y) * texel).r;
      sh += (p.z - bias <= d) ? 1.0 : 0.0;
    }
  }
  return sh / 9.0;
}

// Бесшовная triplanar-проекция процедурного бетона из tex-baker.ts (без UV-координат в мешах)
float sampleTriplanarConcrete(vec3 p, vec3 n) {
  vec3 w = abs(n);
  w = pow(w, vec3(4.0));
  w /= max(w.x + w.y + w.z, 1e-4);
  float sc = 0.24;
  float tx = texture(uConcreteTex, p.yz * sc).r;
  float ty = texture(uConcreteTex, p.xz * sc).r;
  float tz = texture(uConcreteTex, p.xy * sc).r;
  return tx * w.x + ty * w.y + tz * w.z;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamEye - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);

  float ndl = max(dot(N, L), 0.0);
  float shadow = sampleShadowPCF(vLightPos, ndl);
  float direct = ndl * shadow;
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

  // Палитра материалов по docs/SPEC.md §5 (Monument Valley / архитектурная диорама)
  vec3 albedo = vec3(0.95, 0.91, 0.84);
  vec3 shadowTint = vec3(0.32, 0.50, 0.74);
  float specPow = 20.0;
  float specStr = 0.14;
  vec3 emissive = vec3(0.0);

  if (uMaterial == 0) {
    // concrete: тёплый кремово-белый архитектурный бетон + тонкое triplanar-зерно
    float grain = sampleTriplanarConcrete(vWorldPos, N);
    albedo = vec3(0.97, 0.93, 0.85) * (0.92 + grain * 0.11);
    shadowTint = vec3(0.50, 0.65, 0.86);
    specPow = 18.0;
    specStr = 0.09;
  } else if (uMaterial == 1) {
    // metal: светлый архитектурный графит-сталь (не проваливается в черноту, читаются фаски)
    albedo = vec3(0.37, 0.44, 0.53);
    shadowTint = vec3(0.24, 0.35, 0.52);
    specPow = 36.0;
    specStr = 0.46;
  } else if (uMaterial == 2) {
    // brass: сверкающий золотисто-латунный шар с чётким металлическим рефлексом
    albedo = vec3(0.96, 0.74, 0.24);
    shadowTint = vec3(0.56, 0.40, 0.20);
    specPow = 68.0;
    specStr = 1.25;
    emissive = vec3(0.14, 0.10, 0.02) * uHighlight;
  } else if (uMaterial == 3) {
    // terracotta: насыщенный солнечный терракотово-оранжевый противовес
    float grain = sampleTriplanarConcrete(vWorldPos * 1.4, N);
    albedo = vec3(0.95, 0.40, 0.18) * (0.94 + grain * 0.09);
    shadowTint = vec3(0.54, 0.26, 0.36);
    specPow = 24.0;
    specStr = 0.18;
  } else if (uMaterial == 4) {
    // hydraulic: сталь/бирюза гидравлических стопоров
    albedo = mix(vec3(0.19, 0.60, 0.70), vec3(0.16, 0.84, 0.88), uHighlight);
    shadowTint = vec3(0.16, 0.38, 0.56);
    specPow = 48.0;
    specStr = 0.58;
    emissive = vec3(0.06, 0.32, 0.36) * uHighlight;
  } else if (uMaterial == 5) {
    // prism: светящийся кристалл-приёмник
    albedo = mix(vec3(0.22, 0.90, 0.84), vec3(1.0, 0.90, 0.42), uWinGlow);
    shadowTint = vec3(0.16, 0.60, 0.70);
    specPow = 84.0;
    specStr = 1.05;
    emissive = mix(vec3(0.10, 0.46, 0.44), vec3(0.65, 0.50, 0.14), uWinGlow) * (0.48 + 0.52 * uHighlight);
  } else {
    // panActive: активная / подсвеченная чаша или ghost-превью
    albedo = vec3(0.99, 0.66, 0.28);
    shadowTint = vec3(0.58, 0.38, 0.36);
    specPow = 24.0;
    specStr = 0.25;
    emissive = vec3(0.32, 0.18, 0.04) * uHighlight;
  }

  // Яркий солнечный свет + холодный синий заполняющий свет неба + лазурный рефлекс от моря снизу
  // Мягкая архитектурная рампа: освещённые вертикальные грани остаются тёпло-кремовыми,
  // а теневые грани и падающие тени чётко уходят в чистый кобальтовый тон
  float skyHemi = N.y * 0.5 + 0.5;
  vec3 skyFill = mix(vec3(0.34, 0.68, 0.88), vec3(0.76, 0.89, 1.0), skyHemi);
  vec3 sunColor = vec3(1.08, 1.02, 0.91);
  float litRamp = smoothstep(0.0, 0.36, ndl) * shadow;
  float diffuseSun = (0.38 + 0.62 * ndl) * litRamp;

  vec3 litCol = albedo * (skyFill * 0.36 + sunColor * (0.42 + 0.58 * diffuseSun));
  vec3 shCol = albedo * shadowTint * 0.88 + albedo * skyFill * 0.20;
  vec3 color = mix(shCol, litCol, clamp(litRamp * 0.88 + skyHemi * 0.16 * shadow, 0.0, 1.0));

  // Металлический/латунный и фасочный блик + отражение неба
  float spec = pow(max(dot(N, H), 0.0), specPow) * specStr * (0.28 + 0.72 * shadow);
  vec3 specTint = (uMaterial == 2) ? vec3(1.0, 0.93, 0.64) : vec3(1.0, 0.99, 0.94);
  color += specTint * spec;
  if (uMaterial == 2) {
    // Дополнительное отражение солнечного неба и золотистого обода на латунном шаре
    vec3 R = reflect(-V, N);
    vec3 envCol = mix(vec3(0.62, 0.44, 0.16), vec3(0.86, 0.94, 1.0), smoothstep(-0.2, 0.6, R.y));
    color = mix(color, envCol * vec3(1.0, 0.86, 0.46), 0.26 + fresnel * 0.34);
  } else if (uMaterial == 1 || uMaterial == 5) {
    color += mix(vec3(0.48, 0.80, 0.98), vec3(1.0, 0.96, 0.84), max(N.y, 0.0)) * fresnel * 0.26;
  }

  // Мягкая подсветка при наведении / активации + рефлекс солнца на гранях
  color += vec3(1.0, 0.86, 0.62) * fresnel * uHighlight * 0.32 + emissive;

  // Для ghost-превью (panActive) — мягкое янтарное свечение; для шлейфа падения — яркая терракота
  if (uOpacity < 0.98) {
    if (uMaterial == 3) {
      color = mix(vec3(0.96, 0.36, 0.13), vec3(1.0, 0.58, 0.22), fresnel * 0.5 + 0.15);
    } else {
      color += vec3(0.95, 0.72, 0.38) * (0.22 + fresnel * 0.45);
    }
  }

  // Мягкий контактный рефлекс от морской воды прямо над y=0
  float seaBounce = (1.0 - smoothstep(0.0, 3.2, vWorldPos.y)) * max(-N.y, 0.0);
  color += vec3(0.18, 0.68, 0.86) * seaBounce * 0.26;

  outColor = vec4(color, uOpacity);
  outNormal = vec4(normalize(vViewNormal) * 0.5 + 0.5, 1.0);
}
`;

export const OUTLINE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uColorTex;
uniform sampler2D uNormalTex;
uniform sampler2D uDepthTex;
uniform vec2 uTexelSize;
uniform float uNear;
uniform float uFar;

float linearDepth(vec2 uv) {
  float z = texture(uDepthTex, uv).r * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}

void main() {
  vec3 col = texture(uColorTex, vUv).rgb;
  vec4 nCenter = texture(uNormalTex, vUv);

  // Небо и дальний горизонт моря не обводим, но пропускаем через ту же тоновую кривую без шва
  if (nCenter.a >= 0.05) {
    vec2 t = uTexelSize;

    // 3×3 Sobel по глубине (резкие силуэты арок, шара, противовесов)
    float dTL = linearDepth(vUv + vec2(-t.x,  t.y));
    float dTC = linearDepth(vUv + vec2( 0.0,  t.y));
    float dTR = linearDepth(vUv + vec2( t.x,  t.y));
    float dML = linearDepth(vUv + vec2(-t.x,  0.0));
    float dMC = linearDepth(vUv);
    float dMR = linearDepth(vUv + vec2( t.x,  0.0));
    float dBL = linearDepth(vUv + vec2(-t.x, -t.y));
    float dBC = linearDepth(vUv + vec2( 0.0, -t.y));
    float dBR = linearDepth(vUv + vec2( t.x, -t.y));

    float gxD = (dTR + 2.0 * dMR + dBR) - (dTL + 2.0 * dML + dBL);
    float gyD = (dBL + 2.0 * dBC + dBR) - (dTL + 2.0 * dTC + dTR);
    float depthGrad = length(vec2(gxD, gyD)) / max(dMC * 0.14, 0.35);
    float depthEdge = smoothstep(0.45, 1.35, depthGrad) * smoothstep(0.05, 0.32, nCenter.a);

    // 3×3 Sobel по view-space нормалям (чистые архитектурные рёбра и фаски)
    float normalEdge = 0.0;
    if (nCenter.a > 0.5) {
      vec3 nTL = texture(uNormalTex, vUv + vec2(-t.x,  t.y)).rgb * 2.0 - 1.0;
      vec3 nTC = texture(uNormalTex, vUv + vec2( 0.0,  t.y)).rgb * 2.0 - 1.0;
      vec3 nTR = texture(uNormalTex, vUv + vec2( t.x,  t.y)).rgb * 2.0 - 1.0;
      vec3 nML = texture(uNormalTex, vUv + vec2(-t.x,  0.0)).rgb * 2.0 - 1.0;
      vec3 nMR = texture(uNormalTex, vUv + vec2( t.x,  0.0)).rgb * 2.0 - 1.0;
      vec3 nBL = texture(uNormalTex, vUv + vec2(-t.x, -t.y)).rgb * 2.0 - 1.0;
      vec3 nBC = texture(uNormalTex, vUv + vec2( 0.0, -t.y)).rgb * 2.0 - 1.0;
      vec3 nBR = texture(uNormalTex, vUv + vec2( t.x, -t.y)).rgb * 2.0 - 1.0;

      vec3 gxN = (nTR + 2.0 * nMR + nBR) - (nTL + 2.0 * nML + nBL);
      vec3 gyN = (nBL + 2.0 * nBC + nBR) - (nTL + 2.0 * nTC + nTR);
      float nGrad = sqrt(dot(gxN, gxN) + dot(gyN, gyN));
      normalEdge = smoothstep(0.65, 1.75, nGrad) * 0.42;
    }

    float edge = clamp(max(depthEdge * 0.72, normalEdge), 0.0, 0.78);

    // Чистая тёмно-синяя архитектурная тушь (в духе макета и Monument Valley)
    vec3 inkColor = vec3(0.11, 0.18, 0.29);
    col = mix(col, inkColor, edge);
  }

  // Лёгкая солнечная тоновая коррекция (без мрачного виньетирования!)
  col = col / (1.0 + col * 0.08);
  col = pow(max(col, 0.0), vec3(0.96));

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
