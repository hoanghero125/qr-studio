import type { Preset } from './types';

export const cyanotype: Preset = {
  id: 'cyanotype',
  name: 'Cyanotype',
  medium: 'Prussian blue on cotton paper',
  ink: '#12284C',
  paper: '#F2F2EC',
  page: { background: '#E6E8E6', text: '#10213D', muted: '#7B8794', accent: '#12284C' },
  block: { color: '#132A52', roughness: 0.75, metalness: 0, grain: 0.35, emissive: '#0A1630' },
  tablet: { color: '#F0F0E9', roughness: 0.95, metalness: 0, grain: 0.7 },
  plinth: { color: '#CDD2D3', roughness: 0.9, metalness: 0, grain: 0.3 },
  relief: { height: 0.3, inset: 0.03, bevel: 0.04, heightVariation: 0, contactShadow: 0.08 },
  key: { azimuth: -55, elevation: 62, color: '#F2F7FF', intensity: 2.3, softness: 7 },
  softboxes: [
    { azimuth: -60, elevation: 45, width: 110, height: 70, color: '#FFFFFF', intensity: 4 },
  ],
  studio: '#C5CBD1',
  envIntensity: 0.8,
  exposure: 0.55,
};
