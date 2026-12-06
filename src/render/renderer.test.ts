import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  detectRenderMode,
  type Renderer,
  type RendererOptions,
  type RenderMode,
  type View,
} from './renderer';

type ContextRequest = { type: string; attributes: unknown };

/** Stands in for the page: records every context request made through a canvas. */
function stubDocument(canCreateWebGl2: boolean): ContextRequest[] {
  const requests: ContextRequest[] = [];
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: (type: string, attributes?: unknown) => {
        requests.push({ type, attributes });
        return type === 'webgl2' && canCreateWebGl2 ? {} : null;
      },
    }),
  });
  return requests;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('renderer types', () => {
  it('has the shapes of the design', () => {
    expectTypeOf<RenderMode>().toEqualTypeOf<'relief' | 'flat'>();
    expectTypeOf<View>().toEqualTypeOf<'orbit' | 'top'>();
    expectTypeOf<RendererOptions>().toEqualTypeOf<{ reducedMotion: boolean }>();
    expectTypeOf<Renderer['mode']>().toEqualTypeOf<RenderMode>();
    expectTypeOf<Renderer['captureTop']>().returns.toEqualTypeOf<ImageData>();
    expectTypeOf<Renderer['setMatrix']>().returns.toEqualTypeOf<Promise<void>>();
  });
});

describe('detectRenderMode with a query override', () => {
  it('gives relief for ?render=relief', () => {
    stubDocument(true);
    expect(detectRenderMode('?render=relief', null)).toBe('relief');
  });

  it('gives flat for ?render=flat', () => {
    stubDocument(true);
    expect(detectRenderMode('?render=flat', null)).toBe('flat');
  });

  it('gives relief for ?render=relief when the user stored flat', () => {
    stubDocument(true);
    expect(detectRenderMode('?render=relief', 'flat')).toBe('relief');
  });

  it('gives relief for ?render=relief when WebGL2 is unavailable', () => {
    stubDocument(false);
    expect(detectRenderMode('?render=relief', null)).toBe('relief');
  });

  it('gives relief for ?render=relief when there is no document', () => {
    expect(detectRenderMode('?render=relief', null)).toBe('relief');
  });

  it('gives flat for ?render=flat when WebGL2 is available and the user stored relief', () => {
    stubDocument(true);
    expect(detectRenderMode('?render=flat', 'relief')).toBe('flat');
  });

  it('finds the override among other parameters', () => {
    stubDocument(true);
    expect(detectRenderMode('?a=1&render=flat&b=2', null)).toBe('flat');
    expect(detectRenderMode('?x=1&render=relief', 'flat')).toBe('relief');
  });

  it('ignores an unknown render value and detects instead', () => {
    stubDocument(true);
    expect(detectRenderMode('?render=sculpture', null)).toBe('relief');
    stubDocument(false);
    expect(detectRenderMode('?render=sculpture', null)).toBe('flat');
  });
});

describe('detectRenderMode without an override', () => {
  it('gives flat when the user stored flat, even if WebGL2 is available', () => {
    stubDocument(true);
    expect(detectRenderMode('', 'flat')).toBe('flat');
  });

  it('gives relief when WebGL2 can be created', () => {
    stubDocument(true);
    expect(detectRenderMode('', null)).toBe('relief');
  });

  it('gives relief when the user stored relief and WebGL2 can be created', () => {
    stubDocument(true);
    expect(detectRenderMode('', 'relief')).toBe('relief');
  });

  it('gives flat when WebGL2 cannot be created', () => {
    stubDocument(false);
    expect(detectRenderMode('', null)).toBe('flat');
  });

  it('gives flat when WebGL2 cannot be created, even if the user stored relief', () => {
    stubDocument(false);
    expect(detectRenderMode('', 'relief')).toBe('flat');
  });

  it('asks for a context that fails on a major performance caveat', () => {
    const requests = stubDocument(true);
    detectRenderMode('', null);
    const webgl2 = requests.find((r) => r.type === 'webgl2');
    expect(webgl2).toBeDefined();
    expect(webgl2?.attributes).toMatchObject({ failIfMajorPerformanceCaveat: true });
  });

  it('gives flat when there is no document', () => {
    expect(typeof document).toBe('undefined');
    expect(detectRenderMode('', null)).toBe('flat');
    expect(detectRenderMode('', 'relief')).toBe('flat');
    expect(detectRenderMode('?other=1', null)).toBe('flat');
  });
});
