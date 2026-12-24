/**
 * GLSL ES 3.00 шейдеры 3D-рендера Horizon Drift (закатная пустыня / золотой час):
 * 1) SKY: градиент закатного неба (индиго -> коралл -> абрикосовое золото), диск солнца и мягкие облака;
 * 2) TERRAIN: стилизованные дюны с цветовыми зонами по высоте/наклону, песчаной рябью (tex-baker),
 *    длинными фиолетовыми тенями, мягкой аналитической тенью под багги и бесшовной дымкой горизонта;
 * 3) MESH: багги, 4 вращающихся колеса, светящиеся стоп-сигналы/нитро-сопла, маяк, арки, скалы и кристаллы;
 * 4) FX3D: высокий полупрозрачный бирюзовый столб маяка, ленты следов, шлейф пыли и пламя нитро;
 * 5) HUD: сглаженный 2D-оверлей (компас маяка, таймер энергии, счёт, спидометр и полоска нитро).
 */

/** Общая функция расчёта закатного неба/дымки горизонта (идентична в SKY, TERRAIN и MESH — 0 шва на горизонте!). */
const SUNSET_FOG_FN = `
vec3 evalSunsetSky(vec3 rd, vec3 sunDir) {
  float h = clamp(rd.y, 0.0, 1.0);
  vec3 horizon = vec3(0.99, 0.68, 0.36);
  vec3 lower   = vec3(0.90, 0.38, 0.29);
  vec3 midSky  = vec3(0.46, 0.21, 0.44);
  vec3 zenith  = vec3(0.13, 0.12, 0.32);

  vec3 sky = mix(horizon, lower, smoothstep(0.0, 0.11, h));
  sky = mix(sky, midSky, smoothstep(0.09, 0.30, h));
  sky = mix(sky, zenith, smoothstep(0.26, 0.78, h));

  float sunDot = max(dot(rd, sunDir), 0.0);
  // Золотое закатное зарево вокруг низкого солнца (сохраняя контраст диска!)
  sky += vec3(0.96, 0.56, 0.22) * pow(sunDot, 6.0) * 0.34;
  sky += vec3(1.00, 0.84, 0.48) * pow(sunDot, 36.0) * 0.38;
  return sky;
}
`;

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID & 1) * 2, (gl_VertexID >> 1) * 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const SKY_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform mat4 uInvViewProj;
uniform vec3 uCamEye;
uniform vec3 uSunDir;
uniform float uBonusFlash;
${SUNSET_FOG_FN}

void main() {
  vec4 clip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 worldH = uInvViewProj * clip;
  vec3 rd = normalize(worldH.xyz / worldH.w - uCamEye);
  vec3 sun = normalize(uSunDir);

  vec3 col = evalSunsetSky(rd, sun);

  // Чёткий сияющий диск закатного солнца у горизонта
  float sunDot = max(dot(rd, sun), 0.0);
  float sunDisc = smoothstep(0.9955, 0.9982, sunDot);
  col = mix(col, vec3(1.0, 0.97, 0.84), sunDisc * 0.96);

  // Плавные слоистые облака золотого часа
  float h = max(rd.y, 0.0);
  float band = smoothstep(0.05, 0.14, h) * (1.0 - smoothstep(0.18, 0.34, h));
  float wave = sin(rd.x * 6.0 + rd.z * 3.5) * 0.5 + 0.5;
  float wave2 = sin(rd.x * 11.0 - rd.z * 5.0 + 1.2) * 0.5 + 0.5;
  float cloud = band * smoothstep(0.45, 0.85, wave * 0.65 + wave2 * 0.35);
  vec3 cloudCol = mix(vec3(0.84, 0.38, 0.36), vec3(1.0, 0.78, 0.46), pow(sunDot, 2.0));
  col = mix(col, cloudCol, cloud * 0.36);

  col += vec3(0.08, 0.22, 0.22) * uBonusFlash;
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export const TERRAIN_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vWorldNormal;

void main() {
  vWorldPos = aPos;
  vWorldNormal = normalize(aNormal);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

export const TERRAIN_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;

out vec4 fragColor;

uniform vec3 uCamEye;
uniform vec3 uSunDir;
uniform vec3 uBuggyPos;
uniform float uBuggyGroundY;
uniform float uBuggyYaw;
uniform vec3 uBeaconPos;
uniform float uBeaconPulse;
uniform sampler2D uSandTex;
${SUNSET_FOG_FN}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 toCam = uCamEye - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 1e-4);
  vec3 L = normalize(uSunDir);

  // Мягкая процедурная фактура песка (mip-уровень tex-baker для чистого сжатия PNG) + ветровая рябь дюн
  float sandGrain = textureLod(uSandTex, vWorldPos.xz * 0.045, 1.5).r;
  float ripple = sin(vWorldPos.x * 1.15 + vWorldPos.z * 0.85 + sin(vWorldPos.z * 0.22) * 2.0);
  float rippleLit = ripple * 0.055 * smoothstep(58.0, 8.0, dist) * smoothstep(0.72, 0.95, N.y);

  // Цветовые зоны пустыни по высоте и наклону: каньонная терракота -> тёплая охра дюн -> красные скальные уступы
  float hNorm = clamp((vWorldPos.y + 4.0) / 14.0, 0.0, 1.0);
  vec3 valleyClay = vec3(0.74, 0.34, 0.24);
  vec3 duneOchre  = vec3(0.94, 0.59, 0.31);
  vec3 crestGold  = vec3(0.99, 0.74, 0.40);
  vec3 cliffRust  = vec3(0.56, 0.22, 0.24);

  vec3 albedo = mix(valleyClay, duneOchre, smoothstep(0.15, 0.68, hNorm));
  albedo = mix(albedo, crestGold, smoothstep(0.65, 0.98, hNorm) * 0.55);

  // Слоистые терракотовые полосы на крутых склонах и обрывах
  float steep = 1.0 - smoothstep(0.72, 0.90, N.y);
  float strata = 0.88 + 0.12 * sin(vWorldPos.y * 1.8 + sandGrain * 1.5);
  albedo = mix(albedo, cliffRust * strata, steep * 0.78);
  albedo *= 0.93 + sandGrain * 0.10 + rippleLit;

  // Направленный золотой закатный свет + выразительные фиолетово-сливовые тени склонов!
  float ndl = max(dot(N, L), 0.0);
  float sunRamp = smoothstep(0.06, 0.48, ndl);
  vec3 shadowFill = mix(vec3(0.28, 0.15, 0.40), vec3(0.48, 0.24, 0.44), N.y * 0.5 + 0.5);
  vec3 sunLight = vec3(1.18, 0.80, 0.42);

  vec3 col = mix(
    albedo * shadowFill * 1.05,
    albedo * (shadowFill * 0.42 + sunLight * (0.58 + 0.52 * ndl)),
    sunRamp
  );

  // Тёплый контровой блеск на гребнях дюн со стороны заходящего солнца
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  float sunBack = pow(max(dot(-V, L), 0.0), 2.5);
  col += vec3(1.0, 0.74, 0.36) * fresnel * (0.14 + 0.34 * sunBack);

  // Аналитическая мягкая тень под багги (учитывает поворот yaw, сдвиг от низкого солнца и высоту прыжка!)
  float jumpAlt = max(0.0, uBuggyPos.y - uBuggyGroundY - 0.35);
  vec2 sunOff = -L.xz * (0.35 + jumpAlt * 0.50);
  vec2 rel = vWorldPos.xz - (uBuggyPos.xz + sunOff);
  float cy = cos(uBuggyYaw);
  float sy = sin(uBuggyYaw);
  vec2 loc = vec2(rel.x * cy - rel.y * sy, rel.x * sy + rel.y * cy);
  float spread = 1.0 + jumpAlt * 0.22;
  vec2 q = abs(loc) - vec2(1.05 * spread, 1.78 * spread);
  float sdCar = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  float carShadow = (1.0 - smoothstep(-0.12, 0.92 * spread, sdCar)) / (1.0 + jumpAlt * 0.36);
  col = mix(col, col * vec3(0.32, 0.20, 0.44), clamp(carShadow * 0.84, 0.0, 0.84));

  // Лёгкий бирюзовый рефлекс на песке у основания активного маяка
  float dBeacon = length(vWorldPos.xz - uBeaconPos.xz);
  float beaconGlow = exp(-dBeacon * 0.14) * (0.75 + 0.25 * uBeaconPulse);
  float beaconRing = (1.0 - smoothstep(0.15, 0.55, abs(dBeacon - 5.6))) * 0.65;
  col += vec3(0.14, 0.88, 0.90) * (beaconGlow * 0.35 + beaconRing * 0.55);

  // Бесшовная закатная атмосферная дымка (полностью скрывает край сетки ±112 ед.!)
  vec3 viewRay = normalize(vWorldPos - uCamEye);
  vec3 fogCol = evalSunsetSky(vec3(viewRay.x, max(viewRay.y, 0.015), viewRay.z), L);
  float fog = smoothstep(42.0, 106.0, dist);
  col = mix(col, fogCol, fog);

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export const MESH_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform mat3 uNormalMat;

out vec3 vWorldPos;
out vec3 vWorldNormal;

void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorldPos = world.xyz;
  vWorldNormal = normalize(uNormalMat * aNormal);
  gl_Position = uViewProj * world;
}
`;

export const MESH_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;

out vec4 fragColor;

uniform vec3 uCamEye;
uniform vec3 uSunDir;
uniform int uMaterial;
uniform float uTint;
uniform float uHighlight;
uniform sampler2D uSandTex;
${SUNSET_FOG_FN}

float sampleTriplanar(vec3 p, vec3 n) {
  vec3 w = abs(n);
  w = pow(w, vec3(4.0));
  w /= max(w.x + w.y + w.z, 1e-4);
  float sc = 0.16;
  return textureLod(uSandTex, p.yz * sc, 1.2).r * w.x
       + textureLod(uSandTex, p.xz * sc, 1.2).r * w.y
       + textureLod(uSandTex, p.xy * sc, 1.2).r * w.z;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 toCam = uCamEye - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 1e-4);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);

  float ndl = max(dot(N, L), 0.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);

  // 0=buggyBody, 1=buggyTrim, 2=buggyLights, 3=wheel, 4=beaconBase, 5=beaconCrystal, 6=sandstone, 7=crystal
  vec3 albedo = vec3(0.95, 0.90, 0.82);
  vec3 shadowFill = vec3(0.32, 0.20, 0.42);
  float specPow = 28.0;
  float specStr = 0.22;
  vec3 emissive = vec3(0.0);

  if (uMaterial == 0) {
    // buggyBody: контрастный раллийный корпус — кремово-белый верх + сочный кораллово-красный акцент
    float topMask = smoothstep(0.25, 0.55, N.y);
    albedo = mix(vec3(0.92, 0.29, 0.22), vec3(0.97, 0.93, 0.85), topMask);
    shadowFill = vec3(0.30, 0.19, 0.40);
    specPow = 54.0;
    specStr = 0.65;
  } else if (uMaterial == 1) {
    // buggyTrim: тёмный графит-бронза дуги безопасности, бамперов и спойлера
    albedo = vec3(0.20, 0.19, 0.25);
    shadowFill = vec3(0.14, 0.12, 0.24);
    specPow = 42.0;
    specStr = 0.45;
  } else if (uMaterial == 2) {
    // buggyLights: стоп-сигналы (uTint = braking) и нитро-сопла (uHighlight = nitroActive)
    vec3 brakeCol = mix(vec3(0.76, 0.14, 0.12), vec3(1.0, 0.28, 0.14), uTint);
    vec3 nitroCol = vec3(0.28, 0.96, 1.0);
    albedo = mix(brakeCol, nitroCol, uHighlight);
    emissive = mix(brakeCol * (0.32 + uTint * 0.95), nitroCol * 1.45, uHighlight);
  } else if (uMaterial == 3) {
    // wheel: внедорожные шины с лёгкой песочной пылью по канту
    albedo = vec3(0.16, 0.15, 0.19);
    shadowFill = vec3(0.12, 0.10, 0.18);
    specPow = 18.0;
    specStr = 0.18;
  } else if (uMaterial == 4) {
    // beaconBase: тёмный обсидианово-бронзовый обелиск маяка с бирюзовой окантовкой
    albedo = vec3(0.22, 0.21, 0.29);
    shadowFill = vec3(0.15, 0.13, 0.26);
    specPow = 48.0;
    specStr = 0.45;
    emissive = vec3(0.08, 0.56, 0.62) * (0.25 + 0.35 * uHighlight) * smoothstep(0.1, 0.6, fresnel);
  } else if (uMaterial == 5) {
    // beaconCrystal: ярко светящийся бирюзовый кристалл маяка
    albedo = vec3(0.24, 0.96, 0.95);
    shadowFill = vec3(0.12, 0.56, 0.68);
    specPow = 80.0;
    specStr = 1.1;
    emissive = vec3(0.18, 0.78, 0.84) * (0.65 + 0.35 * uHighlight);
  } else if (uMaterial == 6) {
    // sandstone (арки и скалы): слоистая закатная терракота/охра + triplanar-фактура + объёмные фиолетовые тени
    float gr = sampleTriplanar(vWorldPos, N);
    float strata = 0.86 + 0.14 * sin(vWorldPos.y * 1.55 + uTint * 4.0);
    albedo = mix(vec3(0.78, 0.35, 0.24), vec3(0.92, 0.54, 0.30), uTint) * strata * (0.90 + gr * 0.14);
    // Рельеф на контровых гранях арок (отделяем верхние/боковые/внутренние грани в закатной фиолетовой тени)
    float facetGrad = 0.74 + 0.26 * (N.y * 0.6 + abs(N.x) * 0.4);
    shadowFill = vec3(0.42, 0.24, 0.48) * facetGrad;
    specPow = 18.0;
    specStr = 0.14;
  } else {
    // crystal (кристаллы-ориентиры в пустыне): бирюзово-аквамариновые кристаллы
    albedo = mix(vec3(0.14, 0.78, 0.84), vec3(0.32, 0.95, 0.88), uTint);
    shadowFill = vec3(0.12, 0.36, 0.54);
    specPow = 72.0;
    specStr = 0.85;
    emissive = vec3(0.08, 0.48, 0.54) * (0.35 + 0.35 * fresnel);
  }

  float sunRamp = smoothstep(0.0, 0.38, ndl);
  vec3 sunLight = vec3(1.16, 0.82, 0.46);
  // Мягкий тёплый рефлекс от золотого песка снизу + фиолетовый закатный заполняющий свет
  float groundBounce = max(-N.y * 0.65 + 0.35, 0.0);
  vec3 col = albedo * (shadowFill * 0.84 + vec3(0.26, 0.13, 0.07) * groundBounce + sunLight * (0.20 + 0.88 * sunRamp * (0.45 + 0.55 * ndl)));

  float spec = pow(max(dot(N, H), 0.0), specPow) * specStr;
  col += vec3(1.0, 0.86, 0.62) * spec;
  // Чёткий тёплый золотой контровой кант (подчёркивает силуэт багги и арок на закате!)
  float rimBoost = (uMaterial == 0) ? 0.36 : ((uMaterial == 6) ? 0.42 : 0.22);
  col += vec3(1.0, 0.72, 0.36) * fresnel * rimBoost + emissive;

  // Бесшовная закатная атмосферная дымка (совпадает с небом и террейном)
  vec3 viewRay = normalize(vWorldPos - uCamEye);
  vec3 fogCol = evalSunsetSky(vec3(viewRay.x, max(viewRay.y, 0.015), viewRay.z), L);
  float fog = smoothstep(46.0, 114.0, dist);
  // Кристалл маяка чуть просвечивает сквозь дымку издалека
  if (uMaterial == 5) fog *= 0.35;
  col = mix(col, fogCol, fog);

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export const FX3D_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aColor;
layout(location = 2) in vec2 aUv;
layout(location = 3) in float aKind;

uniform mat4 uViewProj;

out vec4 vColor;
out vec2 vUv;
out float vKind;

void main() {
  vColor = aColor;
  vUv = aUv;
  vKind = aKind;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

export const FX3D_FRAG = `#version 300 es
precision highp float;

in vec4 vColor;
in vec2 vUv;
in float vKind;

out vec4 fragColor;

uniform float uTime;

void main() {
  float a = vColor.a;
  vec3 col = vColor.rgb;

  if (vKind < 0.5) {
    // 0: Высокий полупрозрачный световой луч маяка (vUv.x ∈ [-1, 1], vUv.y ∈ [0, 1] снизу вверх)
    float edge = 1.0 - abs(vUv.x);
    float core = pow(max(edge, 0.0), 2.2);
    float brightCore = pow(max(edge, 0.0), 7.0);
    float vFade = smoothstep(0.0, 0.04, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
    float rings = 0.78 + 0.22 * sin(vUv.y * 42.0 - uTime * 6.0);
    col = mix(col, vec3(0.86, 1.0, 1.0), brightCore * 0.72);
    a *= (core * 0.62 + brightCore * 0.55) * vFade * rings;
  } else if (vKind < 1.5) {
    // 1: Лента следов колёс на песке (vUv.x ∈ [-1, 1])
    float edge = 1.0 - smoothstep(0.55, 1.0, abs(vUv.x));
    a *= edge;
  } else {
    // 2: Мягкое облако пыли / пламя нитро (vUv ∈ [-1, 1]²)
    float r = length(vUv);
    a *= pow(max(0.0, 1.0 - r), 1.8);
  }

  if (a <= 0.004) discard;
  fragColor = vec4(col, a);
}
`;

export const HUD_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aColor;
layout(location = 2) in vec2 aLocal;
layout(location = 3) in float aKind;
layout(location = 4) in float aExtra;

uniform vec2 uRes;

out vec4 vColor;
out vec2 vLocal;
out float vKind;
out float vExtra;

void main() {
  vColor = aColor;
  vLocal = aLocal;
  vKind = aKind;
  vExtra = aExtra;
  vec2 ndc = (aPos / uRes) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

export const HUD_FRAG = `#version 300 es
precision highp float;

in vec4 vColor;
in vec2 vLocal;
in float vKind;
in float vExtra;

out vec4 fragColor;

void main() {
  float a = vColor.a;
  if (vKind > 0.5 && vKind < 1.5) {
    float r = length(vLocal);
    if (vExtra > 0.001) {
      a *= (1.0 - smoothstep(0.90, 1.0, r)) * smoothstep(vExtra - 0.08, vExtra + 0.02, r);
    } else {
      a *= 1.0 - smoothstep(0.84, 1.0, r);
    }
  } else if (vKind >= 1.5) {
    float halfLen = max(0.0, vExtra);
    vec2 q = vec2(max(0.0, abs(vLocal.x) - halfLen), vLocal.y);
    a *= 1.0 - smoothstep(0.75, 1.0, length(q));
  }
  if (a <= 0.004) discard;
  fragColor = vec4(vColor.rgb, a);
}
`;
