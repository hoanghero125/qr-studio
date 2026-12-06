import { expect, test } from '@playwright/test';
import { openRelief, RELIEF_TEST_TIMEOUT, reliefWait, waitSettled } from './helpers';
import { CSP, download, setPayloadAndWait, waitFinal } from './scanHelpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) * 2 });

test('a full session with the scan check stays on the page origin and loads the decoder from it', async ({
  page,
}) => {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await openRelief(page);
  await setPayloadAndWait(page, 'https://example.com/private');
  await expect(page.locator('#scan-status[data-status="pass"]')).toBeVisible();

  await page.locator('#view-top').click();
  await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
  await waitSettled(page);

  await download(page, 'download-png');
  await download(page, 'download-svg');
  await download(page, 'download-stl');

  await page.locator('#view-flat').click();
  await expect(page.locator('#stage[data-mode="flat"]')).toBeVisible({
    timeout: reliefWait(60_000),
  });
  await waitSettled(page);
  expect((await waitFinal(page)).status).toBe('pass');

  const origin = new URL(page.url()).origin;
  const foreign = urls.filter((u) => {
    const url = new URL(u);
    return url.protocol !== 'data:' && url.protocol !== 'blob:' && url.origin !== origin;
  });
  expect(foreign).toEqual([]);

  const wasm = urls.filter((u) => {
    const url = new URL(u);
    return url.origin === origin && url.pathname.endsWith('.wasm');
  });
  expect(wasm.length).toBeGreaterThanOrEqual(1);

  const csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute('content');
  expect(csp).toBe(CSP);
});
