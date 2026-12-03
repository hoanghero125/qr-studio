import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';

// The project has no Node type definitions, so the one Node API needed is typed here.
const FS_MODULE = 'node:fs/promises';
type ReadFile = (url: URL) => Promise<Uint8Array>;

let ready: Promise<unknown> | undefined;

/** Loads the wasm from the installed package, never from the network. */
function prepare(): Promise<unknown> {
  if (!ready) {
    const wasmUrl = new URL(import.meta.resolve('zxing-wasm/reader/zxing_reader.wasm'));
    ready = (import(FS_MODULE) as Promise<{ readFile: ReadFile }>)
      .then(({ readFile }) => readFile(wasmUrl))
      .then((wasmBinary) =>
        prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true }),
      );
  }
  return ready;
}

export async function decodeRgba(image: {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}): Promise<{ bytes: Uint8Array; text: string } | null> {
  await prepare();
  const results = await readBarcodes(image as ImageData, {
    formats: ['QRCode'],
    tryHarder: true,
    tryInvert: false,
    tryRotate: false,
    tryDownscale: false,
    maxNumberOfSymbols: 1,
  });
  const first = results[0];
  return first?.isValid ? { bytes: first.bytes, text: first.text } : null;
}
