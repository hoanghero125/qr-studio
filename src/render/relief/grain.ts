import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
} from 'three';
import { type QrMatrix, QUIET_ZONE } from '../../core/encode';
import { cells, isDark } from '../../core/matrix';

const GRAIN_SIZE = 256;
const CONTACT_PX_PER_CELL = 4;
const CREVICE = 0.25;

/** Small deterministic random numbers, so the grain is the same on every load. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One box-blur pass along both axes. Edges wrap when `wrap` is set (tiling textures). */
function boxBlur(src: Float32Array, size: number, radius: number, wrap: boolean): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const span = 2 * radius + 1;
  const index = (i: number) => (wrap ? (i + size) % size : Math.min(size - 1, Math.max(0, i)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += src[y * size + index(x + k)] ?? 0;
      tmp[y * size + x] = sum / span;
    }
  }
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += tmp[index(y + k) * size + x] ?? 0;
      out[y * size + x] = sum / span;
    }
  }
  return out;
}

function blurPasses(
  src: Float32Array,
  size: number,
  radius: number,
  passes: number,
  wrap: boolean,
) {
  let current = src;
  for (let i = 0; i < passes; i++) current = boxBlur(current, size, radius, wrap);
  return current;
}

function greyTexture(values: Float32Array, size: number): DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < values.length; i++) {
    const v = Math.round(Math.min(1, Math.max(0, values[i] ?? 0)) * 255);
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** A 256 x 256 tiling noise: fine pores over a softer unevenness. Used as a bump map. */
export function createGrainTexture(): DataTexture {
  const random = mulberry32(1187);
  const noise = () => {
    const a = new Float32Array(GRAIN_SIZE * GRAIN_SIZE);
    for (let i = 0; i < a.length; i++) a[i] = random();
    return a;
  };
  const fine = blurPasses(noise(), GRAIN_SIZE, 1, 1, true);
  const coarse = blurPasses(noise(), GRAIN_SIZE, 4, 2, true);
  const values = new Float32Array(fine.length);
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < values.length; i++) {
    const v = (fine[i] ?? 0) * 0.6 + (coarse[i] ?? 0) * 0.4;
    values[i] = v;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  for (let i = 0; i < values.length; i++) values[i] = ((values[i] ?? 0) - lo) / (hi - lo);
  const texture = greyTexture(values, GRAIN_SIZE);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  return texture;
}

/**
 * The contact shadow: white tablet with a soft darkness under every block, 4 px per cell, three
 * blur passes. Laid flat on the tablet it is multiplied into the tablet's colour. Row 0 of the
 * matrix ends at -Z, the top of a plane turned to lie on the floor.
 */
export function createContactTexture(matrix: QrMatrix, strength: number): DataTexture {
  const c = cells(matrix);
  const size = c * CONTACT_PX_PER_CELL;
  const footprint = new Float32Array(size * size);
  for (let row = 0; row < matrix.size; row++) {
    for (let col = 0; col < matrix.size; col++) {
      if (!isDark(matrix, row, col)) continue;
      const y0 = (size - (row + QUIET_ZONE + 1) * CONTACT_PX_PER_CELL) | 0;
      const x0 = (col + QUIET_ZONE) * CONTACT_PX_PER_CELL;
      for (let y = y0; y < y0 + CONTACT_PX_PER_CELL; y++)
        for (let x = x0; x < x0 + CONTACT_PX_PER_CELL; x++) footprint[y * size + x] = 1;
    }
  }
  const soft = blurPasses(footprint, size, 2, 3, false);
  // Under a block, and in the narrow crevices between neighbours, the tablet is dark: the
  // environment light has no occlusion, so this is where the crevice gets its darkness.
  for (let i = 0; i < soft.length; i++)
    soft[i] = (footprint[i] ?? 0) > 0 ? CREVICE : 1 - strength * (soft[i] ?? 0);
  const texture = greyTexture(soft, size);
  // Read as sRGB so the factor reaches the multiply unchanged after the output encoding.
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  return texture;
}
