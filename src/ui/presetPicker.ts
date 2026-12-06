import type { Mount } from '../app/store';
import { PRESETS } from '../presets';
import type { Preset } from '../presets/types';

/** The page takes its colours from the active preset; the stylesheet fades the change. */
function lightRoom(preset: Preset) {
  const style = document.documentElement.style;
  style.setProperty('--page-background', preset.page.background);
  style.setProperty('--page-text', preset.page.text);
  style.setProperty('--page-muted', preset.page.muted);
  style.setProperty('--page-accent', preset.page.accent);
}

/** The preset chips: small rounds split into the preset's ink and paper; the active one is named. */
export const mountPresetPicker: Mount = (root, { store }) => {
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Preset');

  const chips = PRESETS.map((preset) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.dataset.preset = preset.id;
    chip.style.setProperty('--ink', preset.ink);
    chip.style.setProperty('--paper', preset.paper);

    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = preset.name;
    chip.append(swatch, name);

    chip.addEventListener('click', () => {
      // The wall starts to change colour before the renderer's own work, which can take a while.
      lightRoom(preset);
      void getComputedStyle(document.documentElement).getPropertyValue('--page-background');
      store.set({ presetId: preset.id });
    });
    return chip;
  });
  root.replaceChildren(...chips);

  function sync() {
    const { presetId } = store.get();
    for (const chip of chips)
      chip.setAttribute('aria-pressed', String(chip.dataset.preset === presetId));
    const preset = PRESETS.find((p) => p.id === presetId);
    if (preset) lightRoom(preset);
  }
  store.subscribe(sync);
  sync();
};
