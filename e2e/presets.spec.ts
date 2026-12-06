import { expect, type Page, test } from '@playwright/test';
import { PRESETS } from '../src/presets';
import {
  bodyBackground,
  captureTop,
  colourDistance,
  countAnimationFrames,
  cssColour,
  framesDuring,
  meanColour,
  openRelief,
  openStage,
  PLASTER_PAPER,
  pageColours,
  QUIET_ZONE,
  RELIEF_TEST_TIMEOUT,
  reliefWait,
  requireMatrix,
  storeView,
  waitForNoFrames,
  waitSettled,
} from './helpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

const ORDER = ['plaster', 'obsidian', 'bronze', 'cyanotype', 'oxblood', 'moonstone'];

function preset(id: string) {
  const found = PRESETS.find((p) => p.id === id);
  if (!found) throw new Error(`no preset ${id}`);
  return found;
}

function chip(page: Page, id: string) {
  return page.locator(`#presets [data-preset="${id}"]`);
}

async function pressedChips(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('#presets [data-preset]'))
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.getAttribute('data-preset') ?? ''),
  );
}

/** Waits until the page colours of the preset are in place, which is once the fade is over. */
async function expectRoomLit(page: Page, id: string): Promise<void> {
  const want = preset(id).page;
  const expected = {
    background: await cssColour(page, want.background),
    text: await cssColour(page, want.text),
    muted: await cssColour(page, want.muted),
    accent: await cssColour(page, want.accent),
  };
  await expect.poll(() => pageColours(page), { timeout: 3000 }).toEqual(expected);
  await expect.poll(() => bodyBackground(page), { timeout: 3000 }).toBe(expected.background);
}

test.describe('preset chips', () => {
  test.beforeEach(async ({ page }) => {
    await openStage(page, '?render=flat');
  });

  test('has six button chips in the order of the design, each with its id', async ({ page }) => {
    const found = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#presets button')).map((b) => ({
        id: b.getAttribute('data-preset'),
        type: b.getAttribute('type'),
        pressed: b.getAttribute('aria-pressed'),
      })),
    );
    expect(found.map((c) => c.id)).toEqual(ORDER);
    for (const c of found) {
      expect(c.type).toBe('button');
      expect(['true', 'false']).toContain(c.pressed);
    }
    expect(await page.locator('#presets [data-preset]').count()).toBe(6);
  });

  test('names each chip with the name of its preset', async ({ page }) => {
    for (const p of PRESETS) {
      await expect(
        page.locator('#presets').getByRole('button', { name: p.name, exact: true }),
      ).toHaveCount(1);
      await expect(chip(page, p.id)).toHaveAccessibleName(p.name);
    }
  });

  test('presses Plaster at the start and only the chosen chip afterwards', async ({ page }) => {
    expect(await pressedChips(page)).toEqual(['plaster']);
    expect((await storeView(page)).presetId).toBe('plaster');
    for (const id of ['moonstone', 'bronze', 'plaster']) {
      await chip(page, id).click();
      expect((await storeView(page)).presetId).toBe(id);
      expect(await pressedChips(page)).toEqual([id]);
    }
  });

  test('draws each chip as a round swatch split diagonally into ink and paper', async ({
    page,
  }) => {
    for (const p of PRESETS) {
      const ink = await cssColour(page, p.ink);
      const paper = await cssColour(page, p.paper);
      const swatch = await chip(page, p.id).evaluate((el) => {
        const candidates = [el, ...Array.from(el.querySelectorAll('*'))];
        const hit = candidates.find((c) =>
          getComputedStyle(c).backgroundImage.includes('gradient'),
        );
        if (!hit) return null;
        const s = getComputedStyle(hit);
        const r = hit.getBoundingClientRect();
        return {
          image: s.backgroundImage,
          radius: s.borderRadius,
          w: r.width,
          h: r.height,
        };
      });
      expect(swatch, `${p.id} has a gradient swatch`).not.toBeNull();
      if (!swatch) continue;
      expect(swatch.image, p.id).toContain(ink);
      expect(swatch.image, p.id).toContain(paper);
      expect(Math.abs(swatch.w - swatch.h), p.id).toBeLessThanOrEqual(1);
      const radius = Number.parseFloat(swatch.radius);
      const round = swatch.radius.includes('%') ? radius >= 50 : radius >= swatch.w / 2 - 0.5;
      expect(round, `${p.id} radius ${swatch.radius}`).toBe(true);
      const angle = /(-?\d+(?:\.\d+)?)deg/.exec(swatch.image);
      const corner = /to (?:top|bottom) (?:left|right)|to (?:left|right) (?:top|bottom)/.test(
        swatch.image,
      );
      expect(corner || (angle !== null && Number(angle[1]) % 90 !== 0), p.id).toBe(true);
    }
  });

  test('shows the name of the active chip beneath it and keeps the others unseen but named', async ({
    page,
  }) => {
    async function visibleNames(): Promise<Array<{ text: string; top: number }>> {
      return page.evaluate(() => {
        const out: Array<{ text: string; top: number }> = [];
        for (const el of document.querySelectorAll('#presets *')) {
          if (el.children.length > 0) continue;
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          const seen =
            r.width > 4 &&
            r.height > 4 &&
            s.visibility === 'visible' &&
            s.display !== 'none' &&
            Number(s.opacity) > 0 &&
            (s.clip === 'auto' || s.clip === '') &&
            (el.textContent ?? '').trim() !== '';
          if (seen) out.push({ text: (el.textContent ?? '').trim(), top: r.top });
        }
        return out;
      });
    }
    for (const id of ['plaster', 'cyanotype']) {
      await chip(page, id).click();
      const names = await visibleNames();
      expect(names.map((n) => n.text)).toEqual([preset(id).name]);
      const swatchBottom = await chip(page, id).evaluate((el) => {
        const candidates = [el, ...Array.from(el.querySelectorAll('*'))];
        const hit = candidates.find((c) =>
          getComputedStyle(c).backgroundImage.includes('gradient'),
        );
        return (hit ?? el).getBoundingClientRect().bottom;
      });
      expect(names[0]?.top ?? 0).toBeGreaterThanOrEqual(swatchBottom - 2);
    }
  });

  test('can be reached with Tab, one chip after the other', async ({ page }) => {
    const tabIndexes = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('#presets [data-preset]')).map(
        (b) => b.tabIndex,
      ),
    );
    for (const t of tabIndexes) expect(t).toBeGreaterThanOrEqual(0);
    await chip(page, 'plaster').focus();
    const reached: string[] = [];
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Tab');
      reached.push(
        await page.evaluate(
          () => (document.activeElement as HTMLElement | null)?.dataset.preset ?? 'other',
        ),
      );
    }
    expect(reached).toEqual(ORDER.slice(1));
  });

  test('activates with Enter and with Space', async ({ page }) => {
    await chip(page, 'obsidian').focus();
    await page.keyboard.press('Enter');
    expect((await storeView(page)).presetId).toBe('obsidian');
    expect(await pressedChips(page)).toEqual(['obsidian']);
    await chip(page, 'bronze').focus();
    await page.keyboard.press('Space');
    expect((await storeView(page)).presetId).toBe('bronze');
    expect(await pressedChips(page)).toEqual(['bronze']);
  });
});

test.describe('choosing a preset in flat mode', () => {
  test.beforeEach(async ({ page }) => {
    await openStage(page, '?render=flat');
  });

  for (const p of PRESETS) {
    test(`re-lights the room and the flat code for ${p.name}`, async ({ page }) => {
      // Start from another preset so that the choice is a change.
      await chip(page, p.id === 'plaster' ? 'obsidian' : 'plaster').click();
      await expectRoomLit(page, p.id === 'plaster' ? 'obsidian' : 'plaster');
      const before = (await storeView(page)).renderGeneration;
      await chip(page, p.id).click();
      expect((await storeView(page)).presetId).toBe(p.id);
      await expectRoomLit(page, p.id);
      await expect
        .poll(async () => (await storeView(page)).renderGeneration)
        .toBeGreaterThan(before);
      const fills = await page.evaluate(() => ({
        paper: document.querySelector('#stage svg rect')?.getAttribute('fill') ?? '',
        ink: document.querySelector('#stage svg path')?.getAttribute('fill') ?? '',
      }));
      expect(await cssColour(page, fills.paper)).toBe(await cssColour(page, p.paper));
      expect(await cssColour(page, fills.ink)).toBe(await cssColour(page, p.ink));
    });
  }
});

test.describe('choosing a preset in relief mode', () => {
  test.beforeEach(async ({ page }) => {
    await openRelief(page);
  });

  test('re-lights the room and shows the new material in the top view capture', async ({
    page,
  }) => {
    const m = await requireMatrix(page);
    const side = 8 * (m.size + 2 * QUIET_ZONE);
    const cell = side / (m.size + 2 * QUIET_ZONE);
    const strip = {
      x: Math.floor(cell),
      y: Math.floor(cell),
      w: Math.floor(side - 2 * cell),
      h: Math.floor(2 * cell),
    };
    const oldMean = meanColour(await captureTop(page, side), strip);
    const before = (await storeView(page)).renderGeneration;
    await chip(page, 'obsidian').click();
    await expectRoomLit(page, 'obsidian');
    await expect.poll(async () => (await storeView(page)).renderGeneration).toBeGreaterThan(before);
    await waitSettled(page);
    const newMean = meanColour(await captureTop(page, side), strip);
    expect(colourDistance(newMean, oldMean)).toBeGreaterThan(4);
    const paper = Number.parseInt(PLASTER_PAPER.slice(1), 16);
    expect(
      colourDistance(newMean, [(paper >> 16) & 255, (paper >> 8) & 255, paper & 255]),
    ).toBeGreaterThan(4);
  });
});

test.describe('the cross-fade of 400 ms', () => {
  const PAGE_COLOURS = ['--page-background', '--page-text', '--page-muted', '--page-accent'];

  test('changes the page colours over 400 ms in flat mode', async ({ page }) => {
    await openStage(page, '?render=flat');
    const from = await cssColour(page, preset('plaster').page.background);
    const to = await cssColour(page, preset('obsidian').page.background);
    expect(await bodyBackground(page)).toBe(from);
    // Right after the click the transition is set up: read it, not a timer's samples of it.
    const started = await page.evaluate((names) => {
      (document.querySelector('#presets [data-preset="obsidian"]') as HTMLElement).click();
      const root = getComputedStyle(document.documentElement);
      const properties = root.transitionProperty.split(',').map((x) => x.trim());
      const durations = root.transitionDuration.split(',').map((x) => x.trim());
      const running = document
        .getAnimations()
        .filter(
          (a): a is CSSTransition =>
            a instanceof CSSTransition && names.includes(a.transitionProperty),
        )
        .map((a) => ({
          property: a.transitionProperty,
          duration: a.effect?.getTiming().duration,
        }));
      return {
        seconds: names.map((n) => {
          const i = properties.indexOf(n);
          return i < 0 ? null : durations[i % durations.length];
        }),
        running,
        bg: getComputedStyle(document.body).backgroundColor,
      };
    }, PAGE_COLOURS);
    expect(started.seconds, 'every page colour has a 0.4 s transition').toEqual(
      PAGE_COLOURS.map(() => '0.4s'),
    );
    const background = started.running.find((a) => a.property === '--page-background');
    expect(background, 'the wall colour is in a running transition').toBeDefined();
    expect(background?.duration).toBe(400);
    expect(started.bg === from || started.running.length > 0).toBe(true);
    await expect.poll(() => bodyBackground(page), { timeout: 1500 }).toBe(to);
  });

  test('dissolves the old picture into the new one in relief mode, with no snapshot left after', async ({
    page,
  }) => {
    await openRelief(page);
    const to = await cssColour(page, preset('bronze').page.background);
    const started = await page.evaluate(() => {
      const stage = document.getElementById('stage') as HTMLElement;
      (document.querySelector('#presets [data-preset="bronze"]') as HTMLElement).click();
      const fading = document
        .getAnimations()
        .filter(
          (a): a is CSSTransition =>
            a instanceof CSSTransition && a.transitionProperty === 'opacity',
        )
        .filter((a) => {
          const target = (a.effect as KeyframeEffect | null)?.target;
          return target instanceof Element && target !== stage && stage.contains(target);
        });
      const fadingTargets = fading.map(
        (a) => (a.effect as KeyframeEffect | null)?.target as Element,
      );
      (window as unknown as { __snapshots: Element[] }).__snapshots = fadingTargets;
      return {
        durations: fading.map((a) => a.effect?.getTiming().duration),
        css: fadingTargets.map((t) => getComputedStyle(t).transitionDuration),
      };
    });
    expect(started.durations.length, 'a snapshot of the old picture is fading out').toBeGreaterThan(
      0,
    );
    for (const d of started.durations) expect(d).toBe(400);
    for (const d of started.css) expect(d).toBe('0.4s');
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const stage = document.getElementById('stage') as HTMLElement;
            const gone = (window as unknown as { __snapshots: Element[] }).__snapshots.every(
              (e) => !e.isConnected,
            );
            const settled = Array.from(stage.children).every((c) => {
              const o = Number(getComputedStyle(c).opacity);
              return o === 0 || o === 1;
            });
            const running = document.getAnimations().some((a) => {
              const t = (a.effect as KeyframeEffect | null)?.target;
              return (
                a instanceof CSSTransition &&
                a.transitionProperty === 'opacity' &&
                t instanceof Element &&
                stage.contains(t)
              );
            });
            return gone && settled && !running;
          }),
        { timeout: 1500 },
      )
      .toBe(true);
    await expect.poll(() => bodyBackground(page), { timeout: 1500 }).toBe(to);
  });

  test('has the new preset in the capture at once, before the fade is over', async ({ page }) => {
    await openRelief(page);
    const result = await page.evaluate(() => {
      const w = window as unknown as {
        __relief: {
          store: { get(): { presetId: string } };
          getRenderer(): {
            captureTop(n: number): { width: number; data: Uint8ClampedArray };
          };
        };
      };
      const mean = () => {
        const img = w.__relief.getRenderer().captureTop(160);
        // the quiet zone: the strip between the first and the third cell of a 160 px capture
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let y = 8; y < 24; y++) {
          for (let x = 8; x < 152; x++) {
            const i = (y * img.width + x) * 4;
            r += img.data[i] ?? 0;
            g += img.data[i + 1] ?? 0;
            b += img.data[i + 2] ?? 0;
            n++;
          }
        }
        return [r / n, g / n, b / n];
      };
      const before = mean();
      (document.querySelector('#presets [data-preset="obsidian"]') as HTMLElement).click();
      const after = mean();
      return { before, after, id: w.__relief.store.get().presetId };
    });
    expect(result.id).toBe('obsidian');
    expect(colourDistance(result.after, result.before)).toBeGreaterThan(4);
  });

  test('leaves the page idle once the fade is over', async ({ page }) => {
    await countAnimationFrames(page);
    await openRelief(page);
    await waitForNoFrames(page);
    await chip(page, 'cyanotype').click();
    await page.waitForTimeout(700);
    await waitForNoFrames(page);
    expect(await framesDuring(page, 2000)).toBe(0);
  });
});
