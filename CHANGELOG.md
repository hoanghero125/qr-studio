# Changelog

This project follows [semantic versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-06

### Added

- Make a QR code from a link or plain text, or from Wi-Fi details (network name, password, security type and hidden network).
- Choose one of four error-correction levels (L, M, Q, H); the default is M. The site never changes your level or your content on its own.
- See the code as a lit 3D relief on a plinth. The blocks assemble when you type, and you can orbit the sculpture by dragging.
- Switch to a top view, a square-on picture of the code at the size it scans best.
- Pick one of six material presets: Plaster, Obsidian, Bronze, Cyanotype, Oxblood and Moonstone. Switching presets cross-fades over 400 ms.
- Rely on the built-in scan check. After every change the page decodes its own top-view picture and reports whether the code reads: pass, marginal or fail.
- Download the code as a PNG, an SVG or a printable STL (2.0 mm base, 1.2 mm relief). The buttons stay disabled until the current code has a scan result.
- Keep using the site without WebGL. A flat view of the code replaces the 3D relief, and presets, the scan check and all three downloads still work. You can also choose the flat view yourself.
- Turn on reduced motion in your system settings and the blocks and camera cut to their new position instead of animating.
- Operate the site from the keyboard: every control is reachable in order, the arrow keys orbit the relief in 5-degree steps, and T toggles the top view.
- Use the site on a phone or in a desktop window of any size. On desktop windows the code stays at least 240 px wide, and nothing on the page covers it.
- Keep Wi-Fi passwords out of the page. A Wi-Fi code is labelled with the network name only, and the password is never written into the page text or the accessible label.
- Keep everything on your device. Nothing you type is sent anywhere, and a Content-Security-Policy restricts the page to its own origin. Fonts and the scan decoder are served from the same origin.

### Known issues

- On machines without a graphics card (software WebGL) the 3D view can pause for several seconds after a change. The site shows the flat view by default on those machines.
- GitHub Pages serves all of an account's project sites from one origin, so other project sites of the same account share the origin with this one.
- The Wi-Fi password field shows the password as you type it.
