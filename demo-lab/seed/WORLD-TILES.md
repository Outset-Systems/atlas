# The demo's ground

`world-tiles.demo.pmtiles` is what the demo's world map draws its streets, water and
buildings from. The demo's three sites are invented; they are put in the middle of a real
city so there is real ground to draw under them. Nothing at those spots is theirs.

- What: a PMTiles archive, 0.8 km round 64.1466 N, 21.9426 W (central Reykjavik), zooms 0 to 15.
- From: the Protomaps daily build of OpenStreetMap, build 20261128, cut with
  `tools/cut-world-tiles.py`.
- Licence: the data is (c) OpenStreetMap contributors, under the Open Database License
  (ODbL), https://www.openstreetmap.org/copyright. The world map credits it on screen.

A real Atlas never uses this file: it is drawn only while the bundled demo map is on show.
Set `ATLAS_WORLD_TILES` to a file cut round your own sites.
