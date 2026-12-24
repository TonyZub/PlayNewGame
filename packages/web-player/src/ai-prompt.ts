/**
 * Блок «Создай свою игру с ИИ» / «Create Your Own Game with AI»:
 * 3 шага, готовый базовый промпт для ChatGPT / Claude / Gemini со ссылкой на репозиторий
 * и docs/architecture/create-game-skill.md, кнопка #copy-ai-prompt и локализация EN / RU.
 */

import { getMessages, type Locale } from './i18n';

export const PLAYNEWGAME_REPO_URL = 'https://github.com/TonyZub/PlayNewGame';
export const CREATE_GAME_SKILL_URL =
  'https://github.com/TonyZub/PlayNewGame/blob/main/docs/architecture/create-game-skill.md';

export const CREATE_GAME_AI_PROMPT = [
  'Read the PlayNewGame cartridge creation skill and SDK contract from this repository:',
  `- Repo: ${PLAYNEWGAME_REPO_URL}`,
  `- Skill guide: ${CREATE_GAME_SKILL_URL}`,
  '',
  'Build a new PlayNewGame .png polyglot cartridge in games/<my-game>/ implementing CartridgeGame from @playnewgame/cartridge-core:',
  '- Zero external runtime dependencies, zero network calls, zero raster/audio asset files (strict TypeScript + native WebGL2 + Web Audio API, procedural visuals & audio).',
  '- Strict fixed-timestep determinism (dt = 1/60, mulberry32 + BitWriter/BitReader, no Math.random/Date.now in simulation) with byte-identical serializeState -> deserializeState -> serializeState round-trip (<= 8 KB raw state).',
  "- Include meta.tutorial, meta.touchControls ('platformer' | 'dpad' | 'orbit'), getStatusOverlay(), and an iconic 960x540 start frame (final .png <= 550 KB).",
  '- Verify with: npm run typecheck, npm test, npm run build:cartridge -- <my-game>, npm run validate -- dist/cartridges/<my-game>.png.',
  '',
  'My game idea (replace with your description or attach a reference image):',
  '<describe genre, core loop, visual palette, and controls here>',
].join('\n');

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Копирует текст в буфер обмена через Clipboard API с безопасным fallback через textarea.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Переходим на резервный способ, если браузер ограничил Clipboard API.
    }
  }

  if (typeof document === 'undefined' || !document.body) return false;

  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  ta.style.pointerEvents = 'none';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    ta.remove();
  }
  return ok;
}

export interface AiPromptSectionOptions {
  locale?: Locale;
  copyFn?: (text: string) => Promise<boolean>;
  resetDelayMs?: number;
}

export interface AiPromptSectionHandle {
  readonly element: HTMLElement;
  readonly copyButton: HTMLButtonElement;
  setLocale(locale: Locale): void;
  destroy(): void;
}

/**
 * Создаёт компактную карточку AI Cartridge Builder для размещения под галереей картриджей.
 */
export function createAiPromptSection(options?: AiPromptSectionOptions): AiPromptSectionHandle {
  const copyFn = options?.copyFn ?? copyTextToClipboard;
  const resetDelayMs = options?.resetDelayMs ?? 2200;
  let locale: Locale = options?.locale ?? 'ru';
  let copiedState: 'idle' | 'copied' | 'failed' = 'idle';

  const section = createEl('section', 'ai-prompt-section');
  section.setAttribute('data-ai-prompt-section', '');

  const header = createEl('div', 'ai-prompt-header');
  const titleWrap = createEl('div', 'ai-prompt-title-wrap');
  const kickerEl = createEl('span', 'ai-prompt-kicker');
  const titleEl = createEl('h2', 'ai-prompt-title');
  titleWrap.append(kickerEl, titleEl);

  const actions = createEl('div', 'ai-prompt-actions');
  const copyButton = createEl('button', 'btn btn-primary ai-copy-btn');
  copyButton.id = 'copy-ai-prompt';
  copyButton.type = 'button';
  copyButton.setAttribute('data-copy-ai-prompt', '');
  copyButton.setAttribute('data-copied', 'false');

  const skillLink = createEl('a', 'btn btn-secondary ai-skill-link');
  skillLink.href = CREATE_GAME_SKILL_URL;
  skillLink.target = '_blank';
  skillLink.rel = 'noopener noreferrer';
  skillLink.setAttribute('data-ai-skill-link', '');

  actions.append(copyButton, skillLink);
  header.append(titleWrap, actions);

  const steps = createEl('ol', 'ai-steps');
  const stepTitleEls: HTMLElement[] = [];
  const stepDescEls: HTMLElement[] = [];
  for (let idx = 0; idx < 3; idx += 1) {
    const li = createEl('li', 'ai-step');
    const body = createEl('div', 'ai-step-body');
    const st = createEl('strong', 'ai-step-title');
    const sd = createEl('span', 'ai-step-desc');
    stepTitleEls.push(st);
    stepDescEls.push(sd);
    body.append(st, sd);
    li.append(createEl('span', 'ai-step-num', String(idx + 1)), body);
    steps.append(li);
  }

  const details = createEl('details', 'ai-prompt-details');
  details.open = true;
  const summary = createEl('summary', 'ai-prompt-summary');
  const pre = createEl('pre', 'ai-prompt-code');
  const code = createEl('code', undefined, CREATE_GAME_AI_PROMPT);
  code.setAttribute('data-ai-prompt-text', '');
  pre.append(code);
  details.append(summary, pre);

  const liveStatus = createEl('span', 'sr-only');
  liveStatus.setAttribute('role', 'status');
  liveStatus.setAttribute('aria-live', 'polite');

  section.append(header, steps, details, liveStatus);

  const applyLocale = (): void => {
    const m = getMessages(locale);
    section.setAttribute('aria-label', m.aiTitle);
    kickerEl.textContent = m.aiKicker;
    titleEl.textContent = m.aiTitle;
    skillLink.textContent = m.aiSkillLink;
    skillLink.title = m.aiSkillLinkTitle;
    summary.textContent = m.aiSummary;

    copyButton.textContent =
      copiedState === 'copied' ? m.aiCopied : copiedState === 'failed' ? m.aiCopyFailed : m.aiCopy;

    m.aiSteps.forEach(([title, desc], idx) => {
      if (stepTitleEls[idx]) stepTitleEls[idx].textContent = title;
      if (stepDescEls[idx]) stepDescEls[idx].textContent = desc;
    });
  };

  applyLocale();

  let resetTimer = 0;
  const onCopyClick = (): void => {
    void copyFn(CREATE_GAME_AI_PROMPT).then((copied) => {
      if (resetTimer) {
        window.clearTimeout(resetTimer);
        resetTimer = 0;
      }
      const m = getMessages(locale);
      copiedState = copied ? 'copied' : 'failed';
      copyButton.setAttribute('data-copied', copied ? 'true' : 'false');
      copyButton.textContent = copied ? m.aiCopied : m.aiCopyFailed;
      liveStatus.textContent = copied ? m.aiCopiedAnnouncement : m.aiCopyFailedAnnouncement;
      resetTimer = window.setTimeout(() => {
        copiedState = 'idle';
        copyButton.textContent = getMessages(locale).aiCopy;
        copyButton.setAttribute('data-copied', 'false');
        resetTimer = 0;
      }, resetDelayMs);
    });
  };

  copyButton.addEventListener('click', onCopyClick);

  return {
    element: section,
    copyButton,
    setLocale(nextLocale: Locale): void {
      locale = nextLocale;
      applyLocale();
    },
    destroy(): void {
      if (resetTimer) {
        window.clearTimeout(resetTimer);
        resetTimer = 0;
      }
      copyButton.removeEventListener('click', onCopyClick);
    },
  };
}
