# Relief

Relief is a static site where a QR code is a sculpture. You type; the code assembles as a 3D relief on a plinth under studio lighting; you can orbit it. The top view is the real, scannable code. Nothing you type leaves the browser.

This repository is at its scaffold stage: the build, tests, lint and CI are in place and the page is a placeholder. The design is in [docs/design.md](docs/design.md).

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
