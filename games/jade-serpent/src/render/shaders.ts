/**
 * GLSL ES 3.00 шейдеры храмового 2D-рендера Jade Serpent:
 * 1) BG: резной тёплый храмовый камень (tex-baker) + нефритово-золотая мозаичная рамка;
 * 2) TRACK: углублённый каменный желоб сплайн-трассы с рельефными бортиками, тенью и аурами Slow/Reverse/Danger;
 * 3) BALL: глянцевые 3D-шары со сферическим освещением, вращающимся резным символом каждого из 6 цветов и эффектами спецшаров;
 * 4) SHAPE: сглаженные векторные примитивы (идол-пушка, золотой череп, портал, искры/кольца комбо и компактный HUD).
 */

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID & 1) * 2, (gl_VertexID >> 1) * 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const BG_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uSlow;
uniform float uReverse;
uniform vec2 uSkullPos;
uniform vec2 uShooterPos;
uniform float uDanger;
uniform sampler2D uStoneTex;
uniform sampler2D uStoneNorm;
uniform sampler2D uPaperTex;

void main() {
  // Экранные координаты Y-вниз (0..960, 0..540)
  vec2 px = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);

  // Мягкий благородный травертин древнего храма (низкочастотные mip-уровни tex-baker ->
  // чистая тёплая фактура камня без шумовой ряби и компактное сжатие PNG!)
  vec2 slabUv = px / 640.0;
  float stoneH = textureLod(uStoneTex, slabUv, 3.2).r;
  vec3 stoneN = textureLod(uStoneNorm, slabUv, 3.4).rgb * 2.0 - 1.0;
  float mineral = textureLod(uPaperTex, px / 768.0, 3.5).r;

  vec3 lightDir = normalize(vec3(-0.48, -0.56, 0.68));
  float ndl = clamp(dot(normalize(vec3(stoneN.xy * 0.28, 1.0)), lightDir), 0.0, 1.0);

  // Тёплый песчаник/травертин храма (радикальный контраст с нуаром Lamplight и голубым Solar!)
  vec3 warmStone = mix(vec3(0.36, 0.29, 0.20), vec3(0.47, 0.39, 0.28), stoneH * 0.6 + mineral * 0.4);
  vec3 col = warmStone * (0.88 + 0.16 * ndl);

  // Крупные резные храмовые плиты пола (чёткие горизонтально-вертикальные швы — стильно и идеально жмутся в PNG)
  float rowIdx = floor(px.y / 90.0);
  float shiftX = mod(rowIdx, 2.0) * 80.0;
  float gx = abs(fract((px.x + shiftX) / 160.0) - 0.5);
  float gy = abs(fract(px.y / 90.0) - 0.5);
  float slabSeam = max(smoothstep(0.484, 0.498, gx), smoothstep(0.476, 0.496, gy));
  float slabBevel = max(
    smoothstep(0.468, 0.484, gx) * (1.0 - smoothstep(0.484, 0.494, gx)),
    smoothstep(0.456, 0.476, gy) * (1.0 - smoothstep(0.476, 0.490, gy))
  );
  col = mix(col, col * 0.78, slabSeam * 0.62);
  col += vec3(0.035, 0.028, 0.014) * slabBevel * 0.55;

  // Мягкое тёплое солнечное пятно из купола храма по центру стола
  vec2 center = (px - uRes * 0.5) / (uRes.y * 0.95);
  float dome = exp(-dot(center, center) * 0.32);
  col *= 0.86 + 0.22 * dome;

  // Резной храмовый алтарный медальон точно под пушкой-идолом (на всех 12 уровнях!)
  vec2 fromIdol = px - uShooterPos;
  float dMid = length(fromIdol);
  float altarDisc = 1.0 - smoothstep(82.0, 85.0, dMid);
  float altarRing1 = smoothstep(82.0, 83.8, dMid) * (1.0 - smoothstep(85.5, 87.2, dMid));
  float altarRing2 = smoothstep(56.0, 57.6, dMid) * (1.0 - smoothstep(59.4, 61.0, dMid));
  float altarSun = smoothstep(0.68, 0.90, cos(atan(fromIdol.y, fromIdol.x) * 12.0));
  vec3 jadeInlay = vec3(0.09, 0.35, 0.26);
  vec3 goldCol = vec3(0.84, 0.66, 0.27);
  col = mix(col, mix(col * 0.82, jadeInlay, 0.32), altarDisc);
  col = mix(col, goldCol, clamp(altarRing1 * 0.58 + altarRing2 * 0.42 + altarDisc * (1.0 - smoothstep(58.0, 82.0, dMid)) * altarSun * 0.10, 0.0, 1.0));

  // Резная нефритово-золотая храмовая рамка по периметру стола
  float edgeX = min(px.x, uRes.x - px.x);
  float edgeY = min(px.y, uRes.y - px.y);
  float edge = min(edgeX, edgeY);

  // Внешняя нефритовая полоса
  float jadeBand = 1.0 - smoothstep(10.0, 12.0, edge);
  vec3 jadeCol = vec3(0.09, 0.38, 0.28);
  col = mix(col, jadeCol, jadeBand * 0.94);

  // Тонкая золотая инкрустация вдоль края нефритовой рамки
  float goldLine = smoothstep(10.5, 11.8, edge) * (1.0 - smoothstep(12.8, 14.0, edge));
  float goldLine2 = smoothstep(16.0, 16.8, edge) * (1.0 - smoothstep(17.5, 18.5, edge));
  col = mix(col, goldCol, clamp(goldLine * 0.92 + goldLine2 * 0.38, 0.0, 1.0));

  // Угловые нефритовые медальоны-ромбы в нижних углах (не пересекаются с верхним HUD)
  if (px.y > uRes.y * 0.5) {
    vec2 corner = vec2(edgeX, edgeY);
    float cornerDist = corner.x + corner.y;
    float cornerJade = (1.0 - smoothstep(46.0, 48.5, cornerDist)) * smoothstep(12.5, 14.0, edge);
    float cornerRim = smoothstep(45.0, 46.8, cornerDist) * (1.0 - smoothstep(48.5, 50.2, cornerDist)) * smoothstep(12.0, 14.0, edge);
    col = mix(col, jadeCol * 1.10, cornerJade * 0.88);
    col = mix(col, goldCol, cornerRim * 0.94);
  }

  // Активные эффекты замедления / отката и тревожное свечение вокруг золотого черепа
  if (uSlow > 0.01) {
    float iceRim = (1.0 - smoothstep(0.0, 46.0, edge)) * uSlow;
    col = mix(col, vec3(0.18, 0.62, 0.72), iceRim * 0.38);
  }
  if (uReverse > 0.01) {
    float revRim = (1.0 - smoothstep(0.0, 42.0, edge)) * uReverse;
    col = mix(col, vec3(0.16, 0.70, 0.46), revRim * 0.32);
  }
  if (uDanger > 0.01) {
    float dSkull = length(px - uSkullPos);
    float pulse = 0.65 + 0.35 * sin(uTime * 9.0);
    float warn = exp(-dSkull * 0.011) * uDanger * pulse;
    col += vec3(0.55, 0.12, 0.05) * warn * 0.65;
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export const TRACK_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
layout(location = 1) in float aSide;
layout(location = 2) in float aArc;
layout(location = 3) in vec2 aTangent;

uniform vec2 uRes;

out float vSide;
out float vArc;
out vec2 vTangent;

void main() {
  vSide = aSide;
  vArc = aArc;
  vTangent = aTangent;
  vec2 ndc = (aPos / uRes) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

export const TRACK_FRAG = `#version 300 es
precision highp float;

in float vSide;
in float vArc;
in vec2 vTangent;

out vec4 fragColor;

uniform float uTime;
uniform float uTrackLen;
uniform float uSlow;
uniform float uReverse;
uniform float uDanger;

void main() {
  float a = abs(vSide);
  // Мягкое сглаживание внешнего края желоба
  float alpha = 1.0 - smoothstep(0.94, 1.0, a);
  if (alpha <= 0.004) discard;

  vec2 t = normalize(vTangent);
  vec2 perp = vec2(-t.y, t.x);
  vec2 light2 = normalize(vec2(-0.62, -0.78));
  float rimLit = dot(perp * sign(vSide), light2);

  // Резной каменный желоб: углублённое тёмное русло + золочёно-каменный бортик
  vec3 bedDark = vec3(0.11, 0.09, 0.07);
  vec3 bedMid = vec3(0.20, 0.17, 0.13);

  // Внутренняя мягкая падающая тень от верхне-левого бортика внутрь русла + спокойная осевая канавка
  float sideLit = dot(perp, light2) * vSide;
  float innerShadow = smoothstep(-0.15, 0.72, sideLit);
  vec3 bed = mix(bedDark, bedMid, 0.32 + 0.68 * (1.0 - innerShadow * 0.65));

  float centerGroove = 1.0 - smoothstep(0.0, 0.14, a);
  bed = mix(bed, bed * 0.82, centerGroove * 0.45);

  // Золочёно-каменный резной бортик (a ∈ [0.76, 0.96])
  float rimMask = smoothstep(0.74, 0.80, a);
  vec3 rimDark = vec3(0.26, 0.21, 0.15);
  vec3 rimGold = vec3(0.78, 0.63, 0.30);
  vec3 rimCol = mix(rimDark, rimGold, 0.44 + 0.46 * rimLit);
  // Тонкая нефритовая жилка по внешнему канту желоба
  float jadeTrim = smoothstep(0.84, 0.88, a) * (1.0 - smoothstep(0.91, 0.95, a));
  rimCol = mix(rimCol, vec3(0.14, 0.56, 0.42), jadeTrim * 0.75);

  vec3 col = mix(bed, rimCol, rimMask);

  // Эффект замедления (ледяной бирюзовый блеск по рельсам)
  if (uSlow > 0.01) {
    float wave = 0.5 + 0.5 * sin(vArc * 0.08 - uTime * 3.5);
    col = mix(col, vec3(0.32, 0.84, 0.95), uSlow * (0.22 + 0.20 * wave) * (0.35 + 0.65 * rimMask));
  }

  // Эффект обратного отката (бегущие назад изумрудно-золотые шевроны)
  if (uReverse > 0.01) {
    float revWave = smoothstep(0.35, 0.85, sin(vArc * 0.18 + uTime * 11.0 - abs(vSide) * 2.4));
    col += vec3(0.16, 0.86, 0.52) * revWave * uReverse * 0.55 * (1.0 - rimMask * 0.5);
  }

  // Тревожное пульсирующее свечение на финишном участке трассы при близости черепа
  float frac = clamp(vArc / max(uTrackLen, 1.0), 0.0, 1.0);
  if (uDanger > 0.01 && frac > 0.72) {
    float endFade = smoothstep(0.72, 0.98, frac);
    float pulse = 0.55 + 0.45 * sin(uTime * 10.0 - vArc * 0.09);
    col += vec3(0.85, 0.18, 0.08) * endFade * uDanger * pulse * 0.65;
  }

  fragColor = vec4(col, alpha * 0.96);
}
`;

export const BALL_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aLocal;
layout(location = 2) in vec2 aColorSpecial;
layout(location = 3) in vec2 aRollAngle;
layout(location = 4) in float aFlash;

uniform vec2 uRes;

out vec2 vLocal;
out float vColor;
out float vSpecial;
out float vRoll;
out float vAngle;
out float vFlash;

void main() {
  vLocal = aLocal;
  vColor = aColorSpecial.x;
  vSpecial = aColorSpecial.y;
  vRoll = aRollAngle.x;
  vAngle = aRollAngle.y;
  vFlash = aFlash;
  vec2 ndc = (aPos / uRes) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

export const BALL_FRAG = `#version 300 es
precision highp float;

in vec2 vLocal;
in float vColor;
in float vSpecial;
in float vRoll;
in float vAngle;
in float vFlash;

out vec4 fragColor;

uniform float uTime;

// 6 насыщенных самоцветных палитр строго по контракту render-types.ts:
// 0=Jade, 1=Ruby, 2=Sapphire, 3=Amber, 4=Amethyst, 5=Pearl
void getJewelColors(int id, out vec3 baseCol, out vec3 deepCol, out vec3 glyphCol) {
  if (id == 0) {
    baseCol = vec3(0.11, 0.78, 0.49);
    deepCol = vec3(0.03, 0.30, 0.19);
    glyphCol = vec3(0.95, 0.94, 0.72);
  } else if (id == 1) {
    baseCol = vec3(0.91, 0.21, 0.25);
    deepCol = vec3(0.38, 0.04, 0.08);
    glyphCol = vec3(1.00, 0.88, 0.56);
  } else if (id == 2) {
    baseCol = vec3(0.17, 0.54, 0.96);
    deepCol = vec3(0.05, 0.16, 0.45);
    glyphCol = vec3(0.86, 0.96, 1.00);
  } else if (id == 3) {
    baseCol = vec3(0.97, 0.72, 0.14);
    deepCol = vec3(0.48, 0.25, 0.03);
    glyphCol = vec3(0.35, 0.15, 0.03);
  } else if (id == 4) {
    baseCol = vec3(0.69, 0.30, 0.92);
    deepCol = vec3(0.24, 0.06, 0.42);
    glyphCol = vec3(0.98, 0.88, 1.00);
  } else {
    baseCol = vec3(0.93, 0.91, 0.84);
    deepCol = vec3(0.46, 0.51, 0.49);
    glyphCol = vec3(0.12, 0.38, 0.32);
  }
}

// Уникальный резной символ каждого цвета (идеальная читаемость даже при дальтонизме)
float colorGlyphMask(int id, vec2 p) {
  float d = 1.0;
  if (id == 0) {
    // Jade: резной ромб
    float r = abs(p.x) * 1.05 + abs(p.y) * 0.90;
    d = min(abs(r - 0.38), r - 0.16);
  } else if (id == 1) {
    // Ruby: 4-лучевая солнечная звезда
    vec2 ap = abs(p);
    float star = max(min(ap.x, ap.y) * 2.2 + max(ap.x, ap.y) * 0.55 - 0.34, length(p) - 0.48);
    d = star;
  } else if (id == 2) {
    // Sapphire: храмовый шеврон / треугольник
    vec2 q = vec2(abs(p.x), -p.y + 0.06);
    float tri = max(q.x * 0.866 + q.y * 0.5, -q.y) - 0.26;
    d = abs(tri) - 0.055;
  } else if (id == 3) {
    // Amber: концентрическое солнечное кольцо + точка
    float lr = length(p);
    d = min(abs(lr - 0.36) - 0.055, lr - 0.14);
  } else if (id == 4) {
    // Amethyst: полумесяц
    float c1 = length(p) - 0.38;
    float c2 = -(length(p - vec2(0.16, -0.05)) - 0.31);
    d = max(c1, c2);
  } else {
    // Pearl: резной шестиугольник-око
    vec2 ap = abs(p);
    float hex = max(ap.x * 0.866 + ap.y * 0.5, ap.y) - 0.36;
    d = min(abs(hex) - 0.05, length(p) - 0.13);
  }
  return 1.0 - smoothstep(-0.04, 0.05, d);
}

// Иконка спецшара (1=Slow песочные часы, 2=Reverse двойной шеврон, 3=Bomb звезда-детонатор)
float specialGlyphMask(int sp, vec2 p) {
  float d = 1.0;
  if (sp == 1) {
    // Slow: песочные часы
    vec2 ap = abs(p);
    float body = max(ap.x - ap.y * 0.92 - 0.06, ap.y - 0.42);
    float bars = max(ap.x - 0.42, abs(ap.y - 0.42) - 0.055);
    d = min(body, bars);
  } else if (sp == 2) {
    // Reverse: двойная стрелка назад <<
    float a1 = abs(abs(p.y) - (p.x + 0.24) * 1.1) - 0.075;
    float a2 = abs(abs(p.y) - (p.x - 0.10) * 1.1) - 0.075;
    float clip1 = max(a1, max(abs(p.y) - 0.36, -p.x - 0.26));
    float clip2 = max(a2, max(abs(p.y) - 0.36, -p.x + 0.08));
    d = min(clip1, clip2);
  } else if (sp == 3) {
    // Bomb: яркий 8-лучевой знак взрыва + ядро
    vec2 ap = abs(p);
    vec2 dp = abs(vec2(p.x + p.y, p.x - p.y) * 0.7071);
    float rays = min(min(ap.x, ap.y), min(dp.x, dp.y)) - 0.065;
    d = min(max(rays, length(p) - 0.52), length(p) - 0.20);
  }
  return 1.0 - smoothstep(-0.04, 0.04, d);
}

void main() {
  float r = length(vLocal);
  int cid = int(vColor + 0.5);
  int sp = int(vSpecial + 0.5);

  // 1. Мягкая падающая тень на дне каменного желоба
  float dSh = length(vLocal - vec2(0.18, 0.22));
  float shadowA = (1.0 - smoothstep(0.45, 1.08, dSh)) * 0.48;
  vec4 acc = vec4(0.04, 0.03, 0.02, shadowA);

  // 2. Пульсирующее внешнее свечение для спецшаров (Slow / Reverse / Bomb)
  if (sp > 0) {
    float pulse = 0.74 + 0.26 * sin(uTime * 7.5 + vRoll * 0.5);
    vec3 glowCol = (sp == 1)
      ? vec3(0.32, 0.90, 1.00)
      : (sp == 2 ? vec3(0.24, 0.96, 0.62) : vec3(1.00, 0.62, 0.16));
    float halo = (1.0 - smoothstep(0.84, 1.40, r)) * smoothstep(0.68, 0.94, r) * pulse;
    float ring = (1.0 - smoothstep(0.03, 0.11, abs(r - (1.08 + 0.06 * pulse)))) * 0.85;
    float ga = clamp(halo * 0.72 + ring * 0.75, 0.0, 0.92);
    acc.rgb = mix(acc.rgb, glowCol, ga);
    acc.a = max(acc.a, ga);
  }

  // 3. Глянцевый 3D-шар (единичная полусфера r <= 1)
  float sphereMask = 1.0 - smoothstep(0.93, 1.01, r);
  if (sphereMask > 0.002) {
    float nz = sqrt(max(0.0, 1.0 - min(r * r, 1.0)));
    vec3 N = normalize(vec3(vLocal.x, vLocal.y, nz));
    vec3 V = vec3(0.0, 0.0, 1.0);
    vec3 L = normalize(vec3(-0.48, -0.58, 0.66));
    vec3 H = normalize(L + V);

    vec3 baseCol;
    vec3 deepCol;
    vec3 glyphCol;
    getJewelColors(cid, baseCol, deepCol, glyphCol);

    float ndl = max(dot(N, L), 0.0);
    float fresnel = pow(1.0 - max(N.z, 0.0), 2.4);

    // Богатый самоцветный градиент: глубокая тень + тёплый солнечный объём + подповерхностный рефлекс снизу-справа
    vec3 col = mix(deepCol, baseCol, 0.24 + 0.76 * pow(ndl, 0.78));
    float sss = pow(max(dot(N, normalize(vec3(0.55, 0.60, 0.45))), 0.0), 2.2) * (1.0 - ndl * 0.5);
    col += baseCol * sss * 0.42;

    // Резной символ цвета, катящийся по 3D-кривизне шара вдоль трассы
    float ca = cos(-vAngle);
    float sa = sin(-vAngle);
    vec2 aligned = vec2(vLocal.x * ca - vLocal.y * sa, vLocal.x * sa + vLocal.y * ca);
    float cr = cos(vRoll);
    float sr = sin(vRoll);
    float rx = aligned.x * cr - nz * sr;
    float rz = aligned.x * sr + nz * cr;
    // Антиподальная проекция гарантирует, что узор всегда на переднем полушарии и плавно перекатывается
    float hemiFade = smoothstep(0.08, 0.42, abs(rz));
    vec2 glyphUv = vec2(rx * sign(rz + 1e-4), aligned.y) / (0.62 + 0.38 * abs(rz));

    if (sp > 0) {
      float spMask = specialGlyphMask(sp, vLocal * 1.15);
      vec3 spInk = (sp == 1)
        ? vec3(0.84, 0.98, 1.0)
        : (sp == 2 ? vec3(0.84, 1.0, 0.88) : vec3(1.0, 0.96, 0.78));
      float spRing = (1.0 - smoothstep(0.04, 0.10, abs(r - 0.78))) * 0.78;
      col = mix(col, spInk, clamp(spMask * 0.95 + spRing * 0.65, 0.0, 1.0));
    } else {
      float gm = colorGlyphMask(cid, glyphUv) * hemiFade;
      col = mix(col, glyphCol, gm * 0.78);
    }

    // Глянцевый двойной блик (лакированный самоцвет)
    float specBroad = pow(max(dot(N, H), 0.0), 18.0) * 0.34;
    float specSharp = pow(max(dot(N, H), 0.0), 86.0) * 0.96;
    col += vec3(1.0, 0.98, 0.92) * (specBroad + specSharp);

    // Чёткий тёмно-золотой ободок, отделяющий соседние шары в цепочке
    float rimDark = smoothstep(0.76, 0.98, r);
    col = mix(col, deepCol * 0.42, rimDark * 0.72);
    col += vec3(0.88, 0.78, 0.48) * fresnel * 0.16;

    // Вспышка при вставке шара в цепочку
    if (vFlash > 0.01) {
      col = mix(col, vec3(1.0, 0.96, 0.80), vFlash * 0.65);
    }

    acc.rgb = mix(acc.rgb, col, sphereMask);
    acc.a = mix(acc.a, 1.0, sphereMask);
  }

  if (acc.a <= 0.004) discard;
  fragColor = acc;
}
`;

export const SHAPE_VERT = `#version 300 es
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

export const SHAPE_FRAG = `#version 300 es
precision highp float;

in vec4 vColor;
in vec2 vLocal;
in float vKind;
in float vExtra;

out vec4 fragColor;

void main() {
  float a = vColor.a;
  if (vKind > 0.5 && vKind < 1.5) {
    // Круг / мягкий ореол / кольцо: vExtra < 0 -> мягкий ореол, vExtra == 0 -> чёткий круг, vExtra > 0 -> кольцо (внутренний радиус)
    float r = length(vLocal);
    if (vExtra < -0.001) {
      a *= pow(max(0.0, 1.0 - r), -vExtra);
    } else if (vExtra > 0.001) {
      float outer = 1.0 - smoothstep(0.90, 1.0, r);
      float inner = smoothstep(vExtra - 0.08, vExtra + 0.02, r);
      a *= outer * inner;
    } else {
      a *= 1.0 - smoothstep(0.86, 1.0, r);
    }
  } else if (vKind >= 1.5) {
    // Капсула со скруглёнными концами: vLocal.x ∈ [-halfLen, +halfLen], vLocal.y ∈ [-1, 1]
    float halfLen = max(0.0, vExtra);
    vec2 q = vec2(max(0.0, abs(vLocal.x) - halfLen), vLocal.y);
    a *= 1.0 - smoothstep(0.76, 1.0, length(q));
  }
  if (a <= 0.004) discard;
  fragColor = vec4(vColor.rgb, a);
}
`;
