import { expect, test } from '@playwright/test';
import {
  countAnimationFrames,
  framesDuring,
  openRelief,
  RELIEF_TEST_TIMEOUT,
  reliefWait,
} from './helpers';
import { setContentAndSettle, waitFinal } from './scanHelpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

const IDLE_MS = 2000;

type Counted = {
  __captures: number;
  __relief: { getRenderer(): { captureTop(sizePx: number): ImageData } };
};

test('takes one capture for a settled change and requests no frame afterwards', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await countAnimationFrames(page);
  await openRelief(page);
  await waitFinal(page);

  await page.evaluate(() => {
    const w = window as unknown as Counted;
    const renderer = w.__relief.getRenderer();
    const original = renderer.captureTop.bind(renderer);
    w.__captures = 0;
    renderer.captureTop = (sizePx: number) => {
      w.__captures++;
      return original(sizePx);
    };
  });

  await setContentAndSettle(page, { type: 'text', text: 'https://example.com/one-scan' });

  expect(await page.evaluate(() => (window as unknown as Counted).__captures)).toBe(1);
  expect(await framesDuring(page, IDLE_MS)).toBe(0);
  expect(await page.evaluate(() => (window as unknown as Counted).__captures)).toBe(1);
});
