// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildPolyglotCartridge, encodePng } from '@playnewgame/cartridge-core';
import {
  LIVING_PHOTO_HOLD_MS,
  LIVING_PHOTO_SCAN_MS,
  LIVING_PHOTO_TOTAL_MS,
  parseGalleryManifest,
} from './dropzone';
import {
  MAX_CARTRIDGE_BYTES,
  SANDBOX_ATTRIBUTES,
  SandboxHost,
  buildSandboxSrcdoc,
  inspectCartridgeBytes,
} from './sandbox-host';
import {
  XRayInspector,
  buildXRayReport,
  formatBytes,
  formatHexOffset,
  formatPercent,
} from './xray-inspector';

function makeTestRgb(width: number, height: number): Uint8Array {
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 3;
      rgb[idx] = (x * 7) & 0xff;
      rgb[idx + 1] = (y * 11) & 0xff;
      rgb[idx + 2] = ((x + y) * 5) & 0xff;
    }
  }
  return rgb;
}

describe('sandbox-host & X-Ray inspector', () => {
  it('разбирает валидный полиглот-картридж и строит полный X-Ray отчёт', async () => {
    const built = await buildPolyglotCartridge({
      width: 32,
      height: 18,
      rgb: makeTestRgb(32, 18),
      gameId: 'test-game',
      state: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
      engineJs: 'console.log("hello-cartridge");',
    });

    const loaded = await inspectCartridgeBytes(built.bytes, { fileName: 'demo.png' });
    expect(loaded.polyglotCompatible).toBe(true);
    expect(loaded.allCrcsValid).toBe(true);
    expect(loaded.withinBudget).toBe(true);
    expect(loaded.issues).toEqual([]);

    const report = buildXRayReport(loaded);
    expect(report.fileName).toBe('demo.png');
    expect(report.resolution).toEqual([32, 18]);
    expect(report.polyglotCompatible).toBe(true);
    expect(report.compressedState).toBe(true);
    expect(report.gameIdHashHex).toMatch(/^0x[0-9a-f]{8}$/);

    const types = report.rows.map((r) => r.type);
    expect(types).toEqual(['IHDR', 'IDAT', 'pnGm', 'IEND', 'POLYGLOT_TAIL']);
    expect(report.rows.slice(0, 4).every((r) => r.crcStatus === 'valid')).toBe(true);
    expect(report.rows[4]?.crcStatus).toBe('n/a');
    expect(report.rows[4]?.offset).toBe(built.pngBytesLength);
    expect(report.rows[4]?.size).toBe(built.tailBytesLength);

    expect(report.budget.totalBytes).toBe(built.bytes.length);
    expect(report.budget.maxBytes).toBe(MAX_CARTRIDGE_BYTES);
    expect(report.budget.rawStateBytes).toBe(8);
    expect(report.budget.pixelsBytes + report.budget.stateBytes + report.budget.engineBytes).toBe(
      report.budget.totalBytes,
    );
    expect(
      report.budget.pixelsPercent + report.budget.statePercent + report.budget.enginePercent,
    ).toBeCloseTo(100, 5);
  });

  it('обнаруживает битый CRC32 без падения и отмечает проблемный чанк в X-Ray', async () => {
    const built = await buildPolyglotCartridge({
      width: 16,
      height: 16,
      rgb: makeTestRgb(16, 16),
      gameId: 'crc-test',
      state: new Uint8Array([42, 43, 44]),
      engineJs: 'window.__ok = true;',
    });

    const corrupted = built.bytes.slice();
    // Портим последний байт CRC чанка IHDR (сигнатура 8 + len 4 + type 4 + data 13 + crc 4 => offset 32)
    corrupted[32] ^= 0xff;

    const loaded = await inspectCartridgeBytes(corrupted, { fileName: 'corrupted.png' });
    expect(loaded.allCrcsValid).toBe(false);
    expect(loaded.polyglotCompatible).toBe(false);
    expect(loaded.issues.some((m) => m.includes('CRC32'))).toBe(true);

    const report = buildXRayReport(loaded);
    expect(report.rows[0]?.type).toBe('IHDR');
    expect(report.rows[0]?.crcStatus).toBe('invalid');
    expect(report.rows[1]?.crcStatus).toBe('valid');
  });

  it('корректно диагностирует обычный PNG без pnGm и полиглотного хвоста', async () => {
    const plainPng = await encodePng({
      width: 16,
      height: 16,
      rgb: makeTestRgb(16, 16),
    });

    const loaded = await inspectCartridgeBytes(plainPng, { fileName: 'plain.png' });
    expect(loaded.allCrcsValid).toBe(true);
    expect(loaded.polyglotCompatible).toBe(false);
    expect(loaded.issues.length).toBeGreaterThanOrEqual(3);

    const report = buildXRayReport(loaded);
    expect(report.rows.map((r) => r.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(() => buildSandboxSrcdoc(loaded.parsed)).toThrow('#png-engine');
  });

  it('отклоняет не-PNG файлы с понятной ошибкой', async () => {
    await expect(
      inspectCartridgeBytes(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), { fileName: 'bad.png' }),
    ).rejects.toThrow('PNG');
  });

  it('собирает изолированный srcdoc и монтирует sandbox iframe строго с allow-scripts allow-downloads', async () => {
    const built = await buildPolyglotCartridge({
      width: 16,
      height: 16,
      rgb: makeTestRgb(16, 16),
      gameId: 'sandbox-test',
      state: new Uint8Array([9, 8, 7]),
      engineJs: 'const s = "</script>"; window.__ran = s;',
    });

    const loaded = await inspectCartridgeBytes(built.bytes, { fileName: 'sandbox.png' });
    const srcdoc = buildSandboxSrcdoc(loaded.parsed);
    expect(srcdoc).toContain('id="png-state"');
    expect(srcdoc).toContain('id="png-engine"');
    expect(srcdoc).toContain('<\\/script>');

    const hostEl = document.createElement('div');
    const host = new SandboxHost(hostEl);
    const iframe = host.mount(loaded);
    expect(iframe.getAttribute('sandbox')).toBe(SANDBOX_ATTRIBUTES);
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe.srcdoc).toBe(srcdoc);

    host.destroy();
    expect(hostEl.children.length).toBe(0);
  });

  it('рендерит DOM панели XRayInspector, таблицу чанков и сворачивание', async () => {
    const built = await buildPolyglotCartridge({
      width: 32,
      height: 18,
      rgb: makeTestRgb(32, 18),
      gameId: 'ui-test',
      state: new Uint8Array([10, 20, 30, 40]),
      engineJs: 'void 0;',
    });
    const loaded = await inspectCartridgeBytes(built.bytes, { fileName: 'ui-test.png' });

    const container = document.createElement('div');
    const inspector = new XRayInspector(container);

    expect(inspector.isCollapsed()).toBe(false);
    inspector.renderCartridge(loaded);

    expect(container.querySelector('[data-xray-status="ok"]')?.textContent).toContain(
      'Полиглот-совместимость проверена',
    );
    const renderedChunks = [...container.querySelectorAll('[data-chunk-type]')].map((el) =>
      el.getAttribute('data-chunk-type'),
    );
    expect(renderedChunks).toEqual(['IHDR', 'IDAT', 'pnGm', 'IEND', 'POLYGLOT_TAIL']);

    const toggle = container.querySelector<HTMLButtonElement>('[data-xray-toggle]');
    expect(toggle).not.toBeNull();
    toggle?.click();
    expect(inspector.isCollapsed()).toBe(true);
    expect(container.querySelector('[data-xray-panel]')?.getAttribute('data-collapsed')).toBe(
      'true',
    );
  });

  it('форматирует байты, смещения и разбирает манифест галереи + тайминги анимации', () => {
    expect(formatBytes(512)).toBe('512 Б');
    expect(formatBytes(2048)).toBe('2.00 КБ');
    expect(formatHexOffset(46290)).toBe('0x00B4D2');
    expect(formatPercent(12.34)).toBe('12.3%');

    expect(LIVING_PHOTO_HOLD_MS).toBe(150);
    expect(LIVING_PHOTO_SCAN_MS).toBe(250);
    expect(LIVING_PHOTO_TOTAL_MS).toBe(400);

    const parsed = parseGalleryManifest({
      cartridges: [
        {
          id: 'test',
          fileName: 'test.png',
          title: 'Bouncing Square',
          subtitle: 'Demo',
          url: './cartridges/test.png',
          source: 'dist',
          sizeBytes: 69169,
        },
        { invalid: true },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.fileName).toBe('test.png');
    expect(parseGalleryManifest(null)).toEqual([]);
  });
});
