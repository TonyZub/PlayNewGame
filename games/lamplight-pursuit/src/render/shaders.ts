/**
 * GLSL ES 3.00 шейдеры для Lamplight Pursuit:
 * 1) Полноэкранный проход 2D SDF-освещения, мягких raymarched теней (включая тени от преследователей),
 *    каменной кладки/туши, шахтных арок и дрейфующих пылинок в янтарном конусе;
 * 2) Сглаженный 2D-проход силуэтов графического романа (герой, преследователи с Verlet, колбы, маяк, HUD).
 */

export const MAX_SOLIDS = 36;
export const MAX_FLASKS = 10;
export const MAX_STALKERS = 4;

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID & 1) * 2, (gl_VertexID >> 1) * 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const SDF_SCENE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform vec2 uCamera;
uniform float uTime;

// uLantern: (x, y, angle, halfCone)
// uLantern2: (range, oil, flicker, focused)
uniform vec4 uLantern;
uniform vec4 uLantern2;

// uSolids[i]: (centerX, centerY, halfW, halfH)
// uSolidMeta[i]: (kind: 0=stone 1=beam 2=barricade, intact: 0..1)
uniform int uSolidCount;
uniform vec4 uSolids[${MAX_SOLIDS}];
uniform vec2 uSolidMeta[${MAX_SOLIDS}];

// uFlasks[i]: (x, y, active, bobPhase)
uniform int uFlaskCount;
uniform vec4 uFlasks[${MAX_FLASKS}];

// uBeacon: (x, y, radius, lit)
uniform vec4 uBeacon;

// uStalkers[i]: (x, y, blindness, active)
uniform vec4 uStalkers[${MAX_STALKERS}];

uniform sampler2D uStoneTex;
uniform sampler2D uStoneNorm;
uniform sampler2D uPaperTex;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float sdBox(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

float mapSolids(vec2 p) {
  float d = 1e5;
  for (int i = 0; i < ${MAX_SOLIDS}; i++) {
    if (i >= uSolidCount) break;
    vec4 s = uSolids[i];
    d = min(d, sdBox(p - s.xy, s.zw));
  }
  return d;
}

// Расстояние до твёрдой геометрии + органические силуэты преследователей для отбрасывания их теней на стену
float mapShadow(vec2 p, bool includeStalkers) {
  float d = mapSolids(p);
  if (includeStalkers) {
    for (int i = 0; i < ${MAX_STALKERS}; i++) {
      vec4 st = uStalkers[i];
      if (st.w < 0.5) continue;
      d = min(d, length(p - st.xy) - 13.5);
    }
  }
  return d;
}

vec4 mapScene(vec2 p, out vec2 localPos, out vec2 halfSz) {
  float bestD = 1e5;
  float bestKind = 0.0;
  float bestIntact = 1.0;
  localPos = vec2(0.0);
  halfSz = vec2(1.0);
  for (int i = 0; i < ${MAX_SOLIDS}; i++) {
    if (i >= uSolidCount) break;
    vec4 s = uSolids[i];
    vec2 lp = p - s.xy;
    float d = sdBox(lp, s.zw - 1.5) - 1.5;
    if (d < bestD) {
      bestD = d;
      bestKind = uSolidMeta[i].x;
      bestIntact = uSolidMeta[i].y;
      localPos = lp;
      halfSz = s.zw;
    }
  }
  return vec4(bestD, bestKind, bestIntact, 0.0);
}

vec2 calcNormal(vec2 p) {
  vec2 e = vec2(1.5, 0.0);
  return normalize(vec2(
    mapSolids(p + e.xy) - mapSolids(p - e.xy),
    mapSolids(p + e.yx) - mapSolids(p - e.yx)
  ) + 1e-5);
}

// 2D raymarched мягкие тени (Inigo Quilez penumbra)
float softShadow(vec2 ro, vec2 rd, float maxDist, float softness, bool includeStalkers) {
  float res = 1.0;
  float t = 3.0;
  for (int i = 0; i < 32; i++) {
    if (t >= maxDist) break;
    float h = mapShadow(ro + rd * t, includeStalkers);
    if (h < 0.25) return 0.0;
    res = min(res, softness * h / t);
    t += clamp(h, 2.5, 24.0);
  }
  return clamp(res, 0.0, 1.0);
}

// Детерминированные дрейфующие пылинки в конусе света (2 слоя разного масштаба)
float dustMotes(vec2 wp, float t) {
  float acc = 0.0;
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 28.0 : 48.0;
    vec2 drift = layer == 0 ? vec2(10.0, -15.0) : vec2(-7.0, -9.0);
    vec2 gp = (wp + drift * t) / scale;
    vec2 id = floor(gp);
    vec2 f = fract(gp) - 0.5;
    float r1 = hash21(id + float(layer) * 19.7);
    float r2 = hash21(id * 1.7 + 7.3 + float(layer) * 41.1);
    vec2 off = (vec2(r1, r2) - 0.5) * 0.68;
    off += vec2(sin(t * 1.5 + r1 * 6.28), cos(t * 1.2 + r2 * 6.28)) * 0.09;
    float d = length(f - off);
    float twinkle = 0.5 + 0.5 * sin(t * 3.4 + r2 * 19.0);
    float size = layer == 0 ? 0.072 : 0.056;
    acc += smoothstep(size, size * 0.1, d) * twinkle * (r1 > 0.28 ? 1.0 : 0.0);
  }
  return min(acc, 1.6);
}

void main() {
  // Мировые координаты Y-вниз (совпадают с физикой и камерой)
  vec2 wp = uCamera + vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);

  vec2 localPos;
  vec2 halfSz;
  vec4 hit = mapScene(wp, localPos, halfSz);
  float dist = hit.x;
  float kind = hit.y;
  float intact = hit.z;

  vec2 lPos = uLantern.xy;
  vec2 lDir = vec2(cos(uLantern.z), sin(uLantern.z));
  float halfCone = uLantern.w;
  float lRange = max(1.0, uLantern2.x);
  float oil = uLantern2.y;
  float flicker = uLantern2.z;

  vec2 toLight = lPos - wp;
  float dLight = length(toLight);
  vec2 rd = toLight / max(dLight, 1e-4);

  // Угловая маска янтарного конуса + личный тёплый ореол вокруг курьера
  vec2 fromLight = -rd;
  float cosAng = dot(fromLight, lDir);
  float coneEdge = cos(halfCone);
  float coneWide = cos(halfCone + 0.28);
  float coneMask = smoothstep(coneWide, coneEdge + 0.02, cosAng);
  float coneCore = smoothstep(coneEdge, cos(halfCone * 0.4), cosAng);

  float atten = clamp(1.0 - dLight / (lRange * 1.06), 0.0, 1.0);
  atten = atten * atten * (1.35 - 0.35 * atten);

  float haloRange = 175.0 * (0.45 + 0.55 * oil);
  float halo = clamp(1.0 - dLight / haloRange, 0.0, 1.0);
  halo = halo * halo * 0.62;

  float rawLight = (coneMask * atten * 1.32 + halo) * flicker;

  // Тени считаем только там, где есть свет; для фона включаем и тени от преследователей
  float shadow = 1.0;
  if (rawLight > 0.008 && dLight > 6.0) {
    bool isAir = dist > 0.0;
    vec2 marchOrigin = isAir ? wp : (wp + calcNormal(wp) * (abs(dist) + 2.5));
    vec2 mToLight = lPos - marchOrigin;
    float mDist = length(mToLight);
    if (mDist > 4.0) {
      float solidSh = softShadow(marchOrigin, mToLight / mDist, mDist - 4.0, 8.5, false);
      if (isAir && solidSh > 0.01) {
        // Преследователи отбрасывают драматичную мягкую полутень на заднюю кладку шахты
        float stSh = softShadow(marchOrigin, mToLight / mDist, mDist - 4.0, 5.5, true);
        shadow = mix(solidSh * 0.36, solidSh, stSh);
      } else {
        shadow = solidSh;
      }
    }
  }

  float lit = rawLight * shadow;
  float scatterLit = coneMask * atten * flicker * shadow;

  // Процедурные бесшовные текстуры из tex-baker.ts
  vec2 stoneUv = wp / 256.0;
  vec3 stoneCol = texture(uStoneTex, stoneUv).rgb;
  vec3 stoneN = texture(uStoneNorm, stoneUv).xyz * 2.0 - 1.0;
  float paper = texture(uPaperTex, vUv * vec2(3.75, 2.1)).r;

  // Вторичное освещение: колбы масла и сигнальный маяк
  vec3 auxLight = vec3(0.0);
  for (int i = 0; i < ${MAX_FLASKS}; i++) {
    if (i >= uFlaskCount) break;
    vec4 fl = uFlasks[i];
    if (fl.z < 0.5) continue;
    vec2 fp = fl.xy + vec2(0.0, sin(fl.w) * 3.0);
    float fd = length(wp - fp);
    float fg = clamp(1.0 - fd / 128.0, 0.0, 1.0);
    auxLight += vec3(1.0, 0.65, 0.18) * (fg * fg * 0.72);
  }
  {
    float bd = length(wp - uBeacon.xy);
    float br = mix(160.0, 320.0, uBeacon.w);
    float bg = clamp(1.0 - bd / br, 0.0, 1.0);
    vec3 bCol = mix(vec3(0.24, 0.62, 0.78), vec3(1.0, 0.76, 0.30), uBeacon.w);
    auxLight += bCol * (bg * bg * mix(0.35, 1.1, uBeacon.w));
  }

  // Холодное свечение вокруг теневых хищников
  vec3 stalkerGlow = vec3(0.0);
  for (int i = 0; i < ${MAX_STALKERS}; i++) {
    vec4 st = uStalkers[i];
    if (st.w < 0.5) continue;
    float sd = length(wp - st.xy);
    float sg = clamp(1.0 - sd / 108.0, 0.0, 1.0);
    vec3 sCol = mix(vec3(0.14, 0.86, 0.98), vec3(1.0, 0.70, 0.24), st.z);
    stalkerGlow += sCol * (sg * sg * (0.28 + 0.36 * st.z));
  }

  vec3 color;

  if (dist > 0.0) {
    // -----------------------------------------------------------------
    // ФОН ПОДЗЕМНОЙ ШАХТЫ: глубина, крепи, цепи, кладка в свете, луч, пылинки
    // -----------------------------------------------------------------
    float depthGrad = mix(1.0, 0.38, clamp(1.0 - vUv.y, 0.0, 1.0));
    vec3 voidSlate = vec3(0.042, 0.068, 0.115) * depthGrad;

    vec2 bgUv = (wp * 0.84 + vec2(37.0, 19.0)) / 256.0;
    vec3 bgStone = texture(uStoneTex, bgUv).rgb;
    vec3 bgNorm = texture(uStoneNorm, bgUv).xyz * 2.0 - 1.0;

    // Вертикальные шахтные стойки, горизонтальные ригели и тонкие висячие цепи
    float pillarX = abs(mod(wp.x + 115.0, 270.0) - 135.0);
    float strutMask = smoothstep(15.0, 10.0, pillarX);
    float braceMask = smoothstep(7.0, 4.0, abs(mod(wp.y + 42.0, 185.0) - 92.5));
    float chainX = abs(mod(wp.x + 25.0, 270.0) - 135.0);
    float chainLink = smoothstep(2.6, 1.1, chainX) * (0.55 + 0.45 * sin(wp.y * 0.55));
    float archDetail = max(max(strutMask * 0.78, braceMask * 0.52), chainLink * 0.42);

    vec3 lightDir3 = normalize(vec3(rd.x, -rd.y, 0.58));
    float ndl = clamp(dot(normalize(bgNorm), lightDir3), 0.12, 1.0);

    vec3 wallDark = mix(
      voidSlate * (0.68 + 0.62 * bgStone),
      vec3(0.018, 0.028, 0.048),
      archDetail * 0.68
    );
    vec3 amberWarm = mix(
      vec3(0.84, 0.36, 0.07),
      vec3(1.0, 0.78, 0.34),
      clamp(coneCore * 0.72 + atten * 0.45, 0.0, 1.0)
    );
    vec3 wallLit = bgStone * amberWarm * (0.68 + 0.95 * ndl) * (1.0 - archDetail * 0.5);

    // Контактное затенение (ambient occlusion) вокруг платформ
    float ao = smoothstep(0.0, 24.0, dist);
    color = wallDark * (0.52 + 0.48 * ao);
    color += wallLit * lit * (0.48 + 0.52 * ao);
    color += bgStone * auxLight * 0.72;
    color += stalkerGlow * 0.32;

    // Объёмный атмосферный луч кьяроскуро + золотой ореол у фонаря
    vec3 beamTint = mix(vec3(0.95, 0.46, 0.10), vec3(1.0, 0.88, 0.52), coneCore * 0.68 + atten * 0.32);
    color += beamTint * scatterLit * (0.38 + 0.28 * coneCore);
    color += vec3(1.0, 0.80, 0.42) * halo * shadow * 0.30;

    // Дрейфующие пылинки в освещённом конусе
    if (scatterLit > 0.03) {
      float dust = dustMotes(wp, uTime);
      color += vec3(1.0, 0.91, 0.64) * dust * scatterLit * 1.05;
    }

    // Чёткая тушевая обводка платформ со стороны воздуха
    float inkOutline = 1.0 - smoothstep(0.0, 2.4, dist);
    color = mix(color, vec3(0.012, 0.016, 0.026), inkOutline * 0.9);
  } else {
    // -----------------------------------------------------------------
    // ТВЁРДЫЕ ФОРМЫ: ПЛАТФОРМЫ, БАЛКИ, БАРРИКАДЫ (тушевой силуэт + янтарный кант)
    // -----------------------------------------------------------------
    float depthIn = -dist;
    vec2 n2 = calcNormal(wp);
    float facingLight = clamp(dot(n2, rd), 0.0, 1.0);
    float topFace = clamp(-n2.y, 0.0, 1.0);

    vec3 solidCore = vec3(0.020, 0.026, 0.040);

    if (kind > 1.5) {
      // Деревянная баррикада: доски, перекладины и тлеющие угли
      float plankGap = smoothstep(0.08, 0.22, abs(fract(wp.y / 13.0) - 0.5));
      float woodGrain = 0.75 + 0.25 * sin(wp.x * 0.6 + stoneCol.r * 5.0);
      solidCore = mix(vec3(0.04, 0.025, 0.015), vec3(0.18, 0.10, 0.048) * woodGrain, plankGap);
      float burn = clamp(1.0 - intact, 0.0, 1.0);
      float ember = smoothstep(0.45, 0.88, stoneCol.r) * (0.28 + burn * 1.5);
      solidCore += vec3(1.0, 0.46, 0.10) * ember * (0.45 + burn);
    } else if (kind > 0.5) {
      // Стальная балка-ферма с заклёпками по полкам
      float diag = abs(fract((wp.x + wp.y) / 20.0) - 0.5);
      float diag2 = abs(fract((wp.x - wp.y) / 20.0) - 0.5);
      float truss = smoothstep(0.14, 0.05, min(diag, diag2)) * smoothstep(3.0, 5.5, depthIn);
      float rivet = smoothstep(2.4, 1.1, length(vec2(mod(wp.x, 24.0) - 12.0, localPos.y)));
      solidCore = mix(vec3(0.032, 0.044, 0.064), vec3(0.075, 0.098, 0.135), max(truss * 0.6, rivet * 0.5));
    } else {
      // Каменная кладка с рельефом у освещённой грани
      float edgeBand = exp(-depthIn * 0.05);
      vec3 light3 = normalize(vec3(rd.x, -rd.y, 0.5));
      float relief = clamp(dot(normalize(stoneN), light3), 0.1, 1.0);
      vec3 litMasonry = stoneCol * vec3(0.95, 0.54, 0.18) * relief * lit * 1.25;
      solidCore += litMasonry * edgeBand;
      solidCore += stoneCol * vec3(0.09, 0.14, 0.21) * edgeBand * 0.58;
    }

    // Яркий янтарный контровой ободок со стороны света
    float rimThin = 1.0 - smoothstep(0.0, 3.8, depthIn);
    float rimSoft = 1.0 - smoothstep(0.0, 10.0, depthIn);
    vec3 warmRim = vec3(1.0, 0.82, 0.38) * rimThin * (0.32 + 0.68 * facingLight) * min(1.5, lit * 1.75);
    vec3 warmBevel = vec3(0.90, 0.44, 0.12) * rimSoft * facingLight * min(1.0, lit * 0.95) * 0.6;

    // Холодный шиферно-синий верхний кант платформ в темноте (мгновенная читаемость уровня)
    float coldEdge = (1.0 - smoothstep(0.0, 2.6, depthIn)) * (0.24 + 0.76 * topFace);
    vec3 coldRim = vec3(0.22, 0.35, 0.50) * coldEdge * 0.82;

    // Подсветка кромки от колб масла и маяка
    vec3 auxRim = auxLight * rimThin * 1.05;

    color = solidCore + warmRim + warmBevel + coldRim + auxRim;
  }

  // Деликатное зерно туши/бумаги (проявляется в свете, чистое в глубоких тенях)
  float luma = dot(color, vec3(0.299, 0.587, 0.114));
  color *= 1.0 + (paper - 0.88) * mix(0.03, 0.17, clamp(luma * 2.2, 0.0, 1.0));

  // Графический нуар-виньет
  vec2 vig = vUv * 2.0 - 1.0;
  float vigMask = clamp(1.0 - dot(vig * vec2(0.72, 0.84), vig * vec2(0.72, 0.84)) * 0.30, 0.48, 1.0);
  color *= vigMask;

  // Кинематографичный tone-map
  color = color / (1.0 + color * 0.26);
  color = pow(max(color, 0.0), vec3(0.95));

  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

export const ENTITY_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec4 aColor;
layout(location = 3) in float aMode;

uniform vec2 uRes;
uniform vec2 uCamera;
uniform float uScreenSpace;

out vec2 vUv;
out vec4 vColor;
out float vMode;

void main() {
  vec2 scr = uScreenSpace > 0.5 ? (aPos / uRes) : ((aPos - uCamera) / uRes);
  gl_Position = vec4(scr.x * 2.0 - 1.0, 1.0 - scr.y * 2.0, 0.0, 1.0);
  vUv = aUv;
  vColor = aColor;
  vMode = aMode;
}
`;

export const ENTITY_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
in vec4 vColor;
in float vMode;
out vec4 fragColor;

void main() {
  float alpha = vColor.a;
  if (vMode < 0.5) {
    float d = length(vUv);
    alpha *= 1.0 - smoothstep(0.84, 1.0, d);
  } else if (vMode < 1.5) {
    float d2 = dot(vUv, vUv);
    if (d2 > 1.0) discard;
    float falloff = 1.0 - d2;
    alpha *= falloff * falloff;
  } else if (vMode < 2.5) {
    float ax = abs(vUv.x);
    float ay = abs(vUv.y);
    float edge = 1.0 - smoothstep(0.75, 1.0, ay);
    float cap = 1.0 - smoothstep(0.92, 1.0, ax);
    alpha *= edge * cap;
  }
  if (alpha <= 0.004) discard;
  fragColor = vec4(vColor.rgb, alpha);
}
`;
