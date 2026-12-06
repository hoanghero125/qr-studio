import { describe, expect, it } from 'vitest';
import { getPreset } from './index';
import { validatePreset } from './rules';
import type { Preset } from './types';

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

function gray(level: number): string {
  const h = level.toString(16).padStart(2, '0');
  return `#${h}${h}${h}`;
}

/** The darkest gray whose luminance is at least `limit`, and the gray just below it. */
function grayAround(limit: number): { below: string; at: string } {
  for (let g = 1; g < 256; g++) {
    if (luminance(gray(g)) >= limit) return { below: gray(g - 1), at: gray(g) };
  }
  throw new Error('no gray reaches the limit');
}

/** The lightest gray whose luminance is at most `limit`, and the gray just above it. */
function grayAtMost(limit: number): { at: string; above: string } {
  for (let g = 254; g >= 0; g--) {
    if (luminance(gray(g)) <= limit) return { at: gray(g), above: gray(g + 1) };
  }
  throw new Error('no gray stays under the limit');
}

function valid(): Preset {
  return structuredClone(getPreset('plaster'));
}

function change(edit: (p: Preset) => void): Preset {
  const p = valid();
  edit(p);
  return p;
}

function softbox(p: Preset, i: number): Preset['softboxes'][number] {
  const s = p.softboxes[i];
  if (!s) throw new Error(`no softbox ${i}`);
  return s;
}

describe('validatePreset', () => {
  it('returns no violations for Plaster', () => {
    expect(validatePreset(getPreset('plaster'))).toEqual([]);
  });

  it('does not change the preset it checks', () => {
    const p = valid();
    validatePreset(p);
    expect(p).toEqual(getPreset('plaster'));
  });

  describe('ink against paper contrast of at least 7', () => {
    // Contrast cannot drop below 7 without also moving into another rule's range when only
    // one colour changes, so the failing case moves both; each colour alone is valid.
    const darkestAllowedInk = grayAtMost(0.08).at;
    const midPaper = grayAround(0.55).at;

    it('accepts an ink at the luminance limit against Plaster paper', () => {
      expect(
        validatePreset(
          change((p) => {
            p.ink = darkestAllowedInk;
          }),
        ),
      ).toEqual([]);
    });

    it('accepts a paper at the luminance limit against Plaster ink', () => {
      expect(
        validatePreset(
          change((p) => {
            p.paper = midPaper;
          }),
        ),
      ).toEqual([]);
    });

    it('reports a contrast below 7 between valid colours', () => {
      const p = change((x) => {
        x.ink = darkestAllowedInk;
        x.paper = midPaper;
      });
      expect(validatePreset(p).length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('luminance of paper and tablet colour of at least 0.55', () => {
    const { below, at } = grayAround(0.55);

    it('reports a paper below the limit', () => {
      expect(
        validatePreset(
          change((p) => {
            p.paper = below;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('accepts a paper at the limit', () => {
      expect(
        validatePreset(
          change((p) => {
            p.paper = at;
          }),
        ),
      ).toEqual([]);
    });

    it('reports a tablet colour below the limit', () => {
      expect(
        validatePreset(
          change((p) => {
            p.tablet.color = below;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('accepts a tablet colour at the limit', () => {
      expect(
        validatePreset(
          change((p) => {
            p.tablet.color = at;
          }),
        ),
      ).toEqual([]);
    });
  });

  describe('luminance of ink of at most 0.08', () => {
    const { at, above } = grayAtMost(0.08);

    it('accepts an ink at the limit', () => {
      expect(
        validatePreset(
          change((p) => {
            p.ink = at;
          }),
        ),
      ).toEqual([]);
    });

    it('reports an ink above the limit even with white paper', () => {
      // White paper keeps the contrast above 7, so only the luminance rule is broken.
      const p = change((x) => {
        x.paper = '#ffffff';
        x.ink = above;
      });
      expect(luminance(above)).toBeGreaterThan(0.08);
      expect(validatePreset(p).length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('luminance of a non-metal block colour of at most 0.08', () => {
    const { at, above } = grayAtMost(0.08);

    it('accepts a block colour at the limit', () => {
      expect(
        validatePreset(
          change((p) => {
            p.block.color = at;
          }),
        ),
      ).toEqual([]);
    });

    it('reports a block colour above the limit when metalness is 0', () => {
      const p = change((x) => {
        x.block.metalness = 0;
        x.block.color = above;
      });
      expect(validatePreset(p).length).toBeGreaterThanOrEqual(1);
    });

    it('does not apply the limit to a metal block', () => {
      const p = change((x) => {
        x.block.metalness = 1;
        x.block.color = '#5a3f26';
        // A metal block also needs its softboxes away from the zenith.
        softbox(x, 0).elevation = 30;
      });
      expect(validatePreset(p)).toEqual([]);
    });
  });

  describe('relief height plus variation between 0.3 and 0.9', () => {
    it('reports a total below 0.3', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.height = 0.29;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('accepts a total of exactly 0.3', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.height = 0.3;
          }),
        ),
      ).toEqual([]);
    });

    it('accepts a total of exactly 0.9', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.height = 0.9;
          }),
        ),
      ).toEqual([]);
    });

    it('reports a total above 0.9', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.height = 0.91;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('counts the variation towards the total', () => {
      const p = change((x) => {
        x.relief.height = 0.7;
        x.relief.heightVariation = 0.3;
      });
      expect(validatePreset(p).length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('relief height variation between 0 and 0.3', () => {
    it('accepts 0.3', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.heightVariation = 0.3;
          }),
        ),
      ).toEqual([]);
    });

    it('reports a variation above 0.3', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.heightVariation = 0.31;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('reports a negative variation', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.heightVariation = -0.01;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });
  });

  describe('relief inset between 0.02 and 0.06', () => {
    it('reports an inset below 0.02', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.inset = 0.019;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('accepts an inset of exactly 0.02', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.inset = 0.02;
          }),
        ),
      ).toEqual([]);
    });

    it('accepts an inset of exactly 0.06', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.inset = 0.06;
          }),
        ),
      ).toEqual([]);
    });

    it('reports an inset above 0.06', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.inset = 0.061;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });
  });

  describe('key light elevation of at least 50', () => {
    it('reports an elevation below 50', () => {
      expect(
        validatePreset(
          change((p) => {
            p.key.elevation = 49;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('accepts an elevation of exactly 50', () => {
      expect(
        validatePreset(
          change((p) => {
            p.key.elevation = 50;
          }),
        ),
      ).toEqual([]);
    });
  });

  describe('contact shadow of at most 0.15', () => {
    it('reports a contact shadow above 0.15', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.contactShadow = 0.151;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('accepts a contact shadow of exactly 0.15', () => {
      expect(
        validatePreset(
          change((p) => {
            p.relief.contactShadow = 0.15;
          }),
        ),
      ).toEqual([]);
    });
  });

  describe('softbox edges at least 25 degrees from the zenith on a glossy or metal block', () => {
    // Plaster's large softbox sits at elevation 40 and is 60 degrees tall: its upper edge is at 70.
    it('accepts that softbox on a rough non-metal block', () => {
      expect(softbox(valid(), 0).elevation + softbox(valid(), 0).height / 2).toBeGreaterThan(65);
      expect(validatePreset(valid())).toEqual([]);
    });

    it('accepts it when roughness is exactly 0.5', () => {
      expect(
        validatePreset(
          change((p) => {
            p.block.roughness = 0.5;
          }),
        ),
      ).toEqual([]);
    });

    it('reports an upper edge above 65 degrees when roughness is below 0.5', () => {
      expect(
        validatePreset(
          change((p) => {
            p.block.roughness = 0.49;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('reports an upper edge above 65 degrees when the block is metal', () => {
      expect(
        validatePreset(
          change((p) => {
            p.block.metalness = 1;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('accepts an upper edge of exactly 65 degrees on a glossy block', () => {
      const p = change((x) => {
        x.block.roughness = 0.3;
        softbox(x, 0).elevation = 35; // 35 + 60 / 2
      });
      expect(validatePreset(p)).toEqual([]);
    });

    it('reports an upper edge just above 65 degrees on a glossy block', () => {
      const p = change((x) => {
        x.block.roughness = 0.3;
        softbox(x, 0).elevation = 35.5;
      });
      expect(validatePreset(p).length).toBeGreaterThanOrEqual(1);
    });

    it('checks every softbox, not only the first', () => {
      const p = change((x) => {
        x.block.roughness = 0.3;
        softbox(x, 0).elevation = 30;
        softbox(x, 1).elevation = 60; // 60 + 40 / 2 = 80
      });
      expect(validatePreset(p).length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('tablet roughness of at least 0.5', () => {
    it('reports a roughness below 0.5', () => {
      expect(
        validatePreset(
          change((p) => {
            p.tablet.roughness = 0.49;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('accepts a roughness of exactly 0.5', () => {
      expect(
        validatePreset(
          change((p) => {
            p.tablet.roughness = 0.5;
          }),
        ),
      ).toEqual([]);
    });
  });

  describe('environment intensity of at least 0.25', () => {
    it('reports an intensity below 0.25', () => {
      expect(
        validatePreset(
          change((p) => {
            p.envIntensity = 0.24;
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('accepts an intensity of exactly 0.25', () => {
      expect(
        validatePreset(
          change((p) => {
            p.envIntensity = 0.25;
          }),
        ),
      ).toEqual([]);
    });
  });

  describe('emissive of at most 0.05', () => {
    const limit = grayAtMost(0.05);

    it('accepts a block with no emissive colour', () => {
      const p = change((x) => {
        x.block.emissive = undefined;
      });
      expect(validatePreset(p)).toEqual([]);
    });

    it('accepts an emissive colour at the limit', () => {
      const p = change((x) => {
        x.block.emissive = limit.at;
      });
      expect(validatePreset(p)).toEqual([]);
    });

    it('reports an emissive colour just above the limit', () => {
      const p = change((x) => {
        x.block.emissive = limit.above;
      });
      expect(validatePreset(p).length).toBeGreaterThanOrEqual(1);
    });

    it('reports a bright emissive colour', () => {
      const p = change((x) => {
        x.block.emissive = '#808080';
      });
      expect(validatePreset(p).length).toBeGreaterThanOrEqual(1);
    });

    it('reports a saturated emissive colour whose luminance is above the limit', () => {
      const p = change((x) => {
        x.block.emissive = '#00FF00';
      });
      expect(validatePreset(p).length).toBeGreaterThanOrEqual(1);
    });

    it('accepts a saturated emissive colour whose luminance is under the limit', () => {
      const p = change((x) => {
        x.block.emissive = '#400000';
      });
      expect(luminance('#400000')).toBeLessThan(0.05);
      expect(validatePreset(p)).toEqual([]);
    });

    it('keeps the emissive colour of Plaster valid', () => {
      expect(luminance(getPreset('plaster').block.emissive ?? '#000000')).toBeLessThanOrEqual(0.05);
    });
  });

  describe('softbox count between 1 and 4', () => {
    it('reports no softboxes', () => {
      expect(
        validatePreset(
          change((p) => {
            p.softboxes = [];
          }),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    it('accepts one softbox', () => {
      expect(
        validatePreset(
          change((p) => {
            p.softboxes = [softbox(p, 1)];
          }),
        ),
      ).toEqual([]);
    });

    it('accepts four softboxes', () => {
      const p = change((x) => {
        const weak = softbox(x, 1);
        x.softboxes = [weak, weak, weak, weak];
      });
      expect(validatePreset(p)).toEqual([]);
    });

    it('reports five softboxes', () => {
      const p = change((x) => {
        const weak = softbox(x, 1);
        x.softboxes = [weak, weak, weak, weak, weak];
      });
      expect(validatePreset(p).length).toBeGreaterThanOrEqual(1);
    });
  });
});
