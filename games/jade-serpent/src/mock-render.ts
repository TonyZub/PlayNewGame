/**
 * Временный локальный Canvas2D fallback-рендер для Jade Serpent (в зоне lamplight)
 * на время разработки храмового WebGL2-рендера (#33, prockit, src/render/).
 */

import {
  ORB_SPECIAL_BOMB,
  ORB_SPECIAL_REVERSE,
  ORB_SPECIAL_SLOW,
  type JadeRenderFrame,
  type JadeRenderer,
} from './render-types';

const ORB_PALETTE = [
  '#23b574', // 0: Jade
  '#e04040', // 1: Ruby
  '#2c82e8', // 2: Sapphire
  '#f0b22c', // 3: Amber
  '#a555ec', // 4: Amethyst
  '#e8eef2', // 5: Pearl
];

const ORB_GLOW = ['#7bf2b8', '#ff9a9a', '#8ac7ff', '#ffe58c', '#ddb0ff', '#ffffff'];

function drawOrb(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: number,
  special: number,
  flash: number,
): void {
  const fill = ORB_PALETTE[color % ORB_PALETTE.length];
  const hi = ORB_GLOW[color % ORB_GLOW.length];

  c.fillStyle = 'rgba(0,0,0,0.34)';
  c.beginPath();
  c.arc(x + 2, y + 4, r, 0, Math.PI * 2);
  c.fill();

  const grad = c.createRadialGradient(x - r * 0.32, y - r * 0.34, r * 0.15, x, y, r);
  grad.addColorStop(0, flash > 0.1 ? '#ffffff' : hi);
  grad.addColorStop(0.55, fill);
  grad.addColorStop(1, '#181410');

  c.fillStyle = grad;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();

  c.strokeStyle =
    special === ORB_SPECIAL_BOMB
      ? '#ffca44'
      : special === ORB_SPECIAL_SLOW
        ? '#72e8ff'
        : special === ORB_SPECIAL_REVERSE
          ? '#e58aff'
          : 'rgba(255,240,210,0.4)';
  c.lineWidth = special !== 0 ? 2.8 : 1.2;
  c.stroke();

  if (special !== 0) {
    c.fillStyle = '#fff9e6';
    c.font = 'bold 12px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(
      special === ORB_SPECIAL_BOMB ? 'B' : special === ORB_SPECIAL_SLOW ? 'S' : 'R',
      x,
      y + 0.5,
    );
  }
}

export function createMockJadeRenderer(): JadeRenderer {
  let ctx: CanvasRenderingContext2D | null = null;

  return {
    init(canvas: HTMLCanvasElement): void {
      ctx = canvas.getContext('2d');
    },

    render(frame: JadeRenderFrame): void {
      if (!ctx) return;
      const c = ctx;
      const { width, height, trackPoints, shooter } = frame;

      // 1. Тёплый каменный фон храма
      const bg = c.createRadialGradient(
        width * 0.5,
        height * 0.5,
        60,
        width * 0.5,
        height * 0.5,
        560,
      );
      bg.addColorStop(0, '#362e23');
      bg.addColorStop(1, '#1b1610');
      c.fillStyle = bg;
      c.fillRect(0, 0, width, height);

      // 2. Углублённый желоб сплайн-трассы
      if (trackPoints.length >= 4) {
        c.lineCap = 'round';
        c.lineJoin = 'round';

        c.strokeStyle = '#120f0b';
        c.lineWidth = 38;
        c.beginPath();
        c.moveTo(trackPoints[0], trackPoints[1]);
        for (let i = 2; i < trackPoints.length; i += 2) {
          c.lineTo(trackPoints[i], trackPoints[i + 1]);
        }
        c.stroke();

        c.strokeStyle = '#4f4331';
        c.lineWidth = 30;
        c.stroke();

        c.strokeStyle = '#241e17';
        c.lineWidth = 24;
        c.stroke();
      }

      // 3. Нефритовый портал входа и золотой череп-приёмник
      c.fillStyle = '#1f7a58';
      c.strokeStyle = '#d8b25a';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(frame.portalX, frame.portalY, 22, 0, Math.PI * 2);
      c.fill();
      c.stroke();

      c.fillStyle = frame.skullDanger > 0.2 ? '#ff6a33' : '#d8a63c';
      c.strokeStyle = '#3b240c';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(frame.skullX, frame.skullY, 24, 0, Math.PI * 2);
      c.fill();
      c.stroke();

      // 4. Прицельный пунктир
      c.save();
      c.setLineDash([6, 6]);
      c.strokeStyle = 'rgba(130, 240, 190, 0.45)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(shooter.x, shooter.y);
      c.lineTo(shooter.aimEndX, shooter.aimEndY);
      c.stroke();
      c.restore();

      // 5. Цепочка шаров
      for (let i = 0; i < frame.orbs.length; i++) {
        const o = frame.orbs[i];
        drawOrb(c, o.x, o.y, o.radius, o.color, o.special, o.insertFlash);
      }

      // 6. Летящие снаряды
      for (let i = 0; i < frame.shots.length; i++) {
        const s = frame.shots[i];
        drawOrb(c, s.x, s.y, s.radius, s.color, s.special, 0.2);
      }

      // 7. Взрывы и комбо-кольца
      for (let i = 0; i < frame.bursts.length; i++) {
        const b = frame.bursts[i];
        const rad = b.radius * (0.4 + b.age * 1.1);
        c.strokeStyle = `rgba(255, 224, 130, ${(1 - b.age).toFixed(2)})`;
        c.lineWidth = 3;
        c.beginPath();
        c.arc(b.x, b.y, rad, 0, Math.PI * 2);
        c.stroke();
      }

      // 8. Пушка-идол с текущим и следующим шаром
      c.save();
      c.translate(shooter.x, shooter.y);
      c.rotate(shooter.angle);
      const recoilOff = -shooter.recoil * 6;
      c.fillStyle = '#246e52';
      c.strokeStyle = '#e5be62';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(recoilOff, 0, 28, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      // Носик-клюв идола
      c.fillStyle = '#e5be62';
      c.fillRect(14 + recoilOff, -8, 16, 16);
      c.restore();

      // Текущий шар в пасти идола
      const muzzleX = shooter.x + Math.cos(shooter.angle) * (24 - shooter.recoil * 6);
      const muzzleY = shooter.y + Math.sin(shooter.angle) * (24 - shooter.recoil * 6);
      drawOrb(c, muzzleX, muzzleY, 13, shooter.currentColor, shooter.currentSpecial, 0);

      // Следующий шар в короне/гнезде идола (зона смены)
      const backX = shooter.x - Math.cos(shooter.angle) * 10;
      const backY = shooter.y - Math.sin(shooter.angle) * 10;
      drawOrb(c, backX, backY, 8, shooter.nextColor, 0, 0);

      // 9. Верхний HUD (уровень, счёт, комбо, полоса прогресса)
      c.fillStyle = 'rgba(18, 14, 10, 0.78)';
      c.fillRect(12, 10, 390, 28);
      c.fillStyle = '#f2d99b';
      c.font = '600 13px system-ui, sans-serif';
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      const comboText = frame.combo > 1 ? `  |  x${frame.combo} COMBO` : '';
      c.fillText(
        `Lv ${frame.levelIndex + 1}/${frame.levelCount} ${frame.levelName}  |  Score ${frame.score}${comboText}`,
        22,
        24,
      );

      // Полоса прогресса уровня
      c.fillStyle = 'rgba(18, 14, 10, 0.78)';
      c.fillRect(420, 16, 200, 14);
      c.fillStyle = '#36c989';
      c.fillRect(422, 18, Math.round(196 * frame.progress), 10);
    },
  };
}
