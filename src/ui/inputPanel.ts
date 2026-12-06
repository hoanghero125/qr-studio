import type { AppState, Mount } from '../app/store';
import type { Content, ContentErrorCode, WifiSecurity } from '../core/content';
import type { Ecc } from '../core/encode';

type WifiContent = Extract<Content, { type: 'wifi' }>;
type FieldId = 'content-text' | 'wifi-ssid' | 'wifi-password';

/** One above each rule's limit, so too much text shows an error instead of being cut short. */
const MAX_TEXT = 4096;
const MAX_SSID = 33;
const MAX_PASSWORD = 64;

const FIELD_OF_ERROR: Record<ContentErrorCode, FieldId | null> = {
  EMPTY: 'content-text',
  TOO_LONG: null, // the field of the current content type
  INVALID_TEXT: null,
  WIFI_SSID_REQUIRED: 'wifi-ssid',
  WIFI_SSID_TOO_LONG: 'wifi-ssid',
  WIFI_PASSWORD_LENGTH: 'wifi-password',
};

function find<T extends HTMLElement>(root: HTMLElement, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing ${selector} in the panel`);
  return el;
}

/**
 * The input panel: the content-type switch, the text and Wi-Fi fields and the error-correction
 * level. Each content type keeps what was typed in it while the other is shown. The panel holds
 * no form, so Enter never submits anything, and the password lives only in its field and the store.
 */
export const mountInputPanel: Mount = (root, { store }) => {
  const types = [...root.querySelectorAll<HTMLButtonElement>('[data-content-type]')];
  const levels = [...root.querySelectorAll<HTMLButtonElement>('[data-ecc]')];
  const text = find<HTMLTextAreaElement>(root, '#content-text');
  const textLabel = find<HTMLElement>(root, 'label[for="content-text"]');
  const wifiBox = find<HTMLElement>(root, '.wifi-fields');
  const ssid = find<HTMLInputElement>(root, '#wifi-ssid');
  const password = find<HTMLInputElement>(root, '#wifi-password');
  const security = find<HTMLSelectElement>(root, '#wifi-security');
  const hidden = find<HTMLInputElement>(root, '#wifi-hidden');
  const error = find<HTMLElement>(root, '#content-error');
  const fields: Record<FieldId, HTMLElement> = {
    'content-text': text,
    'wifi-ssid': ssid,
    'wifi-password': password,
  };

  text.rows = 2;
  text.maxLength = MAX_TEXT;
  ssid.maxLength = MAX_SSID;
  password.maxLength = MAX_PASSWORD;
  for (const field of [text, ssid, password]) {
    field.setAttribute('spellcheck', 'false');
    field.setAttribute('autocapitalize', 'off');
    field.setAttribute('autocomplete', 'off');
    field.setAttribute('aria-describedby', 'content-error');
  }
  text.placeholder = 'https://';
  error.setAttribute('aria-live', 'polite');

  let active: Content['type'] = store.get().content.type;
  let published: Content = store.get().content;

  const wifi = (): WifiContent => ({
    type: 'wifi',
    ssid: ssid.value,
    password: password.value,
    security: security.value as WifiSecurity,
    hidden: hidden.checked,
  });

  function publish() {
    published = active === 'text' ? { type: 'text', text: text.value } : wifi();
    store.set({ content: published });
  }

  /** Content that came from elsewhere (not typed here) goes into the fields. */
  function adopt(content: Content) {
    active = content.type;
    if (content.type === 'text') {
      text.value = content.text;
    } else {
      ssid.value = content.ssid;
      password.value = content.password;
      security.value = content.security;
      hidden.checked = content.hidden;
    }
  }

  function render(state: AppState) {
    types.forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.contentType === active));
    });
    text.hidden = active !== 'text';
    textLabel.hidden = active !== 'text';
    wifiBox.hidden = active !== 'wifi';
    password.disabled = security.value === 'NONE';
    levels.forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.ecc === state.ecc));
    });

    for (const field of Object.values(fields)) field.removeAttribute('aria-invalid');
    if (state.encoded.ok) {
      error.textContent = '';
      error.removeAttribute('data-code');
      return;
    }
    const { code, message } = state.encoded.error;
    error.textContent = message;
    error.dataset.code = code;
    const own = active === 'text' ? 'content-text' : 'wifi-ssid';
    fields[FIELD_OF_ERROR[code] ?? own].setAttribute('aria-invalid', 'true');
  }

  for (const button of types) {
    button.addEventListener('click', () => {
      active = button.dataset.contentType === 'wifi' ? 'wifi' : 'text';
      publish();
      render(store.get());
    });
  }
  for (const button of levels) {
    button.addEventListener('click', () => store.set({ ecc: button.dataset.ecc as Ecc }));
  }
  // Typing publishes on every keystroke; leaving a field changes nothing, so it publishes nothing.
  for (const field of [text, ssid, password]) field.addEventListener('input', publish);
  for (const field of [security, hidden]) field.addEventListener('change', publish);

  store.subscribe((state) => {
    if (state.content !== published) {
      published = state.content;
      adopt(state.content);
    }
    render(state);
  });
  adopt(store.get().content);
  render(store.get());
};
