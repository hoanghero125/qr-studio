import { describe, expect, it } from 'vitest';
import { fileName } from './download';

describe('fileName', () => {
  it('is relief-qr.png for a PNG', () => {
    expect(fileName('png')).toBe('relief-qr.png');
  });

  it('is relief-qr.svg for an SVG', () => {
    expect(fileName('svg')).toBe('relief-qr.svg');
  });

  it('is relief-qr.stl for an STL', () => {
    expect(fileName('stl')).toBe('relief-qr.stl');
  });

  it('is the same on every call, so nothing derived from content can be in it', () => {
    expect(fileName('png')).toBe(fileName('png'));
    expect(fileName.length).toBe(1);
  });
});
