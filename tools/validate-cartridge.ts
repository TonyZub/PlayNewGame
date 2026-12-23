/**
 * CLI-валидатор PNG/HTML-картриджей PlayNewGame (`npm run validate -- <file.png> [--json]`).
 * Проверяет все гейты спецификации docs/SPEC.md §1, §3, §8.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import {
  PNGM_FLAG_DEFLATE_RAW,
  decodePnGmPayload,
  decodePng,
  encodePnGmPayload,
  hasPngSignature,
  parsePolyglot,
  type HtmlParser,
  type PngChunk,
  type PolyglotSections,
} from '@playnewgame/cartridge-core';

export const MAX_CARTRIDGE_BYTES = 550 * 1024;
export const MAX_STATE_BYTES = 8 * 1024;

export interface ValidationCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface CartridgeValidationReport {
  ok: boolean;
  filePath?: string;
  width: number | null;
  height: number | null;
  gameIdHash: number | null;
  rawStateBytes: number | null;
  chunks: Array<{
    type: string;
    offset: number;
    totalLength: number;
    crcHex: string;
    crcValid: boolean;
  }>;
  sections: PolyglotSections | null;
  checks: ValidationCheck[];
}

export function createJsdomHtmlParser(): HtmlParser {
  const dom = new JSDOM('');
  const parser = new dom.window.DOMParser();
  return (html: string) => parser.parseFromString(html, 'text/html');
}

function formatBytes(n: number): string {
  return `${n.toLocaleString('en-US')} B (${(n / 1024).toFixed(2)} KB)`;
}

function pct(part: number, total: number): string {
  return total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%';
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Прогоняет все структурные, бинарные, HTML5-полиглотные и бюджетные проверки картриджа.
 */
export async function validateCartridgeBytes(
  bytes: Uint8Array,
  options?: { filePath?: string; parseHtml?: HtmlParser },
): Promise<CartridgeValidationReport> {
  const checks: ValidationCheck[] = [];
  const parseHtml = options?.parseHtml ?? createJsdomHtmlParser();

  // 1. Бюджет размера файла (≤ 550 КБ)
  const sizeOk = bytes.length > 0 && bytes.length <= MAX_CARTRIDGE_BYTES;
  checks.push({
    name: 'size-budget',
    ok: sizeOk,
    detail: sizeOk
      ? `${formatBytes(bytes.length)} <= 550 KB`
      : `${formatBytes(bytes.length)} exceeds 550 KB hard limit (or empty)`,
  });

  // 2. Сигнатура PNG
  const sigOk = hasPngSignature(bytes);
  checks.push({
    name: 'png-signature',
    ok: sigOk,
    detail: sigOk ? 'Valid 8-byte PNG signature' : 'Invalid PNG signature',
  });

  if (!sigOk) {
    return {
      ok: false,
      filePath: options?.filePath,
      width: null,
      height: null,
      gameIdHash: null,
      rawStateBytes: null,
      chunks: [],
      sections: null,
      checks,
    };
  }

  // 3. Разбор чанков, CRC32 и полиглотного хвоста
  let parsed: Awaited<ReturnType<typeof parsePolyglot>>;
  try {
    parsed = await parsePolyglot(bytes, { verifyCrc: false, parseHtml });
  } catch (err) {
    checks.push({
      name: 'png-structure',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
    return {
      ok: false,
      filePath: options?.filePath,
      width: null,
      height: null,
      gameIdHash: null,
      rawStateBytes: null,
      chunks: [],
      sections: null,
      checks,
    };
  }

  const chunkSummary = parsed.chunks.map((c: PngChunk) => ({
    type: c.type,
    offset: c.offset,
    totalLength: c.totalLength,
    crcHex: `0x${c.crc.toString(16).padStart(8, '0')}`,
    crcValid: c.crcValid,
  }));

  const badCrcs = parsed.chunks.filter((c) => !c.crcValid);
  checks.push({
    name: 'chunk-crc32',
    ok: badCrcs.length === 0,
    detail:
      badCrcs.length === 0
        ? `All ${parsed.chunks.length} chunks passed CRC32`
        : `CRC32 mismatch in: ${badCrcs.map((c) => `${c.type}@${c.offset}`).join(', ')}`,
  });

  // 4. Полное декодирование PNG (IHDR ↔ IDAT, 8-bit RGB, scanline filters)
  let width: number | null = parsed.ihdr?.width ?? null;
  let height: number | null = parsed.ihdr?.height ?? null;
  try {
    const decoded = await decodePng(bytes);
    width = decoded.width;
    height = decoded.height;
    checks.push({
      name: 'ihdr-idat',
      ok: true,
      detail: `${decoded.width}x${decoded.height} 8-bit RGB (colorType=${decoded.colorType}), ${decoded.rgb.length.toLocaleString('en-US')} RGB bytes decoded`,
    });
  } catch (err) {
    checks.push({
      name: 'ihdr-idat',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 5. Чанк pnGm, бюджет стейта и round-trip (encode → decode)
  let gameIdHash: number | null = null;
  let rawStateBytes: number | null = null;
  if (!parsed.pnGm) {
    checks.push({
      name: 'pngm-chunk',
      ok: false,
      detail: 'Missing required pnGm chunk',
    });
  } else {
    gameIdHash = parsed.pnGm.gameIdHash;
    rawStateBytes = parsed.pnGm.state.length;
    try {
      const reencoded = await encodePnGmPayload({
        gameId: parsed.pnGm.gameIdHash,
        state: parsed.pnGm.state,
        compress: parsed.pnGm.compressed,
        extraFlags: parsed.pnGm.flags & ~PNGM_FLAG_DEFLATE_RAW,
      });
      const redecoded = await decodePnGmPayload(reencoded);
      const roundTripOk =
        redecoded.magic === parsed.pnGm.magic &&
        redecoded.gameIdHash === parsed.pnGm.gameIdHash &&
        redecoded.flags === parsed.pnGm.flags &&
        bytesEqual(redecoded.state, parsed.pnGm.state);
      const stateBudgetOk = parsed.pnGm.state.length <= MAX_STATE_BYTES;

      checks.push({
        name: 'pngm-roundtrip',
        ok: roundTripOk && stateBudgetOk,
        detail:
          roundTripOk && stateBudgetOk
            ? `PG01 gameIdHash=0x${parsed.pnGm.gameIdHash.toString(16).padStart(8, '0')}, raw=${parsed.pnGm.state.length} B, stored=${parsed.pnGm.storedLength} B (deflate-raw=${String(parsed.pnGm.compressed)})`
            : !roundTripOk
              ? 'pnGm round-trip mismatch'
              : `Raw state ${parsed.pnGm.state.length} B exceeds 8 KB budget`,
      });
    } catch (err) {
      checks.push({
        name: 'pngm-roundtrip',
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 6. Полиглотный хвост (Reset Guard, #png-state зеркало, #png-engine, HTML5 DOMParser)
  checks.push({
    name: 'polyglot-reset-guard',
    ok: parsed.hasResetGuard,
    detail: parsed.hasResetGuard
      ? 'HTML Reset Guard present after IEND'
      : 'Missing HTML Reset Guard after IEND',
  });

  checks.push({
    name: 'polyglot-state-mirror',
    ok: parsed.stateBase64 !== null && parsed.mirrorMatchesPnGm,
    detail:
      parsed.stateBase64 !== null && parsed.mirrorMatchesPnGm
        ? `#png-state Base64 mirror matches canonical pnGm (${parsed.sections.stateMirrorBytes} B)`
        : '#png-state missing or does not match canonical pnGm payload',
  });

  const hasEngine = parsed.engineJs !== null && parsed.engineJs.length > 0;
  checks.push({
    name: 'polyglot-engine',
    ok: hasEngine,
    detail: hasEngine
      ? `#png-engine present (${formatBytes(parsed.sections.engineBytes)})`
      : 'Missing or empty #png-engine script',
  });

  checks.push({
    name: 'polyglot-html5-domparser',
    ok: parsed.htmlValid === true,
    detail:
      parsed.htmlValid === true
        ? 'DOMParser (iso-8859-1 -> text/html) verified #png-state and #png-engine byte-for-byte'
        : (parsed.htmlError ?? 'HTML5 DOMParser verification failed'),
  });

  return {
    ok: checks.every((c) => c.ok),
    filePath: options?.filePath,
    width,
    height,
    gameIdHash,
    rawStateBytes,
    chunks: chunkSummary,
    sections: parsed.sections,
    checks,
  };
}

export function formatValidationReport(report: CartridgeValidationReport): string {
  const lines: string[] = [];
  const label = report.filePath ? path.basename(report.filePath) : '<buffer>';
  lines.push(`[${report.ok ? 'PASS' : 'FAIL'}] Cartridge validation: ${label}`);

  for (const check of report.checks) {
    lines.push(`  ${check.ok ? '✓' : '✗'} ${check.name}: ${check.detail}`);
  }

  if (report.chunks.length > 0) {
    lines.push('  Chunks:');
    for (const c of report.chunks) {
      lines.push(
        `    - ${c.type} @ ${c.offset} (${c.totalLength} B, crc=${c.crcHex} ${c.crcValid ? 'OK' : 'BAD'})`,
      );
    }
  }

  if (report.sections) {
    const s = report.sections;
    const pixelsBytes =
      s.signatureBytes + s.ihdrBytes + s.idatBytes + s.iendBytes + s.otherChunkBytes;
    const stateTotalBytes = s.pnGmBytes + s.stateMirrorBytes;
    const engineAndGlueBytes = s.tailBytes - s.stateMirrorBytes;
    lines.push('  Byte budget breakdown:');
    lines.push(
      `    - Pixels (PNG/IDAT):  ${formatBytes(pixelsBytes)} (${pct(pixelsBytes, s.totalBytes)})`,
    );
    lines.push(
      `    - State (pnGm+b64):   ${formatBytes(stateTotalBytes)} (${pct(stateTotalBytes, s.totalBytes)})` +
        (report.rawStateBytes !== null ? ` [raw state: ${report.rawStateBytes} B]` : ''),
    );
    lines.push(
      `    - Engine + HTML tail: ${formatBytes(engineAndGlueBytes)} (${pct(engineAndGlueBytes, s.totalBytes)}) [engine JS: ${formatBytes(s.engineBytes)}]`,
    );
    lines.push(
      `    - Total:              ${formatBytes(s.totalBytes)} / 550.00 KB (${pct(s.totalBytes, MAX_CARTRIDGE_BYTES)} of hard limit)`,
    );
  }

  return lines.join('\n');
}

function isDirectRun(metaUrl: string): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  return pathToFileURL(path.resolve(arg)).href === metaUrl;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const positional = args.filter((a) => !a.startsWith('--'));
  const target = positional[0];

  if (!target) {
    console.error('Usage: npm run validate -- <file.png> [--json]');
    process.exit(1);
  }

  const filePath = path.resolve(process.cwd(), target);
  if (!fs.existsSync(filePath)) {
    console.error(`[FAIL] File not found: ${filePath}`);
    process.exit(1);
  }

  const bytes = new Uint8Array(fs.readFileSync(filePath));
  const report = await validateCartridgeBytes(bytes, { filePath });

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatValidationReport(report));
  }

  process.exit(report.ok ? 0 : 1);
}

if (isDirectRun(import.meta.url)) {
  void main().catch((err: unknown) => {
    console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
    process.exit(1);
  });
}
