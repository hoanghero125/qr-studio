import type { Preset } from './types';

export const moonstone: Preset = {
  id: 'moonstone',
  name: 'Moonstone',
  medium: 'Anodised aluminium on moonstone',
  ink: '#0C0D0F',
  paper: '#E6E7E8',
  page: { background: '#121315', text: '#E8E6E1', muted: '#7C7F86', accent: '#E8E6E1' },
  block: { color: '#3A3F47', roughness: 0.38, metalness: 1, grain: 0 },
  tablet: { color: '#E2E4E6', roughness: 0.6, metalness: 0, grain: 0.2 },
  plinth: { color: '#33363C', roughness: 0.7, metalness: 0, grain: 0.2 },
  relief: { height: 0.7, inset: 0.03, bevel: 0.05, heightVariation: 0.08, contactShadow: 0.15 },
  key: { azimuth: 20, elevation: 64, color: '#FFFFFF', intensity: 2.4, softness: 2 },
  softboxes: [
    { azimuth: -70, elevation: 24, width: 70, height: 10, color: '#FFFFFF', intensity: 8 },
    { azimuth: 200, elevation: 34, width: 70, height: 22, color: '#DDE4FF', intensity: 5 },
  ],
  studio: '#23262B',
  envIntensity: 0.6,
  exposure: 0.8,
};
