import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { ContentError } from '../core/content';
import type { QrMatrix } from '../core/encode';
import type { Result } from '../core/result';
import {
  type AppContext,
  type AppState,
  createStore,
  type Mount,
  type ScanState,
  type Store,
} from './store';

function initial(): AppState {
  return {
    content: { type: 'text', text: '' },
    ecc: 'M',
    presetId: 'plaster',
    view: 'orbit',
    mode: 'flat',
    encoded: { ok: false, error: { code: 'EMPTY', message: 'Nothing to encode.' } },
    renderGeneration: 0,
    scan: { status: 'idle' },
  };
}

describe('store types', () => {
  it('has the shapes of the design', () => {
    expectTypeOf<AppState['encoded']>().toEqualTypeOf<Result<QrMatrix, ContentError>>();
    expectTypeOf<AppState['renderGeneration']>().toEqualTypeOf<number>();
    expectTypeOf<AppState['scan']>().toEqualTypeOf<ScanState>();
    expectTypeOf<Store['get']>().returns.toEqualTypeOf<AppState>();
    expectTypeOf<AppContext['store']>().toEqualTypeOf<Store>();
    expectTypeOf<Mount>().parameters.toEqualTypeOf<[HTMLElement, AppContext]>();
  });

  it('accepts the idle and checking scan states', () => {
    const states: ScanState[] = [{ status: 'idle' }, { status: 'checking', generation: 1 }];
    expect(states).toHaveLength(2);
  });
});

describe('createStore', () => {
  it('returns the initial state from get', () => {
    const state = initial();
    const store = createStore(state);
    expect(store.get()).toEqual(state);
  });

  it('merges a patch into a new state object', () => {
    const store = createStore(initial());
    const before = store.get();
    store.set({ ecc: 'H', view: 'top' });
    const after = store.get();
    expect(after).not.toBe(before);
    expect(after.ecc).toBe('H');
    expect(after.view).toBe('top');
    expect(after.presetId).toBe('plaster');
    expect(after.content).toBe(before.content);
  });

  it('leaves the previous state object untouched', () => {
    const store = createStore(initial());
    const before = store.get();
    store.set({ ecc: 'Q' });
    expect(before.ecc).toBe('M');
  });

  it('calls a listener synchronously with the new and previous state', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.get();
    store.set({ renderGeneration: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    const [state, prev] = listener.mock.calls[0] ?? [];
    expect(state.renderGeneration).toBe(1);
    expect(prev).toBe(before);
    expect(state).toBe(store.get());
  });

  it('lets a listener read the new state from get', () => {
    const store = createStore(initial());
    let seen = -1;
    store.subscribe(() => {
      seen = store.get().renderGeneration;
    });
    store.set({ renderGeneration: 5 });
    expect(seen).toBe(5);
  });

  it('calls every listener', () => {
    const store = createStore(initial());
    const a = vi.fn();
    const b = vi.fn();
    store.subscribe(a);
    store.subscribe(b);
    store.set({ mode: 'relief' });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('notifies once per set call', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    store.subscribe(listener);
    store.set({ ecc: 'L', view: 'top', mode: 'relief' });
    expect(listener).toHaveBeenCalledTimes(1);
    store.set({ ecc: 'Q' });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('notifies nobody for an empty patch', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.get();
    store.set({});
    expect(listener).not.toHaveBeenCalled();
    expect(store.get()).toEqual(before);
  });

  it('notifies nobody when every value in the patch is already the current value', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    store.subscribe(listener);
    const { content } = store.get();
    store.set({ ecc: 'M', view: 'orbit', content });
    expect(listener).not.toHaveBeenCalled();
  });

  it('notifies when one value of several changes', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    store.subscribe(listener);
    store.set({ ecc: 'M', view: 'top' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('treats an equal but different object as a change', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    store.subscribe(listener);
    store.set({ content: { type: 'text', text: '' } });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('stops calling a listener after it unsubscribes', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.set({ ecc: 'L' });
    unsubscribe();
    store.set({ ecc: 'H' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps other listeners when one unsubscribes', () => {
    const store = createStore(initial());
    const a = vi.fn();
    const b = vi.fn();
    const unsubscribeA = store.subscribe(a);
    store.subscribe(b);
    unsubscribeA();
    store.set({ ecc: 'L' });
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('does not share state between two stores', () => {
    const one = createStore(initial());
    const two = createStore(initial());
    one.set({ ecc: 'H' });
    expect(two.get().ecc).toBe('M');
  });
});
