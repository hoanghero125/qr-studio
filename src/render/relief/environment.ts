import {
  BackSide,
  BoxGeometry,
  type BufferGeometry,
  Color,
  DirectionalLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import type { Preset } from '../../presets/types';

const STUDIO_RADIUS = 10;
const SHADOW_FRUSTUM = 19;
const PENUMBRA_PER_SOFTNESS = 0.05;

/** Unit vector for an azimuth and elevation in degrees (0 azimuth is the viewer's side, +Z). */
export function direction(azimuth: number, elevation: number): [number, number, number] {
  const az = MathUtils.degToRad(azimuth);
  const el = MathUtils.degToRad(elevation);
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}

/**
 * The studio as a small scene: walls in the preset's colour and the softboxes as emissive
 * rectangles, baked once into a prefiltered environment map.
 */
export function buildEnvironment(renderer: WebGLRenderer, preset: Preset): WebGLRenderTarget {
  const studio = new Scene();
  const walls = new Mesh(
    new BoxGeometry(60, 60, 60),
    new MeshBasicMaterial({ color: new Color(preset.studio), side: BackSide }),
  );
  studio.add(walls);
  const geometries: BufferGeometry[] = [walls.geometry];
  const materials: MeshBasicMaterial[] = [walls.material];

  for (const box of preset.softboxes) {
    const [x, y, z] = direction(box.azimuth, box.elevation);
    const width = 2 * STUDIO_RADIUS * Math.tan(MathUtils.degToRad(Math.min(box.width, 150) / 2));
    const height = 2 * STUDIO_RADIUS * Math.tan(MathUtils.degToRad(Math.min(box.height, 150) / 2));
    const geometry = new PlaneGeometry(width, height);
    // Lit colours above 1 survive: the environment is baked into a half-float target.
    const material = new MeshBasicMaterial({
      color: new Color(box.color).multiplyScalar(box.intensity),
    });
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x * STUDIO_RADIUS, y * STUDIO_RADIUS, z * STUDIO_RADIUS);
    mesh.lookAt(0, 0, 0);
    studio.add(mesh);
    geometries.push(geometry);
    materials.push(material);
  }

  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(studio, 0.03);
  generator.dispose();
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
  return target;
}

/** The key light: direction, colour and shadow of the preset. */
export function createKeyLight(): DirectionalLight {
  const light = new DirectionalLight();
  light.castShadow = true;
  light.shadow.camera.left = -SHADOW_FRUSTUM / 2;
  light.shadow.camera.right = SHADOW_FRUSTUM / 2;
  light.shadow.camera.top = SHADOW_FRUSTUM / 2;
  light.shadow.camera.bottom = -SHADOW_FRUSTUM / 2;
  light.shadow.camera.near = 1;
  light.shadow.camera.far = 80;
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.bias = -0.0004;
  light.shadow.normalBias = 0.05;
  return light;
}

export function applyKey(light: DirectionalLight, preset: Preset): void {
  const [x, y, z] = direction(preset.key.azimuth, preset.key.elevation);
  light.position.set(x * 30, y * 30, z * 30);
  light.color.set(preset.key.color);
  light.intensity = preset.key.intensity;
  // The blur is a fixed world distance, so the penumbra looks the same on both quality tiers.
  const texel = SHADOW_FRUSTUM / light.shadow.mapSize.x;
  light.shadow.radius = (preset.key.softness * PENUMBRA_PER_SOFTNESS) / texel;
}
