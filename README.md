# Relief

Relief is a static site where a QR code is a sculpture. You type; the code assembles as a 3D relief on a plinth under studio lighting; you can orbit it. The top view is the real, scannable code.

Live site: https://hoanghero125.github.io/qr-studio/

It has six material presets. A built-in scan check decodes the top view and reports whether it reads. You can download the code as PNG, SVG, or an STL file for 3D printing. It makes text or link codes and Wi-Fi codes. The design is in [docs/design.md](docs/design.md).

## Privacy

Nothing you type leaves the browser. A Content-Security-Policy in `index.html` blocks requests to other origins, and a test checks that the page makes none. There are no analytics and no remote fonts.

One limit to know about: GitHub Pages serves all project sites of an account from one origin, `hoanghero125.github.io`. Other project sites of the same account share that origin with this one. Code on those sites runs in the same origin and could read this page and its local storage; a custom domain would isolate it.

## Printing

The STL has a 2.0 mm base and 1.2 mm relief. Print it flat, base down, with the raised blocks darker than the base: at 0.2 mm layers, pause at 2.0 mm and change to a dark filament. You can also paint the raised blocks a dark colour.

## Run it

Requires Node 24 (`.nvmrc`).

```sh
npm ci
npm run dev        # http://localhost:5173/qr-studio/
```

## Test it

```sh
npx playwright install chromium   # once, for the browser tests
npm run check                     # lint, typecheck, unit tests, build, browser tests
```

Single steps: `npm run lint`, `npm run typecheck`, `npm test` (unit), `npm run build`, `npm run test:e2e` (needs a build first). `npm run format` fixes formatting. `npm run preview` serves `dist/` at `http://localhost:4173/qr-studio/`.

The site is served under the base path `/qr-studio/`, set only in `vite.config.ts`.

## Deployment

Pushes to `main` deploy to GitHub Pages through `.github/workflows/deploy.yml`. `main` only receives release and hotfix pull requests.

## Contributing: project rules

1. Scanning wins. A change that makes any preset fail the scan gate does not merge, however good it looks.
2. Nothing leaves the browser: no analytics, no CDN, no remote fonts, no network call of any kind. The CSP and the privacy test stay.
3. Dependencies are added only with the owner's agreement, and each new one is recorded in section 3 of the design with its reason.
4. `three` is imported only under `src/render/relief`; `uqr` only in `src/core/encode.ts`; `zxing-wasm` only in `src/scan/decoder.ts` and test helpers.
5. Expected failures are returned as `Result`; exceptions are for bugs.
6. Interfaces in the design change there first, then in code. Add optional fields; do not repurpose existing ones.
7. No frame is rendered when nothing changed.
8. No new control on the page without a place in section 9.2 of the design. Presets are data; taste is not exposed as sliders.
9. Every pure module has unit tests beside it. Anything visible has a browser test that reads state from the documented attributes, not from pixels.
10. Branches: `feature/<slug>` from `develop`; `release/<version>` and `hotfix/<version>` into `main`, merged with merge commits. Conventional Commits. `npm run check` passes before a pull request is opened.

## Credits

Type is set in Instrument Serif and Geist Mono, both under the SIL Open Font License 1.1 (texts in `public/licenses/`, shipped at `licenses/` in the built site).

## License

MIT, see [LICENSE](LICENSE).
