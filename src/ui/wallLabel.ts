import type { AppState, Mount } from '../app/store';
import { getPreset } from '../presets';

function line(className: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.className = className;
  return p;
}

/**
 * The wall label: the work's number (the QR version), the preset's medium, and the size and
 * error-correction level. It never shows what the code says.
 */
export const mountWallLabel: Mount = (root, { store }) => {
  const title = line('label-title');
  const medium = line('label-medium');
  const size = line('label-size');

  function render({ encoded, presetId }: AppState) {
    medium.textContent = getPreset(presetId).medium;
    if (encoded.ok) {
      const { version, size: modules, ecc } = encoded.value;
      title.textContent = `Relief No. ${version}`;
      size.textContent = `${modules} × ${modules} modules · error correction ${ecc}`;
      root.replaceChildren(title, medium, size);
    } else {
      root.replaceChildren(medium);
    }
  }

  store.subscribe(render);
  render(store.get());
};
