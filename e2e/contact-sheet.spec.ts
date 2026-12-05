import { expect, test } from '@playwright/test';
import {
  countAnimationFrames,
  decodedText,
  openRelief,
  openStage,
  RELIEF_TEST_TIMEOUT,
  reliefWait,
  screenshotRgba,
  setContent,
  waitForNoFrames,
  waitSettled,
} from './helpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

const PAYLOAD = 'https://example.com/relief';
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

type Fs = {
  mkdir(dir: string, opts: { recursive: true }): Promise<unknown>;
  writeFile(file: string, data: Uint8Array): Promise<void>;
};
type Shot = Awaited<ReturnType<import('@playwright/test').Page['screenshot']>>;
const FS_MODULE = 'node:fs/promises';

async function save(
  info: import('@playwright/test').TestInfo,
  name: string,
  body: Shot,
): Promise<void> {
  expect(body.length, `${name} is not empty`).toBeGreaterThan(1000);
  expect(Array.from(body.slice(1, 4))).toEqual([0x50, 0x4e, 0x47]); // a PNG
  await info.attach(name, { body: body, contentType: 'image/png' });
  const dir = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
    .CONTACT_SHEET_DIR;
  if (dir) {
    const fs = (await import(FS_MODULE)) as Fs;
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(`${dir}/${name}.png`, body);
  }
}

test('saves the contact sheet', async ({ page }, info) => {
  await countAnimationFrames(page);

  // The default relief view, settled and idle.
  await page.setViewportSize(DESKTOP);
  await openRelief(page);
  await setContent(page, { type: 'text', text: PAYLOAD });
  await waitSettled(page);
  await waitForNoFrames(page);
  const standing = await page.screenshot();
  await save(info, 'relief-default', standing);

  // A low camera angle, reached with the arrow keys.
  await page.locator('#stage').focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
  await waitForNoFrames(page);
  const low = await page.screenshot();
  await save(info, 'relief-low', low);
  expect(low.equals(standing), 'the arrow keys moved the camera').toBe(false);

  // The top view.
  await page.locator('#view-top').click();
  await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
  await waitSettled(page);
  await waitForNoFrames(page);
  await save(info, 'relief-top', await page.screenshot());
  await expect
    .poll(async () => decodedText(await screenshotRgba(page, page.locator('#stage'))), {
      timeout: reliefWait(60_000),
      intervals: [1000],
    })
    .toBe(PAYLOAD);

  // The flat fallback.
  await openStage(page, '?render=flat');
  await setContent(page, { type: 'text', text: PAYLOAD });
  await waitSettled(page);
  await save(info, 'flat', await page.screenshot());
  expect(await decodedText(await screenshotRgba(page, page.locator('#stage')))).toBe(PAYLOAD);

  // A phone-width relief view.
  await page.setViewportSize(PHONE);
  await openRelief(page);
  await setContent(page, { type: 'text', text: PAYLOAD });
  await waitSettled(page);
  await waitForNoFrames(page);
  await save(info, 'phone', await page.screenshot());
});

const PRESET_IDS = ['plaster', 'obsidian', 'bronze', 'cyanotype', 'oxblood', 'moonstone'];

async function choosePreset(page: import('@playwright/test').Page, id: string): Promise<void> {
  await page.locator(`#presets [data-preset="${id}"]`).click();
  await expect(page.locator(`#presets [data-preset="${id}"]`)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Past the 400 ms cross-fade, and idle again.
  await page.waitForTimeout(reliefWait(700));
  await waitSettled(page);
  await waitForNoFrames(page);
}

for (const id of PRESET_IDS) {
  test(`saves the ${id} preset in the default view and the top view on a desktop`, async ({
    page,
  }, info) => {
    await countAnimationFrames(page);
    await page.setViewportSize(DESKTOP);
    await openRelief(page);
    await page.locator('#content-text').fill(PAYLOAD);
    await waitSettled(page);
    await choosePreset(page, id);
    await waitForNoFrames(page);
    await save(info, `${id}-default-desktop`, await page.screenshot());

    await page.locator('#view-top').click();
    await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
    await waitSettled(page);
    await waitForNoFrames(page);
    await save(info, `${id}-top-desktop`, await page.screenshot());
  });
}

test('saves every preset in the default view on a phone', async ({ page }, info) => {
  await countAnimationFrames(page);
  await page.setViewportSize(PHONE);
  await openRelief(page);
  await page.locator('#content-text').fill(PAYLOAD);
  await waitSettled(page);
  for (const id of PRESET_IDS) {
    await choosePreset(page, id);
    await save(info, `${id}-default-phone`, await page.screenshot({ fullPage: true }));
  }
});

for (const [name, size] of [
  ['desktop', DESKTOP],
  ['phone', PHONE],
] as const) {
  test(`saves the Wi-Fi tab filled in on a ${name}`, async ({ page }, info) => {
    await countAnimationFrames(page);
    await page.setViewportSize(size);
    await openRelief(page);
    await page.locator('[data-content-type="wifi"]').click();
    await page.locator('#wifi-security').selectOption('WPA');
    await page.locator('#wifi-ssid').fill('Cafe Luna');
    await page.locator('#wifi-password').fill('moonlight-2024');
    await waitSettled(page);
    await waitForNoFrames(page);
    await expect(page.locator('#content-error')).toBeEmpty();
    await save(info, `wifi-${name}`, await page.screenshot({ fullPage: name === 'phone' }));
  });

  test(`saves the flat render on a ${name}`, async ({ page }, info) => {
    await page.setViewportSize(size);
    await openStage(page, '?render=flat');
    await page.locator('#content-text').fill(PAYLOAD);
    await waitSettled(page);
    await save(info, `flat-${name}`, await page.screenshot({ fullPage: name === 'phone' }));
    expect(await decodedText(await screenshotRgba(page, page.locator('#stage')))).toBe(PAYLOAD);
  });
}
