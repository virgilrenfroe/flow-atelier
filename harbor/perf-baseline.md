# Harbor perf baseline

Measured before the shared instancing kit, on commit `321293f` plus the `?bench=1` probe (no scene change). The script is `harbor/perf-baseline.mjs`. Rerun from the repo root:

```
node harbor/perf-baseline.mjs
```

It serves the repo, opens `harbor.html?bench=1`, and walks one fixed camera path (the `PATH` export) for 5 seconds after a 24-frame warmup. Desktop is 1280×800 at deviceScaleFactor 1. Phone is 390×844 at deviceScaleFactor 1.5. Draw calls and triangles are the mean of `renderer.info` over that path, so they include the mist pass and selective bloom, not only the beauty draw. Geometries and textures are the counts Three has uploaded by the last frame. The portrait camera culls more, so the phone uploads fewer of them. Heap is `performance.memory.usedJSHeapSize` on that last frame.

GPU for this run: ANGLE (Mesa, llvmpipe, LLVM 20.1.2), OpenGL 4.5. Frames are software-rendered. Later lanes should compare on the same machine, or treat FPS as a relative number.

## Before the kit

| | Desktop 1280×800 DPR 1 | Phone 390×844 DPR 1.5 |
| --- | ---: | ---: |
| Drawing buffer | 1280×800 | 585×1266 |
| Average FPS | 3.5 | 5.3 |
| Frames / elapsed | 18 / 5123 ms | 27 / 5072 ms |
| Draw calls (mean) | 405 | 283 |
| Draw calls (min–max) | 332–476 | 233–330 |
| Triangles (mean) | 201,404 | 180,639 |
| Triangles (min–max) | 187,304–218,170 | 174,444–189,188 |
| Geometries | 165 | 149 |
| Textures | 73 | 72 |
| JS heap | 28.9 MB | 22.6 MB |

## After the kit

Same script, same path, default `?bench=1` (kit on). GPU is still llvmpipe.

| | Desktop 1280×800 DPR 1 | Phone 390×844 DPR 1.5 |
| --- | ---: | ---: |
| Drawing buffer | 1280×800 | 585×1266 |
| Average FPS | 3.5 | 5.3 |
| Frames / elapsed | 18 / 5072 ms | 27 / 5092 ms |
| Draw calls (mean) | 446 | 277 |
| Draw calls (min–max) | 354–516 | 213–336 |
| Triangles (mean) | 187,006 | 158,547 |
| Triangles (min–max) | 171,712–201,366 | 146,744–168,512 |
| Geometries | 206 | 167 |
| Textures | 70 | 69 |
| JS heap | 25.5 MB | 26.4 MB |

Desktop calls rose by about 40 because props are split into tiles, and this path sees most of those tiles. Triangles fell (about 14k desktop, 22k phone) because off-screen tiles drop out. Phone calls are slightly under the baseline. FPS did not move on this software GPU. The phone profile also caps instance counts at 45% of the desktop table, which is part of the triangle drop.

## After quay edge (step 2)

Same script, same path, kit on, after the granite regrade. GPU is still llvmpipe. One 1024 atlas (512 on phone). Texture count is +1.

| | Desktop 1280×800 DPR 1 | Phone 390×844 DPR 1.5 |
| --- | ---: | ---: |
| Drawing buffer | 1280×800 | 585×1266 |
| Average FPS | 3.1 | 4.2 |
| Frames / elapsed | 16 / 5103 ms | 21 / 5057 ms |
| Draw calls (mean) | 488 | 312 |
| Draw calls (min–max) | 430–548 | 247–368 |
| Triangles (mean) | 190,118 | 163,072 |
| Triangles (min–max) | 183,252–196,848 | 153,196–173,172 |
| Geometries | 240 | 186 |
| Textures | 71 | 70 |
| JS heap | 41.5 MB | 43.5 MB |
| pixelRatio | 1 | 1.5 |

Desktop is inside the step-2 caps (≤490 calls, ≤200k tris, ≤71 textures, fps ≥2.9, pixelRatio 1). Phone triangles, textures, and pixelRatio are inside (≤170k / 70 / 1.5). Phone fps is 4.2 against a floor of 5.0, and the phone call mean is 312 against a cap of 310. Caps were not edited. Phone keeps all 6 mooring stations.
