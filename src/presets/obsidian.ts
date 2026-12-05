import type { Preset } from './types';

export const obsidian: Preset = {
  id: 'obsidian',
  name: 'Obsidian',
  medium: 'Obsidian on travertine',
  ink: '#0E0D0C',
  paper: '#EDE4D3',
  page: { background: '#DDD5C8', text: '#191613', muted: '#857B6C', accent: '#191613' },
  block: {
    color: '#0B0B0C',
    roughness: 0.2,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.2,
    emissive: '#1F1D1B',
  },
  tablet: { color: '#F0E8D6', roughness: 0.7, metalness: 0, grain: 0.25 },
  plinth: { color: '#DDD2BC', roughness: 0.8, metalness: 0, grain: 0.6 },
  relief: { height: 0.6, inset: 0.02, bevel: 0.07, heightVariation: 0, contactShadow: 0.12 },
  key: { azimuth: 35, elevation: 55, color: '#FFF8EE', intensity: 2.6, softness: 5 },
  softboxes: [
    { azimuth: -70, elevation: 22, width: 100, height: 10, color: '#FFFFFF', intensity: 8 },
    { azimuth: 100, elevation: 22, width: 100, height: 10, color: '#FFFFFF', intensity: 8 },
  ],
  studio: '#2A2724',
  envIntensity: 0.8,
  exposure: 0.95,
};
