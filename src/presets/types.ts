export type PresetId = 'plaster' | 'obsidian' | 'bronze' | 'cyanotype' | 'oxblood' | 'moonstone';

export interface MaterialSpec {
  color: string;
  roughness: number; // 0..1
  metalness: number; // 0 or 1
  clearcoat?: number; // 0..1
  clearcoatRoughness?: number; // 0..1
  grain?: number; // 0..1 bump strength of the shared noise texture
  emissive?: string; // faint self-light; keeps a matte dark block from going to pure black
}

export interface KeyLight {
  azimuth: number; // degrees, 0 = from the viewer's side (+Z), positive = towards +X
  elevation: number; // degrees above the horizon
  color: string;
  intensity: number;
  softness: number; // shadow blur radius, 1..8
}

export interface Softbox {
  // an emissive rectangle in the generated studio environment
  azimuth: number;
  elevation: number;
  width: number; // angular width, degrees
  height: number; // angular height, degrees
  color: string;
  intensity: number;
}

export interface Preset {
  id: PresetId;
  name: string; // shown on the chip and the wall label
  medium: string; // wall-label line, e.g. 'Graphite on plaster'
  ink: string; // dark colour of the flat render and the SVG
  paper: string; // light colour of the flat render and the SVG
  page: { background: string; text: string; muted: string; accent: string };
  block: MaterialSpec;
  tablet: MaterialSpec;
  plinth: MaterialSpec;
  relief: {
    height: number; // block height in cells
    inset: number; // gap on each side of a block, in cells
    bevel: number; // bevel radius, in cells
    heightVariation: number; // 0..0.3; extra height per data module, from a hash of (row, col)
    contactShadow: number; // 0..0.15
  };
  key: KeyLight;
  softboxes: Softbox[]; // 1..4
  studio: string; // colour of the studio's walls (what reflections see where no softbox is)
  envIntensity: number; // strength of the environment as fill light
  exposure: number;
}
