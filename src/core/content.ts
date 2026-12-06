import type { Result } from './result';

export type WifiSecurity = 'WPA' | 'WEP' | 'NONE';

export type Content =
  | { type: 'text'; text: string } // a link is text
  | { type: 'wifi'; ssid: string; password: string; security: WifiSecurity; hidden: boolean };

export type ContentErrorCode =
  | 'EMPTY' // nothing to encode
  | 'TOO_LONG' // does not fit MAX_VERSION at the chosen level (set by encodeQr)
  | 'INVALID_TEXT' // not well-formed Unicode: contains a lone surrogate (set by encodeQr)
  | 'WIFI_SSID_REQUIRED'
  | 'WIFI_SSID_TOO_LONG' // more than 32 UTF-8 bytes
  | 'WIFI_PASSWORD_LENGTH'; // WPA: not 8..63 characters; WEP: empty

export interface ContentError {
  code: ContentErrorCode;
  message: string; // user-facing English
}

const SSID_MAX_BYTES = 32;
const WPA_MIN_LENGTH = 8;
const WPA_MAX_LENGTH = 63;

function fail(code: ContentErrorCode, message: string): Result<never, ContentError> {
  return { ok: false, error: { code, message } };
}

function escapeWifi(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

export function buildPayload(content: Content): Result<string, ContentError> {
  if (content.type === 'text') {
    const text = content.text.trim();
    if (text === '') return fail('EMPTY', 'Enter some text or a link to encode.');
    return { ok: true, value: text };
  }

  const { ssid, password, security, hidden } = content;
  if (ssid === '') return fail('WIFI_SSID_REQUIRED', 'Enter the network name.');
  if (new TextEncoder().encode(ssid).length > SSID_MAX_BYTES) {
    return fail('WIFI_SSID_TOO_LONG', 'The network name is longer than 32 bytes.');
  }
  if (
    security === 'WPA' &&
    (password.length < WPA_MIN_LENGTH || password.length > WPA_MAX_LENGTH)
  ) {
    return fail('WIFI_PASSWORD_LENGTH', 'A WPA password must be 8 to 63 characters.');
  }
  if (security === 'WEP' && password === '') {
    return fail('WIFI_PASSWORD_LENGTH', 'Enter the network password.');
  }

  const type = security === 'NONE' ? 'nopass' : security;
  let payload = `WIFI:T:${type};S:${escapeWifi(ssid)};`;
  if (security !== 'NONE') payload += `P:${escapeWifi(password)};`;
  if (hidden) payload += 'H:true;';
  return { ok: true, value: `${payload};` };
}
