# Brand

The **Day Dial**: 24 hour segments around a ring, the hours already passed lit in cyan and
brighter toward "now", which is a glowing node. The logo always shows 4 PM (16 of 24 hours lit).

| File               | Use                                                                   |
| ------------------ | --------------------------------------------------------------------- |
| `logo.svg`         | The app tile with the segmented dial: 32 px and larger                |
| `favicon.svg`      | One continuous ring for 16–32 px (also `apps/web/public/favicon.svg`) |
| `icon-512.png`     | Raster tile for installers and stores (Phase 7)                       |
| `generate-logo.py` | Regenerates both SVGs (`python3 generate-logo.py`)                    |

In the app the mark is drawn by `DayDial` in `apps/web/src/components/BrandMark.tsx`, which can
show any hour: the sign-in screen's large dial shows the current hour in Manila.

Colours are the specification's palette only: tile `#182A40` → `#0B1220`, lit segments `#65D9FF`,
node `#F3F7FC`. Keep clear space of a quarter of the tile around it; don't recolour, rotate or
outline it.
