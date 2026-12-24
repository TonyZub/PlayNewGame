// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  CREATE_GAME_AI_PROMPT,
  CREATE_GAME_SKILL_URL,
  PLAYNEWGAME_REPO_URL,
  createAiPromptSection,
} from './ai-prompt';

describe('ai-prompt section', () => {
  it('содержит ссылки на репозиторий и docs/architecture/create-game-skill.md в базовом промпте', () => {
    expect(CREATE_GAME_AI_PROMPT).toContain(PLAYNEWGAME_REPO_URL);
    expect(CREATE_GAME_AI_PROMPT).toContain(CREATE_GAME_SKILL_URL);
    expect(CREATE_GAME_AI_PROMPT).toContain('CartridgeGame');
    expect(CREATE_GAME_AI_PROMPT).toContain('npm run validate');
  });

  it('рендерит карточку с 3 шагами, ссылкой на скилл и кнопкой #copy-ai-prompt с подтверждением', async () => {
    vi.useFakeTimers();
    try {
      const copiedTexts: string[] = [];
      const handle = createAiPromptSection({
        copyFn: async (text) => {
          copiedTexts.push(text);
          return true;
        },
        resetDelayMs: 500,
      });

      document.body.replaceChildren(handle.element);

      const steps = handle.element.querySelectorAll('.ai-step');
      expect(steps).toHaveLength(3);

      const link = handle.element.querySelector<HTMLAnchorElement>('[data-ai-skill-link]');
      expect(link?.href).toBe(CREATE_GAME_SKILL_URL);

      const btn = handle.element.querySelector<HTMLButtonElement>('#copy-ai-prompt');
      expect(btn).toBe(handle.copyButton);
      expect(btn?.getAttribute('data-copied')).toBe('false');

      btn?.click();
      await vi.advanceTimersByTimeAsync(0);

      expect(copiedTexts).toEqual([CREATE_GAME_AI_PROMPT]);
      expect(btn?.getAttribute('data-copied')).toBe('true');
      expect(btn?.textContent).toContain('Скопировано!');

      await vi.advanceTimersByTimeAsync(500);
      expect(btn?.getAttribute('data-copied')).toBe('false');
      expect(btn?.textContent).toBe('Скопировать промпт');

      handle.destroy();
    } finally {
      vi.useRealTimers();
    }
  });
});
