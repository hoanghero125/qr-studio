import { expect, test } from '@playwright/test';
import { RELIEF_SETTLE_TIMEOUT, RELIEF_TEST_TIMEOUT, reliefWait } from './helpers';
import { waitFinal } from './scanHelpers';

test('the built page loads under the base path without console errors', async ({ page }) => {
  test.setTimeout(reliefWait(RELIEF_TEST_TIMEOUT));
  const errors: string[] = [];
  const assets: { url: string; status: number }[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    const type = r.request().resourceType();
    if (type === 'script' || type === 'stylesheet') {
      assets.push({ url: new URL(r.url()).pathname, status: r.status() });
    }
  });
  await page.goto('./');
  await expect(page.locator('#stage[data-settled="true"]')).toBeVisible({
    timeout: reliefWait(RELIEF_SETTLE_TIMEOUT),
  });
  // The scan check loads its decoder after the first settle: keep collecting until it is done.
  await waitFinal(page);
  expect(assets.length).toBeGreaterThan(0);
  for (const asset of assets) {
    expect(asset.url.startsWith('/qr-studio/')).toBe(true);
    expect(asset.status).toBe(200);
  }
  expect(errors).toEqual([]);
});

test('software rendering provides a WebGL2 context', async ({ page }) => {
  await page.goto('./');
  const hasWebGl2 = await page.evaluate(
    () => document.createElement('canvas').getContext('webgl2') !== null,
  );
  expect(hasWebGl2).toBe(true);
});
