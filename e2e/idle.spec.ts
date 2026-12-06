import { expect, test } from '@playwright/test';
import {
  animationFrameCalls,
  countAnimationFrames,
  framesDuring,
  openRelief,
  openStage,
  RELIEF_TEST_TIMEOUT,
  reliefWait,
  waitForNoFrames,
  waitSettled,
} from './helpers';
import { setContentAndSettle, statusSnapshot, waitFinal } from './scanHelpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

const IDLE_MS = 2000;

test.beforeEach(async ({ page }) => {
  await countAnimationFrames(page);
});

test.describe('relief renderer', () => {
  test('requests no animation frame for 2 s once it has settled', async ({ page }) => {
    await openRelief(page);
    await waitForNoFrames(page);
    expect(await framesDuring(page, IDLE_MS)).toBe(0);
  });

  test('requests no animation frame for 2 s after a top view toggle has finished', async ({
    page,
  }) => {
    await openRelief(page);
    await waitForNoFrames(page);
    await page.locator('#view-top').click();
    await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
    await waitSettled(page);
    await waitForNoFrames(page);
    expect(await framesDuring(page, IDLE_MS)).toBe(0);
    await page.locator('#view-top').click();
    await expect(page.locator('#stage')).toHaveAttribute('data-view', 'orbit');
    await waitForNoFrames(page);
    expect(await framesDuring(page, IDLE_MS)).toBe(0);
  });

  test.describe('at 1440 x 900', () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test('requests no frame and draws nothing for 2 s when only the status line changes height', async ({
      page,
    }) => {
      await page.addInitScript(() => {
        const w = window as unknown as { __draws: number };
        w.__draws = 0;
        for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
          for (const name of [
            'drawArrays',
            'drawElements',
            'drawArraysInstanced',
            'drawElementsInstanced',
            'drawRangeElements',
          ] as const) {
            const original = (proto as unknown as Record<string, (...a: unknown[]) => unknown>)[
              name
            ];
            if (!original) continue;
            (proto as unknown as Record<string, unknown>)[name] = function (...a: unknown[]) {
              w.__draws++;
              return original.apply(this, a);
            };
          }
        }
      });
      await openRelief(page);
      await waitFinal(page);
      await waitForNoFrames(page);
      const canvas = () =>
        page.locator('#stage canvas').evaluate((c) => {
          const el = c as HTMLCanvasElement;
          return { width: el.width, height: el.height };
        });
      const heightBefore = (await page.locator('#scan-status').boundingBox())?.height ?? 0;
      const bufferBefore = await canvas();
      const drawsBefore = await page.evaluate(
        () => (window as unknown as { __draws: number }).__draws,
      );
      const framesBefore = await animationFrameCalls(page);

      // A marginal verdict for the same picture: nothing but the status line changes.
      await page.evaluate(() => {
        const store = (
          window as unknown as {
            __relief: {
              store: {
                get(): { scan: { generation: number } };
                set(p: Record<string, unknown>): void;
              };
            };
          }
        ).__relief.store;
        store.set({
          scan: {
            status: 'done',
            generation: store.get().scan.generation,
            result: { verdict: 'marginal', contrast: 0.2, decodedText: null },
          },
        });
      });
      await expect(page.locator('#scan-status')).toHaveAttribute('data-status', 'marginal');
      const shown = await statusSnapshot(page);
      expect(shown.status).toBe('marginal');
      const heightAfter = (await page.locator('#scan-status').boundingBox())?.height ?? 0;
      expect(heightAfter, 'the status line changed height').not.toBe(heightBefore);

      expect(await framesDuring(page, IDLE_MS), 'frames requested').toBe(0);
      expect((await animationFrameCalls(page)) - framesBefore, 'frames since the change').toBe(0);
      expect(
        (await page.evaluate(() => (window as unknown as { __draws: number }).__draws)) -
          drawsBefore,
        'draw calls since the change',
      ).toBe(0);
      expect(await canvas(), 'canvas buffer').toEqual(bufferBefore);
    });
  });

  test('requests no animation frame for 2 s after a content change has settled', async ({
    page,
  }) => {
    await openRelief(page);
    await waitForNoFrames(page);
    await setContentAndSettle(page, { type: 'text', text: 'https://example.com/idle' });
    await waitForNoFrames(page);
    expect(await framesDuring(page, IDLE_MS)).toBe(0);
  });
});

test.describe('flat renderer', () => {
  test('requests no animation frame for 2 s once it has settled', async ({ page }) => {
    await openStage(page, '?render=flat');
    await waitForNoFrames(page);
    expect(await framesDuring(page, IDLE_MS)).toBe(0);
  });

  test('requests no animation frame for 2 s after a content change has settled', async ({
    page,
  }) => {
    await openStage(page, '?render=flat');
    await setContentAndSettle(page, { type: 'text', text: 'https://example.com/idle' });
    await waitForNoFrames(page);
    expect(await framesDuring(page, IDLE_MS)).toBe(0);
  });
});
