import { expect, test } from '@playwright/test';
import {
  countAnimationFrames,
  framesDuring,
  openRelief,
  openStage,
  RELIEF_TEST_TIMEOUT,
  reliefWait,
  setContent,
  waitForNoFrames,
  waitSettled,
} from './helpers';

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

  test('requests no animation frame for 2 s after a content change has settled', async ({
    page,
  }) => {
    await openRelief(page);
    await waitForNoFrames(page);
    await setContent(page, { type: 'text', text: 'https://example.com/idle' });
    await waitSettled(page);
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
    await setContent(page, { type: 'text', text: 'https://example.com/idle' });
    await waitSettled(page);
    await waitForNoFrames(page);
    expect(await framesDuring(page, IDLE_MS)).toBe(0);
  });
});
