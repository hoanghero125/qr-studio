export type Tier = 'high' | 'low';

export const TIERS: Record<Tier, { pixelRatio: number; shadowMap: number; bevelSegments: number }> =
  {
    high: { pixelRatio: 2, shadowMap: 2048, bevelSegments: 2 },
    low: { pixelRatio: 1.5, shadowMap: 1024, bevelSegments: 1 },
  };

const SLOW_FRAME_MS = 40;
const SLOW_FRAMES = 30;

/** Small screens and machines with few cores start on the low tier. */
export function initialTier(): Tier {
  const smallScreen = Math.min(screen.width, screen.height) < 500;
  return smallScreen || navigator.hardwareConcurrency <= 4 ? 'low' : 'high';
}

export interface Loop {
  /** Asks for one more frame. Nothing is scheduled when nothing asks. */
  invalidate(): void;
  dispose(): void;
}

/**
 * Render on demand: `frame` runs in an animation frame requested by `invalidate()` and returns
 * true when it needs another one. No frame is requested while the tab is hidden.
 */
export function createLoop(frame: (now: number) => boolean): Loop {
  let pending = 0;
  let disposed = false;

  const tick = (now: number) => {
    pending = 0;
    if (disposed || document.hidden) return;
    if (frame(now)) request();
  };
  const request = () => {
    if (pending === 0 && !disposed && !document.hidden) pending = requestAnimationFrame(tick);
  };
  const onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(pending);
      pending = 0;
    } else {
      request();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  return {
    invalidate: request,
    dispose() {
      disposed = true;
      cancelAnimationFrame(pending);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}

/**
 * Watches frame times while blocks move. After 30 slow frames in a row it calls `onStepDown`
 * with the tier to use next (`flat` once the low tier is already in use). Never steps up.
 */
export function createGovernor(start: Tier, onStepDown: (next: Tier | 'flat') => void) {
  let tier = start;
  let last: number | null = null;
  let slow = 0;
  return {
    get tier() {
      return tier;
    },
    frame(now: number, animating: boolean) {
      if (!animating) {
        last = null;
        slow = 0;
        return;
      }
      slow = last !== null && now - last > SLOW_FRAME_MS ? slow + 1 : 0;
      last = now;
      if (slow < SLOW_FRAMES) return;
      slow = 0;
      last = null;
      if (tier === 'high') {
        tier = 'low';
        onStepDown('low');
      } else {
        onStepDown('flat');
      }
    },
  };
}
