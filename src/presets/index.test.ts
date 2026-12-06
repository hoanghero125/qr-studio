import { beforeAll, describe, expect, expectTypeOf, it } from 'vitest';
import { DEFAULT_PRESET_ID, getPreset, PRESETS, validatePreset } from './index';
import { validatePreset as validatePresetFromRules } from './rules';
import type { KeyLight, MaterialSpec, Preset, PresetId, Softbox } from './types';

function relativeLuminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c((n >> 16) & 255) + 0.7152 * c((n >> 8) & 255) + 0.0722 * c(n & 255);
}

describe('preset types', () => {
  it('names all six preset ids', () => {
    expectTypeOf<PresetId>().toEqualTypeOf<
      'plaster' | 'obsidian' | 'bronze' | 'cyanotype' | 'oxblood' | 'moonstone'
    >();
  });

  it('has the shapes of the design', () => {
    expectTypeOf<MaterialSpec>().toHaveProperty('color').toEqualTypeOf<string>();
    expectTypeOf<MaterialSpec>().toHaveProperty('roughness').toEqualTypeOf<number>();
    expectTypeOf<MaterialSpec>().toHaveProperty('metalness').toEqualTypeOf<number>();
    expectTypeOf<KeyLight>().toHaveProperty('softness').toEqualTypeOf<number>();
    expectTypeOf<Softbox>().toHaveProperty('width').toEqualTypeOf<number>();
    expectTypeOf<Preset>().toHaveProperty('softboxes').toEqualTypeOf<Softbox[]>();
    expectTypeOf<Preset>().toHaveProperty('id').toEqualTypeOf<PresetId>();
    expectTypeOf<Preset['page']>().toEqualTypeOf<{
      background: string;
      text: string;
      muted: string;
      accent: string;
    }>();
  });
});

describe('preset registry', () => {
  it('registers six presets in the order of the picker', () => {
    expect(PRESETS.map((p) => p.id)).toEqual([
      'plaster',
      'obsidian',
      'bronze',
      'cyanotype',
      'oxblood',
      'moonstone',
    ]);
  });

  it('defaults to plaster', () => {
    expect(DEFAULT_PRESET_ID).toBe('plaster');
  });

  it('returns each registered object by its id', () => {
    for (const preset of PRESETS) expect(getPreset(preset.id)).toBe(preset);
  });

  it('throws for an id that is not registered', () => {
    expect(() => getPreset('nonsense' as PresetId)).toThrow();
  });

  it('re-exports validatePreset', () => {
    expect(validatePreset).toBe(validatePresetFromRules);
  });
});

describe('Plaster', () => {
  const p = getPreset('plaster');

  it('is valid', () => {
    expect(validatePreset(p)).toEqual([]);
  });

  it('carries its name and medium', () => {
    expect(p.id).toBe('plaster');
    expect(p.name).toBe('Plaster');
    expect(p.medium).toBe('Graphite on plaster');
  });

  it('has the page colours, ink and paper of the design', () => {
    expect(p.page).toEqual({
      background: '#E9E6E0',
      text: '#1C1B19',
      muted: '#8A867E',
      accent: '#1C1B19',
    });
    expect(p.ink.toUpperCase()).toBe('#1F1E1C');
    expect(p.paper.toUpperCase()).toBe('#F1EEE8');
  });

  it('has a non-metal block', () => {
    expect(p.block.metalness).toBe(0);
  });

  it('has the relief proportions of the design', () => {
    expect(p.relief.height).toBe(0.5);
    expect(p.relief.inset).toBe(0.04);
    expect(p.relief.bevel).toBe(0.06);
    expect(p.relief.heightVariation).toBe(0);
    expect(p.relief.contactShadow).toBe(0.12);
  });

  it('has the key light direction of the design', () => {
    expect(p.key.azimuth).toBe(-40);
    expect(p.key.elevation).toBe(58);
  });

  it('has a large softbox on the key side and a weak one, a quarter as strong, opposite', () => {
    expect(p.softboxes).toHaveLength(2);
    const [strong, weak] = p.softboxes;
    expect(strong).toMatchObject({ azimuth: -50, elevation: 40, width: 90, height: 60 });
    expect(weak).toMatchObject({ azimuth: 120, elevation: 30, width: 60, height: 40 });
    expect(weak?.intensity).toBeCloseTo((strong?.intensity ?? 0) / 4, 10);
  });
});

describe('the six presets together', () => {
  it('are all valid', () => {
    for (const p of PRESETS) expect(validatePreset(p), p.id).toEqual([]);
  });

  it('have names and mediums of the design', () => {
    expect(PRESETS.map((p) => [p.name, p.medium])).toEqual([
      ['Plaster', 'Graphite on plaster'],
      ['Obsidian', 'Obsidian on travertine'],
      ['Bronze', 'Patinated bronze on limestone'],
      ['Cyanotype', 'Prussian blue on cotton paper'],
      ['Oxblood', 'Lacquer on bone'],
      ['Moonstone', 'Anodised aluminium on moonstone'],
    ]);
  });

  it('use colours written as six-digit hex, which the page and renderers read', () => {
    const hex = /^#[0-9a-fA-F]{6}$/;
    for (const p of PRESETS) {
      const colours = [
        p.ink,
        p.paper,
        p.studio,
        p.page.background,
        p.page.text,
        p.page.muted,
        p.page.accent,
        p.block.color,
        p.tablet.color,
        p.plinth.color,
        p.key.color,
        ...p.softboxes.map((s) => s.color),
      ];
      for (const c of colours) expect(c, `${p.id} ${c}`).toMatch(hex);
    }
  });

  it('are different from one another in ink and paper', () => {
    const looks = new Set(PRESETS.map((p) => `${p.ink.toLowerCase()}/${p.paper.toLowerCase()}`));
    expect(looks.size).toBe(PRESETS.length);
  });

  it('keep the page text readable on the page background', () => {
    for (const p of PRESETS) {
      const a = relativeLuminance(p.page.text);
      const b = relativeLuminance(p.page.background);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      expect(ratio, p.id).toBeGreaterThanOrEqual(7);
    }
  });
});

describe('Obsidian', () => {
  let p: Preset;
  beforeAll(() => {
    p = getPreset('obsidian');
  });

  it('is polished glass: smooth, clearcoated and not metal', () => {
    expect(p.block.metalness).toBe(0);
    expect(p.block.roughness).toBeLessThanOrEqual(0.3);
    expect(p.block.clearcoat ?? 0).toBeGreaterThan(0.5);
  });

  it('has a generous bevel for its highlights and an even height', () => {
    expect(p.relief.bevel).toBeGreaterThan(getPreset('plaster').relief.bevel);
    expect(p.relief.heightVariation).toBe(0);
  });
});

describe('Bronze', () => {
  let p: Preset;
  beforeAll(() => {
    p = getPreset('bronze');
  });

  it('is a metal block with a hand-cast, uneven height', () => {
    expect(p.block.metalness).toBe(1);
    expect(p.relief.heightVariation).toBeGreaterThan(0);
  });

  it('has a warm accent on the page', () => {
    const n = Number.parseInt(p.page.accent.slice(1), 16);
    expect((n >> 16) & 255).toBeGreaterThan(n & 255);
  });
});

describe('Cyanotype', () => {
  let p: Preset;
  beforeAll(() => {
    p = getPreset('cyanotype');
  });

  it('is a low relief, lower than the reference preset', () => {
    expect(p.relief.height + p.relief.heightVariation).toBeLessThan(
      getPreset('plaster').relief.height,
    );
  });

  it('is blue: ink and block lean to blue', () => {
    for (const c of [p.ink, p.block.color]) {
      const n = Number.parseInt(c.slice(1), 16);
      expect(n & 255, c).toBeGreaterThan((n >> 16) & 255);
    }
  });

  it('has a toothy paper: the tablet carries visible grain', () => {
    expect(p.tablet.grain ?? 0).toBeGreaterThanOrEqual(0.5);
  });
});

describe('Oxblood', () => {
  let p: Preset;
  beforeAll(() => {
    p = getPreset('oxblood');
  });

  it('is lacquer: clearcoated and not metal', () => {
    expect(p.block.metalness).toBe(0);
    expect(p.block.clearcoat ?? 0).toBeGreaterThan(0.5);
  });

  it('is red: the block colour leans to red', () => {
    const n = Number.parseInt(p.block.color.slice(1), 16);
    expect((n >> 16) & 255).toBeGreaterThan((n >> 8) & 255);
    expect((n >> 16) & 255).toBeGreaterThan(n & 255);
  });
});

describe('Moonstone', () => {
  let p: Preset;
  beforeAll(() => {
    p = getPreset('moonstone');
  });

  it('is a metal block with a skyline of heights', () => {
    expect(p.block.metalness).toBe(1);
    expect(p.relief.heightVariation).toBeGreaterThan(0);
  });

  it('sits in a dark room with light page text', () => {
    expect(relativeLuminance(p.page.background)).toBeLessThan(0.05);
    expect(relativeLuminance(p.page.text)).toBeGreaterThan(0.5);
    expect(relativeLuminance(p.page.accent)).toBeGreaterThan(0.5);
  });

  it('keeps the tablet pale in the dark room', () => {
    expect(relativeLuminance(p.tablet.color)).toBeGreaterThanOrEqual(0.55);
  });
});

describe('the other presets keep to the one dark page', () => {
  it('has a light page for every preset but Moonstone', () => {
    for (const p of PRESETS) {
      if (p.id === 'moonstone') continue;
      expect(relativeLuminance(p.page.background), p.id).toBeGreaterThan(0.5);
    }
  });
});
