import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

export interface DecodeResult {
  bytes: Uint8Array;
  text: string;
}

let ready: Promise<unknown> | undefined;

/** The wasm is served from the site itself, never from a CDN. */
function prepare(): Promise<unknown> {
  ready ??= prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? wasmUrl : prefix + path,
    },
    fireImmediately: true,
  });
  return ready;
}

export async function decodeQr(image: ImageData): Promise<DecodeResult | null> {
  await prepare();
  const results = await readBarcodes(image, {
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
