# The demo's ground

`world-tiles.demo.pmtiles` is what the demo's world map draws its streets, water and
buildings from. The demo's eleven sites are invented; each is put on an ordinary building in a
real city so there is real ground to draw under it. Nothing at those spots is theirs.

- What: a PMTiles archive, 0.6 km round each site, zooms 7 to 15. Nothing under zoom 7: the
  demo's map is always the globe, which draws the far view from its own land. Only the layers
  the map draws are kept (earth, water, roads, buildings, places), so no shop or business names
  travel with the file.

  | Site | City | Centre of the cut |
  |---|---|---|
  | Fernhill HQ | Santa Rosa, California | 38.4153 N, 122.7431 W |
  | Fernhill Tacoma Mill | Tacoma, Washington | 47.2656 N, 122.4063 W |
  | Fernhill Montréal | Montreal, Quebec | 45.4995 N, 73.5574 W |
  | Fernhill Mexicali Plant | Mexicali, Baja California | 32.6225 N, 115.4017 W |
  | Fernhill St. Louis | St. Louis, Missouri | 38.6378 N, 90.2057 W |
  | Fernhill Valencia | Valencia, Spain | 39.4619 N, 0.3409 W |
  | Fernhill Curitiba | Curitiba, Brazil | 25.4489 S, 49.2265 W |
  | Fernhill Stuttgart | Stuttgart, Baden-Württemberg | 48.7291 N, 9.1087 E |
  | Fernhill Tulsa | Tulsa, Oklahoma | 36.1894 N, 95.8419 W |
  | Chicago Colo | Elk Grove Village, Illinois | 42.0033 N, 87.9716 W |
  | Texas DR | Richardson, Texas | 32.9565 N, 96.7114 W |

- From: the Protomaps daily build of OpenStreetMap, build 20261219, with the buildings
  swapped for the Overture Maps Foundation's, release 2026-12-16.0. Cut on 2026-12-19 with
  `Web/worldtiles.py`'s `cut` round each site at 0.6 km, then cut down to the zooms and layers
  above, each layer kept byte for byte. Stuttgart and Tulsa were added on 2026-12-20 from the
  same build and the same Overture release: their tiles were cut the same way and put beside
  the nine's, whose tiles are as they were, and the whole file went through `demo-lab/tiles.py`'s
  `subset` again. A plain `python demo-lab/tiles.py` cuts all eleven afresh from the newest build.
- How a site's building is picked: an ordinary commercial or industrial building of the cut,
  never a home, a school, a church or a hospital. For Stuttgart and Tulsa: the build's land use
  (kept out of this file) says the ground under it is commercial (Stuttgart, an office block of
  about 11 m in a business park) or industrial (Tulsa, a one-storey shed of about 6 m), no point
  of interest stands in its outline, and the site's point is the middle of its outline, its
  building's box (`foot_*`) the smallest box round that outline.
- Licence: the data is (c) OpenStreetMap contributors, under the Open Database License
  (ODbL), https://www.openstreetmap.org/copyright. The buildings are the Overture Maps
  Foundation's: ODbL where they came from OpenStreetMap and CDLA Permissive 2.0 elsewhere,
  https://overturemaps.org/. The world map credits both on screen.

A real Atlas never uses this file: it is drawn only while the bundled demo map is on show.
Set `ATLAS_WORLD_TILES` to a file cut round your own sites.
