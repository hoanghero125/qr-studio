import { expect, type Locator, type Page, test } from '@playwright/test';
import { openStage } from './helpers';

type Box = { x: number; y: number; width: number; height: number };

const PRIVACY = 'Made in your browser. Nothing you type is sent anywhere.';

async function box(target: Locator): Promise<Box> {
  const b = await target.boundingBox();
  if (!b) throw new Error('the element has no box');
  return b;
}

/** The box of the text itself, for elements whose own box may be wider than their words. */
async function textBox(target: Locator): Promise<Box> {
  return target.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}

const NO_BOX: Box = { x: 0, y: 0, width: 0, height: 0 };

function wordmark(page: Page): Locator {
  return page.getByText('Relief', { exact: true }).first();
}

function privacyLine(page: Page): Locator {
  return page.getByText(PRIVACY);
}

function centre(b: Box): { x: number; y: number } {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width - 1 &&
    b.x < a.x + a.width - 1 &&
    a.y < b.y + b.height - 1 &&
    b.y < a.y + a.height - 1
  );
}

test.describe('desktop layout', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await openStage(page, '?render=flat');
  });

  test('fills the viewport with the stage', async ({ page }) => {
    const b = await box(page.locator('#stage'));
    expect(b.x).toBeCloseTo(0, 0);
    expect(b.y).toBeCloseTo(0, 0);
    expect(b.width).toBeCloseTo(1440, 0);
    expect(b.height).toBeCloseTo(900, 0);
  });

  test('puts the wordmark at the top left', async ({ page }) => {
    const c = centre(await textBox(wordmark(page)));
    expect(c.x).toBeLessThan(480);
    expect(c.y).toBeLessThan(150);
  });

  test('makes the panel a 340 px column on the left, vertically centred', async ({ page }) => {
    const b = await box(page.locator('#panel'));
    expect(b.width).toBeCloseTo(340, 0);
    expect(b.x + b.width).toBeLessThan(720);
    expect(centre(b).y).toBeGreaterThan(450 - 80);
    expect(centre(b).y).toBeLessThan(450 + 80);
  });

  test('gives the panel no background of its own', async ({ page }) => {
    const style = await page.locator('#panel').evaluate((el) => {
      const s = getComputedStyle(el);
      return { color: s.backgroundColor, image: s.backgroundImage };
    });
    expect(['rgba(0, 0, 0, 0)', 'transparent']).toContain(style.color);
    expect(style.image).toBe('none');
  });

  test('puts the preset row at the bottom centre', async ({ page }) => {
    const b = await box(page.locator('#presets'));
    expect(b.width).toBeGreaterThan(0);
    expect(centre(b).x).toBeGreaterThan(720 - 60);
    expect(centre(b).x).toBeLessThan(720 + 60);
    expect(centre(b).y).toBeGreaterThan(600);
  });

  test('puts the wall label at the bottom right with the downloads under it', async ({ page }) => {
    const label = await box(page.locator('#label'));
    const downloads = await box(page.locator('#downloads'));
    expect(centre(label).x).toBeGreaterThan(720);
    expect(centre(label).y).toBeGreaterThan(450);
    expect(centre(downloads).x).toBeGreaterThan(720);
    expect(downloads.y).toBeGreaterThanOrEqual(label.y + label.height - 1);
  });

  test('puts the view toggles at the top right', async ({ page }) => {
    const c = centre(await box(page.locator('#views')));
    expect(c.x).toBeGreaterThan(720);
    expect(c.y).toBeLessThan(200);
  });

  test('puts the privacy line at the bottom left', async ({ page }) => {
    const c = centre(await textBox(privacyLine(page)));
    expect(c.x).toBeLessThan(720);
    expect(c.y).toBeGreaterThan(700);
  });

  test('has no scrollbars', async ({ page }) => {
    const size = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerWidth,
      innerHeight,
    }));
    expect(size.scrollWidth).toBeLessThanOrEqual(size.innerWidth);
    expect(size.scrollHeight).toBeLessThanOrEqual(size.innerHeight);
  });

  test('lets no two blocks of text and controls overlap', async ({ page }) => {
    const named: Array<[string, Box]> = [
      ['wordmark', await textBox(wordmark(page))],
      ['panel', await box(page.locator('#panel'))],
      ['views', await box(page.locator('#views'))],
      ['presets', await box(page.locator('#presets'))],
      ['label', await box(page.locator('#label'))],
      ['downloads', await box(page.locator('#downloads'))],
      ['privacy line', await textBox(privacyLine(page))],
    ];
    for (const [name, b] of named) expect(b.width, `${name} has a box`).toBeGreaterThan(0);
    for (let i = 0; i < named.length; i++) {
      for (let j = i + 1; j < named.length; j++) {
        const a = named[i];
        const b = named[j];
        if (!a || !b) continue;
        expect(overlaps(a[1], b[1]), `${a[0]} and ${b[0]}`).toBe(false);
      }
    }
  });
});

test.describe('phone layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.beforeEach(async ({ page }) => {
    await openStage(page, '?render=flat');
  });

  test('gives the stage the top 56 percent of the height', async ({ page }) => {
    const b = await box(page.locator('#stage'));
    expect(b.x).toBeCloseTo(0, 0);
    expect(b.y).toBeCloseTo(0, 0);
    expect(b.width).toBeCloseTo(390, 0);
    expect(Math.abs(b.height - 0.56 * 844)).toBeLessThanOrEqual(8);
  });

  test('keeps the stage at the top while the page scrolls', async ({ page }) => {
    const scrolled = await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      return window.scrollY;
    });
    expect(scrolled).toBeGreaterThan(0);
    const b = await box(page.locator('#stage'));
    expect(b.y).toBeCloseTo(0, 0);
  });

  test('stacks the parts below the stage in order', async ({ page }) => {
    const stage = await box(page.locator('#stage'));
    const order: Array<[string, number]> = [];
    for (const [name, locator] of [
      ['presets', page.locator('#presets')],
      ['panel', page.locator('#panel')],
      ['label', page.locator('#label')],
      ['scan status', page.locator('#scan-status')],
      ['downloads', page.locator('#downloads')],
    ] as const) {
      // The scan line is filled by another part of the page and takes no room while idle.
      const b = name === 'scan status' ? await locator.boundingBox() : await box(locator);
      if (b) order.push([name, b.y]);
    }
    order.push(['privacy line', (await textBox(privacyLine(page))).y]);
    const top = (name: string) => order.find(([n]) => n === name)?.[1] ?? Number.NaN;

    for (const [name, y] of order) {
      expect(y, `${name} below the stage`).toBeGreaterThanOrEqual(stage.y + stage.height - 1);
    }
    expect(top('presets')).toBeLessThanOrEqual(top('panel') + 1);
    expect(top('panel')).toBeLessThanOrEqual(top('label') + 1);
    if (!Number.isNaN(top('scan status'))) {
      expect(top('label')).toBeLessThanOrEqual(top('scan status') + 1);
      expect(top('scan status')).toBeLessThanOrEqual(top('downloads') + 1);
    }
    expect(top('label')).toBeLessThanOrEqual(top('downloads') + 1);
    expect(top('downloads')).toBeLessThanOrEqual(top('privacy line') + 1);
  });

  test('turns off touch panning on the stage only', async ({ page }) => {
    const touch = await page.evaluate(() => ({
      stage: getComputedStyle(document.getElementById('stage') as Element).touchAction,
      body: getComputedStyle(document.body).touchAction,
      panel: getComputedStyle(document.getElementById('panel') as Element).touchAction,
    }));
    expect(touch.stage).toBe('none');
    expect(touch.body).not.toBe('none');
    expect(touch.panel).not.toBe('none');
  });

  test('makes every visible control at least 44 px in both directions', async ({ page }) => {
    const small = await page.evaluate(() => {
      const found: string[] = [];
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
      };
      for (const el of document.querySelectorAll('button, input, select, textarea')) {
        if (!visible(el)) continue;
        const own = el.getBoundingClientRect();
        let w = own.width;
        let h = own.height;
        // A checkbox or radio may meet the size through the box of its label.
        if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
          for (const label of Array.from(el.labels ?? [])) {
            const r = label.getBoundingClientRect();
            w = Math.max(w, r.width);
            h = Math.max(h, r.height);
          }
        }
        if (w < 43.5 || h < 43.5) {
          found.push(`${el.id || el.tagName}: ${Math.round(w)} x ${Math.round(h)}`);
        }
      }
      return found;
    });
    expect(small).toEqual([]);
  });

  test('has no horizontal scroll', async ({ page }) => {
    const size = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
    }));
    expect(size.scrollWidth).toBeLessThanOrEqual(size.innerWidth);
  });
});

test.describe('styles', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('sets the wordmark in the serif family and the controls in the mono family', async ({
    page,
  }) => {
    await openStage(page, '?render=flat');
    const families = await page.evaluate(() => {
      const h = Array.from(document.querySelectorAll('*')).find(
        (el) =>
          el.children.length === 0 && el.textContent?.trim() === 'Relief' && el.tagName !== 'TITLE',
      );
      const control = document.querySelector('[data-ecc="M"]');
      return {
        wordmark: h ? getComputedStyle(h).fontFamily : '',
        control: control ? getComputedStyle(control).fontFamily : '',
      };
    });
    expect(families.wordmark).toMatch(/^["']?Instrument Serif/);
    expect(families.wordmark).toMatch(/Georgia/);
    expect(families.wordmark).toMatch(/serif/);
    expect(families.control).toMatch(/^["']?Geist Mono/);
    expect(families.control).toMatch(/ui-monospace/);
    expect(families.control).toMatch(/monospace/);
  });

  test('has no shadow and no gradient on the panel, label, downloads and views', async ({
    page,
  }) => {
    await openStage(page, '?render=flat');
    for (const id of ['panel', 'label', 'downloads', 'views']) {
      const style = await page.locator(`#${id}`).evaluate((el) => {
        const s = getComputedStyle(el);
        return { shadow: s.boxShadow, image: s.backgroundImage };
      });
      expect(style.shadow, `#${id} box-shadow`).toBe('none');
      expect(style.image, `#${id} background-image`).not.toContain('gradient');
    }
  });
});

test.describe('flat code on the page', () => {
  async function codeBox(page: Page): Promise<Box> {
    return box(page.locator('#stage svg'));
  }

  async function expectSquareAndSized(page: Page, stage: { width: number; height: number }) {
    const code = await codeBox(page);
    expect(Math.abs(code.width - code.height)).toBeLessThanOrEqual(1);
    const shorter = Math.min(stage.width, stage.height);
    expect(Math.abs(code.width - 0.58 * shorter)).toBeLessThanOrEqual(0.02 * shorter);
    return code;
  }

  test.describe('on a desktop', () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test('is a square of 58 percent of the stage that touches nothing else', async ({ page }) => {
      await openStage(page, '?render=flat');
      const stage = await box(page.locator('#stage'));
      const code = await expectSquareAndSized(page, stage);

      const others: Array<[string, Box]> = [
        ['wordmark', await textBox(wordmark(page))],
        ['views', await box(page.locator('#views'))],
        ['panel', await box(page.locator('#panel'))],
        ['presets', await box(page.locator('#presets'))],
        ['label', await box(page.locator('#label'))],
        ['scan status', (await page.locator('#scan-status').boundingBox()) ?? NO_BOX],
        ['downloads', await box(page.locator('#downloads'))],
        ['privacy line', await textBox(privacyLine(page))],
      ];
      for (const [name, other] of others) {
        // The scan line is filled by another part of the page and may still be empty.
        if (name === 'scan status' && (other.width === 0 || other.height === 0)) continue;
        expect(other.width, `the ${name} has a box`).toBeGreaterThan(0);
        expect(other.height, `the ${name} has a box`).toBeGreaterThan(0);
        expect(overlaps(code, other), `the code and the ${name}`).toBe(false);
      }
    });

    test('is centred in the space to the right of the panel', async ({ page }) => {
      await openStage(page, '?render=flat');
      const code = await codeBox(page);
      const panel = await box(page.locator('#panel'));
      const free = (panel.x + panel.width + 1440) / 2;
      expect(Math.abs(centre(code).x - free)).toBeLessThanOrEqual(24);
    });
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('is a square of 58 percent of the stage that touches neither the wordmark nor the views', async ({
      page,
    }) => {
      await openStage(page, '?render=flat');
      await page.evaluate(() => window.scrollTo(0, 0));
      const stage = await box(page.locator('#stage'));
      const code = await expectSquareAndSized(page, stage);
      for (const [name, other] of [
        ['wordmark', await textBox(wordmark(page))],
        ['views', await box(page.locator('#views'))],
      ] as const) {
        if (other.width === 0 || other.height === 0) continue;
        expect(overlaps(code, other), `the code and the ${name}`).toBe(false);
      }
    });

    test('has the page background, so scrolled content does not show through', async ({ page }) => {
      await openStage(page, '?render=flat');
      const colours = await page.evaluate(() => ({
        stage: getComputedStyle(document.getElementById('stage') as Element).backgroundColor,
        body: getComputedStyle(document.body).backgroundColor,
      }));
      expect(['rgba(0, 0, 0, 0)', 'transparent']).not.toContain(colours.stage);
      expect(colours.stage).toBe(colours.body);
    });
  });
});
