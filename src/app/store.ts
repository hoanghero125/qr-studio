import type { Content, ContentError } from '../core/content';
import type { Ecc, QrMatrix } from '../core/encode';
import type { Result } from '../core/result';
import type { PresetId } from '../presets/types';
import type { Renderer, RenderMode, View } from '../render/renderer';

// Scan types are declared here, as types only, until the scan check owns them.
export type ScanVerdict = 'pass' | 'marginal' | 'fail';

export interface ScanResult {
  verdict: ScanVerdict;
  decodedText: string | null; // from the full-size decode
  fullSize: boolean; // full-size capture decoded to exactly the payload bytes
  stress: boolean; // reduced-size image decoded to exactly the payload bytes
  contrast: number; // measureContrast on the full-size capture
  elapsedMs: number;
}

export type ScanState =
  | { status: 'idle' }
  | { status: 'checking'; generation: number }
  | { status: 'done'; generation: number; result: ScanResult };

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
