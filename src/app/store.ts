import type { Content, ContentError } from '../core/content';
import type { Ecc, QrMatrix } from '../core/encode';
import type { Result } from '../core/result';
import type { PresetId } from '../presets/types';
import type { Renderer, RenderMode, View } from '../render/renderer';
import type { ScanResult, ScanVerdict } from '../scan/scanCheck';

export type { ScanResult, ScanVerdict };

/** What a scan result was made for: never the password of a Wi-Fi code. */
export type ScanSubject = { type: 'text' } | { type: 'wifi'; ssid: string };

export type ScanState =
  | { status: 'idle' }
  | { status: 'checking'; generation: number }
  | { status: 'done'; generation: number; result: ScanResult; of?: ScanSubject };

export interface AppState {
  content: Content;
  ecc: Ecc;
  presetId: PresetId;
  view: View;
  mode: RenderMode;
  encoded: Result<QrMatrix, ContentError>;
  /** Incremented by the pipeline each time the top view has changed AND is stable:
   *  after setMatrix resolves, after setPreset, after a renderer swap. */
  renderGeneration: number;
  scan: ScanState;
  /** Why the page is flat when the relief renderer gave up; cleared when the user picks flat. */
  fallbackReason?: 'slow' | 'context-lost';
}

export interface Store {
  get(): AppState;
  set(patch: Partial<AppState>): void;
  subscribe(listener: (state: AppState, prev: AppState) => void): () => void;
}

export function createStore(initial: AppState): Store {
  let state = initial;
  const listeners = new Set<(state: AppState, prev: AppState) => void>();
  return {
    get: () => state,
    set(patch) {
      const changed = (Object.keys(patch) as (keyof AppState)[]).some(
        (key) => !Object.is(patch[key], state[key]),
      );
      if (!changed) return;
      const prev = state;
      state = { ...state, ...patch };
      for (const listener of [...listeners]) listener(state, prev);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface AppContext {
  store: Store;
  getRenderer(): Renderer; // the current one; it changes once when the relief chunk loads
}

// every file in src/ui exports one function of this shape
export type Mount = (root: HTMLElement, ctx: AppContext) => void;
