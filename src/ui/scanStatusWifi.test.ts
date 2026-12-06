import { describe, expect, it } from 'vitest';
import { doneState, matrixOf, resultOf } from '../../test/helpers/state';
import { scanStatusView } from './scanStatus';

describe('scanStatusView for a Wi-Fi code', () => {
  it('names the network and never shows the decoded text or the password', () => {
    const wifi = 'WIFI:T:WPA;S:Cafe Luna;P:hunter2-secret;;';
    const view = scanStatusView(
      doneState('pass', {
        content: {
          type: 'wifi',
          ssid: 'Cafe Luna',
          password: 'hunter2-secret',
          security: 'WPA',
          hidden: false,
        },
        encoded: { ok: true, value: matrixOf(wifi) },
        scan: { status: 'done', generation: 3, result: resultOf('pass', wifi) },
      }),
    );
    expect(view.message).toBe('Reads: Wi-Fi network "Cafe Luna"');
    expect(view.decodedText).toBeNull();
    expect(JSON.stringify(view)).not.toContain('hunter2-secret');
  });
});
