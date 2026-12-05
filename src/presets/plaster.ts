import type { Preset } from './types';

export const plaster: Preset = {
  id: 'plaster',
  name: 'Plaster',
  medium: 'Graphite on plaster',
  ink: '#1F1E1C',
  paper: '#F1EEE8',
  page: { background: '#E9E6E0', text: '#1C1B19', muted: '#8A867E', accent: '#1C1B19' },
  block: { color: '#222120', roughness: 0.85, metalness: 0, grain: 0.3, emissive: '#3A3633' },
  tablet: { color: '#EFEBE4', roughness: 0.9, metalness: 0, grain: 0.5 },
  plinth: { color: '#E3DFD8', roughness: 0.95, metalness: 0, grain: 0.4 },
  relief: { height: 0.5, inset: 0.04, bevel: 0.06, heightVariation: 0, contactShadow: 0.12 },
  key: { azimuth: -40, elevation: 58, color: '#FFF6EA', intensity: 2.2, softness: 6 },
  softboxes: [
    { azimuth: -50, elevation: 40, width: 90, height: 60, color: '#FFFFFF', intensity: 5 },
    { azimuth: 120, elevation: 30, width: 60, height: 40, color: '#FFFFFF', intensity: 1.25 },
  ],
  studio: '#B9B6B0',
  envIntensity: 0.7,
  exposure: 0.62,
};
