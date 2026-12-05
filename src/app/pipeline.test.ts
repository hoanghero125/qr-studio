import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Content } from '../core/content';
import type { QrMatrix } from '../core/encode';
import { getPreset } from '../presets';
import type { Preset, PresetId } from '../presets/types';
import type { Renderer, RenderMode, View } from '../render/renderer';
import { createPipeline, DEBOUNCE_MS, type Pipeline } from './pipeline';
import { type AppState, createStore, type Store } from './store';

// Only Plaster is registered, so a second preset is added here to test a preset change.
vi.mock('../presets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../presets')>();
  return {
    ...actual,
    getPreset: (id: PresetId) => {
      if (id === 'obsidian') {
        return { ...actual.getPreset('plaster'), id: 'obsidian', name: 'Obsidian' };
      }
      return actual.getPreset(id);
    },
  };
});

const SPECIMEN = 'https://example.org/qr-studio/';

interface PendingMatrix {
  matrix: QrMatrix | null;
  resolve: () => void;
}

interface FakeRenderer extends Renderer {
  pending: PendingMatrix[];
  viewListeners: Set<(view: View) => void>;
  emitView(view: View): void;
  setMatrix: ReturnType<typeof vi.fn<(m: QrMatrix | null) => Promise<void>>>;
  setPreset: ReturnType<typeof vi.fn<(p: Preset) => void>>;
  setView: ReturnType<typeof vi.fn<(v: View) => void>>;
  dispose: ReturnType<typeof vi.fn<() => void>>;
}

function fakeRenderer(mode: RenderMode = 'flat'): FakeRenderer {
  const pending: PendingMatrix[] = [];
  const viewListeners = new Set<(view: View) => void>();
  return {
    mode,
    pending,
    viewListeners,
    emitView: (view) => {
      for (const l of [...viewListeners]) l(view);
    },
    setMatrix: vi.fn(
      (matrix: QrMatrix | null) =>
        new Promise<void>((resolve) => {
          pending.push({ matrix, resolve });
        }),
    ),
    setPreset: vi.fn(),
    setView: vi.fn(),
    onViewChange: (listener: (view: View) => void) => {
      viewListeners.add(listener);
      return () => {
        viewListeners.delete(listener);
      };
    },
    captureTop: () => ({ width: 1, height: 1 }) as unknown as ImageData,
    dispose: vi.fn(),
  };
}

function initialState(overrides: Partial<AppState> = {}): AppState {
  return {
    content: { type: 'text', text: 'hello' },
    ecc: 'M',
    presetId: 'plaster',
    view: 'orbit',
    mode: 'flat',
    encoded: { ok: false, error: { code: 'EMPTY', message: 'Nothing to encode.' } },
    renderGeneration: 0,
    scan: { status: 'idle' },
    ...overrides,
  };
}

/** Lets resolved promises run their continuations without moving the clock. */
async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

function lastPending(r: FakeRenderer): PendingMatrix {
  const p = r.pending[r.pending.length - 1];
  if (!p) throw new Error('setMatrix was not called');
  return p;
}

function matrixOf(store: Store): QrMatrix {
  const e = store.get().encoded;
  if (!e.ok) throw new Error(`expected a matrix, got ${e.error.code}`);
  return e.value;
}

interface Setup {
  store: Store;
  renderer: FakeRenderer;
  pipeline: Pipeline;
  onSettled: ReturnType<typeof vi.fn<(settled: boolean) => void>>;
}

function setup(overrides: Partial<AppState> = {}, mode: RenderMode = 'flat'): Setup {
  const store = createStore(initialState(overrides));
  const renderer = fakeRenderer(mode);
  const onSettled = vi.fn<(settled: boolean) => void>();
  const pipeline = createPipeline(store, renderer, { specimen: SPECIMEN, onSettled });
  return { store, renderer, pipeline, onSettled };
}

/** Resolves the start-up setMatrix so later assertions on the generation start from 1. */
async function settleStart(s: Setup): Promise<void> {
  lastPending(s.renderer).resolve();
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('pipeline constants', () => {
  it('debounces content changes by 120 ms', () => {
    expect(DEBOUNCE_MS).toBe(120);
  });
});

describe('pipeline start', () => {
  it('applies the preset, then encodes the content and shows it, without waiting for the debounce', async () => {
    const s = setup();
    await flush();
    expect(s.renderer.setPreset).toHaveBeenCalledTimes(1);
    expect(s.renderer.setPreset).toHaveBeenCalledWith(getPreset('plaster'));
    expect(s.renderer.setMatrix).toHaveBeenCalledTimes(1);
    const matrix = matrixOf(s.store);
    expect(matrix.payload).toBe('hello');
    expect(s.renderer.pending[0]?.matrix).toBe(matrix);
    const presetOrder = s.renderer.setPreset.mock.invocationCallOrder[0] ?? 0;
    const matrixOrder = s.renderer.setMatrix.mock.invocationCallOrder[0] ?? 0;
    expect(presetOrder).toBeLessThan(matrixOrder);
  });

  it('encodes with the ecc level in the store', async () => {
    const s = setup({ ecc: 'H' });
    await flush();
    expect(matrixOf(s.store).ecc).toBe('H');
  });

  it('raises renderGeneration by exactly 1 when the first setMatrix resolves', async () => {
    const s = setup();
    await flush();
    expect(s.store.get().renderGeneration).toBe(0);
    lastPending(s.renderer).resolve();
    await flush();
    expect(s.store.get().renderGeneration).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.store.get().renderGeneration).toBe(1);
  });

  it('reports settled once the first setMatrix has resolved', async () => {
    const s = setup();
    await settleStart(s);
    expect(s.onSettled).toHaveBeenLastCalledWith(true);
  });

  it('returns the renderer it was given', () => {
    const s = setup();
    expect(s.pipeline.getRenderer()).toBe(s.renderer);
  });
});

describe('content and ecc changes', () => {
  it('waits 120 ms before encoding a content change', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({ content: { type: 'text', text: 'second' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1);
    expect(s.renderer.setMatrix).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.renderer.setMatrix).toHaveBeenCalledTimes(2);
    expect(matrixOf(s.store).payload).toBe('second');
    expect(lastPending(s.renderer).matrix).toBe(matrixOf(s.store));
  });

  it('gives one encode and one setMatrix, with the last values, for changes inside the window', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({ content: { type: 'text', text: 'a' } });
    await vi.advanceTimersByTimeAsync(50);
    s.store.set({ content: { type: 'text', text: 'b' } });
    await vi.advanceTimersByTimeAsync(50);
    s.store.set({ content: { type: 'text', text: 'c' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1);
    expect(s.renderer.setMatrix).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.renderer.setMatrix).toHaveBeenCalledTimes(2);
    expect(matrixOf(s.store).payload).toBe('c');
    lastPending(s.renderer).resolve();
    await flush();
    expect(s.store.get().renderGeneration).toBe(2);
  });

  it('encodes with the new ecc level after an ecc change', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({ ecc: 'Q' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(s.renderer.setMatrix).toHaveBeenCalledTimes(2);
    expect(matrixOf(s.store).ecc).toBe('Q');
  });

  it('gives one setMatrix for a content change and an ecc change together', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({ content: { type: 'text', text: 'both' } });
    s.store.set({ ecc: 'L' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(s.renderer.setMatrix).toHaveBeenCalledTimes(2);
    expect(matrixOf(s.store)).toMatchObject({ payload: 'both', ecc: 'L' });
  });

  it('builds the payload of a Wi-Fi content', async () => {
    const s = setup();
    await settleStart(s);
    const wifi: Content = {
      type: 'wifi',
      ssid: 'Guest',
      password: '',
      security: 'NONE',
      hidden: false,
    };
    s.store.set({ content: wifi });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(matrixOf(s.store).payload).toBe('WIFI:T:nopass;S:Guest;;');
  });

  it('raises renderGeneration by 1, once, when the new matrix resolves', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({ content: { type: 'text', text: 'next' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(s.store.get().renderGeneration).toBe(1);
    lastPending(s.renderer).resolve();
    await flush();
    expect(s.store.get().renderGeneration).toBe(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.store.get().renderGeneration).toBe(2);
  });

  it('does not touch the preset or the view for a content change', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({ content: { type: 'text', text: 'next' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(s.renderer.setPreset).toHaveBeenCalledTimes(1);
    expect(s.renderer.setView).not.toHaveBeenCalled();
  });
});

describe('specimen', () => {
  it('encodes the specimen when the text is empty at the start', async () => {
    const s = setup({ content: { type: 'text', text: '' } });
    await flush();
    expect(matrixOf(s.store).payload).toBe(SPECIMEN);
    expect(s.renderer.pending[0]?.matrix?.payload).toBe(SPECIMEN);
  });

  it('encodes the specimen when the text becomes blank', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({ content: { type: 'text', text: '  \n\t ' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    const { encoded } = s.store.get();
    expect(encoded.ok).toBe(true);
    expect(matrixOf(s.store).payload).toBe(SPECIMEN);
    expect(lastPending(s.renderer).matrix?.payload).toBe(SPECIMEN);
  });

  it('does not use the specimen for a Wi-Fi content with no network name', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({
      content: { type: 'wifi', ssid: '', password: '', security: 'NONE', hidden: false },
    });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(s.store.get().encoded.ok).toBe(false);
  });
});

describe('content errors', () => {
  it('stores the error, clears the renderer and raises the generation for a Wi-Fi content with no SSID', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({
      content: { type: 'wifi', ssid: '', password: '', security: 'NONE', hidden: false },
    });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    const { encoded } = s.store.get();
    expect(encoded.ok).toBe(false);
    if (!encoded.ok) expect(encoded.error.code).toBe('WIFI_SSID_REQUIRED');
    expect(s.renderer.setMatrix).toHaveBeenCalledTimes(2);
    expect(s.renderer.setMatrix).toHaveBeenLastCalledWith(null);
    expect(s.store.get().renderGeneration).toBe(1);
    lastPending(s.renderer).resolve();
    await flush();
    expect(s.store.get().renderGeneration).toBe(2);
  });

  it('stores TOO_LONG for text that does not fit', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({ content: { type: 'text', text: 'x'.repeat(5000) } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    const { encoded } = s.store.get();
    expect(encoded.ok).toBe(false);
    if (!encoded.ok) expect(encoded.error.code).toBe('TOO_LONG');
    expect(s.renderer.setMatrix).toHaveBeenLastCalledWith(null);
  });

  it('shows a code again when the content becomes valid after an error', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({ content: { type: 'text', text: 'x'.repeat(5000) } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    s.store.set({ content: { type: 'text', text: 'fine' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(matrixOf(s.store).payload).toBe('fine');
    expect(lastPending(s.renderer).matrix?.payload).toBe('fine');
  });
});

describe('superseded setMatrix', () => {
  async function twoInFlight(s: Setup): Promise<[PendingMatrix, PendingMatrix]> {
    await settleStart(s);
    s.store.set({ content: { type: 'text', text: 'older' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    s.store.set({ content: { type: 'text', text: 'newer' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    const [older, newer] = s.renderer.pending.slice(-2);
    if (!older || !newer) throw new Error('expected two setMatrix calls in flight');
    return [older, newer];
  }

  it('does not raise the generation when the older call resolves first', async () => {
    const s = setup();
    const [older, newer] = await twoInFlight(s);
    expect(s.store.get().renderGeneration).toBe(1);
    older.resolve();
    await flush();
    expect(s.store.get().renderGeneration).toBe(1);
    newer.resolve();
    await flush();
    expect(s.store.get().renderGeneration).toBe(2);
  });

  it('raises the generation once when the newer call resolves before the older one', async () => {
    const s = setup();
    const [older, newer] = await twoInFlight(s);
    newer.resolve();
    await flush();
    expect(s.store.get().renderGeneration).toBe(2);
    older.resolve();
    await flush();
    expect(s.store.get().renderGeneration).toBe(2);
  });

  it('does not report settled until the latest call has resolved', async () => {
    const s = setup();
    const [older, newer] = await twoInFlight(s);
    s.onSettled.mockClear();
    older.resolve();
    await flush();
    expect(s.onSettled).not.toHaveBeenCalledWith(true);
    newer.resolve();
    await flush();
    expect(s.onSettled).toHaveBeenLastCalledWith(true);
  });
});

describe('preset change', () => {
  it('applies the new preset at once and raises the generation by 1', async () => {
    const s = setup();
    await settleStart(s);
    const before = s.store.get().renderGeneration;
    const matrixCalls = s.renderer.setMatrix.mock.calls.length;
    s.store.set({ presetId: 'obsidian' });
    expect(s.renderer.setPreset).toHaveBeenCalledTimes(2);
    expect(s.renderer.setPreset.mock.calls[1]?.[0]).toMatchObject({ id: 'obsidian' });
    await flush();
    expect(s.store.get().renderGeneration).toBe(before + 1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.store.get().renderGeneration).toBe(before + 1);
    expect(s.renderer.setMatrix.mock.calls.length).toBe(matrixCalls);
  });
});

describe('view', () => {
  it('passes a view change in the store to the renderer without raising the generation', async () => {
    const s = setup();
    await settleStart(s);
    const before = s.store.get().renderGeneration;
    s.store.set({ view: 'top' });
    expect(s.renderer.setView).toHaveBeenCalledTimes(1);
    expect(s.renderer.setView).toHaveBeenCalledWith('top');
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.store.get().renderGeneration).toBe(before);
  });

  it('writes a view reported by the renderer to the store, without sending it back', async () => {
    const s = setup({ view: 'top' });
    await settleStart(s);
    const before = s.store.get().renderGeneration;
    const calls = s.renderer.setView.mock.calls.length;
    s.renderer.emitView('orbit');
    expect(s.store.get().view).toBe('orbit');
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.renderer.setView.mock.calls.length).toBe(calls);
    expect(s.store.get().renderGeneration).toBe(before);
  });

  it('sends later changes to the renderer after one reported by the renderer', async () => {
    const s = setup({ view: 'top' });
    await settleStart(s);
    s.renderer.emitView('orbit');
    const calls = s.renderer.setView.mock.calls.length;
    s.store.set({ view: 'top' });
    expect(s.renderer.setView.mock.calls.length).toBe(calls + 1);
    expect(s.renderer.setView).toHaveBeenLastCalledWith('top');
  });
});

describe('renderer swap', () => {
  it('makes the new renderer current at once and drops the old renderer subscription', async () => {
    const s = setup();
    await settleStart(s);
    const next = fakeRenderer('relief');
    const swap = s.pipeline.swapRenderer(next);
    expect(s.pipeline.getRenderer()).toBe(next);
    expect(s.renderer.viewListeners.size).toBe(0);
    expect(next.viewListeners.size).toBe(1);
    lastPending(next).resolve();
    await swap;
  });

  it('gives the new renderer the current preset, view and matrix', async () => {
    const s = setup({ view: 'top' });
    await settleStart(s);
    const matrix = matrixOf(s.store);
    const next = fakeRenderer('relief');
    const swap = s.pipeline.swapRenderer(next);
    expect(next.setPreset).toHaveBeenCalledWith(getPreset('plaster'));
    expect(next.setView).toHaveBeenCalledWith('top');
    expect(next.setMatrix).toHaveBeenCalledTimes(1);
    expect(next.pending[0]?.matrix).toBe(matrix);
    lastPending(next).resolve();
    await swap;
  });

  it('gives the new renderer a null matrix when the content is in error', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({
      content: { type: 'wifi', ssid: '', password: '', security: 'NONE', hidden: false },
    });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    lastPending(s.renderer).resolve();
    await flush();
    const next = fakeRenderer('relief');
    const swap = s.pipeline.swapRenderer(next);
    expect(next.setMatrix).toHaveBeenCalledWith(null);
    lastPending(next).resolve();
    await swap;
  });

  it('sets the mode in the store and raises the generation by 1 when the new setMatrix resolves', async () => {
    const s = setup();
    await settleStart(s);
    const before = s.store.get().renderGeneration;
    const next = fakeRenderer('relief');
    const swap = s.pipeline.swapRenderer(next);
    await flush();
    expect(s.store.get().renderGeneration).toBe(before);
    lastPending(next).resolve();
    await swap;
    await flush();
    expect(s.store.get().mode).toBe('relief');
    expect(s.store.get().renderGeneration).toBe(before + 1);
  });

  it('does not dispose the old renderer', async () => {
    const s = setup();
    await settleStart(s);
    const next = fakeRenderer('relief');
    const swap = s.pipeline.swapRenderer(next);
    lastPending(next).resolve();
    await swap;
    expect(s.renderer.dispose).not.toHaveBeenCalled();
  });

  it('sends later changes to the new renderer only', async () => {
    const s = setup();
    await settleStart(s);
    const next = fakeRenderer('relief');
    const swap = s.pipeline.swapRenderer(next);
    lastPending(next).resolve();
    await swap;
    const oldMatrixCalls = s.renderer.setMatrix.mock.calls.length;
    s.store.set({ content: { type: 'text', text: 'after swap' } });
    s.store.set({ view: 'top' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(next.pending.at(-1)?.matrix?.payload).toBe('after swap');
    expect(next.setView).toHaveBeenCalledWith('top');
    expect(s.renderer.setMatrix.mock.calls.length).toBe(oldMatrixCalls);
    expect(s.renderer.setView).not.toHaveBeenCalled();
  });

  it('writes a view reported by the new renderer to the store and ignores the old one', async () => {
    const s = setup({ view: 'top' });
    await settleStart(s);
    const next = fakeRenderer('relief');
    const swap = s.pipeline.swapRenderer(next);
    lastPending(next).resolve();
    await swap;
    s.renderer.emitView('orbit');
    expect(s.store.get().view).toBe('top');
    next.emitView('orbit');
    expect(s.store.get().view).toBe('orbit');
  });
});

describe('settled signal', () => {
  it('reports unsettled as soon as a content change is seen, before the debounce ends', async () => {
    const s = setup();
    await settleStart(s);
    s.onSettled.mockClear();
    s.store.set({ content: { type: 'text', text: 'typing' } });
    expect(s.onSettled).toHaveBeenCalledWith(false);
    expect(s.renderer.setMatrix).toHaveBeenCalledTimes(1);
  });

  it('reports unsettled as soon as an ecc change is seen', async () => {
    const s = setup();
    await settleStart(s);
    s.onSettled.mockClear();
    s.store.set({ ecc: 'H' });
    expect(s.onSettled).toHaveBeenCalledWith(false);
  });

  it('reports settled only after the work has resolved and the generation was raised', async () => {
    const s = setup();
    await settleStart(s);
    s.onSettled.mockClear();
    s.store.set({ content: { type: 'text', text: 'typing' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(s.onSettled).not.toHaveBeenCalledWith(true);
    const before = s.store.get().renderGeneration;
    lastPending(s.renderer).resolve();
    await flush();
    expect(s.store.get().renderGeneration).toBe(before + 1);
    expect(s.onSettled).toHaveBeenLastCalledWith(true);
  });

  it('stays unsettled while changes keep arriving inside the window', async () => {
    const s = setup();
    await settleStart(s);
    s.onSettled.mockClear();
    s.store.set({ content: { type: 'text', text: 'a' } });
    await vi.advanceTimersByTimeAsync(100);
    s.store.set({ content: { type: 'text', text: 'b' } });
    await vi.advanceTimersByTimeAsync(100);
    expect(s.onSettled).not.toHaveBeenCalledWith(true);
  });

  it('reports unsettled when a swap starts and settled when it has finished', async () => {
    const s = setup();
    await settleStart(s);
    s.onSettled.mockClear();
    const next = fakeRenderer('relief');
    const swap = s.pipeline.swapRenderer(next);
    expect(s.onSettled).toHaveBeenCalledWith(false);
    expect(s.onSettled).not.toHaveBeenCalledWith(true);
    lastPending(next).resolve();
    await swap;
    await flush();
    expect(s.onSettled).toHaveBeenLastCalledWith(true);
  });
});

describe('dispose', () => {
  it('stops reacting to content, preset and view changes', async () => {
    const s = setup();
    await settleStart(s);
    s.pipeline.dispose();
    s.onSettled.mockClear();
    const matrixCalls = s.renderer.setMatrix.mock.calls.length;
    const presetCalls = s.renderer.setPreset.mock.calls.length;
    s.store.set({ content: { type: 'text', text: 'ignored' } });
    s.store.set({ ecc: 'H' });
    s.store.set({ presetId: 'obsidian' });
    s.store.set({ view: 'top' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.renderer.setMatrix.mock.calls.length).toBe(matrixCalls);
    expect(s.renderer.setPreset.mock.calls.length).toBe(presetCalls);
    expect(s.renderer.setView).not.toHaveBeenCalled();
    expect(s.onSettled).not.toHaveBeenCalled();
  });

  it('cancels a debounced change that has not run yet', async () => {
    const s = setup();
    await settleStart(s);
    s.store.set({ content: { type: 'text', text: 'pending' } });
    s.pipeline.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.renderer.setMatrix).toHaveBeenCalledTimes(1);
  });

  it('stops writing views reported by the renderer', async () => {
    const s = setup();
    await settleStart(s);
    s.pipeline.dispose();
    s.renderer.emitView('top');
    expect(s.store.get().view).toBe('orbit');
  });

  it('does not raise the generation when a matrix resolves after it', async () => {
    const s = setup();
    await flush();
    s.pipeline.dispose();
    lastPending(s.renderer).resolve();
    await flush();
    expect(s.store.get().renderGeneration).toBe(0);
  });
});
