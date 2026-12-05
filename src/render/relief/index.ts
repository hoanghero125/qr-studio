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

/** Space taken on the left of the stage by the input panel, if it sits over the stage. */
function panelShift(stage: HTMLElement): number {
  const panel = stage.ownerDocument.getElementById('panel');
  if (!panel) return 0;
  const a = stage.getBoundingClientRect();
  const b = panel.getBoundingClientRect();
  const overlaps =
    b.top < a.bottom && b.bottom > a.top && b.left < a.right && b.width < a.width / 2;
  return overlaps ? Math.max(0, b.right - a.left) / 2 : 0;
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
  stage.append(canvas);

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

  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (w === 0 || h === 0) return;
    gl.setPixelRatio(Math.min(window.devicePixelRatio, TIERS[governor.tier].pixelRatio));
    gl.setSize(w, h, false);
    rig.resize(w, h, panelShift(stage));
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

  function frame(now: number): boolean {
    if (lost) return false;
    const cameraMoving = rig.update(now);
    const moving = blocks.update(now);
    if (moving || wasMoving) shadowDirty = true;
    wasMoving = moving;
    render(rig.camera);
    governor.frame(now, moving);
    const busy = cameraMoving || moving;
    if (!busy) resolvePending();
    return busy;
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
      gl.dispose();
      if (!gl.getContext().isContextLost()) gl.forceContextLoss();
      canvas.remove();
    },
  };
}
