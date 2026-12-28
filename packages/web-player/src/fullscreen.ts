/**
 * Контроллер полноэкранного режима сцены веб-плеера:
 * использует Fullscreen API (requestFullscreen / exitFullscreen + fullscreenchange)
 * и автоматически переключается на graceful fallback `.is-pseudo-fullscreen`
 * (position: fixed; inset: 0; z-index: 9999 + выход по Esc или компактной кнопке)
 * в браузерах без поддержки Fullscreen API (например, iOS Safari).
 */

export type FullscreenMode = 'none' | 'native' | 'pseudo';

export interface FullscreenState {
  readonly active: boolean;
  readonly mode: FullscreenMode;
}

export interface FullscreenControllerOptions {
  readonly target: HTMLElement;
  readonly doc?: Document;
  readonly win?: Window;
  readonly onChange?: (state: FullscreenState) => void;
}

interface WebkitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface WebkitFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
}

function getNativeFullscreenElement(doc: Document): Element | null {
  const webkitDoc = doc as WebkitFullscreenDocument;
  return doc.fullscreenElement ?? webkitDoc.webkitFullscreenElement ?? null;
}

function hasNativeFullscreenSupport(el: HTMLElement, doc: Document): boolean {
  const webkitEl = el as WebkitFullscreenElement;
  const webkitDoc = doc as WebkitFullscreenDocument;
  const enabled =
    doc.fullscreenEnabled !== undefined
      ? doc.fullscreenEnabled
      : (webkitDoc.webkitFullscreenEnabled ?? true);
  if (!enabled) return false;
  return (
    typeof el.requestFullscreen === 'function' ||
    typeof webkitEl.webkitRequestFullscreen === 'function'
  );
}

export class FullscreenController {
  private readonly target: HTMLElement;
  private readonly doc: Document;
  private readonly win: Window | null;
  private readonly onChange?: (state: FullscreenState) => void;
  private pseudoActive = false;
  private state: FullscreenState = { active: false, mode: 'none' };

  constructor(options: FullscreenControllerOptions) {
    this.target = options.target;
    this.doc = options.doc ?? options.target.ownerDocument;
    this.win = options.win ?? this.doc.defaultView ?? null;
    this.onChange = options.onChange;

    this.doc.addEventListener('fullscreenchange', this.handleNativeChange);
    this.doc.addEventListener('webkitfullscreenchange', this.handleNativeChange);
    this.win?.addEventListener('keydown', this.handleKeyDown);
  }

  getState(): FullscreenState {
    return this.state;
  }

  isActive(): boolean {
    return this.state.active;
  }

  async toggle(): Promise<FullscreenState> {
    if (this.state.active) {
      return this.exit();
    }
    return this.enter();
  }

  async enter(): Promise<FullscreenState> {
    if (this.state.active) {
      return this.state;
    }

    if (hasNativeFullscreenSupport(this.target, this.doc)) {
      try {
        const webkitEl = this.target as WebkitFullscreenElement;
        if (typeof this.target.requestFullscreen === 'function') {
          await this.target.requestFullscreen();
        } else if (typeof webkitEl.webkitRequestFullscreen === 'function') {
          await webkitEl.webkitRequestFullscreen();
        }

        if (getNativeFullscreenElement(this.doc) === this.target) {
          this.setPseudoClasses(false);
          this.updateState({ active: true, mode: 'native' });
          return this.state;
        }
      } catch {
        // Fallback в псевдо-фуллскрин при отказе или ограничениях браузера
      }
    }

    return this.enterPseudo();
  }

  async exit(): Promise<FullscreenState> {
    if (this.pseudoActive) {
      this.setPseudoClasses(false);
      this.updateState({ active: false, mode: 'none' });
      return this.state;
    }

    if (getNativeFullscreenElement(this.doc) === this.target) {
      try {
        const webkitDoc = this.doc as WebkitFullscreenDocument;
        if (typeof this.doc.exitFullscreen === 'function') {
          await this.doc.exitFullscreen();
        } else if (typeof webkitDoc.webkitExitFullscreen === 'function') {
          await webkitDoc.webkitExitFullscreen();
        }
      } catch {
        // Игнорируем ошибки выхода из нативного fullscreen
      }
      this.syncFromNative();
      return this.state;
    }

    this.updateState({ active: false, mode: 'none' });
    return this.state;
  }

  destroy(): void {
    this.doc.removeEventListener('fullscreenchange', this.handleNativeChange);
    this.doc.removeEventListener('webkitfullscreenchange', this.handleNativeChange);
    this.win?.removeEventListener('keydown', this.handleKeyDown);
    if (this.pseudoActive) {
      this.setPseudoClasses(false);
    }
    this.target.removeAttribute('data-fullscreen');
  }

  private enterPseudo(): FullscreenState {
    this.setPseudoClasses(true);
    this.updateState({ active: true, mode: 'pseudo' });
    return this.state;
  }

  private setPseudoClasses(active: boolean): void {
    this.pseudoActive = active;
    this.target.classList.toggle('is-pseudo-fullscreen', active);
    this.doc.documentElement.classList.toggle('has-pseudo-fullscreen', active);
  }

  private syncFromNative(): void {
    const isNative = getNativeFullscreenElement(this.doc) === this.target;
    if (isNative) {
      if (this.pseudoActive) {
        this.setPseudoClasses(false);
      }
      this.updateState({ active: true, mode: 'native' });
      return;
    }

    if (!this.pseudoActive) {
      this.updateState({ active: false, mode: 'none' });
    }
  }

  private updateState(next: FullscreenState): void {
    const changed = next.active !== this.state.active || next.mode !== this.state.mode;
    this.state = next;
    if (next.active) {
      this.target.setAttribute('data-fullscreen', next.mode);
    } else {
      this.target.removeAttribute('data-fullscreen');
    }
    if (changed) {
      this.onChange?.(next);
    }
  }

  private readonly handleNativeChange = (): void => {
    this.syncFromNative();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.pseudoActive) {
      event.preventDefault();
      void this.exit();
    }
  };
}
