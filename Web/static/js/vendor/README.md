# Vendored 3D dependencies (THE ARMORY deep-dive)

Committed in-repo so the app boots with zero network (Atlas CSP is
`default-src 'self'` and vendored deps are the house rule — see the deployment notes).
Loaded only by `armory3d.js`, which is itself lazy-imported the first time a
viewer opens the 3D rack — the core app never pulls three.js.

- **three.module.js** — three.js **r160** (npm `three@0.160.0`),
  `build/three.module.js`, verbatim.
- **OrbitControls.js** — `three@0.160.0` `examples/jsm/controls/OrbitControls.js`,
  with ONE change: its bare `import { ... } from 'three'` was rewritten to
  `from './three.module.js'`. A bare specifier needs an import-map, and an
  inline `<script type="importmap">` is blocked by the app's CSP — a relative
  import keeps the zero-CSP-delta path.

To upgrade: replace both files from the same three version, then re-apply the
OrbitControls import rewrite (`from 'three'` → `from './three.module.js'`).


## Chart.js 4.4.1 (`chart.umd.min.js`)

The UMD build from `https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js`
(sha256 `d2af8974e95271638772e9e9524db5b9a6f58d6ec2d5d781400447b4a31c681e` as fetched,
2026-09-02; the trailing `sourceMappingURL` line is removed because the map is not
shipped). MIT — `LICENSE.chart.js.md`. Vendored rather than loaded from a CDN because
the CSP is `default-src 'self'` and the design notes forbids runtime CDNs; loaded lazily by
`static/js/charts.js` the first time a native watching draws (`window.Chart`).


## MapLibre GL JS 6.20.0 and PMTiles 4.5.0 (`maplibre/`)

The world map's ground (`static/js/worldmap-ground.js`), fetched 2026-11-28 on
The owner's word ("Yes, download") from the npm registry and copied out of each package
unchanged:

| File | From | sha256 |
|---|---|---|
| `maplibre-gl.mjs` | `maplibre-gl-6.20.0.tgz`, `dist/` | `3e7652abcc851c11130c2cf8420466a6406fa21005b7dead60c3cbd822daf5f9` |
| `maplibre-gl-worker.mjs` | the same, `dist/` | `03106a5a6e0cff7d459d36f6ca0c3fdea15cfcacec85b5ad19370a49512de598` |
| `maplibre-gl.css` | the same, `dist/` | `a90798a1953017790e590f7e1bd35ff103a8a4263972cb47290b78adf86f8c20` |
| `pmtiles.js` | `pmtiles-4.5.0.tgz`, `dist/` (the bundle that carries its own decompressor) | `caf981bc46f6327ee7e65d5dc964d89d38a69f60edca2bd4c5c890c21b554c6c` |

The tarballs: `https://registry.npmjs.org/maplibre-gl/-/maplibre-gl-6.20.0.tgz` (sha256
`6e38bea528895e64b5c9fd14971233bb863566a627b97073c0e18c567c277451`) and
`https://registry.npmjs.org/pmtiles/-/pmtiles-4.5.0.tgz` (sha256
`23ae7c575578ad24cd579377d69c46550631da219e6f179997ec2cf3b8c937e5`).

Both are BSD-3-Clause. MapLibre's licence is `maplibre/LICENSE.maplibre.txt`. The PMTiles
package ships no licence file; its `package.json` says BSD-3-Clause, and the text from its
repository (github.com/protomaps/PMTiles) is `maplibre/LICENSE.pmtiles.txt`. Each file keeps its trailing `sourceMappingURL` line; the maps are not
shipped, so a browser with its tools open asks for them and gets a 404.

Loaded lazily, the first time the world map opens. The worker is given as a same-origin file
(`setWorkerUrl`), so the page's content policy needed only `blob:` added to `img-src`.
`tests/test_chrome_layout.py` pins the four hashes.

To upgrade: replace the three MapLibre files from one version together, then open the world map
with a tile file set and check that streets, buildings and names still draw.


## Natural Earth land and country lines (static/geo/)

The globe's land and country lines (`static/js/worldmap-ground.js`), made on 2026-12-19
by `tools/build-world-land.py` from Natural Earth vector data (public domain, no
attribution required; naturalearthdata.com), fetched from
`raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/`. The land
is `ne_50m_land` (a 110m coast can stand up to about 10 km off, which puts a coastal site
in the sea); the country lines are `ne_110m_admin_0_boundary_lines_land`. Both are rounded to
2 decimals, no properties:

    python -I tools/build-world-land.py <ne-dir> Web/static/geo

| File | sha256 |
|---|---|
| `world-land.json` (1,016,081 bytes) | `d304811dcab9eef6b1abc1454055813391c53e2b70dd5145ebccdd8654dac415` |
| `world-borders.json` (69,679 bytes) | `80cf8dbb825905920461558d64dd72e6b8aaf8250be230eb562ae921258f28ec` |
