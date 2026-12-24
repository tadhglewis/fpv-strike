# Euroa survey

These scripts turn open map data for a 2048 m square of farmland near Euroa, Victoria, into the files the `euroa` map loads:
`public/euroa/survey.bin`, `ground.jpg`, `region.jpg` and `src/euroa-data.ts`.
You only need them to rebuild those files. The game does not run them.

The map holds land, water, roads and trees only. It has no building data, and small bright spots that do not match the paddock around them are filled in the ground photo.

## Sources

| Used for | Source | Real resolution | Terms |
| --- | --- | --- | --- |
| Shape of the land | [Geoscience Australia DEM-H, SRTM 1 second](https://pid.geoscience.gov.au/dataset/ga/71498) | about 30 m | © Commonwealth of Australia (Geoscience Australia) 2024, CC BY 4.0 |
| Exact heights | Vicmap Elevation contours, layer `el_contour` | 10 m contour interval | © State of Victoria (Department of Transport and Planning), CC BY 4.0 |
| Creeks, farm dams, roads | Vicmap Hydro and Vicmap Transport | centre lines and outlines | © State of Victoria (Department of Transport and Planning), CC BY 4.0 |
| Ground and horizon colour | Copernicus Sentinel-2 L2A, tile 55HCV, median of 27 Dec 2025, 6, 24 and 26 Jan 2026, 20 Feb 2026 | 10 m | [Free and open use with credit](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice) |
| Trees | [Meta and WRI canopy height map v1](https://registry.opendata.aws/dataforgood-fb-forests/) | about 1 m | CC BY 4.0 |

Credit to show in the game:

> Euroa map: © State of Victoria (Department of Transport and Planning) and © Commonwealth of Australia (Geoscience Australia) 2024, CC BY 4.0. Contains modified Copernicus Sentinel data 2025–2026. Canopy height: Meta and World Resources Institute, CC BY 4.0. Data changed for the game.

Finer data exists but is not open: the 1 m Vicmap lidar is marked "Licensed", Vicmap aerial photos need a paid licence, and the open 5 m lidar from Geoscience Australia has no data here.

## Measured and estimated

- Heights pass within about 1.1 m rms of the contours. Between contours they follow DEM-H, so small bumps are missing.
- Creek channels are 0.6 m deep by guess. Dam water levels, banks and road widths are guesses too.
- Tree positions come from tops in the canopy height map. That map is itself a model's reading of satellite images, so heights are rough.
  A few trees it missed were added from single dark pixels in the Sentinel-2 image, with guessed heights.
- The ground photo has 10 m of real detail. Tree crowns are drawn back at 1 m from the canopy map, the road and dams from their mapped lines, and the fine grain is noise.

## Rebuild

Work in an empty folder outside the repository, on a Mac (the scripts use `sips`), with `REPO` set to this repository.
World metres are UTM 55S, origin 382960 E, 5927140 N. Heights are metres above sea level minus 160.

```bash
node $REPO/tools/euroa/fetch.mjs
node $REPO/tools/euroa/bake.mjs $REPO/public/euroa
node $REPO/tools/euroa/features.mjs $REPO/src/euroa-data.ts
```

The town map (`public/home`, `src/home-data.ts`) comes from the same scripts with another centre. Set `ORIGIN` to its UTM 55S easting and northing.
It also needs `address.json` and `parcel.json` from Vicmap, and buildings and streets from OpenStreetMap (ODbL) as `osm.json`. `town.mjs` treats the building nearest the centre as the house.

```bash
export ORIGIN=easting,northing
node $REPO/tools/euroa/fetch.mjs
node $REPO/tools/euroa/bake.mjs $REPO/public/home
node $REPO/tools/euroa/town.mjs $REPO/src/home-data.ts
```

`survey.bin` is gzipped: a four-number header, then heights, the wider region, trees and ground cover. `src/survey.ts` reads it.
