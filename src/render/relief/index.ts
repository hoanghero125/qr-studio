import {
  Color,
  NeutralToneMapping,
  PCFShadowMap,
  Scene,
  SRGBColorSpace,
  Vector2,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import type { QrMatrix } from '../../core/encode';
import { cells, darkCount } from '../../core/matrix';
import type { Preset } from '../../presets/types';
import { planAssembly } from '../assembly';
import type { Renderer, RendererOptions, View } from '../renderer';
import { createBlocks } from './blocks';
import { createCameraRig } from './camera';
import { applyKey, buildEnvironment, createKeyLight } from './environment';
import { createGrainTexture } from './grain';
import { createGovernor, createLoop, initialTier, TIERS, type Tier } from './loop';
import { createScene } from './scene';

const CONTEXT_GRACE_MS = 2000;
const ARROW_STEP = (5 * Math.PI) / 180;
/** Up to this many blocks the bevel gets two segments, above it one. */
const SMOOTH_BEVEL_BLOCKS = 2000;
const DEFAULT_CELLS = 37;
const DISSOLVE_MS = 400;
const REDUCED_DISSOLVE_MS = 150;
/** Frames the loop may hand the GPU before the first of them is finished. */
const FRAMES_IN_FLIGHT = 2;

/** Half the space the page leaves on the left of the stage for the panel (`--panel-room`). */
function panelShift(stage: HTMLElement): number {
  const room = Number.parseFloat(getComputedStyle(stage).getPropertyValue('--panel-room'));
  return Number.isFinite(room) ? room / 2 : 0;
}

/** The side of the code the page wants on screen (`--code-side`), 0 when it does not say. */
function codeSide(stage: HTMLElement): number {
  const side = Number.parseFloat(getComputedStyle(stage).getPropertyValue('--code-side'));
  return Number.isFinite(side) ? side : 0;
}

/**
 * The relief renderer. Throws when a WebGL2 context cannot be created. Tells the page it can no
 * longer be used by dispatching `relief-fallback` on the stage (detail: the reason).
 */
export function createReliefRenderer(stage: HTMLElement, opts: RendererOptions): Renderer {
  const gl = new WebGLRenderer({ antialias: true });
  const canvas = gl.domElement;
  gl.outputColorSpace = SRGBColorSpace;
  gl.toneMapping = NeutralToneMapping;
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = PCFShadowMap;
  gl.shadowMap.autoUpdate = false;
  // The canvas sits in a layer of its own: the page's stylesheet masks the layer in the top view,
  // and the page may style the canvas itself (a fade-in) without touching the mask.
  const view = stage.ownerDocument.createElement('div');
  view.className = 'relief-view';
  view.append(canvas);
  stage.append(view);

  const scene = new Scene();
  const grain = createGrainTexture();
  const parts = createScene(grain);
  const blocks = createBlocks(grain);
  const key = createKeyLight();
  scene.add(parts.group, blocks.group, key);

  let preset: Preset | null = null;
  let environment: WebGLRenderTarget | null = null;
  let shown: QrMatrix | null = null;
  let cellCount = DEFAULT_CELLS;
  let everShown = false;
  let shadowDirty = true;
  let wasMoving = false;
  let lost = false;
  let lostTimer: ReturnType<typeof setTimeout> | undefined;
  let pending: (() => void)[] = [];
  const viewListeners = new Set<(view: View) => void>();
  let veil: HTMLElement | null = null; // the old picture on its way out after a preset change
  let veilTimer: ReturnType<typeof setTimeout> | undefined;
  let fences: WebGLSync[] = []; // the ends of frames drawn during the current motion

  const loop = createLoop((now) => frame(now));
  const invalidate = loop.invalidate;
  const rig = createCameraRig(canvas, opts.reducedMotion, invalidate);
  const governor = createGovernor(initialTier(), (next) => {
    if (next === 'flat') {
      stage.dispatchEvent(new CustomEvent('relief-fallback', { detail: 'slow' }));
    } else {
      applyTier(next);
    }
  });

  function bevelSegments(darkModules: number): number {
    return darkModules <= SMOOTH_BEVEL_BLOCKS && governor.tier === 'high' ? 2 : 1;
  }

  let sized = '';
  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (w === 0 || h === 0) return;
    const ratio = Math.min(window.devicePixelRatio, TIERS[governor.tier].pixelRatio);
    const shift = panelShift(stage);
    const side = codeSide(stage);
    // Nothing to do (and no frame to draw: setSize clears the canvas) when nothing has changed.
    const key = [w, h, ratio, shift, side].join(' ');
    if (key === sized) return;
    sized = key;
    gl.setPixelRatio(ratio);
    gl.setSize(w, h, false);
    rig.resize(w, h, shift, side);
  }

  function applyTier(tier: Tier) {
    key.shadow.mapSize.set(TIERS[tier].shadowMap, TIERS[tier].shadowMap);
    key.shadow.map?.dispose();
    key.shadow.map = null;
    if (preset) {
      applyKey(key, preset);
      blocks.configure(preset, cellCount, bevelSegments(shown ? darkCount(shown) : 0));
    }
    resize();
    shadowDirty = true;
    invalidate();
  }

  function bakeEnvironment() {
    if (!preset) return;
    environment?.dispose();
    environment = buildEnvironment(gl, preset);
    scene.environment = environment.texture;
  }

  /** Puts the preset's materials, lights and environment in place, at once. */
  function applyPreset(next: Preset) {
    preset = next;
    scene.background = new Color(next.page.background);
    scene.environmentIntensity = next.envIntensity;
    gl.toneMappingExposure = next.exposure;
    parts.applyPreset(next);
    applyKey(key, next);
    bakeEnvironment();
    blocks.configure(next, cellCount, bevelSegments(shown ? darkCount(shown) : 0));
    parts.setContact(shown, next.relief.contactShadow);
    shadowDirty = true;
  }

  function removeVeil() {
    clearTimeout(veilTimer);
    veil?.remove();
    veil = null;
  }

  /**
   * Lays a copy of what is on screen over the canvas and fades it out with a CSS transition, so
   * the new preset can be applied at once and no animation frame is needed for the fade. The copy
   * is taken in the same task as the render, while the drawing buffer still holds the frame. A
   * second change during a fade starts from the picture then showing: the frame with the
   * unfinished old veil drawn over it at its present opacity.
   */
  function dissolve() {
    const old = veil;
    const oldCopy = old?.firstElementChild;
    const oldOpacity = old ? Number.parseFloat(getComputedStyle(old).opacity) : 0;
    removeVeil();
    if (lost || canvas.width === 0 || canvas.height === 0) return;
    render(rig.camera);
    const copy = stage.ownerDocument.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const context = copy.getContext('2d');
    if (!context) return;
    context.drawImage(canvas, 0, 0);
    if (oldCopy instanceof HTMLCanvasElement && oldOpacity > 0) {
      context.globalAlpha = oldOpacity;
      context.drawImage(oldCopy, 0, 0, copy.width, copy.height);
    }
    const ms = opts.reducedMotion ? REDUCED_DISSOLVE_MS : DISSOLVE_MS;
    const layer = stage.ownerDocument.createElement('div');
    layer.className = 'relief-veil';
    layer.append(copy);
    layer.style.cssText = `position:absolute;inset:0;pointer-events:none;opacity:1;transition:opacity ${ms}ms ease-in-out`;
    stage.append(layer);
    veil = layer;
    void layer.offsetWidth; // the transition starts from the opacity set above
    layer.style.opacity = '0';
    layer.addEventListener('transitionend', removeVeil);
    veilTimer = setTimeout(removeVeil, ms + 100);
  }

  function resolvePending() {
    const waiting = pending;
    pending = [];
    for (const resolve of waiting) resolve();
  }

  function render(camera: Parameters<WebGLRenderer['render']>[1]) {
    if (shadowDirty) {
      gl.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    gl.render(scene, camera);
  }

  /** How many of the loop's frames the GPU has not finished yet. */
  function framesInFlight(): number {
    const context = gl.getContext() as WebGL2RenderingContext;
    while (
      fences.length > 0 &&
      context.getSyncParameter(fences[0] as WebGLSync, context.SYNC_STATUS) === context.SIGNALED
    ) {
      context.deleteSync(fences.shift() ?? null);
    }
    return fences.length;
  }

  function forgetFences() {
    const context = gl.getContext() as WebGL2RenderingContext;
    for (const fence of fences) context.deleteSync(fence);
    fences = [];
  }

  function frame(now: number): boolean {
    if (lost) return false;
    const cameraMoving = rig.update(now);
    const moving = blocks.update(now);
    const busy = cameraMoving || moving;
    // While something moves, a frame is skipped when the GPU is behind rather than queued: with
    // software rendering a frame can take far longer than an animation frame, and a long queue
    // would block the page for seconds once it fills. Motion follows the clock, so a skipped
    // frame only lowers the frame rate. The last frame, where everything stands, is always drawn,
    // and the count starts again with the next motion.
    if (busy && framesInFlight() >= FRAMES_IN_FLIGHT) return true;
    if (moving || wasMoving) shadowDirty = true;
    wasMoving = moving;
    render(rig.camera);
    governor.frame(now, moving);
    if (busy) {
      const context = gl.getContext() as WebGL2RenderingContext;
      const fence = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence) fences.push(fence);
      return true;
    }
    forgetFences();
    resolvePending();
    return false;
  }

  const watcher = new ResizeObserver(resize);
  watcher.observe(stage);

  const onKey = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-ARROW_STEP, 0],
      ArrowRight: [ARROW_STEP, 0],
      ArrowUp: [0, -ARROW_STEP],
      ArrowDown: [0, ARROW_STEP],
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    rig.turn(step[0], step[1]);
  };
  stage.addEventListener('keydown', onKey);

  const onLost = () => {
    lost = true;
    fences = []; // they belonged to the lost context
    clearTimeout(lostTimer);
    lostTimer = setTimeout(
      () => stage.dispatchEvent(new CustomEvent('relief-fallback', { detail: 'context-lost' })),
      CONTEXT_GRACE_MS,
    );
  };
  const onRestored = () => {
    lost = false;
    clearTimeout(lostTimer);
    bakeEnvironment();
    shadowDirty = true;
    invalidate();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  const offView = rig.onViewChange((view) => {
    for (const listener of viewListeners) listener(view);
    invalidate();
  });

  applyTier(governor.tier);
  resize();

  return {
    mode: 'relief',

    setMatrix(next) {
      resolvePending(); // a newer call supersedes an older one
      const now = performance.now();
      const first = !everShown;
      everShown = true;

      // What is standing now, including blocks still on their way, is where the plan starts.
      const heights = shown ? blocks.heights(shown.size, now) : null;
      const before: QrMatrix | null =
        shown && heights
          ? { ...shown, modules: Uint8Array.from(heights, (h) => (h > 0.002 ? 1 : 0)) }
          : null;
      const sameSize = before !== null && next !== null && before.size === next.size;
      const plan = planAssembly(before, next, {
        reducedMotion: opts.reducedMotion,
        first,
        currentHeight:
          sameSize && heights
            ? (row, col) => heights[row * (before?.size ?? 0) + col] ?? 0
            : undefined,
      });
      const risingCount = next ? darkCount(next) : 0;
      if (!sameSize && before && heights) {
        for (let i = risingCount; i < plan.count; i++)
          plan.fromHeight[i] = heights[(plan.row[i] ?? 0) * before.size + (plan.col[i] ?? 0)] ?? 0;
      }

      if (next) cellCount = cells(next);
      if (preset) {
        blocks.configure(preset, cellCount, bevelSegments(risingCount));
        parts.setContact(next, preset.relief.contactShadow);
      }
      blocks.play(plan, { risingCount, next, prev: before }, now);
      shown = next;
      shadowDirty = true;
      rig.open();
      invalidate();
      return new Promise<void>((resolve) => pending.push(resolve));
    },

    setPreset(next) {
      if (preset !== null && everShown && preset !== next) dissolve();
      applyPreset(next);
      invalidate();
    },

    setView(view) {
      rig.setView(view);
      invalidate();
    },

    onViewChange(listener) {
      viewListeners.add(listener);
      return () => viewListeners.delete(listener);
    },

    captureTop(sizePx) {
      const out = new Uint8ClampedArray(sizePx * sizePx * 4);
      if (lost) return new ImageData(out, sizePx, sizePx);
      const now = performance.now();
      const ratio = gl.getPixelRatio();
      const size = gl.getSize(new Vector2());
      gl.setPixelRatio(1);
      gl.setSize(sizePx, sizePx, false);
      blocks.settle();
      shadowDirty = true;
      render(rig.captureCamera);
      const raw = new Uint8Array(sizePx * sizePx * 4);
      const context = gl.getContext();
      context.readPixels(0, 0, sizePx, sizePx, context.RGBA, context.UNSIGNED_BYTE, raw);
      for (let y = 0; y < sizePx; y++) {
        const from = (sizePx - 1 - y) * sizePx * 4;
        out.set(raw.subarray(from, from + sizePx * 4), y * sizePx * 4);
      }
      gl.setPixelRatio(ratio);
      gl.setSize(size.x, size.y, false);
      blocks.update(now);
      shadowDirty = true;
      render(rig.camera);
      return new ImageData(out, sizePx, sizePx);
    },

    dispose() {
      clearTimeout(lostTimer);
      removeVeil();
      resolvePending();
      loop.dispose();
      watcher.disconnect();
      stage.removeEventListener('keydown', onKey);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      offView();
      rig.dispose();
      blocks.dispose();
      parts.dispose();
      grain.dispose();
      environment?.dispose();
      forgetFences();
      gl.dispose();
      if (!gl.getContext().isContextLost()) gl.forceContextLoss();
      canvas.remove();
      view.remove();
    },
  };
}
