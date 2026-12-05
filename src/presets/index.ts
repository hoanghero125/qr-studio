import { plaster } from './plaster';
import type { Preset, PresetId } from './types';

export { validatePreset } from './rules';

export const PRESETS: readonly Preset[] = [plaster];
export const DEFAULT_PRESET_ID: PresetId = 'plaster';

export function getPreset(id: PresetId): Preset {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Unknown preset: ${id}`);
  return preset;
}
