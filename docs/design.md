# Relief: design

Status: proposed, 2026-12-03. Covers milestone 1 (M1-1 to M1-7).

Relief is a static site where a QR code is a sculpture. The user types; the code assembles as a 3D relief on a plinth under studio lighting; the user can orbit it; the top view is the real scannable code; the site decodes its own render to prove it reads; downloads are PNG, SVG and STL.

One rule sits above everything in this document: **the scannable output is the product. When beauty and scanning disagree, scanning wins.**

---

## 1. Decision

A single-page TypeScript app built with Vite, no UI framework. The QR matrix comes from `uqr`; the sculpture is drawn with `three` (WebGL2) in a lazily loaded chunk; a flat SVG renderer shares one `Renderer` interface with the 3D one and is both the instant first paint and the fallback. The scan check captures a true orthographic top view of the same scene, with the same materials and lights the user sees, and decodes it with `zxing-wasm` (ZXing-C++), an implementation independent of the encoder. Presets are plain data validated by rules that protect contrast, and every preset must pass the scan check in CI before it can merge. The three exporters are pure functions of the matrix (SVG, STL) or of the verified capture (PNG). CI is one GitHub Actions job; a second workflow deploys `dist/` to GitHub Pages from `main` under the base path `/qr-studio/`.

---

## 2. Stack and tooling

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript, `strict` | The interfaces below are the contract; the compiler enforces them. |
| Build | Vite | Static output, code splitting by dynamic `import()`, `?url` asset imports for the wasm file, `base` option for Pages. |
| UI | No framework: static markup in `index.html`, small TS modules, one tiny store | One page, about ten controls. A framework would cost more bytes than the whole UI. |
| 3D | `three` (WebGLRenderer, WebGL2) | See section 3. |
| Unit tests | Vitest, Node environment | Everything that matters for correctness (content, encoding, exporters, preset rules, animation plan, contrast maths) is a pure function. |
| Browser tests | Playwright, Chromium only, headless with software WebGL | Tests the 3D render, the scan check and the downloads without a human looking. See section 12. |
| Lint and format | Biome | One dependency for both jobs. |
| Node | 24 LTS (`.nvmrc` contains `24`; `engines.node` is `>=24`) | Current LTS; matches the development machine. |
| Package manager | npm, with `package-lock.json` committed | No extra tooling. |

Versions at scaffold time: the current stable major of each tool (today: TypeScript 7, Vite 8, Vitest 5, Biome 2, Playwright 1.x). `three` is pinned to an exact version (today `0.187.0`) because it does not follow semver; it is upgraded deliberately, never by a range.

The version of the site lives in `package.json` (`version`), and release branches bump it there.

### Commands

| Command | Does |
|---|---|
| `npm ci` | Install exactly what the lockfile says. |
| `npm run dev` | `vite`: dev server at `http://localhost:5173/qr-studio/`. |
| `npm run lint` | `biome check .` |
| `npm run format` | `biome check --write .` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | `vitest run` (unit tests). |
| `npm run build` | `vite build && node scripts/check-size.mjs` (output in `dist/`, then the size budget of section 11). |
| `npm run preview` | `vite preview --port 4173 --strictPort`: serves `dist/` at `http://localhost:4173/qr-studio/`. |
| `npm run test:e2e` | `playwright test --config e2e/playwright.config.ts` (starts `npm run preview` itself; needs a build first). |
| `npm run check` | `lint`, `typecheck`, `test`, `build`, `test:e2e`, in that order. Exactly what CI runs. |

One-time local setup for browser tests: `npx playwright install chromium`.

---

## 3. Libraries

Runtime dependencies, complete list: `three`, `uqr`, `zxing-wasm`, and two self-hosted font packages (section 9.1). Nothing else.

### QR encoding: `uqr`

Zero dependencies, ESM, typed, about 27 KB unminified. `encode(text, { ecc, border: 0, maxVersion })` returns `{ version, size, data: boolean[][], types: QrCodeDataType[][] }`. The `types` grid (finder, timing, alignment, data) is the reason it wins: the assembly animation raises the finder patterns first, and that needs to know what each module is.

Rejected:
- `lean-qr`: smaller and equally well kept, but does not expose module roles.
- `qrcode-generator`: older API, no module roles, larger.
- `qrcode` (node-qrcode): carries its own renderers and Node paths we would not use.
- `qr` (paulmillr): encodes and decodes in one package. Rejected because the proof is stronger when the decoder shares no code with the encoder.

`uqr` is wrapped by one adapter (`src/core/encode.ts`). Nothing else imports it, so it can be replaced without touching the rest.

### QR decoding: `zxing-wasm` (the `zxing-wasm/reader` entry)

ZXing-C++ compiled to WebAssembly. Actively maintained, and ZXing is the engine inside a large share of real scanner apps, so "ZXing reads it" says something about the real world. It also runs in Node, so unit tests and the browser use the same decoder.

Two things the code must do, both part of the contract:
1. **Serve the wasm from our own origin.** By default the package fetches its `.wasm` from the jsDelivr CDN. That would break the promise that nothing leaves the browser. `src/scan/decoder.ts` imports `zxing-wasm/reader/zxing_reader.wasm?url` and passes it through `prepareZXingModule({ overrides: { locateFile: () => wasmUrl } })` before the first read. A browser test fails the build if the page makes any request to another origin.
2. **Call it with fixed options:** `{ formats: ['QRCode'], tryHarder: true, tryInvert: false, tryRotate: false, tryDownscale: false, maxNumberOfSymbols: 1 }`. `tryInvert: false` matters: an accidentally inverted render must fail, because many phone scanners do not read inverted codes.

Cost: `zxing_reader.wasm` is 946 KB raw, 412 KB gzipped (measured on 3.1.8). It is loaded lazily, after the sculpture is on screen, and is not part of the initial budget.

Rejected:
- `jsQR`: pure JS and small, but effectively unmaintained and noticeably weaker than ZXing-C++.
- The browser's `BarcodeDetector`: missing on desktop Chrome for Linux and Windows and on Firefox, so the proof would silently not run for many users.
- `@zxing/library`: in maintenance mode.

### 3D: `three`, used directly

It gives physically based materials, image-based lighting from a procedurally built studio, soft shadows, instancing and orbit controls. Used: `WebGLRenderer`, `MeshPhysicalMaterial`, `InstancedMesh`, `PMREMGenerator`, `ShadowMaterial`, and from `three/addons`: `OrbitControls`, `RoundedBoxGeometry`. `three` is pinned to exactly `0.187.0`, and `@types/three` (dev-time types only, nothing is shipped) to the same exact version.

Rejected:
- react-three-fiber: brings React for a page that needs none.
- Babylon.js: larger, and nothing here needs what it adds.
- Raw WebGL or regl: we would rebuild PBR, environment lighting and shadows by hand.
- three's WebGPU renderer: not yet universal; the WebGL2 renderer covers every target.
- A post-processing stack (bloom, SSAO): rejected for version 1. It costs bytes and frame time, and the look is carried by materials, bevels and light placement instead (section 8).

No animation library: the assembly animation is a small pure planner plus a per-frame update (section 9.4). No HDR or texture downloads: lighting environments and surface grain are generated at run time (section 8).

---

## 4. Folder layout

```
index.html                     static markup and all mount points (section 9.2)
public/                        favicon, social image
scripts/check-size.mjs         size budget check, run by `npm run build`
src/
  main.ts                      boot: store, flat renderer, lazy relief, mount UI
  app/
    store.ts                   AppState, createStore
    pipeline.ts                content -> encode -> renderer; bumps renderGeneration
  core/
    result.ts                  Result<T, E>
    content.ts                 Content model -> payload string (text, Wi-Fi)
    encode.ts                  payload -> QrMatrix (the only importer of uqr)
    matrix.ts                  QrMatrix helpers: isDark, cells, rasterize
  presets/
    types.ts                   Preset and its parts
    rules.ts                   validatePreset (scannability rules as code)
    index.ts                   PRESETS, DEFAULT_PRESET_ID, getPreset
    plaster.ts obsidian.ts bronze.ts cyanotype.ts oxblood.ts moonstone.ts
  render/
    renderer.ts                Renderer interface, detectRenderMode
    flat/flatRenderer.ts       SVG in the page + 2D-canvas capture
    relief/                    everything that imports three; one lazy chunk
      index.ts                 createReliefRenderer (the chunk's only export)
      scene.ts                 tablet, plinth, floor, materials from a Preset
      blocks.ts                InstancedMesh of modules; applies an AssemblyPlan
      environment.ts           Preset lights -> key light + PMREM studio
      camera.ts                orbit, top-view snap, capture camera
      loop.ts                  render-on-demand scheduler, quality governor
      grain.ts                 run-time noise and contact-shadow textures
    assembly.ts                planAssembly: pure, no three import
  scan/
    decoder.ts                 zxing-wasm wrapper (lazy)
    contrast.ts                measureContrast: pure
    scanCheck.ts               checkScan: capture -> decode twice -> verdict
  export/
    svg.ts                     matrixToSvg: pure
    stl.ts                     matrixToStl: pure
    png.ts                     capture -> PNG Blob
    download.ts                downloadBlob, file names
  ui/
    inputPanel.ts              text field, content-type switch, Wi-Fi fields, ECC
    presetPicker.ts            preset chips; applies page colours
    viewControls.ts            top-view toggle, relief/flat toggle
    wallLabel.ts               the museum label (section 9.1)
    scanStatus.ts              subscribes to renderGeneration, runs checkScan, shows result
    downloads.ts               three download buttons and their gating
  styles/
    tokens.css                 CSS custom properties (type scale, spacing, preset colours)
    page.css                   layout, components
  **/*.test.ts                 unit tests, next to the code they test
test/
  helpers/decodeRgba.ts        Node-side zxing-wasm decode for unit tests
  fixtures/                    payload corpus shared by unit and browser tests
e2e/
  *.spec.ts                    Playwright tests
  playwright.config.ts
.github/workflows/ci.yml       one job: lint, typecheck, test, build, e2e
.github/workflows/deploy.yml   Pages deployment from main
.github/dependabot.yml         weekly updates for actions and npm, targeting develop
docs/design.md                 this document
```

Dependency direction, enforced by review: `core` imports nothing of ours. The flat renderer imports `export/svg`, so the screen shows the file that is downloaded. `presets` imports only its own types. `render`, `scan`, `export` import `core` and `presets`. `ui` and `app` import everything. Only `src/render/relief/**` imports `three`. Only `src/core/encode.ts` imports `uqr`. Only `src/scan/decoder.ts` (and `test/helpers`) imports `zxing-wasm`.

---

## 5. Modules and interfaces

Conventions for every interface here:
- **Expected failures are values, not exceptions.** Anything that can fail because of user input returns `Result<T, E>`. `throw` is only for programmer errors (a broken invariant). No function mixes the two.
- **Validation happens once, at the edge**: in `buildPayload` and `encodeQr`. Everything downstream trusts a `QrMatrix`.
- Error codes are `UPPER_SNAKE` strings. Colours are `#rrggbb` sRGB strings. Angles in preset data are degrees.
- Additions to these shapes must be optional fields. Do not change or remove an existing field without updating this document.

### 5.1 `core/result.ts`

```ts
export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
```

### 5.2 `core/content.ts`: content model to payload

```ts
export type WifiSecurity = 'WPA' | 'WEP' | 'NONE';

export type Content =
  | { type: 'text'; text: string }                       // a link is text
  | { type: 'wifi'; ssid: string; password: string; security: WifiSecurity; hidden: boolean };

export type ContentErrorCode =
  | 'EMPTY'                  // nothing to encode
  | 'TOO_LONG'               // does not fit MAX_VERSION at the chosen level (set by encodeQr)
  | 'INVALID_TEXT'           // not well-formed Unicode: contains a lone surrogate (set by encodeQr)
  | 'WIFI_SSID_REQUIRED'
  | 'WIFI_SSID_TOO_LONG'     // more than 32 UTF-8 bytes
  | 'WIFI_PASSWORD_LENGTH';  // WPA: not 8..63 characters; WEP: empty

export interface ContentError { code: ContentErrorCode; message: string } // message is user-facing English

export function buildPayload(content: Content): Result<string, ContentError>;
```

Rules:
- `text`: the payload is `text.trim()`. Empty after trimming gives `EMPTY`. Nothing else is altered: no scheme is added, no case is changed.
- `wifi`: the payload is `WIFI:T:<t>;S:<ssid>;P:<password>;H:true;;` where `<t>` is `WPA`, `WEP` or `nopass`. `P:...;` is omitted when security is `NONE`. `H:true;` is omitted when `hidden` is false. In `ssid` and `password`, each of `\ ; , : "` is escaped with a preceding backslash. `T:WPA` covers WPA2 and WPA3 personal networks on current phones.
- Examples (these are test cases):
  - `{ type:'wifi', ssid:'Cafe; Luna', password:'p:ass"word', security:'WPA', hidden:false }` gives `WIFI:T:WPA;S:Cafe\; Luna;P:p\:ass\"word;;`
  - `{ type:'wifi', ssid:'Guest', password:'', security:'NONE', hidden:true }` gives `WIFI:T:nopass;S:Guest;H:true;;`

### 5.3 `core/encode.ts`: payload to matrix

```ts
export type Ecc = 'L' | 'M' | 'Q' | 'H';
export const DEFAULT_ECC: Ecc = 'M';
export const MAX_VERSION = 20;   // 97 x 97 modules
export const QUIET_ZONE = 4;     // modules, on every side, always

export type ModuleKind = 0 | 1 | 2 | 3; // 0 data, 1 finder, 2 timing, 3 alignment or other function pattern

export interface QrMatrix {
  readonly payload: string;       // exactly what was encoded
  readonly version: number;       // 1..MAX_VERSION
  readonly ecc: Ecc;              // the level asked for; never boosted
  readonly size: number;          // modules per side, without quiet zone (17 + 4 * version)
  readonly modules: Uint8Array;   // length size*size, row-major, 1 = dark
  readonly kinds: Uint8Array;     // length size*size, row-major, ModuleKind
}

export function encodeQr(payload: string, ecc: Ecc): Result<QrMatrix, ContentError>;
```

- Text is encoded as UTF-8 (byte mode where needed). The smallest version that fits is used. `boostEcc` is off: the level in the result is the level the user chose.
- A payload that does not fit version 20 at the chosen level returns `{ code: 'TOO_LONG' }`. Version 20 holds roughly 650 bytes at level M, far more than a link or Wi-Fi details need. The cap keeps the sculpture legible, the block count bounded (at most about 4,700 blocks) and the printed object a sensible size.
- A payload that is not well-formed Unicode (a lone surrogate, such as a truncated emoji) returns `{ code: 'INVALID_TEXT' }`. The text is never repaired or altered.
- The matrix never includes the quiet zone. The quiet zone is added by every consumer through the helpers below, so it cannot be forgotten or doubled.

### 5.4 `core/matrix.ts`

```ts
export function isDark(m: QrMatrix, row: number, col: number): boolean; // false outside the matrix
export function cells(m: QrMatrix): number;                             // size + 2 * QUIET_ZONE
export function darkCount(m: QrMatrix): number;

/** Plain raster, quiet zone included, for tests and the flat capture. RGBA, row-major. */
export function rasterize(
  m: QrMatrix, pxPerCell: number, ink: string, paper: string,
): { width: number; height: number; data: Uint8ClampedArray };
```

### 5.5 `presets/types.ts`

See section 8 for the shapes, the rules and the first six presets.

```ts
export function getPreset(id: PresetId): Preset;
export const PRESETS: readonly Preset[];           // display order
export const DEFAULT_PRESET_ID: PresetId;          // 'plaster'
export function validatePreset(p: Preset): string[]; // rule violations; empty means valid
```

### 5.6 `render/renderer.ts`: the seam between the page and both renderers

```ts
export type RenderMode = 'relief' | 'flat';
export type View = 'orbit' | 'top';

export interface Renderer {
  readonly mode: RenderMode;

  /** Show this matrix (null clears the tablet). Resolves when the assembly animation
   *  has finished and the picture is stable. A newer call supersedes an older one;
   *  the older promise still resolves, at the moment it is superseded. */
  setMatrix(matrix: QrMatrix | null): Promise<void>;

  /** Apply materials, lights and page-independent colours. Synchronous; the picture
   *  is stable when it returns. */
  setPreset(preset: Preset): void;

  /** 'top' snaps to the scannable angle; 'orbit' returns to the last orbit pose.
   *  The flat renderer accepts the call and does nothing. */
  setView(view: View): void;

  /** Called when the user's own dragging changes the view (drag out of top view). */
  onViewChange(listener: (view: View) => void): () => void;

  /** The top view as pixels: straight down, orthographic, framed exactly on the tablet
   *  (matrix plus quiet zone), settled heights, current preset. sizePx x sizePx.
   *  Row 0 of the matrix is at the top, column 0 at the left. Not mirrored.
   *  This one function feeds both the scan check and the PNG export. */
  captureTop(sizePx: number): ImageData;

  dispose(): void;
}

export interface RendererOptions { reducedMotion: boolean }

/** 'flat' when WebGL2 is unavailable, when the browser reports a major performance
 *  caveat (software rendering), or when the user chose flat. A `?render=relief` or
 *  `?render=flat` query parameter overrides detection (used by tests and by users). */
export function detectRenderMode(search: string, stored: RenderMode | null): RenderMode;
```

```ts
// render/flat/flatRenderer.ts
export function createFlatRenderer(stage: HTMLElement, opts: RendererOptions): Renderer;

// render/relief/index.ts  (lazy chunk: `await import('./render/relief')`)
export function createReliefRenderer(stage: HTMLElement, opts: RendererOptions): Renderer;
// Throws if a WebGL2 context cannot be created; main.ts then stays on the flat renderer.
```

### 5.7 `render/assembly.ts`: what moves, as data

```ts
export interface AssemblyPlan {
  /** One entry per dark module of `next` followed by one per module that leaves. */
  readonly count: number;
  readonly row: Uint16Array;
  readonly col: Uint16Array;
  readonly fromHeight: Float32Array;  // 0..1 of full height
  readonly toHeight: Float32Array;    // 0 for modules that leave
  readonly delayMs: Float32Array;
  readonly durationMs: Float32Array;
  readonly totalMs: number;           // 0 when nothing animates
}

export function planAssembly(
  prev: QrMatrix | null, next: QrMatrix | null,
  opts: {
    reducedMotion: boolean; first: boolean;
    /** Height (0..1) a module has right now, in the grid its entry refers to. When given,
     *  `fromHeight` of every entry is this instead of the assumed 0 or 1, and an entry whose
     *  start equals its target does not move. This is how an interrupted animation continues. */
    currentHeight?: (row: number, col: number) => number;
  },
): AssemblyPlan;

/** Height of entry `i` at `tMs` after the plan started: `fromHeight` up to the delay, `toHeight`
 *  from delay plus duration on, continuous between. A rise eases out and overshoots by at most 3%
 *  of its travel; a sink eases in. Pure. */
export function heightAt(plan: AssemblyPlan, i: number, tMs: number): number;
```

Pure and unit-tested. `blocks.ts` plays a plan; it makes no timing decisions of its own. Timings are in section 9.4.

### 5.8 `scan/`: the scan check

```ts
// scan/decoder.ts
export interface DecodeResult { bytes: Uint8Array; text: string }
/** Decodes one QR code. null when none is found. Loads the wasm on first call. */
export function decodeQr(image: ImageData): Promise<DecodeResult | null>;

// scan/contrast.ts
/** Luma (Rec. 709 on the sRGB-encoded bytes, 0..1) is averaged over the central 3x3 pixels
 *  of every cell. Returns P10(light cells) - P90(dark cells). Light cells include the quiet zone. */
export function measureContrast(image: ImageData, m: QrMatrix): number;

// scan/scanCheck.ts
export type ScanVerdict = 'pass' | 'marginal' | 'fail';

export interface ScanResult {
  verdict: ScanVerdict;
  decodedText: string | null;   // from the full-size decode
  fullSize: boolean;            // full-size capture decoded to exactly the payload bytes
  stress: boolean;              // reduced-size image decoded to exactly the payload bytes
  contrast: number;             // measureContrast on the full-size capture
  elapsedMs: number;
}

export const CHECK_PX_PER_CELL = 8;
export const STRESS_PX_PER_CELL = 4;
export const MIN_CONTRAST = 0.40;

export function checkScan(
  capture: (sizePx: number) => ImageData,   // pass renderer.captureTop
  matrix: QrMatrix,
  deps?: {                                  // optional, for tests; defaults are the lazy decodeQr and a 2D-canvas downscale
    decode?: (image: ImageData) => Promise<DecodeResult | null>;
    downscale?: (image: ImageData, sizePx: number) => ImageData;
  },
): Promise<ScanResult>;

// pure helpers, also exported from scan/scanCheck.ts
export function scanVerdict(fullSize: boolean, stress: boolean, contrast: number): ScanVerdict;
export function checkSizePx(m: QrMatrix): number;    // clamp(cells * 8, 384, 1024)
export function stressSizePx(m: QrMatrix): number;   // cells * 4
```

Exactly what is decoded and what counts as a pass:
1. **Full-size image**: `capture(S)` with `S = clamp(cells(matrix) * CHECK_PX_PER_CELL, 384, 1024)`. In relief mode this is the lit, shaded 3D top view. In flat mode it is the flat render in the preset's ink and paper.
2. **Stress image**: the full-size image scaled down to `cells(matrix) * STRESS_PX_PER_CELL` pixels with smoothing (2D canvas `drawImage`, `imageSmoothingQuality = 'high'`). It stands in for a phone held far from a poster.
3. A decode **matches** when the decoded **bytes** equal the UTF-8 bytes of `matrix.payload`. Bytes, not text, so a decoder's character-set guess cannot produce a false result either way.
4. Verdict:
   - `pass`: full-size matches, stress matches, and `contrast >= MIN_CONTRAST`.
   - `marginal`: full-size matches, but stress does not match or contrast is below `MIN_CONTRAST`.
   - `fail`: full-size does not match.

What the page does with each verdict is in section 7.

**When the check runs (page).** The status goes to "Checking..." at once when the content, the error-correction level, the mode or the matrix changes, and the check itself runs 150 ms after the picture has settled (`renderGeneration` rises). The first check of a page load and the check after a preset change wait 1200 ms instead: the capture can hold the main thread for a second on a slow rasteriser, which would freeze the 400 ms preset dissolve half way or meet the first thing typed. A result is stored with what it was made for (`scan.of`: text, or a Wi-Fi network's name, never its password), and the status line is written from that, not from the live content.

### 5.9 `export/`: the three exporters

```ts
// export/svg.ts  (pure)
export function matrixToSvg(m: QrMatrix, colors: { ink: string; paper: string }): string;

// export/stl.ts  (pure)
export interface StlOptions { moduleMm?: number; baseMm?: number; reliefMm?: number }
export interface StlInfo { edgeMm: number; heightMm: number; moduleMm: number; triangles: number }
export function stlDimensions(m: QrMatrix, opts?: StlOptions): StlInfo;
export function matrixToStl(m: QrMatrix, opts?: StlOptions): Uint8Array;  // binary STL

// export/png.ts
export const PNG_SIZE = 2048;
export function exportPng(renderer: Renderer, sizePx?: number): Promise<Blob>; // PNG of captureTop(sizePx)

// export/download.ts
export function downloadBlob(blob: Blob, filename: string): void;
export function fileName(ext: 'png' | 'svg' | 'stl'): string; // 'relief-qr.png' etc.; never contains user content
```

- **SVG**: `viewBox="0 0 C C"` with `C = cells(m)`; `width` and `height` are `C * 10`; one `<rect>` in `paper` covering everything; one `<path fill=ink>` built from merged horizontal runs of dark modules, offset by the quiet zone; `shape-rendering="crispEdges"`. No scripts, no external references, no fonts. The flat renderer displays this same string, so what is on screen in flat mode is the file.
- **PNG**: `captureTop(2048)`, encoded through a 2D canvas `toBlob('image/png')`. In relief mode it is the lit sculpture seen from above; in flat mode the flat render. If the GPU's maximum drawing size is below 2048 the capture is 1024. Because the scan check and the PNG come from the same `captureTop`, the file is the picture that was verified, at a higher resolution.
- **STL**: section 10.

### 5.10 `app/store.ts` and `app/pipeline.ts`

```ts
export type ScanState =
  | { status: 'idle' }
  | { status: 'checking'; generation: number }
  | { status: 'done'; generation: number; result: ScanResult };

export interface AppState {
  content: Content;
  ecc: Ecc;
  presetId: PresetId;
  view: View;
  mode: RenderMode;
  encoded: Result<QrMatrix, ContentError>;
  /** Incremented by the pipeline each time the top view has changed AND is stable:
   *  after setMatrix resolves, after setPreset, after a renderer swap. */
  renderGeneration: number;
  scan: ScanState;
  /** Why the page is flat after the relief renderer gave up; set by main.ts, cleared when the user picks flat. */
  fallbackReason?: 'slow' | 'context-lost';
}

export interface Store {
  get(): AppState;
  set(patch: Partial<AppState>): void;
  subscribe(listener: (state: AppState, prev: AppState) => void): () => void;
}
export function createStore(initial: AppState): Store;

export interface AppContext {
  store: Store;
  getRenderer(): Renderer;   // the current one; it changes once when the relief chunk loads
}

// every file in src/ui exports one function of this shape
export type Mount = (root: HTMLElement, ctx: AppContext) => void;
```

The mounts are named `mountInputPanel`, `mountPresetPicker`, `mountWallLabel`, `mountScanStatus`, `mountDownloads` and `mountViewControls`, called by `main.ts` with `#panel`, `#presets`, `#label`, `#scan-status`, `#downloads` and `#views`. `ScanResult` and `ScanVerdict` are declared in `scan/scanCheck.ts`; `store.ts` imports them as types and re-exports them.

```ts
// app/pipeline.ts
export const DEBOUNCE_MS = 120;
export interface Pipeline {
  getRenderer(): Renderer;
  /** Replace the renderer (flat to relief, or back). The caller owns and disposes the old one. */
  swapRenderer(next: Renderer): Promise<void>;
  dispose(): void;
}
export function createPipeline(
  store: Store, renderer: Renderer,
  opts: { specimen: string; onSettled?: (settled: boolean) => void },
): Pipeline;
```

`createPipeline` applies the preset and shows the current content at once, with no debounce. `onSettled(false)` is called when a content or ecc change is seen and when a swap starts; `onSettled(true)` when the latest `setMatrix` has resolved and the generation was raised. `main.ts` writes it to `#stage[data-settled]`. `swapRenderer` gives the new renderer the current preset, view and matrix, writes `store.mode`, and raises the generation when the new `setMatrix` resolves. A `store.set` whose values are all `Object.is`-equal to the current ones notifies nobody.

Flow, owned by `pipeline.ts`: a change to `content` or `ecc` is debounced 120 ms, then `buildPayload` -> `encodeQr` -> `store.set({ encoded })` -> `renderer.setMatrix(...)` -> on resolve, `renderGeneration + 1`. A change to `presetId` calls `renderer.setPreset` and bumps `renderGeneration`. `ui/scanStatus.ts` subscribes to `renderGeneration`, waits 150 ms, runs `checkScan(renderer.captureTop, matrix)` and writes `scan`; a result whose `generation` is no longer current is discarded. Features never call each other: they meet only in the store.

When the field is empty the page shows a specimen: the code for the site's own address (`location.origin + import.meta.env.BASE_URL`). It is a real code and can be downloaded.

---

## 6. The relief: scene specification

World units. Y is up. Matrix column maps to +X, matrix row to +Z, so the code reads correctly from above with the camera's up vector at -Z. A unit test on the capture guards against mirroring.

- **Tablet**: the light slab that carries the code. Always 10 x 10 units, 0.4 thick, edges bevelled 0.04. One cell is `u = 10 / cells(matrix)`. The outer `QUIET_ZONE` cells on every side are bare tablet: the quiet zone is part of the object, not a setting.
- **Blocks**: one per dark module. Footprint `u * (1 - 2 * inset)`, height `u * relief.height` (plus variation, section 8.1), top edges bevelled `u * relief.bevel`. Drawn as one `InstancedMesh` of `RoundedBoxGeometry` (2 bevel segments up to 2,000 blocks, 1 above). Blocks are always the dark modules. The base is always the light one.
- **Plinth**: 12.5 x 12.5 x 1.4, edges bevelled 0.03. The tablet floats 0.08 above it on a dark riser inset 0.12 from the tablet's edge, which leaves a dark shadow gap all round: the way a museum mounts an object. This one detail does more for "gallery" than any effect.
- **Floor**: a large plane with `ShadowMaterial` only. The scene background is the preset's `page.background`, the same colour as the page, so the canvas has no visible edge and the plinth stands in the page itself.
- **Contact shadow**: a small greyscale texture generated from the matrix (4 px per cell, dark footprints, three box-blur passes done in JS, no `ctx.filter`) multiplied into the tablet's colour. Strength is `relief.contactShadow` (at most 0.15). It seats the blocks on the tablet; without it they look pasted on.
- **Grain**: one 256 x 256 tiling noise texture generated at run time, used as a bump map with per-material strength `grain`. It gives plaster, paper and stone a surface at a cost of zero downloaded bytes.
- **Renderer**: `antialias: true`, device pixel ratio capped at 2 (1.5 on the low tier), `NeutralToneMapping` (it keeps base colours true, which keeps contrast predictable), sRGB output, `PCFShadowMap` (three 0.187.0 removed `PCFSoftShadowMap`; this is its soft filter), shadow map 2048 (1024 on the low tier), `shadowMap.autoUpdate = false`.
- **Camera**: perspective, 28 degree vertical field of view (a long lens, as in product photography). Starting pose: azimuth +32 (the key's convention: positive towards +X, so the shadows fall into view), elevation 38 degrees, distance chosen so the plinth fills about 70% of the shorter side of the free space right of the panel (the whole stage on a phone). `OrbitControls` with damping, no panning, polar angle limited to 0..80 degrees, zoom limited to 0.6x..1.8x of the start distance.
- **Top view on screen**: a 700 ms tween (easeInOutCubic) to polar 0, azimuth 0, while the field of view narrows from 28 to 6 degrees and the camera dollies back to keep the tablet the same size, ending with the tablet filling 58% of the shorter side of the free space right of the panel (the whole stage on a phone; it was 86% of the stage's shorter side: with the stage now filling the window the modules came out so large that the seams between blocks broke the decoder's finder patterns, and the smaller code also leaves room for the page's text around it). At 6 degrees the picture is near-orthographic: block sides are invisible. Dragging while in top view returns to orbit (the same tween reversed) and fires `onViewChange('orbit')`.
- **Build notes (M1-3).** `shadow.radius` is set from the key's softness as a fixed world distance (0.05 units per step of softness), so the penumbra is the same on both quality tiers. The preset's softbox and exposure values are tuned so no slab clips: the tablet, the plinth top and the plinth's sides read as three different values and Plaster's blocks carry a faint `emissive` (`#3F3C39`, at the rule's limit) so their shaded sides stay graphite. The relief renderer reports that it can no longer be used (context lost for good, or the governor's last step) by dispatching a `relief-fallback` event on the stage; `main.ts` then swaps to the flat renderer. The tablet's contact texture is dark under every block and in the crevices between neighbours (the environment light has no occlusion, and without it the thin seams between adjacent blocks read as light lines that break the finder patterns for a decoder).
- **Build notes (M1-4).** The space the panel takes on the left of the stage is defined once: the CSS custom property `--panel-room` (registered as a `<length>`, so its computed value is in pixels). The flat code's position and size in the stylesheet and the relief renderer both read it; the renderer reads it from the stage's computed style and no longer looks up `#panel`. The picture's own space is the stage less that room (width `w - 2 * shift` in the camera rig): the code (flat and top view) is 58% of the shorter side of that space, or less where the page's text needs the room (`--code-side`, section 7), never under 240 px, and the starting orbit pose fits the plinth to 70% of it, so on a narrow window the object shrinks instead of running under the wall label.
- **Top view on the wall (M1-4).** The relief canvas sits in its own layer, `.relief-view`, and the old picture of a preset change in `.relief-veil`. In the top view the stylesheet masks both to a window round the tablet (0.52 of the code's side from the centre, with a soft edge of 3%), so the plinth fades into the wall and the object is the tablet with a short shadow; nothing of the object runs under the wall label. The window opens and closes with the camera's turn: the registered number `--open` (1 whole, 0 top view) on `#stage` transitions over 700 ms, instantly with reduced motion. The mask is on the layers and not on the canvas because the page styles the canvas itself (its fade-in).
- **Preset change (M1-4).** `setPreset` lays a veil first: it renders the current frame, copies the canvas into a 2D canvas inside a `div` over the stage (a second change during a fade copies the picture then showing, the frame with the unfinished old veil drawn over it at its present opacity), then applies materials, lights and environment at once, marks the shadow dirty and invalidates, so `setPreset` is synchronous and `captureTop` sees the new preset immediately. The veil fades out with a CSS opacity transition (400 ms; 150 ms with reduced motion) and is removed on `transitionend`, with a timer as a fallback. No animation frame is requested for the fade, and the first preset of a renderer is applied without a veil. The page colours fade over 400 ms through registered `--page-*` colours (instantly with reduced motion).
- **Frame pacing (M1-4).** While something moves, the loop puts a WebGL2 fence (`fenceSync`) after each frame it draws, and skips drawing (it only asks for the next animation frame) while two of those frames are still unfinished on the GPU. Blocks and camera move by the clock, so a skipped frame only lowers the frame rate. The last frame, where everything stands, is always drawn, and the fences are then dropped, so a short change (a cut with reduced motion) never waits for the GPU. Without this, a GPU slower than the display (software rendering) is handed a picture every animation frame, the queue fills, and the page then blocks for seconds while it drains, which made the first assembly settle several seconds late. The governor sees the frames actually drawn.
- **Capture**: `captureTop` uses a separate `OrthographicCamera` straight down, framed exactly on the tablet. It renders to the real canvas, not to a render target, so tone mapping, colour space and antialiasing are identical to the screen: within one synchronous task it resizes the drawing buffer to `sizePx`, renders, reads the pixels with `gl.readPixels` (flipped to top-left origin), restores the size and renders the user's view again. The browser composites only after the task, so nothing flickers. The capture always uses settled block heights.

---

## 7. How scannability is protected

Five layers. Each one is checkable.

1. **Structure that cannot be styled away.** Quiet zone of 4 modules, always, built into the tablet, the SVG and the STL. Blocks are the dark modules and the tablet is the light one: no inverted presets, because inverted codes fail on a meaningful share of scanners. No single-material preset where only shadow separates the modules: it photographs beautifully and does not scan.
2. **Preset rules as code** (`validatePreset`, unit-tested for every preset; section 8.2): flat colour contrast, bounded relief height, key light elevation, a dark zenith for glossy and metallic blocks, bounded contact shadow and height variation.
3. **A measured gate in CI.** A browser test runs every preset against the payload corpus in `test/fixtures` (a short link, a Wi-Fi payload, a 300-character text, a non-ASCII text; each at levels L and H) in relief mode and in flat mode and requires verdict `pass` and `contrast >= 0.40`. A preset that fails cannot merge. Presets are designed to a target of 0.55 so there is margin.
4. **The check at run time**, on the user's actual render, after every change (section 5.8).
5. **Downloads follow the verdict:**

| Verdict | Status line | PNG | SVG | STL |
|---|---|---|---|---|
| `pass`, text code | "Reads." and the decoded text | on | on | on |
| `pass`, Wi-Fi code | `Reads: Wi-Fi network "<name>"`; the decoded payload, which holds the password, is never written into the page | on | on | on |
| `marginal` | "Reads, with little margin. Try a higher error-correction level or the flat view." | on | on | on |
| `fail` in relief mode | "This view does not read. The flat version does." with a "Switch to flat" action | **off** | on | on |
| `fail` in flat mode | "This code does not read." | off | off | off |
| checking, or no valid content | "Checking..." or the content error | off | off | off |

SVG and STL stay on after a relief-mode failure because they are made from the matrix, not from the lit render. The site never changes the user's content or error-correction level by itself: no silent escalation.

**Error-correction levels.** All four are supported. The default is M. The control is a four-step switch labelled "Error correction" with L, M, Q, H; a higher level makes a larger, denser sculpture that survives more damage, which is the right choice for a printed object. The level is never boosted behind the user's back, so the wall label always tells the truth.

**The STL** has no colours. Next to the STL button the page says: "Print the blocks darker than the base. Change filament at 2.0 mm." (section 10).

**The code and the wall (desktop, both modes).** The flat code and the relief's top view are the same size: 58% of the shorter side of the free space, or as large as fits clear of the wall label, scan status and downloads, whichever is smaller, and never under 240 px. The page computes it once as the custom property `--code-side` (registered as a `<length>`); the flat SVG, the top view's mask and the relief camera all read it, and the orbit view shrinks by the same ratio so no block covers a module in either view. The size depends on the window only, never on what the status line says. From 1366 px wide the wall narrows (down to 12.5rem) to stay right of the code, and the code shrinks only if that is not enough. Below 1366 px (and from 700 px of height) the wall is 300 px wide, the decoded text and the print hint are hidden (never the status word or the buttons), and the wall keeps a reserved height of 13rem, the tallest it gets (a marginal verdict with a fallback notice); the code is limited to what fits above it, never under 240 px. A window from 900 to 1365 px wide and under 700 px tall gets the one-column page of the phone, which scrolls as a whole (stage, wordmark and view toggles included), with the stage at least 418 px high so the code is 242 px. (The floor is 242 px, not 240, so a width measured from pixels never rounds under 240.) `captureTop`, which feeds the scan check and the PNG, is off-screen and does not depend on any of this.

---

## 8. Presets

A preset is one object of data. It sets the materials, the lights, the relief proportions and the page's colours. There are no sliders: the user picks a preset the way one picks a paper stock.

### 8.1 Shape

```ts
export type PresetId = 'plaster' | 'obsidian' | 'bronze' | 'cyanotype' | 'oxblood' | 'moonstone';

export interface MaterialSpec {
  color: string;
  roughness: number;            // 0..1
  metalness: number;            // 0 or 1
  clearcoat?: number;           // 0..1
  clearcoatRoughness?: number;  // 0..1
  grain?: number;               // 0..1 bump strength of the shared noise texture
  emissive?: string;            // faint self-light: keeps a matte dark block from going to pure black
}

export interface KeyLight {
  azimuth: number;              // degrees, 0 = from the viewer's side (+Z), positive = towards +X
  elevation: number;            // degrees above the horizon
  color: string;
  intensity: number;
  softness: number;             // shadow blur radius, 1..8
}

export interface Softbox {       // an emissive rectangle in the generated studio environment
  azimuth: number;
  elevation: number;
  width: number;                // angular width, degrees
  height: number;               // angular height, degrees
  color: string;
  intensity: number;
}

export interface Preset {
  id: PresetId;
  name: string;                 // shown on the chip and the wall label
  medium: string;               // wall-label line, e.g. 'Graphite on plaster'
  ink: string;                  // dark colour of the flat render and the SVG
  paper: string;                // light colour of the flat render and the SVG
  page: { background: string; text: string; muted: string; accent: string };
  block: MaterialSpec;
  tablet: MaterialSpec;
  plinth: MaterialSpec;
  relief: {
    height: number;             // block height in cells
    inset: number;              // gap on each side of a block, in cells
    bevel: number;              // bevel radius, in cells
    heightVariation: number;    // 0..0.3; extra height per data module, from a hash of (row, col)
    contactShadow: number;      // 0..0.15
  };
  key: KeyLight;
  softboxes: Softbox[];         // 1..4
  studio: string;               // colour of the studio's walls (what reflections see where no softbox is)
  envIntensity: number;         // strength of the environment as fill light
  exposure: number;
}
```

`environment.ts` builds the studio as a small scene (a box in `studio` colour with the softboxes as emissive rectangles), bakes it once per preset with `PMREMGenerator.fromScene`, and adds the key as a shadow-casting `DirectionalLight`. Finder-pattern modules never receive height variation: the three corners stay crisp and level.

### 8.2 Rules (`validatePreset`)

| Rule | Limit | Protects against |
|---|---|---|
| WCAG contrast ratio of `ink` against `paper` | at least 7 | weak flat render and SVG |
| Relative luminance of `paper`, and of `tablet.color` | at least 0.55 | dark bases |
| Relative luminance of `ink`, and of `block.color` when `metalness` is 0 | at most 0.08 | pale blocks |
| `relief.height + relief.heightVariation` | 0.3 to 0.9 | long shadows over light modules |
| `relief.inset` | 0.02 to 0.06 | blocks too thin to read as dark |
| `key.elevation` | at least 50 | a 0.9-cell block then shades at most 0.76 of the neighbouring cell, and partly |
| `relief.contactShadow` | at most 0.15 | darkened light modules |
| Every softbox edge lies at least 25 degrees from the zenith when `block.roughness < 0.5` or `block.metalness` is 1 | | a mirror-like block top reflecting a light straight into the top view and turning white |
| Relative luminance of `block.emissive`, when set | at most 0.05 | a self-lit block that lifts the dark modules towards the light ones |
| `tablet.roughness` | at least 0.5 | glare on the base |
| `envIntensity` | at least 0.25 | pitch-black shadows on the base |

The zenith rule is the important one, and it is also where the beauty comes from. Seen from straight above, a flat block top reflects only the point directly overhead. Keep that point dark and a polished or metal block stays dark in the top view, while its bevels, which face other directions, catch the softboxes as thin bright lines. The sculpture glints as it turns and still reads from above.

### 8.3 The first six

Colours are starting values; they may be tuned by eye during M1-4 as long as the rules and the CI gate hold. The proportions and the lighting ideas are the brief.

**1. Plaster** (default). *Graphite on plaster.* A museum cast in a north-lit room. The quietest preset and the reference for all others.
- Page: background `#E9E6E0`, text `#1C1B19`, muted `#8A867E`, accent `#1C1B19`. Ink `#1F1E1C`, paper `#F1EEE8`.
- Blocks: `#222120`, roughness 0.85, grain 0.3. Tablet: `#EFEBE4`, roughness 0.9, grain 0.5. Plinth: `#E3DFD8`, roughness 0.95, grain 0.4.
- Relief: height 0.5, inset 0.04, bevel 0.06, variation 0, contact shadow 0.12.
- Light: key from the upper left (azimuth -40, elevation 58), neutral white with a trace of warmth (`#FFF6EA`), intensity 2.2, softness 6. One huge softbox on the same side (azimuth -50, elevation 40, 90 x 60 degrees) and a weak one opposite (azimuth 120, elevation 30, 60 x 40, a quarter of the strength). Studio `#B9B6B0`. Environment 0.7. Shadows are soft and short; nothing is dramatic.

**2. Obsidian.** *Obsidian on travertine.* Polished black glass on honed cream stone.
- Page: background `#DDD5C8`, text `#191613`, muted `#857B6C`, accent `#191613`. Ink `#0E0D0C`, paper `#EDE4D3`.
- Blocks: `#0B0B0C`, roughness 0.12, clearcoat 1, clearcoat roughness 0.05. Tablet: `#E9DFCC`, roughness 0.7, grain 0.6. Plinth: `#D9CFBC`, roughness 0.8, grain 0.6.
- Relief: height 0.6, inset 0.04, bevel 0.09 (a generous bevel: the highlights live there), variation 0, contact shadow 0.1.
- Light: key azimuth 35, elevation 55, `#FFF1DC`, intensity 2.0, softness 4. Two long, narrow strip softboxes low on either side (azimuth -70 and 100, elevation 22, 100 x 10 degrees) so every bevel carries a thin line of light that slides as the piece turns. Studio `#2A2724`, dark, so the glass stays black. Environment 0.6.

**3. Bronze.** *Patinated bronze on limestone.* A foundry piece, warm and heavy.
- Page: background `#D8D3C7`, text `#231C14`, muted `#8B8172`, accent `#6B4A2B`. Ink `#33261A`, paper `#ECE7DA`.
- Blocks: `#5A3F26`, metalness 1, roughness 0.42, grain 0.2. Tablet: `#E8E2D4`, roughness 0.85, grain 0.5. Plinth: `#D6CFBF`, roughness 0.9, grain 0.5.
- Relief: height 0.55, inset 0.04, bevel 0.07, variation 0.12 (the surface reads as hand-cast, slightly uneven), contact shadow 0.12.
- Light: warm key (azimuth -30, elevation 54, `#FFE2B8`, intensity 2.4, softness 5), one warm softbox on the key side (60 x 40 degrees at elevation 35) and a cool, thin rim strip behind (azimuth 170, elevation 25, 80 x 8 degrees, `#BFD4FF`) that outlines the far edges. Studio `#3A342C`. Environment 0.6.

**4. Cyanotype.** *Prussian blue on cotton paper.* A sun print: the lightest and most graphic preset.
- Page: background `#E6E8E6`, text `#10213D`, muted `#7B8794`, accent `#12284C`. Ink `#12284C`, paper `#F2F2EC`.
- Blocks: `#132A52`, roughness 0.75, grain 0.35. Tablet: `#F0F0E9`, roughness 0.95, grain 0.7 (the paper tooth should be visible in raking light). Plinth: `#E2E4E1`, roughness 0.9.
- Relief: height 0.3 (low, like thick pigment or letterpress), inset 0.03, bevel 0.04, variation 0, contact shadow 0.08.
- Light: cool daylight. Key azimuth -55, elevation 62, `#F2F7FF`, intensity 2.3, softness 7. One very large overcast softbox to the side (azimuth -60, elevation 45, 110 x 70 degrees). Studio `#C5CBD1`. Environment 0.8. Almost shadowless.

**5. Oxblood.** *Lacquer on bone.* Deep red lacquer, the one preset with real colour.
- Page: background `#E4DCD6`, text `#2A0E10`, muted `#93807B`, accent `#5A0F14`. Ink `#4A0C11`, paper `#F0E9E2`.
- Blocks: `#4F0D12`, roughness 0.25, clearcoat 0.8, clearcoat roughness 0.1. Tablet: `#EEE6DE`, roughness 0.8, grain 0.3. Plinth: `#DDD3CB`, roughness 0.85.
- Relief: height 0.5, inset 0.04, bevel 0.08, variation 0, contact shadow 0.12.
- Light: key azimuth 40, elevation 56, `#FFF4EA`, intensity 2.1, softness 5. A broad softbox on the key side (70 x 45 degrees, elevation 32) and a strip opposite (azimuth -110, elevation 20, 90 x 10). Studio `#3A2B2A`. Environment 0.6.

**6. Moonstone.** *Anodised aluminium on moonstone.* The night room: a dark gallery, one spotlight, the pale tablet glowing in it.
- Page: background `#121315`, text `#E8E6E1`, muted `#7C7F86`, accent `#E8E6E1`. Ink `#0C0D0F`, paper `#E6E7E8`.
- Blocks: `#17191C`, metalness 1, roughness 0.38. Tablet: `#E2E4E6`, roughness 0.6, grain 0.2. Plinth: `#1B1C1F`, roughness 0.7 (the plinth disappears into the room; the tablet is the only light thing on screen).
- Relief: height 0.7, inset 0.04, bevel 0.06, variation 0.2 (a small skyline), contact shadow 0.15.
- Light: one hard museum spot. Key azimuth 20, elevation 64, `#FFFFFF`, intensity 3.2, softness 2. One cool strip softbox behind (azimuth 160, elevation 28, 70 x 8 degrees, `#9DB4FF`) for a blue edge on the metal. Studio `#08090A`. Environment 0.3. The quiet zone keeps the code safe: the dark room starts outside the tablet.

**Tuned in M1-4.** The presets ship with these departures from the starting values above, all by eye and within the rules and the scan gate. Anything not listed is as written in 8.3. Tablet, plinth and block colours, roughness and `grain` are as in 8.3 unless named.

| Preset | Departures |
|---|---|
| Plaster | `exposure` 0.5. Block `#2E2A27` (graphite: a dark warm grey whose top faces, shaded sides and bevels read as three values), `emissive` `#3F3C39` (at the rule's limit). Softboxes 10 and 2.5 (the weak one stays a quarter of the strong). |
| Obsidian | `exposure` 0.95. Key `#FFF8EE` at 2.6, softness 5. Tablet `#F0E8D6` (grain 0.25), plinth `#DDD2BC`. Block roughness 0.2, clearcoat roughness 0.2, `emissive` `#1F1D1B`. Relief inset 0.02, bevel 0.07, contact shadow 0.12. Both strip softboxes at intensity 8. Environment 0.8. |
| Bronze | `exposure` 0.8. Key `#FFEED6`. Tablet `#EBE7DB`, plinth `#D2CDBF`. Block `#43301D`, roughness 0.36. Relief inset 0.03, contact shadow 0.15. Studio `#52483C`, environment 1.0. Three softboxes: the warm one on the key side `#FFF4E4` at 12; a warm one opposite the camera (azimuth 205, elevation 36, 60 x 30, `#FFE2B8`, intensity 6) that gives the metal tops and bevels their sheen in the orbit view while the top view still reflects the dark zenith; the cool rim strip narrowed to 50 x 8 at intensity 6, so it outlines the far edges and does not tint the stone. |
| Cyanotype | `exposure` 0.55. Plinth `#CDD2D3` (grain 0.3). Block `emissive` `#0A1630`. |
| Oxblood | `exposure` 0.6. Plinth `#D3C3B8` (grain 0.3). Block `emissive` `#2A0608`. Softboxes: the key-side one at 7 and the strip at 9, plus a third opposite the camera (azimuth 210, elevation 36, 60 x 30, white, intensity 4) that shows the lacquer's gloss. |
| Moonstone | `exposure` 0.8. Key 2.4, softness 2. Block `#3A3F47` (grain 0). Plinth `#33363C` (grain 0.2), so it stays just readable in the dark. Studio `#23262B`, environment 0.6. Relief inset 0.03, bevel 0.05, height variation 0.08. The single cool strip behind (azimuth 160) is replaced by a softer cool softbox opposite the camera (azimuth 200, elevation 34, 70 x 22, `#DDE4FF`, intensity 5) that gives the blocks visible faces and a blue edge, plus a white strip on the left (azimuth -70, elevation 24, 70 x 10, intensity 8). |

Three of these are forced by scanning. On the screen the top view is read at full size, where a module is about 16 px: a lit bevel line between blocks, noise round the modules, or a low-contrast tablet then broke the decoder. That is why Obsidian's strips are modest, its inset is small, and Moonstone's key is soft and its height variation low. The softboxes opposite the camera are placed so that, from the orbit view, the flat tops of the blocks mirror them, and from straight above they mirror only the dark zenith. The floor's shadow is 0.09 (was 0.12). Small text on the page uses a caption tone mixed from `muted` and `text`, which has enough contrast on every preset's wall.

The page takes its colours from the active preset (`page.*` written to CSS custom properties, cross-faded over 400 ms), so choosing a preset re-lights the whole room, not just the object.

---

## 9. The page

### 9.1 Character

One object, and a wall label. The page is a gallery wall: the sculpture stands in it with no frame, and the information about it is set like a museum placard. No cards, no gradients, no drop-shadowed panels, no icons where a word will do.

- **Type**: two families, self-hosted from npm packages (no font CDN, in keeping with "nothing leaves the browser"): *Instrument Serif* (`@fontsource/instrument-serif`) for the wordmark and the label's title line; *Geist Mono* (`@fontsource-variable/geist-mono`) at small sizes with wide tracking for captions, controls and data. Latin subsets only, `font-display: swap`. Three files: Instrument Serif regular (the wordmark) and italic (the label's title, as museum labels set the title of a work), and the Latin file of Geist Mono's variable font. The stylesheet declares the three `@font-face` rules itself, pointing at the packages' woff2 files (the packages' own stylesheets also list a woff fallback and, for Geist Mono, every script), so only the three Latin woff2 files are built. Both packages are SIL OFL 1.1, which asks that the licence text travel with the font: each package's `LICENSE` is copied to `public/licenses/`, so Vite puts them at `licenses/` in the build output (not under `assets/`, so outside the size budgets), and the README's Credits line names the typefaces.
- **The wall label** is live. Example:

  > *Relief No. 3*
  > Graphite on plaster
  > 29 × 29 modules · error correction M
  > Reads: `https://example.com`

  "No." is the QR version; the second line is the preset's `medium`; the last line is the scan result. It is the status display and the page's signature at once.
- **Presets** are six small round chips, each split diagonally into the preset's ink and paper colours, with the name beneath the active one.
- **Downloads** are three words: PNG, SVG, STL.

### 9.2 Layout and mount points

`index.html` contains this structure from M1-3 on. The ids and data attributes are a contract: the UI modules mount into them and the browser tests read them.

| Element | Purpose | State exposed |
|---|---|---|
| `#stage` | the canvas, or the flat SVG | `data-mode="relief\|flat"`, `data-view="orbit\|top"`, `data-settled="true\|false"` |
| `#panel` | input panel | |
| `[data-content-type="text\|wifi"]` | content-type switch (two buttons) | `aria-pressed` |
| `#content-text` | textarea for link or text | |
| `#wifi-ssid`, `#wifi-password`, `#wifi-security`, `#wifi-hidden` | Wi-Fi fields | |
| `[data-ecc="L\|M\|Q\|H"]` | error-correction switch | `aria-pressed` |
| `#content-error` | content error message | `data-code` |
| `#presets`, `[data-preset="<id>"]` | preset chips; `#presets` is an empty container in the markup and the chips are generated from `PRESETS` | `aria-pressed` |
| `#views` | wraps the two view toggles | |
| `#view-top` | top-view toggle | `aria-pressed` |
| `#view-flat` | relief / flat toggle (hidden when relief is unavailable) | `aria-pressed` |
| `#label` | wall label | |
| `#scan-status` | scan result, `aria-live="polite"` | `data-status="idle\|checking\|pass\|marginal\|fail"`, `data-contrast`, `data-generation` |
| `#downloads` | wraps the three download buttons and `#stl-info` | |
| `#download-png`, `#download-svg`, `#download-stl` | download buttons | `disabled` |
| `#stl-info` | printed size, e.g. "80 × 80 × 3.2 mm" | |
| `#scan-to-flat` | "Switch to flat" button inside `#scan-status`, present only after a failed check in relief mode; it clicks `#view-flat` | |
| STL hint | a `<p class="stl-hint">` after `#stl-info` inside `#downloads`: "Print the blocks darker than the base. Change filament at 2.0 mm." | |

**Desktop** (width 900 px and up): the stage fills the viewport. The wordmark "Relief" sits top left. The input panel is a narrow column (340 px) on the left, vertically centred, with no background of its own: text directly on the wall. The camera's target is shifted so the sculpture is centred in the space to the right of the panel. The preset chips run along the bottom centre. The wall label sits bottom right, with the downloads under it. The top-view and flat toggles sit top right. A single line at the bottom left says: "Made in your browser. Nothing you type is sent anywhere." The wall's width and position follow the code's size (section 7, "The code and the wall").

**Phone** (below 900 px): one column. The stage is the top 56% of the small viewport height (`56svh`) and stays put; below it, in order: preset chips (a horizontal row), the input panel, the wall label with scan status, the downloads, the privacy line. Dragging on the stage orbits (`touch-action: none` on the stage only); the page scrolls from everywhere else. Touch targets are at least 44 px.

Keyboard: every control is reachable in order; the stage is focusable, arrow keys orbit in 5-degree steps, `T` toggles the top view. The stage has `role="img"` and an `aria-label` that states what the code contains: "QR code sculpture encoding: ..." for text and links, and for a Wi-Fi code only the network, `QR code sculpture: Wi-Fi network "<name>"`, because the password is never written into the page (not in an attribute, a title or storage, and not on the wall label). Focus rings are visible and use `page.accent`.

### 9.3 First paint and loading

1. HTML, CSS and the entry script load. The flat renderer shows the specimen code at once, in the default preset's colours. The page is usable and correct before any 3D code arrives.
2. If `detectRenderMode` says `relief`, `main.ts` imports the relief chunk. When it is ready, the relief renderer starts in top view showing the same code at the same size (both read `--code-side`, section 7), the flat SVG fades out over 200 ms, and the first assembly runs while the camera eases from the top view to the starting orbit pose over 1.4 s. The flat code appears to rise off the page and become an object. This is the site's one flourish, and it is made of the loading sequence itself.
3. The decoder (JS and wasm) is imported when the first check is due.

### 9.4 The assembly animation

Triggered by every matrix change (typing, content type, error-correction level). Input is debounced 120 ms. `planAssembly` decides everything; all durations are constants in `assembly.ts`.

- **Same size as before** (most keystrokes): only modules that changed move. New modules rise from the tablet over 320 ms (ease-out with a 3% overshoot); removed ones sink over 200 ms (ease-in). Delay grows with distance from the tablet's centre, up to 180 ms, so a change spreads as a ripple. Whole change: at most 500 ms. Typing feels immediate.
- **Size changed** (the code moved to another version): all blocks sink over 160 ms, then the new set rises. Finder patterns first (delay 0), timing and alignment patterns next (120 ms), then data modules ordered by distance from the centre across 520 ms, each with a fixed pseudo-random offset of up to 30 ms from a hash of its position. Each rise lasts 420 ms. Whole change: at most 1.3 s.
- **First assembly**: as "size changed" without the sink, together with the camera move of 9.3.
- **Preset change**: no block movement. Materials, lights and page colours cross-fade over 400 ms. In the relief the old picture dissolves from a snapshot (section 6, build notes); the flat renderer's ink and paper follow with a CSS transition on `fill`. With reduced motion the page colours change at once and the relief's old picture dissolves in 150 ms.
- A newer change interrupts an older one: blocks continue from their current height.
- The flat renderer cross-fades the old and new SVG over 160 ms.

**Reduced motion** (`prefers-reduced-motion: reduce`, read once at start and passed as `RendererOptions.reducedMotion`): `planAssembly` returns a plan with `totalMs` 0, so blocks are simply at their new height; the top-view snap and the opening camera move are instant cuts; cross-fades are kept at 150 ms or less because they involve no movement. Orbiting by the user's own drag is unaffected.

**No WebGL, or a weak GPU**: the flat renderer stays. Everything else works the same: presets (as ink and paper and page colours), the scan check (on the flat render), all three downloads (the STL does not need a GPU). `#view-flat` lets a user with a capable machine choose flat, and the choice is remembered in `localStorage` under `relief.mode`. If creating the relief renderer throws, or the WebGL context is lost and not restored within 2 s, the page falls back to flat without a reload.

---

## 10. STL export

- **Units**: millimetres (STL carries no unit; millimetres is what slicers assume).
- **Size**: module edge `m = max(1.6, 80 / cells)` mm, rounded to 0.01. Small codes therefore print as an 80 mm tablet; larger codes grow so that no module is narrower than 1.6 mm (four passes of a 0.4 mm nozzle). The largest allowed code (version 20, 105 cells) is 168 mm, inside a common 180 mm bed. `#stl-info` shows the resulting size before download.
- **Base thickness**: 2.0 mm. **Module height**: 1.2 mm above the base. At 0.2 mm layers the colour change falls exactly on a layer boundary: pause at 2.0 mm, swap to a dark filament, and the print is a scannable two-colour object. The base includes the 4-module quiet zone.
- **Shape**: a height field. Modules are full cell width (no inset, no bevel, no height variation: those are for the screen and would not print). Finder patterns are the same height as everything else.
- **Orientation**: tablet in the XY plane, Z up, one corner at the origin. Matrix row 0 is at the +Y edge and column 0 at the -X edge, so the code reads correctly, not mirrored, when viewed from +Z.
- **Mesh**: one closed surface with no internal faces. Every face lies on the cell lattice: per-cell top quads at their height, per-cell bottom quads at Z = 0, a wall quad wherever two neighbouring cells differ in height, and the outer walls. No T-junctions. Triangles are counter-clockwise seen from outside, with correct normals.
- **Watertight, precisely**: for every directed edge a->b in the mesh, the edge b->a occurs the same number of times; there are no degenerate triangles; the signed volume equals `edge² × 2.0 + darkCount × m² × 1.2` within 0.001%. Where two raised modules touch only at a corner, the vertical edge they share belongs to four faces instead of two. That is a closed, consistently oriented surface that mainstream slicers (PrusaSlicer, Cura, Bambu Studio, OrcaSlicer) slice without repair; it is stated here so that nobody is surprised by a strict "2-manifold" checker.
- **Format**: binary STL. The 80-byte header is ASCII, starts with `Relief QR, units mm` and must not start with the word `solid`. Size is 84 + 50 bytes per triangle: about 0.3 MB for a typical link, about 3 MB at the version cap.

---

## 11. Performance budget

Sizes are gzipped and enforced by `scripts/check-size.mjs` at the end of every build (so CI fails when a budget is broken).

| Part | Budget | Loaded |
|---|---|---|
| Entry JS (app, core, presets, flat renderer, exporters, uqr) | 45 KB | at once |
| CSS | 12 KB | at once |
| Fonts (three woff2 files, Latin) | 70 KB | at once, `swap` |
| **Initial total** | **130 KB** | |
| Relief chunk (three and `src/render/relief`) | 280 KB | dynamic import after first paint |
| Decoder JS | 20 KB | dynamic import before the first check |
| Decoder wasm | 430 KB | with the decoder JS |

- three is imported by name from `three` and `three/addons/...` only inside `src/render/relief`, so it lands in one chunk and tree-shakes as far as it can. The 280 KB figure is to be confirmed in M1-3 with the pinned version; if the real number is higher, the budget is corrected in this document, not worked around.
- **Measured in M1-3** (three 0.187.0, named imports, one lazy chunk `relief-<hash>.js`): the relief chunk is 139.3 KB gzipped, half of the 280 KB budget; the entry script is 8.3 KB gzipped. `scripts/check-size.mjs` classifies files by what `dist/index.html` loads at once (entry script, `modulepreload` links, stylesheets): those count towards the entry, CSS, font and initial-total budgets; any other `.js` is lazy and must be a `relief*` chunk (280 KB) or a `decoder*` file (20 KB), and a lazy `.wasm` file is a decoder (430 KB). A lazy script of any other name is reported as having no budget.
- **Measured in M1-5** (zxing-wasm reader entry, one lazy chunk `decoder-<hash>.js` and one `.wasm`): decoder JS 12.4 KB gzipped (12,689 B), decoder wasm 401 KB gzipped (410,733 B); the entry script, now with exporters, scan status and downloads, is 11.2 KB gzipped (11,472 B).
- **Measured in M1-4** (gzipped): entry script 10.5 KB, CSS 2.9 KB, fonts 64.8 KB in three files (Instrument Serif regular 20.6 KB, italic 21.6 KB, Geist Mono variable 22.6 KB), initial total about 78 KB; relief chunk 139.7 KB. The italic fits the font budget, so the label's title is set in italic.
- **Measured on the merged build** (gzipped): entry script 13.5 KB (13,807 B), CSS 3.3 KB (3,329 B), fonts 64.8 KB (66,365 B) in three files, initial total 81.5 KB of 130; relief chunk 139.9 KB (143,305 B); decoder JS 12.4 KB (12,689 B), decoder wasm 401 KB (410,733 B). All budgets met.
- **Idle means idle.** There is no permanent animation loop. `loop.ts` exposes `invalidate()`; a frame is requested only when something changed: an assembly in progress, a camera tween, orbit damping still settling, a resize, a preset fade. When the last of these ends, no `requestAnimationFrame` is pending and the GPU does nothing. The shadow map is re-rendered only on frames where blocks or the key light changed. Rendering stops while the tab is hidden.
- **Quality governor.** Two tiers, `high` and `low` (pixel ratio 1.5, shadow map 1024, one bevel segment). Start on `low` when the shorter screen side is under 500 CSS px or `navigator.hardwareConcurrency` is 4 or less. If, during any assembly, 30 consecutive frames take longer than 40 ms each, drop one step: `high` to `low`, `low` to flat (with the status line "Switched to the flat view to keep things smooth."). Never step up automatically.
- Targets on a mid-range laptop with integrated graphics: 60 frames per second while animating a version-10 code; the flat specimen visible in under 1 s on a fast connection; input to settled sculpture in under 700 ms for a same-size change; scan check in under 150 ms after the decoder is loaded.

---

## 12. Testing without a human looking

`main.ts` sets `window.__relief` to the `AppContext` (`{ store, getRenderer }`). It is a test handle: browser tests set content and call `getRenderer().captureTop(n)` through it. The handle is set only when `navigator.webdriver` is true, which a test driver (Playwright) sets and an ordinary visitor's browser does not, so visitors never get it.

**Unit (Vitest, Node).**
- `content`: every rule and example of 5.2, every error code.
- `encode`: version and size for known payloads; `TOO_LONG` at the cap; round trip for the whole corpus at all four levels: `encodeQr` -> `rasterize` -> decode with zxing-wasm in Node (`test/helpers/decodeRgba.ts`) -> bytes equal. This proves the encoder with an independent decoder.
- `presets`: `validatePreset` returns no violations for every preset; each rule has a failing example.
- `assembly`: counts, order (finders first), bounds on `totalMs`, `reducedMotion` gives `totalMs` 0, interruption continues from current heights.
- `svg`: structure, quiet zone offset, no external references; rasterised result equals `rasterize`.
- `stl`: the directed-edge test, the volume test, bounding box, triangle count against `stlDimensions`, header.
- `contrast`: synthetic images with known answers.

**Browser (Playwright, Chromium, headless).** Chromium is launched with `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist` so WebGL2 runs on the CPU in CI. Tests open the built site through `vite preview` at `/qr-studio/` (so a wrong base path fails) with `?render=relief` or `?render=flat`, and read state from the attributes in 9.2.
- For every preset and every corpus payload, in both modes: `#scan-status[data-status="pass"]` and `data-contrast >= 0.40`.
- Typing changes the code: `data-generation` increases and the decoded text on the label equals what was typed. Wi-Fi fields produce the expected payload.
- Downloads: the PNG is decoded in Node and equals the payload; the SVG is drawn to a canvas in the page, decoded, and equals the payload; the STL passes the same closure and volume checks as the unit test.
- Top view: after `#view-top`, `#stage[data-view="top"]`; a screenshot of the stage decodes to the payload (the on-screen top view is itself scannable).
- Fallbacks: with `getContext('webgl2')` stubbed to return null the page lands in flat mode and passes; with reduced motion emulated, `data-settled="true"` is reached within 300 ms of an input.
- Privacy: no request leaves the page's own origin during a full session (type, check, download).
- Idle: after settling, no animation frame is requested for 2 s (counted by wrapping `requestAnimationFrame` in an init script).
- Each run saves a contact sheet (every preset, orbit and top view) as a CI artifact. It is not compared pixel by pixel, because software rendering differs between machines; it is there so a reviewer can look at the taste without running anything.

A check that M1-1 must include: a browser test that creates a WebGL2 context in CI. It proves the software-rendering setup on day one, before anything depends on it.

---

## 13. CI and deployment

### 13.1 `ci.yml`: one job

- Triggers: `pull_request` (any target branch), and `push` to `develop` and `main`.
- Runner: `ubuntu-latest`. `permissions: contents: read`. `concurrency` keyed on the ref, cancelling superseded runs.
- Steps, in order: checkout; `actions/setup-node` with `node-version-file: .nvmrc` and `cache: npm`; `npm ci --ignore-scripts`; `npx playwright install --with-deps chromium`; `npm run lint`; `npm run typecheck`; `npm test`; `npm run build`; `npm run test:e2e`; upload the Playwright report and the contact sheet as artifacts (`if: always()`).
- The job is named `check`. It is the status that branch protection on `develop` and `main` should require.

### 13.2 `deploy.yml`: Pages from `main`

- Triggers: `push` to `main`, and `workflow_dispatch`.
- Top-level `permissions: contents: read`; only the `deploy` job gets `pages: write` and `id-token: write`. `concurrency: { group: pages, cancel-in-progress: false }`.
- Job `build`: checkout; setup-node as above; `npm ci --ignore-scripts`; `npm run lint`; `npm run typecheck`; `npm test`; `npm run build`; `actions/upload-pages-artifact` with `path: dist`. There is no `actions/configure-pages` step: its outputs are unused because the base path is fixed in `vite.config.ts`, and it would need a Pages permission in the build job.
- Job `deploy`: `needs: build`, runs only for `refs/heads/main`, `environment: github-pages`, runs `actions/deploy-pages`.
- The browser tests are not repeated here: `main` only receives `release/*` and `hotfix/*` pull requests, and those have passed the full `check` job.
- Every action in `ci.yml` and `deploy.yml` is pinned to a full commit SHA, with the version in a trailing comment; Dependabot keeps them current.

### 13.3 Base path

- `vite.config.ts` sets `base: '/qr-studio/'`. It is the only place the path is written.
- Code never writes a URL that starts with `/`. Assets are imported (`import url from '...?url'`) or built from `import.meta.env.BASE_URL`. This includes the wasm file and the fonts.
- `index.html` carries a Content-Security-Policy meta tag: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'`. It turns "nothing you type is sent anywhere" from a promise into something the browser enforces.
- The site URL will be `https://hoanghero125.github.io/qr-studio/`.

### 13.4 Publishing steps (M1-7)

1. Create the public repository and push `main` and `develop`. *Needs the owner's go-ahead: first time public.*
2. In the repository settings, set Pages "Source" to "GitHub Actions". *Owner's action.*
3. Protect `main` and `develop`: require the `check` status; no direct pushes.
4. Cut `release/0.1.0` from `develop`, bump `package.json`, open the pull request into `main`, merge, tag `v0.1.0`, merge back into `develop`.
5. Verify on the live URL: the page loads with no 404 in the network panel; the relief appears; the status reads "Reads."; each download opens; a real phone scans the top view from the screen, the PNG, and the SVG.

Rollback: re-run `deploy.yml` from the previous tag with `workflow_dispatch`, or revert the merge on `main`. There is no data to migrate; a deployment is a folder of files.

---

## 14. Options considered

**A. Capture the real 3D top view and decode it (chosen).** The proof is about the thing the user sees and downloads. It costs a decoder download and needs presets to be disciplined, which is what sections 7 and 8 are for.

**B. Decode a clean flat raster of the matrix and call that the proof.** Simple and always green. Rejected: it proves the encoder, which unit tests already do, and says nothing about whether the chosen material and light still read. It would make the feature a decoration.

**C. Make the top view a separate, flat, unlit pass (the sculpture is for looking, a clean overlay is for scanning).** Guarantees scanning by construction. Rejected: "from directly above it is a real QR code" stops being true of the object, and the PNG becomes the same image every other generator makes. Kept only as the safety net: the flat mode.

On the application structure:

**A. No framework, a store and mount functions (chosen).** About ten controls; the whole UI is smaller than a framework runtime; the store is the only meeting point, which lets three features be built side by side.

**B. A component framework (Preact, Svelte).** Familiar, and fine at this size. Rejected because it adds a dependency and a build plugin for no behaviour we need; the 3D canvas, which is most of the page, would sit outside it anyway.

---

## 15. Risks

| Risk | Handling |
|---|---|
| A beautiful preset does not scan | Rules in code (8.2), the CI gate on every preset (7), the run-time check, and PNG switched off on failure. |
| Glossy or metal block tops reflect a light into the top view | The zenith rule (8.2). The capture is orthographic, so tops reflect only the zenith. |
| Shadows from tall blocks darken light modules | Height and key-elevation limits, minimum environment fill, and contrast measured on the actual render. |
| The render is mirrored or rotated and still "looks like a QR code" | Orientation fixed in 5.6 and section 6; `tryRotate` and `tryInvert` are off, so a wrong orientation fails loudly in tests. |
| The decoder is more forgiving than real phones | The stress decode at 4 px per cell, the contrast floor, and a manual phone check at release (13.4). The claim on the page is "Reads.", never "guaranteed". |
| The decoder is less forgiving than phones and blocks a good preset | Thresholds are named constants in one file; the CI corpus shows the margin for every preset before release. |
| zxing-wasm fetches its wasm from a CDN by default | `locateFile` override, the CSP `connect-src 'self'`, and the no-foreign-requests test. |
| Software WebGL in CI is missing, slow or renders differently | The WebGL2 smoke test in M1-1; no pixel-exact comparisons; thresholds measured, not screenshots compared. If the flags stop working, run Chromium headed under `xvfb-run` in the same job. |
| The capture's resize-render-restore flickers or is slow on some GPU | It is synchronous in one task. If a device shows a flash, the fallback is a second, hidden WebGL canvas for captures only; the `captureTop` contract does not change. |
| three is larger than the budget | Lazy chunk, named imports, one importing folder, the size check in CI. The flat first paint means the size never delays a usable page. |
| Phones and weak GPUs stutter | Low tier from the start on small or low-core devices, the governor that steps down to flat, render on demand. |
| WebGL context loss (tab in background on mobile) | Listen for `webglcontextlost` and `restored`; rebuild from the store; fall back to flat after 2 s. |
| The corner-contact edges in the STL trouble a strict checker | Documented in section 10; slicers accept it; the closure and volume tests define what "watertight" means here. |
| Printed codes do not scan because of filament colours | The filament-change hint by the button and in the README. |
| three has breaking changes between releases | Exact version pin; all three code behind `createReliefRenderer`. |
| The look ends up generic after all | Six presets written as a designer's brief (8.3), the wall label, type and page colours tied to the preset, the contact sheet artifact on every pull request for review, and no control that is not listed in 9.2. |
| `uqr` is a small, young package | One adapter file; round-trip tests against an independent decoder; `lean-qr` is the drop-in second choice (module roles would then be computed from the version). |

---

## 16. Work breakdown

In build order. "Owns" lists the files an item creates or changes; items that can run side by side own disjoint files.

**M1-1 Scaffold.** Owns: `package.json`, lockfile, `.nvmrc`, `tsconfig.json`, `vite.config.ts` (with the base path), `biome.json`, `e2e/playwright.config.ts`, `scripts/check-size.mjs`, `.github/workflows/ci.yml`, `README.md`, `LICENSE` (MIT), `.gitignore`, a placeholder `index.html` and `src/main.ts`, one unit test, the WebGL2 smoke test. Done when `npm run check` passes locally and the `check` job is green.

**M1-2 QR core.** Owns: `src/core/**`, `test/helpers/decodeRgba.ts`, `test/fixtures/**`. Adds `uqr` and `zxing-wasm`. Done when the unit tests of section 12 for `content`, `encode` and `matrix` pass, including the round trip.

**M1-3 The relief.** Owns: `src/render/**`, `src/presets/types.ts`, `src/presets/rules.ts`, `src/presets/index.ts`, `src/presets/plaster.ts`, `src/app/**`, `src/main.ts`, `src/ui/viewControls.ts`, `index.html` with every mount point of 9.2, `src/styles/**` (structure only), and **empty stubs** for `src/ui/inputPanel.ts`, `presetPicker.ts`, `wallLabel.ts`, `scanStatus.ts`, `downloads.ts` (each exports a `Mount` that does nothing) already imported and called by `main.ts`. Adds `three`. Done when the specimen assembles in the Plaster preset, orbit and top view work, the flat renderer and the fallbacks work, `captureTop` returns a correctly oriented image in both modes, and the idle test passes. The stubs are what let the next three items proceed without touching a shared file.

Inside M1-3, two pieces are independent of each other and can be built side by side: the flat renderer with the store and pipeline (`src/render/flat`, `src/app`), and the relief chunk (`src/render/relief`, `src/render/assembly.ts`). They meet at the `Renderer` interface.

**M1-4 The page.** Owns: `src/ui/inputPanel.ts`, `src/ui/presetPicker.ts`, `src/ui/wallLabel.ts`, `src/styles/**`, the five remaining preset files and their registration in `src/presets/index.ts`, the font packages. Done when all controls of 9.2 work on desktop and phone layouts, the six presets validate, reduced motion behaves as in 9.4, and the assembly timings match 9.4.

**M1-5 Scan check.** Owns: `src/scan/**`, `src/ui/scanStatus.ts`. Done when the verdict logic is unit-tested and the browser tests for scan status pass for every preset that exists at the time.

**M1-6 Downloads.** Owns: `src/export/**`, `src/ui/downloads.ts`. Done when the unit tests for SVG and STL and the browser download tests pass. The gating by verdict reads `store.scan`; until M1-5 lands it sees `idle`, so the gating test is the one test that waits for both.

**M1-7 Publish.** Owns: `.github/workflows/deploy.yml`, README additions (live link, print notes). Then the steps of 13.4.

### What can run in parallel

- **M1-4, M1-5 and M1-6** after M1-3: fully parallel, disjoint files. The only shared file would have been `main.ts` or `index.html`, and M1-3 pre-wires both.
- **The pure exporters** (`src/export/svg.ts`, `src/export/stl.ts` and their tests) and **the pure scan pieces** (`src/scan/contrast.ts`, `src/scan/decoder.ts`) depend only on M1-2. They can be built alongside M1-3 if there are hands free; the UI halves of M1-5 and M1-6 then follow M1-3.
- **`deploy.yml`** (the file, not the publishing) can be written any time after M1-1.
- The last integration step, once M1-4, M1-5 and M1-6 are all merged: the full preset-by-payload CI gate of section 7 runs against all six presets. Any preset that fails is tuned in its own file.

---

## 17. Project rules

A first set, to be copied into the README's contributing section by M1-1.

1. Scanning wins. A change that makes any preset fail the scan gate does not merge, however good it looks.
2. Nothing leaves the browser: no analytics, no CDN, no remote fonts, no network call of any kind. The CSP and the privacy test stay.
3. Dependencies are added only with the owner's agreement, and each new one is recorded in section 3 with its reason.
4. `three` is imported only under `src/render/relief`; `uqr` only in `src/core/encode.ts`; `zxing-wasm` only in `src/scan/decoder.ts` and test helpers.
5. Expected failures are returned as `Result`; exceptions are for bugs.
6. Interfaces in this document change here first, then in code. Add optional fields; do not repurpose existing ones.
7. No frame is rendered when nothing changed.
8. No new control on the page without a place in section 9.2. Presets are data; taste is not exposed as sliders.
9. Every pure module has unit tests beside it. Anything visible has a browser test that reads state from the documented attributes, not from pixels.
10. Branches: `feature/<slug>` from `develop`; `release/<version>` and `hotfix/<version>` into `main`, merged with merge commits. Conventional Commits. `npm run check` passes before a pull request is opened.
