import {
  BoxGeometry,
  type BufferGeometry,
  type DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MultiplyBlending,
  PlaneGeometry,
  ShadowMaterial,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { QrMatrix } from '../../core/encode';
import type { MaterialSpec, Preset } from '../../presets/types';
import { createContactTexture } from './grain';

/** World sizes (docs/design.md section 6). */
export const TABLET_SIZE = 10;
export const TABLET_THICKNESS = 0.4;
const TABLET_BEVEL = 0.04;
const PLINTH_SIZE = 12.5;
export const PLINTH_HEIGHT = 1.4;
const PLINTH_BEVEL = 0.03;
const FLOAT_GAP = 0.08;
const RISER_INSET = 0.12;
/** The top face of the tablet, where blocks stand. */
export const TABLET_TOP = PLINTH_HEIGHT + FLOAT_GAP + TABLET_THICKNESS;

const BUMP_PER_GRAIN = 0.6;
/** World size of one repeat of the grain texture on the slabs. */
const GRAIN_TILE = 5;

export interface SceneParts {
  /** Everything static: floor, plinth, riser, tablet. */
  group: Group;
  applyPreset(preset: Preset): void;
  /** The darkness under the blocks, laid on the tablet; null clears it. */
  setContact(matrix: QrMatrix | null, strength: number): void;
  dispose(): void;
}

export function createMaterial(grain: Texture): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial();
  material.bumpMap = grain.clone();
  material.bumpMap.needsUpdate = true;
  return material;
}

/** Texture coordinates from position, so the grain is as fine on a thin edge as on a wide top. */
function mapByPosition(geometry: BufferGeometry, tile: number): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    const [u, v] =
      ny >= nx && ny >= nz
        ? [position.getX(i), position.getZ(i)]
        : nx >= nz
          ? [position.getZ(i), position.getY(i)]
          : [position.getX(i), position.getY(i)];
    uv.setXY(i, u / tile, v / tile);
  }
  uv.needsUpdate = true;
}

export function applySpec(material: MeshPhysicalMaterial, spec: MaterialSpec): void {
  material.color.set(spec.color);
  material.roughness = spec.roughness;
  material.metalness = spec.metalness;
  material.clearcoat = spec.clearcoat ?? 0;
  material.clearcoatRoughness = spec.clearcoatRoughness ?? 0;
  material.emissive.set(spec.emissive ?? '#000000');
  material.bumpScale = (spec.grain ?? 0) * BUMP_PER_GRAIN;
}

export function createScene(grain: Texture): SceneParts {
  const group = new Group();
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const tabletMaterial = keep(createMaterial(grain));
  const plinthMaterial = keep(createMaterial(grain));
  const tabletGeometry = keep(
    new RoundedBoxGeometry(TABLET_SIZE, TABLET_THICKNESS, TABLET_SIZE, 3, TABLET_BEVEL),
  );
  mapByPosition(tabletGeometry, GRAIN_TILE);
  const tablet = new Mesh(tabletGeometry, tabletMaterial);
  tablet.position.y = TABLET_TOP - TABLET_THICKNESS / 2;
  tablet.castShadow = true;
  tablet.receiveShadow = true;

  const plinthGeometry = keep(
    new RoundedBoxGeometry(PLINTH_SIZE, PLINTH_HEIGHT, PLINTH_SIZE, 3, PLINTH_BEVEL),
  );
  mapByPosition(plinthGeometry, GRAIN_TILE);
  const plinth = new Mesh(plinthGeometry, plinthMaterial);
  plinth.position.y = PLINTH_HEIGHT / 2;
  plinth.castShadow = true;
  plinth.receiveShadow = true;

  // The riser the tablet floats on, set back from its edge so a dark slot shows all round.
  const riserSize = TABLET_SIZE - 2 * RISER_INSET;
  const riser = new Mesh(
    keep(new BoxGeometry(riserSize, FLOAT_GAP - 0.004, riserSize)),
    keep(new MeshBasicMaterial({ color: '#201f1d', toneMapped: false })),
  );
  riser.position.y = PLINTH_HEIGHT + (FLOAT_GAP - 0.004) / 2;

  const floor = new Mesh(
    keep(new PlaneGeometry(80, 80)),
    keep(new ShadowMaterial({ opacity: 0.12 })),
  );
  floor.rotation.x = -Math.PI / 2;
  // Just under the plinth's base, so the two never fight for the same pixels.
  floor.position.y = -0.003;
  floor.receiveShadow = true;

  // The contact shadow, multiplied into the tablet's colour where blocks stand.
  const contactMaterial = keep(
    new MeshBasicMaterial({
      color: '#ffffff',
      blending: MultiplyBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const contact = new Mesh(keep(new PlaneGeometry(TABLET_SIZE, TABLET_SIZE)), contactMaterial);
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = TABLET_TOP + 0.003;
  contact.visible = false;
  let contactTexture: DataTexture | null = null;

  group.add(floor, plinth, riser, tablet, contact);

  return {
    group,
    applyPreset(preset) {
      applySpec(tabletMaterial, preset.tablet);
      applySpec(plinthMaterial, preset.plinth);
    },
    setContact(matrix, strength) {
      contactTexture?.dispose();
      contactTexture = null;
      contact.visible = matrix !== null && strength > 0;
      if (matrix && strength > 0) {
        contactTexture = createContactTexture(matrix, strength);
        contactMaterial.map = contactTexture;
        contactMaterial.needsUpdate = true;
      }
    },
    dispose() {
      contactTexture?.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
