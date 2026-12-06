import { MathUtils, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { View } from '../renderer';
import { TABLET_SIZE, TABLET_TOP } from './scene';

const FOV = 28;
const TOP_FOV = 6;
const START_AZIMUTH = MathUtils.degToRad(32);
const START_POLAR = MathUtils.degToRad(90 - 38);
const MAX_POLAR = MathUtils.degToRad(80);
const NEAR_ZENITH = 1e-4; // exactly 0 would leave the camera without an up direction
const PLINTH_SIZE = 12.5;
const PLINTH_SHARE = 0.7; // of the shorter side of the free space right of the panel, at the start pose
const DRAG_PX = 4; // a pointer that moves further than this while down is a drag
const TOP_SHARE = 0.58; // of the shorter side of the free space right of the panel; the flat code uses the same share
const TARGET_Y = 1.1;
const VIEW_MS = 700;
const OPENING_MS = 1400;

/** A camera pose: angles, field of view, and `k`, half the visible height at the target. */
interface Pose {
  azimuth: number;
  polar: number;
  fov: number;
  k: number;
}

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export interface CameraRig {
  camera: PerspectiveCamera;
  /** Straight down, framed exactly on the tablet. Used only for captures. */
  captureCamera: OrthographicCamera;
  /**
   * `shift` moves the picture right by that many pixels (room for the panel on the left).
   * `codeSide`, when above 0, is the side in pixels the page wants the code (and so the top view)
   * to have; the orbit shrinks with it. 0 means the usual share.
   */
  resize(width: number, height: number, shift: number, codeSide?: number): void;
  setView(view: View): void;
  /** The first camera move: from the flat code's top view to the starting orbit pose. */
  open(): void;
  /** Moves the camera to `now`. True while it is still moving. */
  update(now: number): boolean;
  /** Turns the orbit by whole steps (keyboard); no effect in the top view. */
  turn(azimuth: number, polar: number): void;
  onViewChange(listener: (view: View) => void): () => void;
  dispose(): void;
}

export function createCameraRig(
  canvas: HTMLCanvasElement,
  reducedMotion: boolean,
  invalidate: () => void,
): CameraRig {
  const camera = new PerspectiveCamera(FOV, 1, 1, 600);
  const target = new Vector3(0, TARGET_Y, 0);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minPolarAngle = 0;
  controls.maxPolarAngle = MAX_POLAR;
  controls.target.copy(target);
  controls.addEventListener('change', invalidate);

  const captureCamera = new OrthographicCamera(
    -TABLET_SIZE / 2,
    TABLET_SIZE / 2,
    TABLET_SIZE / 2,
    -TABLET_SIZE / 2,
    1,
    60,
  );
  captureCamera.up.set(0, 0, -1);
  captureCamera.position.set(0, TABLET_TOP + 20, 0);
  captureCamera.lookAt(0, TABLET_TOP, 0);

  let width = 1; // of the picture's own space: the stage less the room kept for the panel
  let height = 1;
  let share = TOP_SHARE; // of the shorter side of the free space: what the top view (and the flat code) fills
  let wanted: View = 'orbit';
  let opening = true;
  let tween: { from: Pose; to: Pose; start: number; ms: number } | null = null;
  let savedOrbit: Pose | null = null;
  const listeners = new Set<(view: View) => void>();

  /** Half the visible height that makes `extent` world units fill `share` of the shorter side of the free space. */
  const halfHeight = (extent: number, share: number) =>
    (extent / (2 * share)) * (height / Math.min(width, height));
  const orbitK = () =>
    halfHeight(
      PLINTH_SIZE * (Math.abs(Math.cos(START_AZIMUTH)) + Math.abs(Math.sin(START_AZIMUTH))),
      PLINTH_SHARE * (share / TOP_SHARE),
    );
  const startPose = (): Pose => ({
    azimuth: START_AZIMUTH,
    polar: START_POLAR,
    fov: FOV,
    k: orbitK(),
  });
  const topPose = (share: number): Pose => ({
    azimuth: 0,
    polar: NEAR_ZENITH,
    fov: TOP_FOV,
    k: halfHeight(TABLET_SIZE, share),
  });

  function read(): Pose {
    const offset = camera.position.clone().sub(target);
    const distance = offset.length();
    return {
      azimuth: Math.atan2(offset.x, offset.z),
      polar: Math.acos(MathUtils.clamp(offset.y / distance, -1, 1)),
      fov: camera.fov,
      k: distance * Math.tan(MathUtils.degToRad(camera.fov / 2)),
    };
  }

  function apply(p: Pose) {
    const distance = p.k / Math.tan(MathUtils.degToRad(p.fov / 2));
    camera.fov = p.fov;
    camera.position.set(
      target.x + distance * Math.sin(p.polar) * Math.sin(p.azimuth),
      target.y + distance * Math.cos(p.polar),
      target.z + distance * Math.sin(p.polar) * Math.cos(p.azimuth),
    );
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }

  function limitZoom() {
    const start = orbitK() / Math.tan(MathUtils.degToRad(FOV / 2));
    controls.minDistance = 0.6 * start;
    controls.maxDistance = 1.8 * start;
  }

  function finish(p: Pose) {
    tween = null;
    apply(p);
    if (wanted === 'orbit') {
      controls.enabled = true;
      controls.update();
    }
  }

  function moveTo(to: Pose, ms: number, now = performance.now()) {
    opening = false;
    controls.enabled = false;
    const from = read();
    if (reducedMotion || ms === 0) {
      finish(to);
    } else {
      tween = { from, to, start: now, ms };
    }
    invalidate();
  }

  // Only a drag leaves the top view; a click or tap (to focus the stage) does not.
  const onPointerDown = (down: PointerEvent) => {
    if (wanted !== 'top') return;
    const onMove = (move: PointerEvent) => {
      if (Math.hypot(move.clientX - down.clientX, move.clientY - down.clientY) <= DRAG_PX) return;
      stopWatching();
      if (wanted !== 'top') return;
      api.setView('orbit');
      for (const listener of listeners) listener('orbit');
    };
    const stopWatching = () => {
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', stopWatching);
      canvas.removeEventListener('pointercancel', stopWatching);
    };
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', stopWatching);
    canvas.addEventListener('pointercancel', stopWatching);
  };
  canvas.addEventListener('pointerdown', onPointerDown);

  const api: CameraRig = {
    camera,
    captureCamera,

    resize(w, h, shift, codeSide = 0) {
      const wasK = orbitK();
      width = w - 2 * shift;
      height = h;
      share = codeSide > 0 ? Math.min(TOP_SHARE, codeSide / Math.min(width, height)) : TOP_SHARE;
      camera.aspect = w / h;
      if (shift === 0) camera.clearViewOffset();
      else camera.setViewOffset(w, h, -shift, 0, w, h);
      limitZoom();
      if (!tween) {
        if (wanted === 'top') apply(topPose(share));
        else if (opening) apply(topPose(share));
        else {
          const current = read();
          apply({ ...current, k: current.k * (orbitK() / wasK || 1) });
          controls.update();
        }
      }
      camera.updateProjectionMatrix();
      invalidate();
    },

    setView(view) {
      if (view === wanted) return;
      if (wanted === 'orbit' && !tween && !opening) savedOrbit = read();
      wanted = view;
      moveTo(view === 'top' ? topPose(share) : (savedOrbit ?? startPose()), VIEW_MS);
    },

    open() {
      if (!opening || wanted !== 'orbit') return;
      moveTo(startPose(), OPENING_MS);
    },

    update(now) {
      if (tween) {
        const t = MathUtils.clamp((now - tween.start) / tween.ms, 0, 1);
        if (t >= 1) {
          finish(tween.to);
          return false;
        }
        const e = easeInOutCubic(t);
        const { from, to } = tween;
        let turn = to.azimuth - from.azimuth;
        turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI; // the short way round
        apply({
          azimuth: from.azimuth + turn * e,
          polar: MathUtils.lerp(from.polar, to.polar, e),
          fov: MathUtils.lerp(from.fov, to.fov, e),
          k: MathUtils.lerp(from.k, to.k, e),
        });
        return true;
      }
      return wanted === 'orbit' && controls.enabled ? controls.update() : false;
    },

    turn(azimuth, polar) {
      if (wanted !== 'orbit' || tween || opening) return;
      const p = read();
      apply({
        ...p,
        azimuth: p.azimuth + azimuth,
        polar: MathUtils.clamp(p.polar + polar, NEAR_ZENITH, MAX_POLAR),
      });
      controls.update();
      invalidate();
    },

    onViewChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    dispose() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      controls.dispose();
      listeners.clear();
    },
  };
  controls.enabled = false;
  return api;
}
