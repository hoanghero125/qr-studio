import type { QrMatrix } from '../core/encode';
import type { Preset } from '../presets/types';

export type RenderMode = 'relief' | 'flat';
export type View = 'orbit' | 'top';

export interface Renderer {
  readonly mode: RenderMode;

  /** Show this matrix (null clears the tablet). Resolves when the assembly animation
   *  has finished and the picture is stable. A newer call supersedes an older one;
   *  the older promise still resolves, at the moment it is superseded. */
  setMatrix(matrix: QrMatrix | null): Promise<void>;

  /** Apply materials, lights and page-independent colours. Synchronous; the picture
   *  is stable when it returns. */
  setPreset(preset: Preset): void;

  /** 'top' snaps to the scannable angle; 'orbit' returns to the last orbit pose.
   *  The flat renderer accepts the call and does nothing. */
  setView(view: View): void;

  /** Called when the user's own dragging changes the view (drag out of top view). */
  onViewChange(listener: (view: View) => void): () => void;

  /** The top view as pixels: straight down, orthographic, framed exactly on the tablet
   *  (matrix plus quiet zone), settled heights, current preset. sizePx x sizePx.
   *  Row 0 of the matrix is at the top, column 0 at the left. Not mirrored. */
  captureTop(sizePx: number): ImageData;

  dispose(): void;
}

export interface RendererOptions {
  reducedMotion: boolean;
}

function canCreateWebGl2(): boolean {
  if (typeof document === 'undefined') return false;
  const gl = document
    .createElement('canvas')
    .getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

/** 'flat' when WebGL2 is unavailable, when the browser reports a major performance
 *  caveat (software rendering), or when the user chose flat. A `?render=relief` or
 *  `?render=flat` query parameter overrides detection. */
export function detectRenderMode(search: string, stored: RenderMode | null): RenderMode {
  const override = new URLSearchParams(search).get('render');
  if (override === 'relief' || override === 'flat') return override;
  if (stored === 'flat') return 'flat';
  return canCreateWebGl2() ? 'relief' : 'flat';
}
