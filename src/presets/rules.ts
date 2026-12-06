import type { Preset } from './types';

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Scannability rules of the design. An empty list means the preset is valid. */
export function validatePreset(p: Preset): string[] {
  const out: string[] = [];
  const need = (ok: boolean, message: string) => {
    if (!ok) out.push(message);
  };

  need(contrast(p.ink, p.paper) >= 7, 'ink against paper needs a contrast ratio of at least 7');
  need(luminance(p.paper) >= 0.55, 'paper needs a luminance of at least 0.55');
  need(luminance(p.tablet.color) >= 0.55, 'tablet colour needs a luminance of at least 0.55');
  need(luminance(p.ink) <= 0.08, 'ink needs a luminance of at most 0.08');
  need(
    p.block.emissive === undefined || luminance(p.block.emissive) <= 0.05,
    'block emissive needs a luminance of at most 0.05',
  );
  need(
    p.block.metalness !== 0 || luminance(p.block.color) <= 0.08,
    'a non-metal block colour needs a luminance of at most 0.08',
  );

  const { height, heightVariation, inset, contactShadow } = p.relief;
  need(
    height + heightVariation >= 0.3 && height + heightVariation <= 0.9,
    'relief height plus variation must be between 0.3 and 0.9',
  );
  need(
    heightVariation >= 0 && heightVariation <= 0.3,
    'height variation must be between 0 and 0.3',
  );
  need(inset >= 0.02 && inset <= 0.06, 'relief inset must be between 0.02 and 0.06');
  need(contactShadow <= 0.15, 'contact shadow must be at most 0.15');
  need(p.key.elevation >= 50, 'key light elevation must be at least 50 degrees');
  need(p.tablet.roughness >= 0.5, 'tablet roughness must be at least 0.5');
  need(p.envIntensity >= 0.25, 'environment intensity must be at least 0.25');
  need(p.softboxes.length >= 1 && p.softboxes.length <= 4, 'a preset needs 1 to 4 softboxes');

  if (p.block.roughness < 0.5 || p.block.metalness === 1) {
    for (const [i, s] of p.softboxes.entries()) {
      need(
        s.elevation + s.height / 2 <= 65,
        `softbox ${i} reaches closer than 25 degrees to the zenith`,
      );
    }
  }
  return out;
}
