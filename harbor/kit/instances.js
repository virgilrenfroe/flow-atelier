/**
 * Tile-split InstancedMeshes. Each tile has its own bounds so the frustum
 * can drop it. instanceColor is the tint. aKit is the packed vec4.
 */
import * as THREE from 'three';
import { kitFadeUniform } from './materials.js';
import { hash01 } from './scatter.js';
import { takeBudget } from './budgets.js';

const dummy = new THREE.Object3D();
const color = new THREE.Color();
const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scl = new THREE.Vector3();

function ownGeometry(source) {
  const geo = new THREE.BufferGeometry();
  const names = Object.keys(source.attributes);
  for (let i = 0; i < names.length; i++) {
    geo.setAttribute(names[i], source.attributes[names[i]].clone());
  }
  if (source.index) geo.setIndex(source.index.clone());
  return geo;
}

function wearAt(x, y, z, seed) {
  const h = hash01(x + 2.3, z - 1.1);
  const seaward = Math.min(1, Math.max(0, (z + 2) / 10));
  const low = y < 0.45 ? 1 : 0.4;
  return Math.min(1, 0.2 + h * 0.35 + seaward * 0.28 * low + (seed || 0) * 0.05);
}

export function readInstances(mesh) {
  const out = [];
  const n = mesh.count | 0;
  for (let i = 0; i < n; i++) {
    mesh.getMatrixAt(i, dummy.matrix);
    dummy.matrix.decompose(pos, quat, scl);
    if (Math.abs(scl.x) < 0.02 && Math.abs(scl.y) < 0.02) continue;
    const euler = new THREE.Euler().setFromQuaternion(quat, 'YXZ');
    let tint = [1, 1, 1];
    if (mesh.instanceColor) {
      mesh.getColorAt(i, color);
      tint = [color.r, color.g, color.b];
    }
    out.push({
      x: pos.x, y: pos.y, z: pos.z,
      yaw: euler.y, tiltX: euler.x, tiltZ: euler.z,
      scale: 1,
      scale3: [scl.x, scl.y, scl.z],
      tint,
      seed: hash01(pos.x * 1.7, pos.z * 2.1),
    });
  }
  return out;
}

/**
 * items: { x, y, z, yaw, tiltX, tiltZ, scale, scale3, tint:[r,g,b], wear, rough, seed, atlas }
 * Tile size is in scene units (8 ≈ a block, ~38 m).
 */
export function buildInstances({
  geometry,
  material,
  items,
  tile = 8,
  name = 'kit',
  size = 'small',
  shadows = false,
  own = false,
}) {
  const buckets = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const key = Math.floor(it.x / tile) + ':' + Math.floor(it.z / tile);
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(it);
  }
  const group = new THREE.Group();
  group.name = name;
  const meshes = [];
  buckets.forEach((list, key) => {
    const geo = own ? ownGeometry(geometry) : geometry.clone();
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
    geo.setAttribute('aKit', attr);
    const mesh = new THREE.InstancedMesh(geo, material, list.length);
    mesh.name = name + '-' + key;
    mesh.count = list.length;
    mesh.castShadow = !!(shadows && size === 'large');
    mesh.receiveShadow = size !== 'tiny';
    mesh.frustumCulled = true;
    mesh.userData.kitSize = size;
    mesh.userData.kitFade = 1;
    mesh.onBeforeRender = () => {
      kitFadeUniform.value = mesh.userData.kitFade == null ? 1 : mesh.userData.kitFade;
    };
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.order = 'YXZ';
      dummy.rotation.set(it.tiltX || 0, it.yaw || 0, it.tiltZ || 0);
      if (it.scale3) dummy.scale.set(it.scale3[0], it.scale3[1], it.scale3[2]);
      else {
        const s = Math.abs(it.scale == null ? 1 : it.scale);
        dummy.scale.set(s, s, s);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (it.tint) color.setRGB(it.tint[0], it.tint[1], it.tint[2]);
      else color.setRGB(1, 1, 1);
      mesh.setColorAt(i, color);
      const tileHash = hash01(it.x, it.z);
      const wear = it.wear != null ? it.wear : wearAt(it.x, it.y, it.z, it.seed);
      attr.setXYZW(
        i,
        it.atlas != null ? it.atlas : tileHash,
        wear,
        it.rough != null ? it.rough : (tileHash - 0.5) * 0.1,
        it.seed != null ? it.seed : tileHash
      );
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    attr.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    group.add(mesh);
    meshes.push(mesh);
  });
  return { group, meshes };
}

/** Split an existing InstancedMesh into tile meshes. Source stays for edits. */
export function retileMesh(mesh, opts) {
  let items = readInstances(mesh);
  items.sort((a, b) => Math.abs(a.x) - Math.abs(b.x) || Math.abs(a.z) - Math.abs(b.z));
  if (opts.profile && opts.budgetKey) {
    items = takeBudget(items, () => opts.budgetKey, opts.profile, opts.used);
  }
  return buildInstances({
    geometry: mesh.geometry,
    material: opts.material || mesh.material,
    items,
    tile: opts.tile || 8,
    name: opts.name || ('kit-' + (mesh.name || opts.budgetKey || 'mesh')),
    size: opts.size || 'large',
    shadows: !!opts.shadows,
    own: true,
  });
}

export function releaseTile(mesh) {
  const geo = mesh.geometry;
  if (geo) geo.dispose();
  mesh.geometry = null;
}
