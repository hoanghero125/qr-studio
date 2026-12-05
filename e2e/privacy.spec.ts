import { expect, test } from '@playwright/test';
import {
  captureTop,
  openRelief,
  QUIET_ZONE,
  RELIEF_TEST_TIMEOUT,
  reliefWait,
  requireMatrix,
  setText,
  waitSettled,
} from './helpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

test('sends every request of a full session to the page origin', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));

  await openRelief(page);
  await setText(page, 'https://example.com/private');
  await page.locator('#view-top').click();
  await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
  await waitSettled(page);
  const m = await requireMatrix(page);
  await captureTop(page, (m.size + 2 * QUIET_ZONE) * 8);
  await page.locator('#view-flat').click();
  await expect(page.locator('#stage[data-mode="flat"]')).toBeVisible();
  await waitSettled(page);

  const origin = new URL(page.url()).origin;
  expect(urls.length).toBeGreaterThan(0);
  const foreign = urls.filter((u) => {
    const url = new URL(u);
    return url.protocol !== 'data:' && url.protocol !== 'blob:' && url.origin !== origin;
  });
  expect(foreign).toEqual([]);
});

test('sends no request that carries what was typed', async ({ page }) => {
  const urls: string[] = [];
  const bodies: string[] = [];
  page.on('request', (r) => {
    urls.push(r.url());
    const body = r.postData();
    if (body) bodies.push(body);
  });
  await openRelief(page);
  await setText(page, 'a-secret-phrase-1234');
  await page.waitForTimeout(1000);
  expect(urls.filter((u) => u.includes('a-secret-phrase-1234'))).toEqual([]);
  expect(bodies).toEqual([]);
});
