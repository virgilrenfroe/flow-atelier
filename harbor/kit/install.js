/**
 * Wires the kit into the harbor that already exists.
 * Background crates are instanced and have no cannon bodies.
 * Physics crates stay on their box colliders in physics.js.
 * Quay deck, boats, basin, facades, and lamp placement are not touched.
 */
import * as THREE from 'three';
import { CM, chamferGeometry } from '../../noctuary/prop-wear2.js';
import { onWear2 } from '../../noctuary/prop-wear2.js';
import { budgetFor, resolveProfile } from './budgets.js';
import { scatterRects } from './scatter.js';
import { createKitMaterial, getMaterial, kitFadeUniform, kitOnUniform } from './materials.js';
import { retileMesh, buildInstances, releaseTile } from './instances.js';
import { createLod } from './lod.js';
import { createNightEnvironment } from './night.js';

const CRATE_H = 0.22;

export function installHarborKit({
  renderer, scene, camera, enabled, pavementCols, avoid,
  bollards, posts, signals, mountClutter,
}) {
  const profile = resolveProfile();
  const lod = createLod(camera);
  const opaque = createKitMaterial('clutter', {
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.06,
    emissive: 0xffffff,
    emissiveIntensity: 0.16,
    side: THREE.DoubleSide,
  });
  const decal = createKitMaterial('clutterDecal', {
    color: 0xffffff,
    roughness: 0.8,
    metalness: 0.02,
    emissive: 0xffffff,
    emissiveIntensity: 0.12,
    side: THREE.DoubleSide,
    alphaTest: 0.28,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const streetClutter = mountClutter({
    enabled: !!enabled,
    profile,
    opaque,
    decal,
    lod,
  });
  const night = createNightEnvironment(renderer);
  const adopted = [];
  let on = !!enabled;
  kitOnUniform.value = on ? 1 : 0;

  function adopt(mesh, opts) {
    if (!mesh || !mesh.count) return;
    const anchor = new THREE.Group();
    anchor.name = 'kit-' + opts.name;
    scene.add(anchor);
    let built = null;
    function rebuild() {
      if (built) {
        for (let i = 0; i < built.meshes.length; i++) {
          lod.remove(built.meshes[i]);
          releaseTile(built.meshes[i]);
        }
        anchor.remove(built.group);
      }
      built = retileMesh(mesh, {
        name: opts.name,
        budgetKey: opts.budgetKey,
        profile: opts.budgetKey ? profile : null,
        used: opts.used,
        size: opts.size || 'large',
        shadows: !!opts.shadows,
        tile: 8,
      });
      anchor.add(built.group);
      for (let i = 0; i < built.meshes.length; i++) lod.add(built.meshes[i]);
      anchor.visible = on;
      mesh.visible = !on;
    }
    rebuild();
    adopted.push({ rebuild, anchor, mesh });
  }

  const poleUse = {};
  if (signals) {
    for (let i = 0; i < signals.length; i++) {
      adopt(signals[i].mesh, {
        name: signals[i].name,
        size: 'large',
        shadows: true,
      });
    }
  }
  adopt(posts, { name: 'posts', budgetKey: 'pole', used: poleUse, size: 'large', shadows: true });
  adopt(bollards, { name: 'bollards', budgetKey: 'iron', size: 'large', shadows: true });

  const rects = [];
  for (let i = 0; i < pavementCols.length; i++) {
    const p = pavementCols[i];
    const thin = Math.min(p.hx, p.hz);
    if (p.top < 0.08 || p.top > 0.115) continue;
    if (thin >= 0.7 || thin < 0.03) continue;
    if (p.z > 3.45 && p.z < 5.35) continue;
    rects.push(p);
  }
  const crateCap = budgetFor(profile).crate;
  const placed = scatterRects({
    seed: 0xC7A7E,
    rects,
    count: crateCap,
    avoid,
    yLift: CRATE_H * 0.5,
    minGap: 0.62,
  });
  const crateGeo = chamferGeometry(0.26, CRATE_H, 0.24, 1.4 * CM);
  const crates = buildInstances({
    geometry: crateGeo,
    material: getMaterial('crateWood'),
    items: placed.map((p) => ({
      x: p.x, y: p.y, z: p.z,
      yaw: p.yaw, tiltX: 0, tiltZ: 0,
      scale: p.scale,
      seed: p.seed,
      tint: [0.72 + p.seed * 0.22, 0.64 + (1 - p.seed) * 0.12, 0.5],
    })),
    name: 'kit-crates',
    size: 'small',
    shadows: false,
    tile: 8,
  });
  crates.group.visible = on;
  scene.add(crates.group);
  for (let i = 0; i < crates.meshes.length; i++) lod.add(crates.meshes[i]);

  if (night.texture) {
    scene.environment = on ? night.texture : null;
    scene.environmentIntensity = on ? night.intensity : 1;
  }
  night.apply(on);
  if (on) {
    scene.environment = night.texture;
    scene.environmentIntensity = night.intensity;
  }
  renderer.setRenderTarget(null);

  function setOn(next) {
    on = !!next;
    kitOnUniform.value = on ? 1 : 0;
    for (let i = 0; i < adopted.length; i++) {
      adopted[i].anchor.visible = on;
      adopted[i].mesh.visible = !on;
    }
    crates.group.visible = on;
    if (streetClutter && streetClutter.setKit) streetClutter.setKit(on);
    if (on) {
      scene.environment = night.texture;
      scene.environmentIntensity = night.intensity;
    } else {
      scene.environment = null;
      scene.environmentIntensity = 1;
    }
    night.apply(on);
    lod.invalidate();
    lod.update();
    return on;
  }

  onWear2(() => {
    for (let i = 0; i < adopted.length; i++) adopted[i].rebuild();
    lod.invalidate();
  });

  const api = {
    profile,
    get on() { return on; },
    set: setOn,
    toggle() { return setOn(!on); },
    update() { if (on) lod.update(); },
    counts: { crates: placed.length, tiles: crates.meshes.length },
    query: '?kit=0',
    key: 'Shift+K',
  };
  // Meshes that share a kit program but are not tiles (quay bollard bodies,
  // strand posts) must reset the fade uniform or they inherit a dither.
  scene.traverse((obj) => {
    const mat = obj.material;
    if (!mat || !mat.userData || !mat.userData.kitBound || obj.userData.kitFadeBound) return;
    obj.userData.kitFadeBound = true;
    const prev = obj.onBeforeRender;
    obj.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
      if (prev) prev.call(this, renderer, scene, camera, geometry, material, group);
      kitFadeUniform.value = this.userData.kitFade == null ? 1 : this.userData.kitFade;
    };
  });

  window.__harborKit = api;
  if (streetClutter && streetClutter.setKit) streetClutter.setKit(on);
  lod.invalidate();
  lod.update();
  return api;
}
