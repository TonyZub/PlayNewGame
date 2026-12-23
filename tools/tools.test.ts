import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  buildPolyglotCartridge,
  encodePng,
  type InputSnapshot,
} from '@playnewgame/cartridge-core';
import { createGame } from './fixtures/bouncing-square';
import { resolveGameTarget } from './game-registry';
import {
  MAX_CARTRIDGE_BYTES,
  createJsdomHtmlParser,
  formatValidationReport,
  validateCartridgeBytes,
} from './validate-cartridge';

function makeInput(keys: string[] = []): InputSnapshot {
  return {
    keysDown: new Set(keys),
    pointerX: 0.5,
    pointerY: 0.5,
    pointerButtons: 0,
    wheelDelta: 0,
  };
}

describe('Bouncing Square fixture (tools/fixtures/bouncing-square.ts)', () => {
  it('satisfies byte-identical round-trip and identical 300-tick progression across bounces', () => {
    const g1 = createGame();
    g1.loadDefaultState();

    // Симулируем 240 тиков (4 секунды — гарантированы несколько отскоков от стен и смен цвета по mulberry32)
    for (let i = 0; i < 240; i++) {
      const keys = i % 60 < 20 ? ['ArrowRight', 'Space'] : i % 60 < 40 ? ['KeyW'] : [];
      g1.step(FIXED_DT, makeInput(keys));
    }

    const snap1 = g1.serializeState();
    expect(snap1.length).toBeLessThan(128);

    const g2 = createGame();
    g2.deserializeState(snap1);
    expect(g2.serializeState()).toEqual(snap1);

    // 300 тиков после восстановления обязаны дать побайтово тот же результат, что без сохранения
    for (let i = 0; i < 300; i++) {
      const keys = i % 45 < 15 ? ['ArrowDown', 'KeyA'] : [];
      const inp = makeInput(keys);
      g1.step(FIXED_DT, inp);
      g2.step(FIXED_DT, inp);
    }

    expect(g2.serializeState()).toEqual(g1.serializeState());
    expect(g1.getDebugOverlayGeometry?.().length).toBe(20);
  });
});

describe('Game registry & cartridge validator', () => {
  it('resolves built-in test fixtures and rejects unknown game names', () => {
    const t = resolveGameTarget('test');
    expect(t.entryPath.replace(/\\/g, '/')).toMatch(/tools\/fixtures\/bouncing-square\.ts$/);
    expect(t.defaultOutPath.replace(/\\/g, '/')).toMatch(/dist\/cartridges\/test\.png$/);

    const bs = resolveGameTarget('bouncing-square');
    expect(bs.defaultOutPath.replace(/\\/g, '/')).toMatch(
      /dist\/cartridges\/bouncing-square\.png$/,
    );

    expect(() => resolveGameTarget('non-existent-game-xyz')).toThrow(/Unknown game/);
  });

  it('validates a healthy polyglot cartridge and catches signature, CRC, pnGm, mirror, and budget faults', async () => {
    const parseHtml = createJsdomHtmlParser();
    const width = 16;
    const height = 12;
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 17) & 0xff;

    const game = createGame();
    game.loadDefaultState();
    const built = await buildPolyglotCartridge({
      width,
      height,
      rgb,
      gameId: game.meta.id,
      state: game.serializeState(),
      engineJs: 'console.log("ok");',
      parseHtml,
    });

    // 1. Валидный картридж проходит все проверки
    const okReport = await validateCartridgeBytes(built.bytes, {
      filePath: 'dist/cartridges/test.png',
      parseHtml,
    });
    expect(okReport.ok).toBe(true);
    expect(okReport.width).toBe(width);
    expect(okReport.height).toBe(height);
    expect(formatValidationReport(okReport)).toContain('[PASS]');
    expect(formatValidationReport(okReport)).toContain('Byte budget breakdown:');

    // 2. Битая сигнатура PNG
    const badSig = built.bytes.slice();
    badSig[0] = 0x00;
    const badSigReport = await validateCartridgeBytes(badSig, { parseHtml });
    expect(badSigReport.ok).toBe(false);
    expect(badSigReport.checks.find((c) => c.name === 'png-signature')?.ok).toBe(false);

    // 3. Битый CRC32 в IHDR
    const badCrc = built.bytes.slice();
    badCrc[16] ^= 0x01;
    const badCrcReport = await validateCartridgeBytes(badCrc, { parseHtml });
    expect(badCrcReport.ok).toBe(false);
    expect(badCrcReport.checks.find((c) => c.name === 'chunk-crc32')?.ok).toBe(false);

    // 4. Обычный PNG без pnGm и полиглотного хвоста
    const plainPng = await encodePng({ width, height, rgb });
    const plainReport = await validateCartridgeBytes(plainPng, { parseHtml });
    expect(plainReport.ok).toBe(false);
    expect(plainReport.checks.find((c) => c.name === 'pngm-chunk')?.ok).toBe(false);
    expect(plainReport.checks.find((c) => c.name === 'polyglot-reset-guard')?.ok).toBe(false);

    // 5. Превышение бюджета 550 КБ
    const oversized = new Uint8Array(MAX_CARTRIDGE_BYTES + 1);
    oversized.set(built.bytes, 0);
    const overReport = await validateCartridgeBytes(oversized, { parseHtml });
    expect(overReport.ok).toBe(false);
    expect(overReport.checks.find((c) => c.name === 'size-budget')?.ok).toBe(false);
  });
});
