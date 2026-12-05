import { describe, expect, expectTypeOf, it } from 'vitest';
import { DEFAULT_PRESET_ID, getPreset, PRESETS, validatePreset } from './index';
import { validatePreset as validatePresetFromRules } from './rules';
import type { KeyLight, MaterialSpec, Preset, PresetId, Softbox } from './types';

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
  it('registers exactly one preset, Plaster', () => {
    expect(PRESETS).toHaveLength(1);
    expect(PRESETS[0]?.id).toBe('plaster');
  });

  it('defaults to plaster', () => {
    expect(DEFAULT_PRESET_ID).toBe('plaster');
  });

  it('returns the Plaster object from the registry', () => {
    expect(getPreset('plaster')).toBe(PRESETS[0]);
  });

  it('throws for an id that is not registered', () => {
    expect(() => getPreset('obsidian')).toThrow();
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

  it('has the block, tablet and plinth materials of the design', () => {
    expect(p.block.color.toUpperCase()).toBe('#222120');
    expect(p.block.roughness).toBe(0.85);
    expect(p.block.grain).toBe(0.3);
    expect(p.tablet.color.toUpperCase()).toBe('#EFEBE4');
    expect(p.tablet.roughness).toBe(0.9);
    expect(p.tablet.grain).toBe(0.5);
    expect(p.plinth.color.toUpperCase()).toBe('#E3DFD8');
    expect(p.plinth.roughness).toBe(0.95);
    expect(p.plinth.grain).toBe(0.4);
  });

  it('has the relief proportions of the design', () => {
    expect(p.relief.height).toBe(0.5);
    expect(p.relief.inset).toBe(0.04);
    expect(p.relief.bevel).toBe(0.06);
    expect(p.relief.heightVariation).toBe(0);
    expect(p.relief.contactShadow).toBe(0.12);
  });

  it('has the key light of the design', () => {
    expect(p.key.azimuth).toBe(-40);
    expect(p.key.elevation).toBe(58);
    expect(p.key.color.toUpperCase()).toBe('#FFF6EA');
    expect(p.key.intensity).toBe(2.2);
    expect(p.key.softness).toBe(6);
  });

  it('has a large softbox on the key side and a weak one opposite', () => {
    expect(p.softboxes).toHaveLength(2);
    const [strong, weak] = p.softboxes;
    expect(strong).toMatchObject({ azimuth: -50, elevation: 40, width: 90, height: 60 });
    expect(weak).toMatchObject({ azimuth: 120, elevation: 30, width: 60, height: 40 });
    expect(weak?.intensity).toBeCloseTo((strong?.intensity ?? 0) / 4, 10);
  });

  it('has the studio colour and environment strength of the design', () => {
    expect(p.studio.toUpperCase()).toBe('#B9B6B0');
    expect(p.envIntensity).toBe(0.7);
  });
});
