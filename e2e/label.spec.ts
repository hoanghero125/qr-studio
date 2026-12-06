import { expect, type Page, test } from '@playwright/test';
import { PRESETS } from '../src/presets';
import { openStage, storeView, typeText, typeWifi, waitSettled } from './helpers';

const LINK = 'https://example.com/relief';

function labelText(page: Page): Promise<string> {
  return page.evaluate(
    // biome-ignore lint/performance/useDomNodeTextContent: the lines are told apart by rendered line breaks
    () => (document.getElementById('label') as HTMLElement).innerText,
  );
}

async function labelLines(page: Page): Promise<string[]> {
  const text = await labelText(page);
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

async function expectedLines(page: Page): Promise<string[]> {
  const s = await storeView(page);
  const preset = PRESETS.find((p) => p.id === s.presetId);
  if (!s.encoded.ok || !preset) throw new Error('the store holds no code');
  return [
    `Relief No. ${s.encoded.version}`,
    preset.medium,
    `${s.encoded.size} × ${s.encoded.size} modules · error correction ${s.ecc}`,
  ];
}

test.describe('wall label lines', () => {
  test.beforeEach(async ({ page }) => {
    await openStage(page, '?render=flat');
  });

  test('shows the title, the medium and the size line of the opening code', async ({ page }) => {
    expect(await labelLines(page)).toEqual(await expectedLines(page));
    expect((await labelLines(page))[1]).toBe('Graphite on plaster');
  });

  test('sets the title in Instrument Serif', async ({ page }) => {
    const family = await page.evaluate(() => {
      const walker = document.createTreeWalker(
        document.getElementById('label') as Element,
        NodeFilter.SHOW_TEXT,
      );
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if ((n.textContent ?? '').includes('Relief No.') && n.parentElement) {
          return getComputedStyle(n.parentElement).fontFamily;
        }
      }
      return '';
    });
    expect(family).toMatch(/^["']?Instrument Serif/);
  });

  test('follows a content change that changes the version', async ({ page }) => {
    await typeText(page, 'hi');
    await waitSettled(page);
    const small = await labelLines(page);
    expect(small).toEqual(await expectedLines(page));
    await typeText(page, 'x'.repeat(200));
    await waitSettled(page);
    const large = await labelLines(page);
    expect(large).toEqual(await expectedLines(page));
    expect(large[0]).not.toBe(small[0]);
    expect(large[2]).not.toBe(small[2]);
  });

  test('follows the error correction level', async ({ page }) => {
    await typeText(page, LINK);
    for (const level of ['L', 'Q', 'H', 'M']) {
      await page.locator(`[data-ecc="${level}"]`).click();
      await waitSettled(page);
      const lines = await labelLines(page);
      expect(lines).toEqual(await expectedLines(page));
      expect(lines[2]).toMatch(new RegExp(`error correction ${level}$`));
    }
  });

  test('follows the preset with its medium', async ({ page }) => {
    for (const p of PRESETS) {
      await page.locator(`#presets [data-preset="${p.id}"]`).click();
      await expect.poll(() => labelLines(page)).toEqual(await expectedLines(page));
      expect((await labelLines(page))[1]).toBe(p.medium);
    }
  });

  test('uses the multiplication sign and the middle dot in the size line', async ({ page }) => {
    const line = (await labelLines(page))[2] ?? '';
    expect(line).toMatch(/^\d+ × \d+ modules · error correction [LMQH]$/);
  });

  test('shows no number and no module line when the content is in error', async ({ page }) => {
    await typeText(page, LINK);
    await waitSettled(page);
    const before = await storeView(page);
    await page.locator('[data-content-type="wifi"]').click();
    await waitSettled(page);
    expect((await storeView(page)).encoded.ok).toBe(false);
    const text = await labelText(page);
    expect(text).not.toMatch(/No\.\s*\d/);
    expect(text).not.toMatch(/modules|error correction|×/);
    if (before.encoded.ok) expect(text).not.toContain(String(before.encoded.size));
  });

  test('shows the figures again when the error is fixed', async ({ page }) => {
    await page.locator('[data-content-type="wifi"]').click();
    await waitSettled(page);
    await typeWifi(page, { ssid: 'Home', password: 'abcdefgh', security: 'WPA', hidden: false });
    await waitSettled(page);
    expect(await labelLines(page)).toEqual(await expectedLines(page));
  });

  test('never contains the payload', async ({ page }) => {
    await typeText(page, LINK);
    await waitSettled(page);
    expect(await labelText(page)).not.toContain('example.com');
    await typeWifi(page, {
      ssid: 'Home Net',
      password: 'S3cret-pass',
      security: 'WPA',
      hidden: false,
    });
    await waitSettled(page);
    const text = await labelText(page);
    expect(text).not.toContain('Home Net');
    expect(text).not.toContain('S3cret');
    expect(text).not.toContain('WIFI:');
  });
});

test.describe('scan line slot', () => {
  const VIEWPORTS = [
    { name: 'desktop', size: { width: 1440, height: 900 } },
    { name: 'phone', size: { width: 390, height: 844 } },
  ];

  for (const v of VIEWPORTS) {
    test.describe(v.name, () => {
      test.use({ viewport: v.size });

      async function show(page: Page, status: string, text: string): Promise<void> {
        await page.evaluate(
          (arg) => {
            const el = document.getElementById('scan-status') as HTMLElement;
            el.dataset.status = arg.status;
            el.textContent = arg.text;
          },
          { status, text },
        );
      }

      test.beforeEach(async ({ page }) => {
        await openStage(page, '?render=flat');
      });

      test('takes no space while idle and empty', async ({ page }) => {
        await show(page, 'idle', '');
        const b = await page.locator('#scan-status').boundingBox();
        expect(b === null || b.height < 1).toBe(true);
      });

      for (const status of ['checking', 'pass', 'marginal', 'fail']) {
        test(`reads as one line under the label for ${status}`, async ({ page }) => {
          await show(page, status, 'Reads: https://example.com');
          const info = await page.evaluate(() => {
            const el = document.getElementById('scan-status') as HTMLElement;
            const label = document.getElementById('label') as HTMLElement;
            const range = document.createRange();
            range.selectNodeContents(el);
            const s = getComputedStyle(el);
            const l = getComputedStyle(label);
            const labelBox = label.getBoundingClientRect();
            const box = el.getBoundingClientRect();
            return {
              lines: new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top))).size,
              family: s.fontFamily,
              labelFamily: l.fontFamily,
              size: s.fontSize,
              labelSize: l.fontSize,
              below: box.top >= labelBox.bottom - 1,
              wall: el.closest('.wall') !== null,
              visible: box.height > 0 && s.visibility !== 'hidden' && s.display !== 'none',
            };
          });
          expect(info.visible).toBe(true);
          expect(info.lines).toBe(1);
          expect(info.family).toBe(info.labelFamily);
          expect(info.size).toBe(info.labelSize);
          expect(info.below).toBe(true);
          expect(info.wall).toBe(true);
        });
      }

      test('tells pass, marginal and fail apart without colour', async ({ page }) => {
        const signature = async (status: string) => {
          await show(page, status, 'Reads: https://example.com');
          return page.evaluate(() => {
            const el = document.getElementById('scan-status') as HTMLElement;
            const s = getComputedStyle(el);
            const before = getComputedStyle(el, '::before');
            const after = getComputedStyle(el, '::after');
            return JSON.stringify([
              s.fontWeight,
              s.fontStyle,
              s.textDecorationLine,
              s.textDecorationStyle,
              s.borderTopStyle,
              s.borderLeftStyle,
              s.borderLeftWidth,
              s.borderTopWidth,
              before.content,
              after.content,
            ]);
          });
        };
        const pass = await signature('pass');
        const marginal = await signature('marginal');
        const fail = await signature('fail');
        expect(marginal).not.toBe(pass);
        expect(fail).not.toBe(pass);
        expect(fail).not.toBe(marginal);
      });
    });
  }
});
