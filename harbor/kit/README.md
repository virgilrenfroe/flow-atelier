# Harbor instancing kit

Shared by the Harbor lanes. Import from `harbor/kit/` in the page (the import map provides `three`). One scene unit is about 15.79 ft.

## Toggle

The kit is on by default.

- `?kit=0` (or `?kit=off`) starts on the previous meshes: street-clutter shader, unsplit bollards and posts, no night probe.
- Shift+K swaps kit on and off without a reload.
- `?wear2=0` and K still swap the wear pass (clumps, jitter, contact discs, iron wear). That toggle is independent.

`window.__harborKit` is `{ on, set, toggle, profile, counts, query, key }`.

## What a lane calls

```js
import { scatter, hash01 } from './scatter.js';
import { scatterRects } from './scatter.js';
import { buildInstances } from './instances.js';
import { getMaterial, createKitMaterial, bindKitProgram } from './materials.js';
import { takeBudget, resolveProfile, BUDGETS } from './budgets.js';
import { createLod } from './lod.js';
```

`scatter({ seed, count, bounds, y, mask })` returns stable transforms. Yaw stays inside ±3.5° and scale inside ±4%, always positive. `scatterRects` plants items on `{ x, z, hx, hz, top }` slabs.

`buildInstances` splits one geometry into an InstancedMesh per 8-unit tile, recomputes bounds, and writes:

- `instanceColor` — tint
- `aKit` — `(atlasTile, wear, roughnessOffset, seed)`

Atlas tile comes from a hash of world XZ. The material also adds low-frequency world-XZ noise to albedo and roughness, so neighbors do not match. Wear is stronger low and toward +Z (seaward).

Tiles are frustum culled. Do not build one mesh for the whole district.

## Materials

`getMaterial(name)` for `paintedSteel`, `galvanized`, `rust`, `rubber`, `weatheredWood`, `crateWood`. They share one `onBeforeCompile` and the cache key `harbor-kit-v1`. A lane that needs the street atlas calls `createKitMaterial('paintedSteel', { map, roughness })` so the program still matches other mapped kit materials.

`bindKitProgram(existingMeshStandard)` chains onto a material that already has a compile hook (the iron wear materials do this). `uKitOn` is 0 while the kit is off, so the extra shading drops out.

ShaderMaterials (quay bollard and post cards) stay on their photo shader. The kit still tile-splits those meshes, copies their tint, and stores `aKit` for a later material swap.

## LOD

`createLod(camera)` then `lod.add(mesh)` for every tile. Call `lod.update()` once a frame. Band membership changes only after the camera moves 1 unit (about 5 m).

- `userData.kitSize = 'tiny'` — hidden past 10 units
- `'small'` — dithered fade between 8 and 18, hidden after that
- `'large'` — kept out to the orbit limit, and `castShadow` is set

The harbor has no shadow map yet. The flag is only on large items so a later lighting pass does not shadow cans and litter.

## Budgets

`harbor/kit/budgets.js` is the only table. Phone caps are 45% of desktop. `resolveProfile()` is phone when the viewport is under 720px or the pointer is coarse. `takeBudget(items, keyOf, profile, used)` keeps earlier items. Put heroes first. Pass the same `used` object to share one cap across meshes.

Current keys: `crate`, `can`, `hydrant`, `bench`, `drain` (manhole, inlet, grate), `pole` (quay posts; the four signal poles stay as a set), `iron` (bollard row), `window` (façade glass, sill, lintel, and room card share one cap), `tank`, `hvac`, `vent`, plus the smaller clutter kinds.

## Night probe

`harbor/kit/night.js` builds one PMREM from a dark blue-gray gradient and a handful of emissive lamp and window cards. It sets `scene.environment` at intensity 0.3, pins ACESFilmic and sRGB, and sets exposure to 0.98. It does not move lamps, fog, bloom, or the wet quay.

## Physics

Background crates from this kit have no bodies. The five quay crates keep their box colliders and their current spawn heights. `shouldSync(entry)` in `dynamic.js` writes a static body once and skips a dynamic body while cannon `sleepState` is sleeping. With the default wind on, those crates are woken every step, so the skip shows up when wind is off (N) or a body is left asleep.

Sidewalk tread is y 0.085. Curb lip is y 0.11. Kit crates sit on those tops.

## Phone

DPR is capped at 1.5 on a narrow or coarse pointer. One renderer. `webglcontextlost` is prevented and `webglcontextrestored` resizes it. The frame loop pauses while `document.hidden` and resumes on visibility. Reduced motion still freezes the district.
