import type { Preset } from './types';

export const oxblood: Preset = {
  id: 'oxblood',
  name: 'Oxblood',
  medium: 'Lacquer on bone',
  ink: '#4A0C11',
  paper: '#F0E9E2',
  page: { background: '#E4DCD6', text: '#2A0E10', muted: '#93807B', accent: '#5A0F14' },
  block: {
    color: '#4F0D12',
    roughness: 0.25,
    metalness: 0,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
    emissive: '#2A0608',
  },
  tablet: { color: '#EEE6DE', roughness: 0.8, metalness: 0, grain: 0.3 },
  plinth: { color: '#D3C3B8', roughness: 0.85, metalness: 0, grain: 0.3 },
  relief: { height: 0.5, inset: 0.04, bevel: 0.08, heightVariation: 0, contactShadow: 0.12 },
  key: { azimuth: 40, elevation: 56, color: '#FFF4EA', intensity: 2.1, softness: 5 },
  softboxes: [
    { azimuth: 210, elevation: 36, width: 60, height: 30, color: '#FFFFFF', intensity: 4 },
    { azimuth: 45, elevation: 32, width: 70, height: 45, color: '#FFFFFF', intensity: 7 },
    { azimuth: -110, elevation: 20, width: 90, height: 10, color: '#FFFFFF', intensity: 9 },
  ],
  studio: '#3A2B2A',
  envIntensity: 0.6,
  exposure: 0.6,
};
