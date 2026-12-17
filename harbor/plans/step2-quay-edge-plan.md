# Harbor realism step 2 — quay edge

Plan only. No feature code until this is approved. Branch is local; it is not pushed.

Base is `origin/main` at `e3bdef3` (PR #54, merged). `harbor/kit/` is on main. It is not still on `cursor/harbor-instancing-kit-dc77`.

One scene unit is 15.79 ft, about 4.81 m. 15 m is 3.12 units. 25 m is 5.20 units.

## (a) What exists today

`harbor.html` is the exhibit page. The scene is not inline. Line 342 loads `harbor/main.js`. The visible quay edge is built there.

Quay slab, `harbor/main.js` 2650–2706. `quay` is a `PlaneGeometry(22, 6)` at `(0, 0.04, 2.4)`, so x is −11..11 and the water edge (uv.y = 0) is z ≈ 5.4. `quayMat` is a flat stone color, grain, seam lines, and a static damp strip in the last 7% against the wall. No swell.

Seawall, `harbor/main.js` 2714–2764. `SEAWALL_Z` is `WATER_WALL_Z` (5.42). Face is a box 22 × ~0.98 × 0.22 from y = −0.22 (waterline) to y = 0.76. Wet course, coping, and underwater toe are separate boxes on flat `MeshStandardMaterial`s (`seawallFaceMat` 0x4a5160, cap 0x6a7180, wet 0x1c2430). Graffiti bands sit on both faces (2766–3394) and stay.

Water, `harbor/water.js`. `WATER_Y` −0.38, `WATER_NEAR_Z` 5.92, `WATER_AMP` 0.045. Wall foam is in that shader (`lineFoam` / `crestFoam`). Fleet owns this file.

Furniture already on the promenade, `harbor/main.js` 3397–3592. 36 bollards (`FURN_COUNT`) and 18 posts, one `ShaderMaterial` photo card (`furnMat` / `quayPostMat`), z about 4.4–4.95, not on the coping. The kit retile adopts both (`harbor/kit/install.js` 99–100) under budget keys `iron` (48) and `pole` (24). Contact discs for that row are `ironContact` via `makeContactMesh` (4172–4214).

Basin hardware, `harbor/batch.js` `installBasinClutter`. BatchedMesh, visual plus a few static boxes. 13 horn cleats every 1.6 units on the coping (497–505), mooring rings on the even ones, 6 fenders (506–521), 6 bitts, 2 crate piles. Cleat spacing is about 7.7 m, tighter than this step. No timber pilings. The word “pile” there is a crate stack.

Boats, `harbor/craft.js`. Three hulls, cannon boxes on the existing buoyancy path. Homes: `quay-skiff` (−7.55, 12.35, yaw 0.42, length 2.15), `harbor-launch` (4.85, 16.85, yaw −0.55, length 3.5), `basin-tender` (−3.65, 19.15, yaw 1.12, length 1.58). Each already has a two-segment painter to its own buoy (`harborSpan`, 761–769). `window.__harborCraft.pose()` returns id and world x, y, z of the mesh origin. It does not return yaw or a bow point. Each frame `harborPoseCraft` writes `waterMat.uniforms.uHull0/1/2` as `(worldX, worldZ, yaw, 1)` and `uHullExt*` as `(halfLength, halfBeam, transom, margin)`. Note `.y` on `uHull*` is Z, not height.

Colliders, `harbor/physics.js` 102–173. One quay slab (`quayDeckBody`, top y 0.04) and one low seawall lip at z = 5.47. No per-bollard edge bodies. Buoyancy is `buoyancyApplyForces`. Boats use `entry.moor` plus `entry.craft`.

Kit, `harbor/kit/`:

- `scatter` / `scatterRects` — seeded, default yaw ±3.5°, scale ±4%, never negative. `hash01` is the shared hash.
- `buildInstances` — one `InstancedMesh` per 8-unit tile, bounds recomputed, `instanceColor` plus `aKit` `(atlasTile, wear, roughnessOffset, seed)`. Wear is stronger low and toward +Z.
- `getMaterial` / `createKitMaterial` / `bindKitProgram` — paintedSteel, galvanized, rust, rubber, weatheredWood, crateWood. One program, cache key `harbor-kit-v1`.
- `createLod` — tiny hidden past 10; small solid to 8, dither 8–18, hidden after; large kept to 48. `castShadow` only when size is large. No shadow map is on.
- `takeBudget` — phone is 45% (`resolveProfile`: width under 720 or coarse pointer). Unknown keys are uncapped. Heroes first.
- Current keys: crate 28, can 16, hydrant 12, bench 16, drain 24, pole 24, iron 48, dumpster 8, bag 10, litter 12, cardboard 12, weed 12, pit 12, planter 10. Phone is `Math.round(n * 0.45)`, at least 1.
- `?kit=0` / Shift+K swaps the kit. DPR for a narrow or coarse pointer is already capped at 1.5 in `harbor/perf.js` `pixelRatioFor`. Do not raise it.

`harbor/perf-baseline.mjs` and `harbor/perf-baseline.md` both exist. The script serves the repo, opens `harbor.html?bench=1`, and walks one fixed 5 s path after 24 warmup frames. Desktop 1280×800 DPR 1. Phone 390×844 DPR 1.5. Calls and triangles are path means and include mist and selective bloom. `textures` is Three’s texture count, not bytes.

## (b) Files and hunks

Add:

- `harbor/quay-edge.js` — `installQuayEdge(...)`. Placement, kit meshes, line update, kit on/off visibility. No second instancer. Imports only `buildInstances`, `getMaterial`, `createKitMaterial`, `bindKitProgram`, `setKitCols`, `createLod`, `takeBudget`, `resolveProfile`, `hash01` from `harbor/kit/`.

Change:

- `harbor/kit/budgets.js` — add keys only, in the desktop table (phone is derived):

  | key | desktop | phone |
  | --- | ---: | ---: |
  | piling | 16 | 7 |
  | moor | 8 | 4 |
  | cleat | 8 | 4 |
  | fender | 10 | 5 |
  | plank | 24 | 11 |
  | foam | 16 | 7 |

  Leave every existing number. Do not put edge bollards on `iron` or edge posts on `pole`. Those caps already belong to the promenade row.

- `harbor/main.js`, four small hunks, all outside the lanes below:
  1. Import next to line 19.
  2. After `installHarborCraft` returns (after 4241) and before the street-clutter block, call `installQuayEdge` with `scene`, `camera`, `renderer`, `waterMat`, `SEAWALL_Z`, `faceTop`, `faceBottom`, `WATER_Y`, `freezeMotion`, `seawallFace`, `seawallCap`, and the basin hide hook. Do not rebuild those meshes here.
  3. In `tick`, immediately after `harborCraft.update(t)` (4526), call `quayEdge.update(t)`. Hull uniforms are fresh then. Do not move the `uLampA` / `uLampB` writes.
  4. Shot cameras after the `batchdeck` block (4696–4700): `edge`, `edge-close`, `edge-line`.

- `harbor/batch.js` — inside `basinMakeBatch` (282–287), remember `id` on entries whose kind is `cleat`, `ring`, `fender-sausage`, or `fender-block`. Return `setEdgeHardwareVisible(show)` and store it on `window.__harborBatch`. `setVisibleAt` is on r170 `BatchedMesh`. Bitts, crate piles, barrels, coils, and their static boxes stay. No new bodies.

Do not edit:

- `harbor.html`. Exhibit chrome stays. That is the style block, `body.exhibit`, `.layer`, `#props-actions`, the touch rules from line 232, and the import map. The module script at line 342 stays the only entry.
- Veil façades: `buildingMat`, sheath load, `placeBuilding` (`main.js` roughly 649–1820).
- Fleet: `harbor/water.js`, `harbor/craft.js`, boat masses, `entry.moor`, buoy painters, the `uHull*` writers.
- Lamp: lantern build (`main.js` ~3594–4110), lantern lights in `tick`, `harbor/post.js`, `harbor/kit/night.js`, fog, bloom, `harbor/perf.js`.
- Studio street ground: `STREET_W` (1.65 at line 264), `asphaltMat`, `addRoad` / `addSidewalk` / `addCurb`, street-atlas wiring (~1397–1565).
- Prop step 3: no winch, crane, or hose. Do not touch draft PR #31 (`cursor/a04-district-massing-ab3e`, open, not on main). Do not change sidewalk width or the quay walk.
- Promenade bollards, posts, `ironContact`, `quayMat` (the damp strip stays), graffiti, `quayDeckBody`, `seawallLip`, `buoyancyApplyForces`.
- Kit internals: `instances.js`, `lod.js`, `scatter.js`, and the shared `SHADE` in `materials.js`. A stone or chip program is a material-local `onBeforeCompile` passed through `bindKitProgram`, so the cache key stays `…|harbor-kit-v1` and other props keep one program.

`?kit=0` and Shift+K hide the edge group. `quay-edge.js` reads `window.__harborKit.on` in `update` (no edit to `install.js`). Hidden edge hardware turns the old cleats, rings, and fenders back on.

## (c) The five items

Placement uses `hash01` and `takeBudget`. Stride is fixed so the gap stays inside 15–25 m. `scatter`’s box fill will not hold a max gap, so this step does not call it for the row. Scale stays inside ±4% and positive, same contract as the kit. Sort by `|x|` before `takeBudget` so phone keeps the center.

Run x = −10, −6, −2, 2, 6, 10. Stride 4.0 units (19.2 m). Jitter ±0.35 units. Min gap 3.3 units (15.9 m), max 4.7 (22.6 m). Seed `0xE2D6E`. z for hardware is the coping, `SEAWALL_Z + 0.04`, y = `faceTop + 0.10`.

### 1. Pilings

15 piles, x from −10.15 to 10.15, stride 1.45 units (about 7.0 m), z = `SEAWALL_Z + 0.32` so they sit on the toe, clear of the boat boxes (boats live at z 12–19). `CylinderGeometry(0.07, 0.09, 1.85, 6)`, top tucked under the coping, foot below y = −1.0. `getMaterial('weatheredWood')`.

Per instance, from `hash01`: radius scale 0.92–1.08, height scale 0.90–1.12, lean ±1.5° on X and Z, tint 0.85–1.05, `aKit` wear left to `wearAt`. Yaw on a round pile does not read; lean does.

Grime band: a second mesh, short open cylinder at `WATER_Y`, same xz, wear forced to 1, tint `(0.35, 0.38, 0.32)`. Only for piles that survived the budget. Not a change to `SHADE`.

Contact AO: one disc per surviving pile, radius 0.16, `getMaterial('rubber')`, near-black `instanceColor`, on the toe at the pile. Not `makeContactMesh` (that one is unsplit and belongs to the promenade row).

Budget key `piling` (the piles only). LOD `large` (orbit camera is ~25 units away; small would drop them). `castShadow` follows the kit large rule. Rings: `small`. Discs: `tiny`.

### 2. Bollards and cleats

6 bollards and 6 cleats, one pair per station. Bollard on the coping. Cleat 0.28 units seaward of it. Yaw ±2° (`hash01` mapped into ±2°, not the kit default ±3.5°, and not the promenade wear yaw). Scale ±4%.

The 36 promenade bollards stay on their photo shader and on key `iron`. These six are new meshes.

Bollard: existing proportions, 8-sided cylinder, `createKitMaterial('paintedSteel', { map })`. Cleat: three boxes merged once (horns + stem), `createKitMaterial('galvanized', { map })` sharing that map. Map is a procedural 128×64 canvas, two columns, no text: intact paint, and paint with chips through to rust brown. `setKitCols(mat, 2)`. `aKit.x` picks the column from `hash01`, so neighbors differ. Kit wear still darkens low seaward vertices. No downloaded image.

Keys `moor` and `cleat`. LOD bollard `large`, cleat `small`.

### 3. Mooring lines

6 ribbons, not instanced. A unique cosh does not fit `buildInstances`, and a per-segment instancer updated every frame would be a second helper. One `BufferGeometry` ribbon each, 16 segments, 2 triangles per segment, `DynamicDrawUsage`. About 192 triangles total.

Sample `y = a * cosh(x / a)` in the vertical plane from cleat to target, then add lateral sway `0.04 * sin(2π * 0.1 * t + phase) * sin(π u)`.

Hull end, read only:

- Bow xz from `uHull*` after `harborCraft.update`: `x + sin(yaw) * halfLength * 0.92`, `z + cos(yaw) * halfLength * 0.92` (`uHull.y` is Z).
- Bow height `pose().y + 0.08`. `pose()` has no freeboard. This is the stand-in.
- Nearest surviving cleat: skiff → x −6, launch → x 6, tender → x −2, retarget if phone dropped that cleat.

Those three stay taut: sag just above `WATER_Y`. The other three cleats get a spare line whose far end is 1.2 units seaward and at `WATER_Y − 0.12`, so the belly is in the water. No cannon body, no force, no edit to the buoy painters.

Lines are not in the budget table and not in the LOD (six draws, always on). They hide with the kit toggle.

### 4. Planks, fenders, foam

Planks: 18 coping timbers, `getMaterial('weatheredWood')`, length 0.9–1.6 via `scale3`, gap from the hash, tint and wear per instance. Sit on top of the cap, y = `faceTop + 0.12`, not on the graffiti face. Key `plank`, LOD `small`. Phone keeps 11, center first. `quayMat` seam lines stay.

Fenders: 8, one geometry (squashed capsule), `getMaterial('rubber')`. `scale3` y 0.62–0.78 and xz 1.05–1.25, yaw ±2°, on the seaward face at y ≈ 0.42, z = `SEAWALL_Z + 0.25`. Replaces the visual of the 6 batched fenders while the edge is on. Key `fender`, LOD `small`.

Foam rings: one per surviving piling, torus 16 sides, kit material with `transparent: true`, `depthWrite: false`, opacity driven per frame, color `(0.55, 0.62, 0.68)`. Radial pulse `1 + 0.12 * sin(2π * 0.4 * t + seed)`, about 0.4 Hz, not the line sway. `renderOrder` after the water. Key `foam`, LOD `tiny`. The wall foam in `water.js` stays.

### 5. Triplanar quay stone

Swap `seawallFace.material` and `seawallCap.material` only. New `MeshStandardMaterial` (roughness 0.9, metalness 0.04). Its `onBeforeCompile` writes albedo from world-triplanar value noise, two octaves, no texture. Then `bindKitProgram`. The existing kit term supplies grime low (`kitLow`) and rust toward +Z (`kitSea`). Wet course and toe keep `seawallWetMat`. Graffiti meshes stay. No new draw on the wide path beyond the two materials that already draw. Cache key includes `quay-stone-v1` before `|harbor-kit-v1`, so cans and bollards do not pick up the triplanar chunk.

### Counts, LOD, draws

| mesh | desktop kept | phone kept | LOD | tiles in a full-edge view |
| --- | ---: | ---: | --- | ---: |
| piling | 15 | 7 | large, to 48 | ~4 |
| grime ring | 15 | 7 | small, 8 / 18 | ~4 |
| contact disc | 15 | 7 | tiny, to 10 | ~4 |
| mooring bollard | 6 | 4 | large | ~2 |
| cleat | 6 | 4 | small | ~2 |
| fender | 8 | 5 | small | ~3 |
| plank | 18 | 11 | small | ~4 |
| foam ring | 15 | 7 | tiny | ~4 |
| line ribbon | 6 | 6, or fewer if that cleat was cut | none | 6 draws |

Wide orbit (~25 units) shows large piles, large bollards, and the 6 lines. Small and tiny drop. That is about +12 draws. A camera on the coping shows the rest, about +27 instanced draws. Triangles added are a few thousand (6-sided piles, boxes, ribbons).

Colliders: none added. Lip and slab stay. Lines and foam do not collide. Buoyancy and the three boat bodies stay as they are.

Assets: procedural canvas only. No download, no trademark, no lettering. Nothing to license-check unless a later change brings in a photo.

## (d) Perf baseline

Both files exist. Ran `node harbor/perf-baseline.mjs` on this machine against `e3bdef3` with the kit on (`?bench=1`). GPU: ANGLE (Mesa, llvmpipe, LLVM 20.1.2), OpenGL 4.5. FPS is software-relative.

| | Desktop 1280×800 DPR 1 | Phone 390 wide (390×844 DPR 1.5) |
| --- | ---: | ---: |
| Buffer | 1280×800 | 585×1266 |
| FPS | 3.3 | 5.5 |
| Frames / elapsed | 17 / 5126 ms | 28 / 5056 ms |
| Draw calls (mean) | 450 | 275 |
| Draw calls (min–max) | 318–516 | 213–330 |
| Triangles (mean) | 187,918 | 158,430 |
| Triangles (min–max) | 163,224–201,366 | 147,596–168,272 |
| Geometries | 206 | 167 |
| Textures (count) | 70 | 69 |
| JS heap | 33.2 MB | 39.1 MB |
| pixelRatio | 1 | 1.5 |

The checked-in “after kit” row in `harbor/perf-baseline.md` is 3.5 fps / 446 calls / 187,006 tris / 70 textures and 5.3 / 277 / 158,547 / 69. This run matches within llvmpipe noise (17 frames vs 18).

Texture memory in bytes is not what the probe records. `renderer.info.memory.textures` is a count. Step 2 must not add a photo atlas. The only new image is the 128×64 chip canvas: 32 KB RGBA8, about 43 KB with mipmaps. Texture count target is 71 / 70.

Exhibit caps in `harbor/perf.js` stay 560 calls and 250,000 triangles. Do not edit them.

Target after step 2, same script, same path, same machine:

| | Desktop | Phone 390 wide |
| --- | ---: | ---: |
| FPS | ≥ 2.9 | ≥ 5.0 |
| Calls (mean) | ≤ 490 | ≤ 310 |
| Triangles (mean) | ≤ 200,000 | ≤ 170,000 |
| Textures (count) | ≤ 71 | ≤ 70 |
| pixelRatio | 1 | 1.5 |

A miss on FPS of about 0.2 is noise. A miss on calls or triangles is a real fail. Phone pixelRatio must stay 1.5.

## (e) Screenshots

Headless Chrome, exhibit default (no `?hud=1`, no H). Chrome must not show the top bar, hero, or `#props-actions`.

| shot | query | camera | what it has to show |
| --- | --- | --- | --- |
| wide | `?still=1&shot=edge` | `(0, 1.55, 9.4)` target `(0, 0.35, 5.5)` | piles, stone face, rust on the seaward side, grime at the water, three taut lines and one slack belly |
| close | `?still=1&shot=edge-close` | `(2.4, 0.95, 6.7)` target `(3.2, 0.5, 5.45)` | one bollard, one cleat, chip vs paint, one squashed fender, two planks, contact disc |
| line | `?shot=edge-line` (motion on) | `(-5.4, 1.35, 9.6)` target `(-6.6, 0.05, 11.2)` | skiff bow end of the warp, sway visible across two frames a few seconds apart |
| foam | `?shot=edge-close` without `still` | same as close | ring scale changing; wall foam in the water shader still there |

Each of wide and close at 1280×800 DPR 1 and at 390×844 DPR 1.5 (buffer 585×1266). Line and foam at 1280 only. That is six stills plus two motion frames.

Also shoot `?kit=0&still=1&shot=edge` at 1280 once. Edge meshes hidden, batched cleats and fenders visible again, promenade and buildings unchanged.

## (f) Risks and open questions

1. Bow height is `pose().y + 0.08` because Fleet does not publish a bow point, and this step cannot edit `craft.js`. If that misses the stem, the line ends in the water beside the boat. Question: may a later Fleet change add bow world position to `pose()`, with no motion change?
2. Each boat already has a buoy painter. These warps are a second rope. They are not a replacement. Question: is the double rope acceptable, or should the quay line be the only one on the skiff?
3. `setVisibleAt` on the cleat/ring/fender batch ids is how `?kit=0` restores today’s hardware. If that toggle is not worth the batch hunk, the alternative is to stop creating those instances and accept that kit-off loses them.
4. Phone cuts piles to 7, bollards to 4, cleats to 4, planks to 11. The edge will look gapped on a 390-wide window. Center-first is the proposed cut. Question: keep all 6 stations on phone even though that breaks the 45% rule for `moor` and `cleat`?
5. Spare lines and foam are transparent over a shader water surface. Sort errors are likely at a grazing angle. `depthWrite: false` and a late `renderOrder` are the mitigation. No water-shader edit.
6. Planks on the coping can z-fight the cap or the graffiti. The 2 cm lift is the mitigation. If they still fight, drop planks to the landward lip of the cap rather than moving graffiti.
7. Large piles set `castShadow`. There is still no shadow map. Do not turn one on in this step (Lamp).
8. PR #31 is an open draft and is not the street this plan builds against. Main is still `STREET_W` 1.65. A later merge that moves the seawall will orphan these z constants. Question: freeze the edge to today’s `SEAWALL_Z`, or wait until #31 lands?
9. Bitts on the promenade (6, with static boxes) stay. They are not the new cleats and they are not step-3 machinery. They will read next to the new coping bollards. Question: hide them in this step, or leave them for step 3?
10. The shared kit rust term is mild (`kitWear * kitSea * kitLow * 0.5`). Stone rust and the chip column may be too subtle at night under exposure 0.98. Fix by the stone-only noise and the chip atlas, not by editing `SHADE`.
