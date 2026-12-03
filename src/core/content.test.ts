import { describe, expect, it } from 'vitest';
import { buildPayload, type Content } from './content';

type Wifi = Extract<Content, { type: 'wifi' }>;

function wifi(overrides: Partial<Wifi> = {}): Content {
  return {
    type: 'wifi',
    ssid: 'Home',
    password: 'password123',
    security: 'WPA',
    hidden: false,
    ...overrides,
  };
}

function payloadOf(content: Content): string {
  const r = buildPayload(content);
  if (!r.ok) throw new Error(`expected a payload, got ${r.error.code}`);
  return r.value;
}

function errorCodeOf(content: Content): string {
  const r = buildPayload(content);
  if (r.ok) throw new Error(`expected an error, got payload ${r.value}`);
  expect(typeof r.error.message).toBe('string');
  expect(r.error.message.length).toBeGreaterThan(0);
  return r.error.code;
}

describe('buildPayload: text', () => {
  it('trims the text and changes nothing else', () => {
    expect(payloadOf({ type: 'text', text: '  https://Example.com/A b  ' })).toBe(
      'https://Example.com/A b',
    );
  });

  it('adds no scheme and keeps case', () => {
    expect(payloadOf({ type: 'text', text: 'Example.COM' })).toBe('Example.COM');
  });

  it('keeps inner whitespace', () => {
    expect(payloadOf({ type: 'text', text: 'a  \t b\nc' })).toBe('a  \t b\nc');
  });

  it('returns EMPTY for an empty text', () => {
    expect(errorCodeOf({ type: 'text', text: '' })).toBe('EMPTY');
  });

  it('returns EMPTY for a whitespace-only text', () => {
    expect(errorCodeOf({ type: 'text', text: ' \t\n  ' })).toBe('EMPTY');
  });
});

describe('buildPayload: wifi format', () => {
  it('builds a WPA payload', () => {
    expect(payloadOf(wifi())).toBe('WIFI:T:WPA;S:Home;P:password123;;');
  });

  it('builds a WEP payload', () => {
    expect(payloadOf(wifi({ security: 'WEP', password: 'abc' }))).toBe('WIFI:T:WEP;S:Home;P:abc;;');
  });

  it('writes nopass and omits the password for an open network', () => {
    expect(payloadOf(wifi({ security: 'NONE', password: '' }))).toBe('WIFI:T:nopass;S:Home;;');
  });

  it('omits the password for an open network whatever the password field holds', () => {
    expect(payloadOf(wifi({ security: 'NONE', password: 'ignored' }))).toBe(
      'WIFI:T:nopass;S:Home;;',
    );
  });

  it('adds H:true only when hidden', () => {
    expect(payloadOf(wifi({ hidden: true }))).toBe('WIFI:T:WPA;S:Home;P:password123;H:true;;');
    expect(payloadOf(wifi({ hidden: false }))).not.toContain('H:');
  });

  it('matches the first documented example', () => {
    expect(
      payloadOf({
        type: 'wifi',
        ssid: 'Cafe; Luna',
        password: 'p:ass"word',
        security: 'WPA',
        hidden: false,
      }),
    ).toBe(String.raw`WIFI:T:WPA;S:Cafe\; Luna;P:p\:ass\"word;;`);
  });

  it('matches the second documented example', () => {
    expect(
      payloadOf({ type: 'wifi', ssid: 'Guest', password: '', security: 'NONE', hidden: true }),
    ).toBe('WIFI:T:nopass;S:Guest;H:true;;');
  });
});

describe('buildPayload: wifi escaping', () => {
  it('escapes each of the five special characters in the ssid', () => {
    const ssid = String.raw`a\b;c,d:e"f`;
    expect(payloadOf(wifi({ ssid, security: 'NONE' }))).toBe(
      String.raw`WIFI:T:nopass;S:a\\b\;c\,d\:e\"f;;`,
    );
  });

  it('escapes each of the five special characters in the password', () => {
    const password = String.raw`pa\ss;wo,rd:12"`;
    expect(payloadOf(wifi({ password }))).toBe(
      String.raw`WIFI:T:WPA;S:Home;P:pa\\ss\;wo\,rd\:12\";;`,
    );
  });

  it('escapes every occurrence, not only the first', () => {
    expect(payloadOf(wifi({ ssid: ';;;', security: 'NONE' }))).toBe(
      String.raw`WIFI:T:nopass;S:\;\;\;;;`,
    );
  });

  it('leaves other characters unchanged', () => {
    expect(payloadOf(wifi({ ssid: "Café 'Zoé' #1 / 日本", security: 'NONE' }))).toBe(
      "WIFI:T:nopass;S:Café 'Zoé' #1 / 日本;;",
    );
  });
});

describe('buildPayload: wifi validation', () => {
  it('returns WIFI_SSID_REQUIRED for an empty ssid', () => {
    expect(errorCodeOf(wifi({ ssid: '' }))).toBe('WIFI_SSID_REQUIRED');
  });

  it('accepts an ssid of exactly 32 bytes', () => {
    expect(payloadOf(wifi({ ssid: 'a'.repeat(32), security: 'NONE' }))).toContain('a'.repeat(32));
  });

  it('returns WIFI_SSID_TOO_LONG for an ssid of 33 bytes', () => {
    expect(errorCodeOf(wifi({ ssid: 'a'.repeat(33) }))).toBe('WIFI_SSID_TOO_LONG');
  });

  it('counts bytes, not characters: 11 three-byte characters are too long', () => {
    expect(errorCodeOf(wifi({ ssid: '€'.repeat(11) }))).toBe('WIFI_SSID_TOO_LONG');
  });

  it('accepts 10 three-byte characters plus two ASCII ones (32 bytes)', () => {
    expect(payloadOf(wifi({ ssid: `${'€'.repeat(10)}ab`, security: 'NONE' }))).toContain('€');
  });

  it('measures the ssid before escaping', () => {
    expect(payloadOf(wifi({ ssid: ';'.repeat(32), security: 'NONE' }))).toContain(';');
  });

  it('returns WIFI_PASSWORD_LENGTH for a WPA password of 7 characters', () => {
    expect(errorCodeOf(wifi({ password: 'a'.repeat(7) }))).toBe('WIFI_PASSWORD_LENGTH');
  });

  it('accepts a WPA password of 8 characters', () => {
    expect(payloadOf(wifi({ password: 'a'.repeat(8) }))).toContain(`P:${'a'.repeat(8)};`);
  });

  it('accepts a WPA password of 63 characters', () => {
    expect(payloadOf(wifi({ password: 'a'.repeat(63) }))).toContain(`P:${'a'.repeat(63)};`);
  });

  it('returns WIFI_PASSWORD_LENGTH for a WPA password of 64 characters', () => {
    expect(errorCodeOf(wifi({ password: 'a'.repeat(64) }))).toBe('WIFI_PASSWORD_LENGTH');
  });

  it('returns WIFI_PASSWORD_LENGTH for an empty WPA password', () => {
    expect(errorCodeOf(wifi({ password: '' }))).toBe('WIFI_PASSWORD_LENGTH');
  });

  it('returns WIFI_PASSWORD_LENGTH for an empty WEP password', () => {
    expect(errorCodeOf(wifi({ security: 'WEP', password: '' }))).toBe('WIFI_PASSWORD_LENGTH');
  });

  it('accepts a short non-empty WEP password', () => {
    expect(payloadOf(wifi({ security: 'WEP', password: 'a' }))).toBe('WIFI:T:WEP;S:Home;P:a;;');
  });

  it('does not check the password of an open network', () => {
    expect(payloadOf(wifi({ security: 'NONE', password: 'x' }))).toBe('WIFI:T:nopass;S:Home;;');
  });

  it('returns errors as values instead of throwing', () => {
    expect(() => buildPayload({ type: 'text', text: '' })).not.toThrow();
    expect(() => buildPayload(wifi({ ssid: '' }))).not.toThrow();
  });
});
