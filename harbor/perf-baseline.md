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

Same script, same path, kit on, quay-edge meshes included. GPU is still llvmpipe. `textures` is Three’s texture count. The only new image is the 128×64 paint/chip canvas.

| | Desktop 1280×800 DPR 1 | Phone 390×844 DPR 1.5 |
| --- | ---: | ---: |
| Drawing buffer | 1280×800 | 585×1266 |
| Average FPS | 3.9 | 5.4 |
| Frames / elapsed | 20 / 5115 ms | 27 / 5012 ms |
| Draw calls (mean) | 469 | 302 |
| Draw calls (min–max) | 342–546 | 233–358 |
| Triangles (mean) | 185,911 | 159,425 |
| Triangles (min–max) | 169,588–197,336 | 149,524–169,516 |
| Geometries | 238 | 188 |
| Textures | 71 | 70 |
| JS heap | 23.6 MB | 27.1 MB |
| pixelRatio | 1 | 1.5 |

Against the step-2 caps (desktop 490 calls / 200k tris / 71 textures / fps ≥ 2.9, phone 310 / 170k / 70 / fps ≥ 5.0, pixelRatio 1 and 1.5). Calls rose by about 19 desktop and 27 phone. Triangles stayed under the post-kit mean on desktop. Phone keeps all 6 mooring stations; piles, planks, fenders, and foam still follow the 45% table.
