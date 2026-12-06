import type { Renderer } from '../render/renderer';

export const PNG_SIZE = 2048;

/** The top view at full resolution, straight from the renderer (not a screenshot of the page). */
export function exportPng(renderer: Renderer, sizePx: number = PNG_SIZE): Promise<Blob> {
  const image = renderer.captureTop(sizePx);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('No 2D canvas for the PNG export'));
  ctx.putImageData(image, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed'))),
      'image/png',
    );
  });
}
