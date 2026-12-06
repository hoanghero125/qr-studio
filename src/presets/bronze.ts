import type { Preset } from './types';

export const bronze: Preset = {
  id: 'bronze',
  name: 'Bronze',
  medium: 'Patinated bronze on limestone',
  ink: '#33261A',
  paper: '#ECE7DA',
  page: { background: '#D8D3C7', text: '#231C14', muted: '#8B8172', accent: '#6B4A2B' },
  block: { color: '#43301D', roughness: 0.36, metalness: 1, grain: 0.2 },
  tablet: { color: '#EBE7DB', roughness: 0.85, metalness: 0, grain: 0.5 },
  plinth: { color: '#D2CDBF', roughness: 0.9, metalness: 0, grain: 0.5 },
  relief: { height: 0.55, inset: 0.03, bevel: 0.07, heightVariation: 0.12, contactShadow: 0.15 },
  key: { azimuth: -30, elevation: 54, color: '#FFEED6', intensity: 2.4, softness: 5 },
  softboxes: [
    { azimuth: 205, elevation: 36, width: 60, height: 30, color: '#FFE2B8', intensity: 6 },
    { azimuth: -35, elevation: 35, width: 60, height: 40, color: '#FFF4E4', intensity: 12 },
    { azimuth: 170, elevation: 25, width: 50, height: 8, color: '#BFD4FF', intensity: 6 },
  ],
  studio: '#52483C',
  envIntensity: 1.0,
  exposure: 0.8,
};
