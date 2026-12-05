import { Group, InstancedMesh, type MeshPhysicalMaterial, type Texture } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { type QrMatrix, QUIET_ZONE } from '../../core/encode';
import type { Preset } from '../../presets/types';
import { type AssemblyPlan, heightAt } from '../assembly';
import { applySpec, createMaterial, TABLET_SIZE, TABLET_TOP } from './scene';

/** Where the entries of a plan stand: the first `risingCount` in `next`'s grid, the rest in `prev`'s. */
export interface PlanLayout {
  risingCount: number;
  next: QrMatrix | null;
  prev: QrMatrix | null;
}

export interface Blocks {
  group: Group;
  /** Sets block geometry and material from the preset; `cellCount` is cells(matrix), quiet zone included. */
  configure(preset: Preset, cellCount: number, bevelSegments: number): void;
  /** Starts playing a plan at `now`. Plans are made elsewhere; this only plays them. */
  play(plan: AssemblyPlan, layout: PlanLayout, now: number): void;
  /** Moves the blocks to their height at `now`. True while something is still moving. */
  update(now: number): boolean;
  /** Puts every block at its final height (for the capture). */
  settle(): void;
  /** Height of the blocks of a `size` x `size` grid at `now`, row-major; 0 where there is none. */
  heights(size: number, now: number): Float32Array;
  dispose(): void;
}

function unitHash(row: number, col: number): number {
  return (((Math.imul(row + 1, 73856093) ^ Math.imul(col + 1, 19349663)) >>> 0) % 1000) / 1000;
}

export function createBlocks(grain: Texture): Blocks {
  const group = new Group();
  const material: MeshPhysicalMaterial = createMaterial(grain);
  let mesh: InstancedMesh | null = null;
  let capacity = 0;
  let geometry: RoundedBoxGeometry | null = null;
  let geometryKey = '';

  let preset: Preset | null = null;
  let cellUnit = 1; // u the geometry was made for
  let embed = 0; // how far the geometry reaches below the tablet's top
  let geometryHeight = 1;

  let plan: AssemblyPlan | null = null;
  let layout: PlanLayout | null = null;
  let start = 0;
  // Per entry, fixed while a plan plays.
  let px = new Float32Array(0);
  let pz = new Float32Array(0);
  let scale = new Float32Array(0);
  let tall = new Float32Array(0);

  function sizeOf(i: number): number {
    return (layout && i < layout.risingCount ? layout.next : layout?.prev)?.size ?? 1;
  }

  function place() {
    if (!plan || !layout || !preset) return;
    const n = plan.count;
    px = new Float32Array(n);
    pz = new Float32Array(n);
    scale = new Float32Array(n);
    tall = new Float32Array(n);
    const { relief } = preset;
    for (let i = 0; i < n; i++) {
      const rising = i < layout.risingCount;
      const m = rising ? layout.next : layout.prev;
      const size = sizeOf(i);
      const row = plan.row[i] ?? 0;
      const col = plan.col[i] ?? 0;
      const u = TABLET_SIZE / (size + 2 * QUIET_ZONE);
      px[i] = -TABLET_SIZE / 2 + (col + QUIET_ZONE + 0.5) * u;
      pz[i] = -TABLET_SIZE / 2 + (row + QUIET_ZONE + 0.5) * u;
      scale[i] = u / cellUnit;
      const isData = (m?.kinds[row * size + col] ?? 0) === 0;
      const extra = isData ? relief.heightVariation * unitHash(row, col) * cellUnit : 0;
      tall[i] = (relief.height * cellUnit + embed + extra) / geometryHeight;
    }
  }

  function write(i: number, h: number) {
    if (!mesh) return;
    const a = mesh.instanceMatrix.array;
    const o = i * 16;
    const s = scale[i] ?? 1;
    const sy = h > 0.001 ? h * (tall[i] ?? 1) : 0;
    a[o] = h > 0.001 ? s : 0;
    a[o + 5] = sy;
    a[o + 10] = h > 0.001 ? s : 0;
    a[o + 12] = px[i] ?? 0;
    a[o + 13] = TABLET_TOP - embed + (sy * geometryHeight) / 2;
    a[o + 14] = pz[i] ?? 0;
    a[o + 15] = 1;
  }

  function ensureCapacity(count: number) {
    if (mesh && count <= capacity) return;
    if (mesh) {
      group.remove(mesh);
      mesh.dispose();
    }
    capacity = Math.max(count, 1);
    mesh = new InstancedMesh(geometry ?? undefined, material, capacity);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  function writeAll(now: number) {
    if (!plan || !mesh) return;
    for (let i = 0; i < plan.count; i++) write(i, heightAt(plan, i, now - start));
    mesh.count = plan.count;
    mesh.visible = plan.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
  }

  return {
    group,

    configure(next, cellCount, bevelSegments) {
      preset = next;
      applySpec(material, next.block);
      const u = TABLET_SIZE / cellCount;
      const { relief } = next;
      const key = [u, relief.height, relief.inset, relief.bevel, bevelSegments].join();
      if (key !== geometryKey) {
        geometryKey = key;
        cellUnit = u;
        const width = u * (1 - 2 * relief.inset);
        const radius = u * relief.bevel;
        embed = radius;
        geometryHeight = u * relief.height + embed;
        geometry?.dispose();
        geometry = new RoundedBoxGeometry(width, geometryHeight, width, bevelSegments, radius);
        if (mesh) mesh.geometry = geometry;
      }
      place();
    },

    play(nextPlan, nextLayout, now) {
      plan = nextPlan;
      layout = nextLayout;
      start = now;
      ensureCapacity(nextPlan.count);
      place();
      writeAll(now);
    },

    update(now) {
      if (!plan) return false;
      writeAll(now);
      return now - start < plan.totalMs;
    },

    settle() {
      if (plan) writeAll(start + plan.totalMs + 1);
    },

    heights(size, now) {
      const out = new Float32Array(size * size);
      if (!plan || !layout) return out;
      for (let i = 0; i < plan.count; i++) {
        if (sizeOf(i) !== size) continue;
        const h = heightAt(plan, i, now - start);
        const at = (plan.row[i] ?? 0) * size + (plan.col[i] ?? 0);
        out[at] = Math.max(out[at] ?? 0, h);
      }
      return out;
    },

    dispose() {
      mesh?.dispose();
      geometry?.dispose();
      material.bumpMap?.dispose();
      material.dispose();
    },
  };
}
