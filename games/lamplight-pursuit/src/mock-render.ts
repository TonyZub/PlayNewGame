/**
 * Временный локальный mock-рендер (в зоне lamplight) для автономного запуска и тестов,
 * пока prockit реализует WebGL2 SDF-рендер в games/lamplight-pursuit/src/render/.
 */

import {
  OUTCOME_CAUGHT,
  OUTCOME_WON,
  SOLID_BARRICADE,
  SOLID_BEAM,
  type LamplightRenderFrame,
  type LamplightRenderer,
} from './render-types';

export function createMockRenderer(): LamplightRenderer {
  let ctx: CanvasRenderingContext2D | null = null;

  return {
    init(canvas: HTMLCanvasElement): void {
      ctx = canvas.getContext('2d');
    },

    render(frame: LamplightRenderFrame): void {
      if (!ctx) return;
      const c = ctx;
      const { width, height, cameraX, cameraY, hero, beacon } = frame;

      // 1. Фон: глубокий нуар / шиферно-синий градиент
      const bg = c.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#0a0f18');
      bg.addColorStop(1, '#05070b');
      c.fillStyle = bg;
      c.fillRect(0, 0, width, height);

      c.save();
      c.translate(-cameraX, -cameraY);

      // 2. Конус тёплого янтарного света фонаря
      if (hero.lanternRange > 2) {
        const grad = c.createRadialGradient(
          hero.lanternX,
          hero.lanternY,
          8,
          hero.lanternX,
          hero.lanternY,
          hero.lanternRange,
        );
        grad.addColorStop(0, `rgba(255, 198, 92, ${0.72 * hero.flicker})`);
        grad.addColorStop(0.55, `rgba(224, 132, 36, ${0.34 * hero.flicker})`);
        grad.addColorStop(1, 'rgba(180, 90, 20, 0)');
        c.fillStyle = grad;
        c.beginPath();
        c.moveTo(hero.lanternX, hero.lanternY);
        c.arc(
          hero.lanternX,
          hero.lanternY,
          hero.lanternRange,
          hero.lanternAngle - hero.lanternHalfCone,
          hero.lanternAngle + hero.lanternHalfCone,
        );
        c.closePath();
        c.fill();
      }

      // 3. Платформы, балки и баррикады
      for (let i = 0; i < frame.solids.length; i++) {
        const s = frame.solids[i];
        if (s.kind === SOLID_BARRICADE && s.intact <= 0.05) continue;
        if (s.kind === SOLID_BARRICADE) {
          c.fillStyle = `rgba(92, 54, 28, ${0.4 + s.intact * 0.6})`;
          c.strokeStyle = '#d48d44';
        } else if (s.kind === SOLID_BEAM) {
          c.fillStyle = '#141922';
          c.strokeStyle = '#334154';
        } else {
          c.fillStyle = '#090b10';
          c.strokeStyle = '#253142';
        }
        c.lineWidth = 2;
        c.fillRect(s.x, s.y, s.w, s.h);
        c.strokeRect(s.x + 1, s.y + 1, s.w - 2, s.h - 2);
      }

      // 4. Сигнальный маяк
      c.fillStyle = beacon.lit > 0.05 ? '#ffbe48' : '#2f4558';
      c.beginPath();
      c.arc(beacon.x, beacon.y, beacon.radius * 0.55, 0, Math.PI * 2);
      c.fill();

      // 5. Колбы масла
      for (let i = 0; i < frame.flasks.length; i++) {
        const f = frame.flasks[i];
        if (f.collected) continue;
        const bob = Math.sin(f.bobPhase) * 3;
        c.fillStyle = '#f5a623';
        c.beginPath();
        c.arc(f.x, f.y + bob, 7, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#ffe3a3';
        c.lineWidth = 1.5;
        c.stroke();
      }

      // 6. Теневые преследователи + Verlet хвосты/конечности + бирюзовые глаза
      for (let i = 0; i < frame.stalkers.length; i++) {
        const st = frame.stalkers[i];
        // Хвост
        c.strokeStyle = st.blindness > 0.35 ? '#885e3c' : '#050609';
        c.lineWidth = 4;
        c.beginPath();
        for (let k = 0; k < st.tailPoints.length; k += 2) {
          const px = st.tailPoints[k];
          const py = st.tailPoints[k + 1];
          if (k === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.stroke();

        // Конечности
        c.lineWidth = 2.5;
        for (let k = 0; k < st.limbPoints.length; k += 2) {
          c.beginPath();
          c.moveTo(st.x, st.y);
          c.lineTo(st.limbPoints[k], st.limbPoints[k + 1]);
          c.stroke();
        }

        // Корпус
        c.fillStyle = '#07090e';
        c.strokeStyle = st.blindness > 0.35 ? '#f5b041' : '#2a4a5e';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(st.x, st.y, st.radius, 0, Math.PI * 2);
        c.fill();
        c.stroke();

        // Светящиеся бирюзовые глаза
        c.fillStyle = st.blindness > 0.35 ? '#fff3c4' : '#4ff6ff';
        c.beginPath();
        c.arc(st.eyeX, st.eyeY, 3, 0, Math.PI * 2);
        c.fill();
      }

      // 7. Герой и фонарь
      c.fillStyle = '#181e28';
      c.strokeStyle = '#f2be6b';
      c.lineWidth = 2;
      c.fillRect(hero.x - hero.halfW, hero.y - hero.halfH, hero.halfW * 2, hero.halfH * 2);
      c.strokeRect(hero.x - hero.halfW, hero.y - hero.halfH, hero.halfW * 2, hero.halfH * 2);

      c.fillStyle = '#ffd573';
      c.beginPath();
      c.arc(hero.lanternX, hero.lanternY, 4.5, 0, Math.PI * 2);
      c.fill();

      c.restore();

      // 8. Компактная шкала масла в верхнем левом углу
      c.fillStyle = 'rgba(10, 14, 20, 0.72)';
      c.fillRect(14, 14, 146, 12);
      c.fillStyle = hero.oil < 0.2 ? '#e74c3c' : '#f5a623';
      c.fillRect(16, 16, Math.round(142 * hero.oil), 8);

      if (frame.outcome === OUTCOME_WON || frame.outcome === OUTCOME_CAUGHT) {
        c.fillStyle = 'rgba(5, 7, 11, 0.55)';
        c.fillRect(0, height * 0.42, width, 74);
        c.fillStyle = frame.outcome === OUTCOME_WON ? '#ffd36b' : '#58f2ff';
        c.font = 'bold 24px system-ui, sans-serif';
        c.textAlign = 'center';
        c.fillText(
          frame.outcome === OUTCOME_WON
            ? 'BEACON LIT — Press R to replay'
            : 'CONSUMED BY SHADOW — Press R to retry',
          width * 0.5,
          height * 0.42 + 46,
        );
      }
    },
  };
}
