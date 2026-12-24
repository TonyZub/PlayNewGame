/**
 * Панель X-Ray инспектора: разбор PNG-чанков, статуса CRC32, шкалы распределения
 * бюджета байт (пиксели / сейв / движок) и проверки полиглот-совместимости.
 * Источник требований: docs/SPEC.md §6.5.
 */

import { getMessages, type Locale } from './i18n';
import {
  MAX_CARTRIDGE_BYTES,
  triggerCartridgeDownload,
  type LoadedCartridge,
} from './sandbox-host';

export type XRayCrcStatus = 'valid' | 'invalid' | 'n/a';

export interface XRayChunkRow {
  readonly type: string;
  readonly offset: number;
  readonly size: number;
  readonly crcHex: string;
  readonly crcStatus: XRayCrcStatus;
  readonly description: string;
}

export interface XRayBudgetBreakdown {
  readonly totalBytes: number;
  readonly maxBytes: number;
  readonly withinBudget: boolean;
  readonly limitPercent: number;
  readonly pixelsBytes: number;
  readonly pixelsPercent: number;
  readonly stateBytes: number;
  readonly statePercent: number;
  readonly rawStateBytes: number | null;
  readonly engineBytes: number;
  readonly enginePercent: number;
  readonly engineJsBytes: number;
}

export interface XRayReport {
  readonly fileName: string;
  readonly resolution: [number, number] | null;
  readonly gameIdHashHex: string | null;
  readonly compressedState: boolean | null;
  readonly polyglotCompatible: boolean;
  readonly issues: readonly string[];
  readonly rows: readonly XRayChunkRow[];
  readonly budget: XRayBudgetBreakdown;
}

export function formatBytes(bytes: number, locale: Locale = 'ru'): string {
  const m = getMessages(locale);
  if (bytes < 1024) return `${bytes} ${m.byteUnitB}`;
  return `${(bytes / 1024).toFixed(2)} ${m.byteUnitKB}`;
}

export function formatHexOffset(offset: number): string {
  return `0x${offset.toString(16).toUpperCase().padStart(6, '0')}`;
}

export function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`;
}

function ratioPercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return (part / total) * 100;
}

/**
 * Преобразует разобранный картридж в структурированный отчёт X-Ray.
 * Формулы бюджета синхронизированы с CLI-валидатором `tools/validate-cartridge.ts`.
 */
export function buildXRayReport(cartridge: LoadedCartridge, locale: Locale = 'ru'): XRayReport {
  const { parsed } = cartridge;
  const m = getMessages(locale);
  const rows: XRayChunkRow[] = parsed.chunks.map((chunk) => ({
    type: chunk.type,
    offset: chunk.offset,
    size: chunk.totalLength,
    crcHex: `0x${chunk.crc.toString(16).padStart(8, '0')}`,
    crcStatus: chunk.crcValid ? 'valid' : 'invalid',
    description: m.chunkDescriptions[chunk.type] ?? m.chunkDefaultDesc,
  }));

  if (parsed.tail.length > 0) {
    rows.push({
      type: 'POLYGLOT_TAIL',
      offset: parsed.iendEndOffset,
      size: parsed.tail.length,
      crcHex: '—',
      crcStatus: 'n/a',
      description: m.chunkDescriptions['POLYGLOT_TAIL'] ?? m.chunkDefaultDesc,
    });
  }

  const s = parsed.sections;
  const pixelsBytes =
    s.signatureBytes + s.ihdrBytes + s.idatBytes + s.iendBytes + s.otherChunkBytes;
  const stateBytes = s.pnGmBytes + s.stateMirrorBytes;
  const engineBytes = Math.max(0, s.tailBytes - s.stateMirrorBytes);

  const budget: XRayBudgetBreakdown = {
    totalBytes: s.totalBytes,
    maxBytes: MAX_CARTRIDGE_BYTES,
    withinBudget: cartridge.withinBudget,
    limitPercent: ratioPercent(s.totalBytes, MAX_CARTRIDGE_BYTES),
    pixelsBytes,
    pixelsPercent: ratioPercent(pixelsBytes, s.totalBytes),
    stateBytes,
    statePercent: ratioPercent(stateBytes, s.totalBytes),
    rawStateBytes: parsed.pnGm ? parsed.pnGm.state.length : null,
    engineBytes,
    enginePercent: ratioPercent(engineBytes, s.totalBytes),
    engineJsBytes: s.engineBytes,
  };

  return {
    fileName: cartridge.fileName,
    resolution: parsed.ihdr ? [parsed.ihdr.width, parsed.ihdr.height] : null,
    gameIdHashHex: parsed.pnGm ? `0x${parsed.pnGm.gameIdHash.toString(16).padStart(8, '0')}` : null,
    compressedState: parsed.pnGm ? parsed.pnGm.compressed : null,
    polyglotCompatible: cartridge.polyglotCompatible,
    issues: cartridge.issues,
    rows,
    budget,
  };
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface XRayInspectorOptions {
  initiallyCollapsed?: boolean;
  locale?: Locale;
  onCollapseChange?: (collapsed: boolean) => void;
}

/**
 * Сворачиваемая UI-панель X-Ray инспектора с поддержкой динамической смены языка.
 */
export class XRayInspector {
  private readonly root: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly kickerEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly onCollapseChange?: (collapsed: boolean) => void;
  private collapsed: boolean;
  private locale: Locale;
  private currentCartridge: LoadedCartridge | null = null;

  constructor(container: HTMLElement, options?: XRayInspectorOptions) {
    this.collapsed = options?.initiallyCollapsed ?? false;
    this.locale = options?.locale ?? 'ru';
    this.onCollapseChange = options?.onCollapseChange;

    const m = getMessages(this.locale);

    this.root = el('aside', 'xray-panel');
    this.root.setAttribute('data-xray-panel', '');
    this.root.setAttribute('aria-label', m.xrayAria);

    const header = el('div', 'xray-header');
    const titleWrap = el('div', 'xray-title-wrap');
    this.kickerEl = el('span', 'xray-kicker', m.xrayKicker);
    this.titleEl = el('h2', 'xray-title', m.xrayTitle);
    titleWrap.append(this.kickerEl, this.titleEl);

    this.toggleBtn = el('button', 'btn btn-ghost xray-toggle');
    this.toggleBtn.type = 'button';
    this.toggleBtn.setAttribute('data-xray-toggle', '');
    this.toggleBtn.addEventListener('click', () => {
      this.setCollapsed(!this.collapsed);
    });

    header.append(titleWrap, this.toggleBtn);

    this.bodyEl = el('div', 'xray-body');
    this.root.append(header, this.bodyEl);
    container.replaceChildren(this.root);

    this.applyCollapsedState();
    this.renderEmpty();
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
    const m = getMessages(this.locale);
    this.root.setAttribute('aria-label', m.xrayAria);
    this.kickerEl.textContent = m.xrayKicker;
    this.titleEl.textContent = m.xrayTitle;
    this.applyCollapsedState();
    if (this.currentCartridge) {
      this.renderCartridge(this.currentCartridge);
    } else {
      this.renderEmpty();
    }
  }

  isCollapsed(): boolean {
    return this.collapsed;
  }

  setCollapsed(collapsed: boolean): void {
    this.collapsed = collapsed;
    this.applyCollapsedState();
    this.onCollapseChange?.(collapsed);
  }

  renderEmpty(): void {
    this.currentCartridge = null;
    const m = getMessages(this.locale);
    const empty = el('div', 'xray-empty');
    empty.append(
      el('p', 'xray-empty-title', m.xrayEmptyTitle),
      el('p', 'xray-empty-text', m.xrayEmptyText),
    );
    this.bodyEl.replaceChildren(empty);
  }

  renderCartridge(cartridge: LoadedCartridge): XRayReport {
    this.currentCartridge = cartridge;
    const m = getMessages(this.locale);
    const report = buildXRayReport(cartridge, this.locale);
    const fragment = document.createDocumentFragment();

    // 1. Статус полиглот-совместимости и кнопка скачивания
    const statusCard = el(
      'div',
      `xray-status ${report.polyglotCompatible ? 'xray-status-ok' : 'xray-status-warn'}`,
    );
    statusCard.setAttribute('data-xray-status', report.polyglotCompatible ? 'ok' : 'warn');

    const statusBadge = el(
      'div',
      'xray-status-label',
      report.polyglotCompatible ? m.xrayStatusOk : m.xrayStatusWarn,
    );
    const fileLabel = el('div', 'xray-file-name', report.fileName);
    statusCard.append(statusBadge, fileLabel);

    if (report.issues.length > 0) {
      const issueList = el('ul', 'xray-issues');
      for (const issue of report.issues) {
        issueList.append(el('li', undefined, issue));
      }
      statusCard.append(issueList);
    }

    const downloadBtn = el('button', 'btn btn-secondary xray-download', m.downloadPng);
    downloadBtn.type = 'button';
    downloadBtn.setAttribute('data-xray-download', '');
    downloadBtn.addEventListener('click', () => {
      if (this.currentCartridge) {
        triggerCartridgeDownload(this.currentCartridge.bytes, this.currentCartridge.fileName);
      }
    });
    statusCard.append(downloadBtn);
    fragment.append(statusCard);

    // 2. Метаданные
    const metaGrid = el('div', 'xray-meta-grid');
    metaGrid.append(
      this.createMetaChip(
        m.xrayMetaFrame,
        report.resolution ? `${report.resolution[0]}×${report.resolution[1]} RGB` : '—',
      ),
      this.createMetaChip('pnGm ID', report.gameIdHashHex ?? '—'),
      this.createMetaChip(
        m.xrayMetaRawSave,
        report.budget.rawStateBytes !== null
          ? formatBytes(report.budget.rawStateBytes, this.locale)
          : '—',
      ),
      this.createMetaChip(
        m.xrayMetaCompression,
        report.compressedState === null ? '—' : report.compressedState ? 'deflate-raw' : 'raw',
      ),
    );
    fragment.append(metaGrid);

    // 3. Шкала бюджета: Пиксели / Сжатый сейв / Движок + доля от 550 КБ
    const budgetBox = el('section', 'xray-section');
    budgetBox.append(el('h3', 'xray-section-title', m.xrayBudgetTitle));

    const stackBar = el('div', 'xray-stack-bar');
    stackBar.setAttribute('data-xray-budget-bar', '');
    const segPixels = el('div', 'xray-seg xray-seg-pixels');
    segPixels.style.width = `${Math.max(report.budget.pixelsPercent, 1)}%`;
    segPixels.title = `${m.xrayLegendPixels}: ${formatBytes(report.budget.pixelsBytes, this.locale)}`;

    const segState = el('div', 'xray-seg xray-seg-state');
    segState.style.width = `${Math.max(report.budget.statePercent, report.budget.stateBytes > 0 ? 1.5 : 0)}%`;
    segState.title = `${m.xrayLegendState}: ${formatBytes(report.budget.stateBytes, this.locale)}`;

    const segEngine = el('div', 'xray-seg xray-seg-engine');
    segEngine.style.width = `${Math.max(report.budget.enginePercent, report.budget.engineBytes > 0 ? 1 : 0)}%`;
    segEngine.title = `${m.xrayLegendEngine}: ${formatBytes(report.budget.engineBytes, this.locale)}`;

    stackBar.append(segPixels, segState, segEngine);
    budgetBox.append(stackBar);

    const legend = el('div', 'xray-legend');
    legend.append(
      this.createLegendRow(
        'pixels',
        m.xrayLegendPixels,
        formatPercent(report.budget.pixelsPercent),
        formatBytes(report.budget.pixelsBytes, this.locale),
      ),
      this.createLegendRow(
        'state',
        m.xrayLegendState,
        formatPercent(report.budget.statePercent),
        formatBytes(report.budget.stateBytes, this.locale),
      ),
      this.createLegendRow(
        'engine',
        m.xrayLegendEngine,
        formatPercent(report.budget.enginePercent),
        formatBytes(report.budget.engineBytes, this.locale),
      ),
    );
    budgetBox.append(legend);

    const limitRow = el('div', 'xray-limit-row');
    limitRow.append(
      el(
        'span',
        'xray-limit-text',
        m.xrayTotal(
          formatBytes(report.budget.totalBytes, this.locale),
          formatBytes(report.budget.maxBytes, this.locale),
          formatPercent(report.budget.limitPercent),
        ),
      ),
      el(
        'span',
        `xray-limit-badge ${report.budget.withinBudget ? 'is-ok' : 'is-over'}`,
        report.budget.withinBudget ? m.xrayWithinBudget : m.xrayOverBudget,
      ),
    );
    const limitTrack = el('div', 'xray-limit-track');
    const limitFill = el(
      'div',
      `xray-limit-fill ${report.budget.withinBudget ? 'is-ok' : 'is-over'}`,
    );
    limitFill.style.width = `${Math.min(report.budget.limitPercent, 100)}%`;
    limitTrack.append(limitFill);
    budgetBox.append(limitRow, limitTrack);
    fragment.append(budgetBox);

    // 4. Таблица чанков и секций
    const chunksBox = el('section', 'xray-section');
    chunksBox.append(el('h3', 'xray-section-title', m.xrayChunksTitle));

    const tableWrap = el('div', 'xray-table-wrap');
    const table = el('table', 'xray-table');
    table.setAttribute('data-xray-chunks', '');

    const thead = el('thead');
    const headRow = el('tr');
    for (const col of m.xrayCols) {
      headRow.append(el('th', undefined, col));
    }
    thead.append(headRow);

    const tbody = el('tbody');
    for (const row of report.rows) {
      const tr = el('tr');
      tr.title = row.description;
      tr.setAttribute('data-chunk-type', row.type);

      const typeTd = el('td', 'xray-chunk-type');
      typeTd.append(el('code', undefined, row.type));

      const offsetTd = el('td', 'mono', formatHexOffset(row.offset));
      const sizeTd = el('td', 'mono', formatBytes(row.size, this.locale));

      const crcTd = el('td', 'mono xray-crc-cell');
      const crcBadge = el(
        'span',
        `xray-crc xray-crc-${row.crcStatus === 'n/a' ? 'na' : row.crcStatus}`,
        row.crcStatus === 'valid'
          ? `OK ${row.crcHex}`
          : row.crcStatus === 'invalid'
            ? `BAD ${row.crcHex}`
            : '—',
      );
      crcTd.append(crcBadge);

      tr.append(typeTd, offsetTd, sizeTd, crcTd);
      tbody.append(tr);
    }

    table.append(thead, tbody);
    tableWrap.append(table);
    chunksBox.append(tableWrap);
    fragment.append(chunksBox);

    this.bodyEl.replaceChildren(fragment);
    return report;
  }

  private createMetaChip(label: string, value: string): HTMLElement {
    const chip = el('div', 'xray-meta-chip');
    chip.append(el('span', 'xray-meta-label', label), el('code', 'xray-meta-val', value));
    return chip;
  }

  private createLegendRow(
    kind: 'pixels' | 'state' | 'engine',
    label: string,
    percentText: string,
    bytesText: string,
  ): HTMLElement {
    const row = el('div', 'xray-legend-row');
    const left = el('span', 'xray-legend-left');
    left.append(el('span', `xray-dot xray-dot-${kind}`), el('span', undefined, label));
    const right = el('span', 'mono xray-legend-right', `${percentText} · ${bytesText}`);
    row.append(left, right);
    return row;
  }

  private applyCollapsedState(): void {
    const m = getMessages(this.locale);
    this.root.setAttribute('data-collapsed', String(this.collapsed));
    this.root.classList.toggle('is-collapsed', this.collapsed);
    this.toggleBtn.setAttribute('aria-expanded', String(!this.collapsed));
    this.toggleBtn.textContent = this.collapsed ? m.xrayExpand : m.xrayCollapse;
  }
}
