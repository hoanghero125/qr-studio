import { bronze } from './bronze';
import { cyanotype } from './cyanotype';
import { moonstone } from './moonstone';
import { obsidian } from './obsidian';
import { oxblood } from './oxblood';
import { plaster } from './plaster';
import type { Preset, PresetId } from './types';

export { validatePreset } from './rules';

export const PRESETS: readonly Preset[] = [
  plaster,
  obsidian,
  bronze,
  cyanotype,
  oxblood,
  moonstone,
];
export const DEFAULT_PRESET_ID: PresetId = 'plaster';

export function getPreset(id: PresetId): Preset {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Unknown preset: ${id}`);
  return preset;
}
