/**
 * Quay-edge lane. Pilings, coping hardware, warps, planks, fenders,
 * foam rings, and triplanar stone. Uses harbor/kit only.
 * Visual. No colliders. Fleet's buoy painters stay.
 *
 * Follow-up for Fleet: window.__harborCraft.pose() has no bow point.
 * The hull end uses pose().y + 0.08 until that exists. craft.js is not edited.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash01 } from './kit/scatter.js';
import { buildInstances } from './kit/instances.js';
import { createKitMaterial, getMaterial, bindKitProgram, setKitCols } from './kit/materials.js';
import { createLod } from './kit/lod.js';
import { takeBudget, resolveProfile } from './kit/budgets.js';

const DEG2 = 2 * Math.PI / 180;
const DEG15 = 1.5 * Math.PI / 180;
const STATIONS = [-10, -6, -2, 2, 6, 10];
const BOAT_BASE = { 'quay-skiff': -6, 'harbor-launch': 6, 'basin-tender': -2 };

const dummy = new THREE.Object3D();
const lateral = new THREE.Vector3();

function keep(items, key, profile) {
  items.sort((a, b) => Math.abs(a.x) - Math.abs(b.x) || a.x - b.x);
  return takeBudget(items, () => key, profile);
}

function unitScale(x, salt) {
  return Math.abs(1 + (hash01(x, salt) - 0.5) * 0.08);
}

function yaw2(x, salt) {
  return (hash01(x, salt) - 0.5) * 2 * DEG2;
}

function chipTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = '#9aa3ae';
  g.fillRect(0, 0, 128, 64);
  for (let i = 0; i < 48; i++) {
    const x = (i * 19) % 64;
    const y = (i * 29) % 64;
    g.fillStyle = i % 2 ? '#8b949e' : '#aeb6c0';
    g.fillRect(x, y, 4, 2);
    g.fillRect(64 + x, y, 4, 2);
  }
  g.fillStyle = '#8a3d22';
  const chips = [
    [70, 6, 16, 11], [102, 14, 18, 13], [78, 30, 24, 12],
    [110, 34, 12, 18], [88, 48, 20, 12], [68, 44, 10, 14],
  ];
  for (let i = 0; i < chips.length; i++) {
    const r = chips[i];
    g.fillRect(r[0], r[1], r[2], r[3]);
  }
  g.strokeStyle = '#5a4034';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(66, 2);
  g.lineTo(124, 60);
  g.moveTo(96, 0);
  g.lineTo(108, 64);
  g.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function cleatGeometry() {
  const stem = new THREE.BoxGeometry(0.07, 0.12, 0.07);
  stem.translate(0, 0.06, 0);
  const hornA = new THREE.BoxGeometry(0.18, 0.035, 0.045);
  hornA.translate(0, 0.125, 0.045);
  const hornB = new THREE.BoxGeometry(0.18, 0.035, 0.045);
  hornB.translate(0, 0.125, -0.045);
  const geo = mergeGeometries([stem, hornA, hornB], false);
  stem.dispose();
  hornA.dispose();
  hornB.dispose();
  return geo;
}

const STONE_FUNCS = /* glsl */`
float stoneHash(vec3 p) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
}
float stoneValue(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = stoneHash(i);
  float n100 = stoneHash(i + vec3(1.0, 0.0, 0.0));
  float n010 = stoneHash(i + vec3(0.0, 1.0, 0.0));
  float n110 = stoneHash(i + vec3(1.0, 1.0, 0.0));
  float n001 = stoneHash(i + vec3(0.0, 0.0, 1.0));
  float n101 = stoneHash(i + vec3(1.0, 0.0, 1.0));
  float n011 = stoneHash(i + vec3(0.0, 1.0, 1.0));
  float n111 = stoneHash(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}
`;
const STONE_BODY = /* glsl */`
vec3 stoneBw = abs(normalize(vStoneN));
stoneBw /= stoneBw.x + stoneBw.y + stoneBw.z + 1e-4;
float stoneA = stoneValue(vStoneW.yzx * 1.7) * stoneBw.x
  + stoneValue(vStoneW.xzy * 1.7) * stoneBw.y
  + stoneValue(vStoneW.xyz * 1.7) * stoneBw.z;
float stoneB = stoneValue(vStoneW.yzx * 4.3) * stoneBw.x
  + stoneValue(vStoneW.xzy * 4.3) * stoneBw.y
  + stoneValue(vStoneW.xyz * 4.3) * stoneBw.z;
float stoneN = stoneA * 0.65 + stoneB * 0.35;
vec3 stoneCol = mix(vec3(0.22, 0.24, 0.28), vec3(0.10, 0.11, 0.13), stoneN);
stoneCol *= mix(0.84, 1.06, stoneB);
diffuseColor.rgb = stoneCol;
`;

function bindStone(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 vStoneW;\nvarying vec3 vStoneN;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n' +
      'vStoneW = (modelMatrix * vec4(position, 1.0)).xyz;\n' +
      'vStoneN = normalize(mat3(modelMatrix) * normal);'
    );
    shader.fragmentShader = 'varying vec3 vStoneW;\nvarying vec3 vStoneN;\n' + STONE_FUNCS + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n' + STONE_BODY
    );
  };
  mat.customProgramCacheKey = function quayStoneKey() { return 'quay-stone-v1'; };
  bindKitProgram(mat);
}

function stampAKit(geo, wear) {
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    arr[i * 4] = 0;
    arr[i * 4 + 1] = wear;
    arr[i * 4 + 2] = 0.04;
    arr[i * 4 + 3] = 0.5;
  }
  geo.setAttribute('aKit', new THREE.BufferAttribute(arr, 4));
}

function addBuilt(root, lod, built) {
  root.add(built.group);
  for (let i = 0; i < built.meshes.length; i++) lod.add(built.meshes[i]);
  return built;
}

function kitIsOn() {
  const kit = window.__harborKit;
  if (kit && typeof kit.on === 'boolean') return kit.on;
  const q = new URLSearchParams(location.search).get('kit');
  return q !== '0' && q !== 'off';
}

const lineMaterial = new THREE.MeshStandardMaterial({
  color: 0xc4a574,
  roughness: 0.84,
  metalness: 0.02,
  side: THREE.DoubleSide,
});

function makeRibbon() {
  const segments = 16;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array((segments + 1) * 2 * 3);
  const nrm = new Float32Array((segments + 1) * 2 * 3);
  const idx = [];
  for (let i = 0; i <= segments; i++) {
    nrm[i * 6 + 1] = 1;
    nrm[i * 6 + 4] = 1;
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.getAttribute('position').setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, lineMaterial);
  mesh.frustumCulled = false;
  mesh.name = 'quay-line';
  return mesh;
}

function writeRibbon(mesh, points) {
  const attr = mesh.geometry.getAttribute('position');
  const arr = attr.array;
  const half = 0.02;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    lateral.set(next.x - prev.x, 0, next.z - prev.z);
    if (lateral.lengthSq() < 1e-8) lateral.set(1, 0, 0);
    else lateral.normalize();
    const px = -lateral.z * half;
    const pz = lateral.x * half;
    const o = i * 6;
    arr[o] = p.x + px;
    arr[o + 1] = p.y + 0.012;
    arr[o + 2] = p.z + pz;
    arr[o + 3] = p.x - px;
    arr[o + 4] = p.y - 0.012;
    arr[o + 5] = p.z - pz;
  }
  attr.needsUpdate = true;
}

function sampleCosh(a, b, sag, sway) {
  const points = [];
  const k = 2.2;
  const cEnd = Math.cosh(k * 0.5);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const span = Math.hypot(dx, dz) || 1;
  const px = -dz / span;
  const pz = dx / span;
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    const c = Math.cosh(k * (u - 0.5));
    const dip = (c - cEnd) / (1 - cEnd);
    const wobble = sway * Math.sin(Math.PI * u);
    points.push({
      x: a.x + dx * u + px * wobble,
      y: a.y + (b.y - a.y) * u - sag * dip,
      z: a.z + dz * u + pz * wobble,
    });
  }
  return points;
}

function sagAbove(a, b, floorY) {
  const span = Math.hypot(b.x - a.x, b.z - a.z);
  let sag = Math.min(0.22, Math.max(0.05, span * 0.02));
  const limit = Math.max(floorY, Math.min(a.y, b.y) - 0.03);
  for (let i = 0; i < 8; i++) {
    const pts = sampleCosh(a, b, sag, 0);
    let minY = Infinity;
    for (let p = 0; p < pts.length; p++) if (pts[p].y < minY) minY = pts[p].y;
    if (minY >= limit - 1e-3) break;
    sag *= 0.62;
  }
  return Math.max(0.03, sag);
}

export function installQuayEdge(deps) {
  const {
    scene, camera, waterMat, SEAWALL_Z, faceTop, faceBottom, WATER_Y, freezeMotion,
    seawallFace, seawallCap, setEdgeHardwareVisible,
  } = deps;
  const profile = resolveProfile();
  const lod = createLod(camera);
  const root = new THREE.Group();
  root.name = 'quay-edge';
  scene.add(root);

  const copeY = faceTop + 0.10;
  const copeZ = SEAWALL_Z + 0.04;
  const stations = STATIONS.map((base) => ({
    base,
    x: base + (hash01(base, 0xE2D6E) - 0.5) * 0.7,
  }));

  const chip = chipTexture();
  const steel = createKitMaterial('paintedSteel', { map: chip, color: 0xffffff });
  const galv = createKitMaterial('galvanized', { map: chip, color: 0xffffff });
  setKitCols(steel, 2);
  setKitCols(galv, 2);

  const pileGeo = new THREE.CylinderGeometry(0.07, 0.09, 1.85, 6);
  const pileTop = faceTop - 0.05;
  const pileY = pileTop - 0.925;
  // +0.32 sits inside the toe box and the shaft disappears. Just seaward of the toe.
  const pileZ = SEAWALL_Z + 0.62;
  const piles = [];
  for (let i = 0; i < 15; i++) {
    const x = -10.15 + i * 1.45;
    const rad = 0.92 + hash01(x, 6.1) * 0.16;
    const ht = 0.90 + hash01(x, 7.2) * 0.22;
    const tint = 0.85 + hash01(x, 2.4) * 0.2;
    piles.push({
      x, y: pileY, z: pileZ,
      yaw: 0,
      tiltX: (hash01(x, 3.3) - 0.5) * 2 * DEG15,
      tiltZ: (hash01(x, 5.5) - 0.5) * 2 * DEG15,
      scale3: [rad, ht, rad],
      tint: [tint, tint * 0.94, tint * 0.82],
      seed: hash01(x, 9.1),
    });
  }
  const keptPiles = keep(piles, 'piling', profile);
  addBuilt(root, lod, buildInstances({
    geometry: pileGeo,
    material: getMaterial('weatheredWood'),
    items: keptPiles,
    name: 'quay-piling',
    size: 'large',
    shadows: true,
  }));

  const grimeGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.09, 8, 1, true);
  const grime = keptPiles.map((p) => ({
    x: p.x, y: WATER_Y, z: p.z,
    yaw: 0,
    scale3: [0.92 + hash01(p.x, 1.4) * 0.2, 1, 0.92 + hash01(p.x, 1.4) * 0.2],
    tint: [0.35, 0.38, 0.32],
    wear: 1,
    seed: p.seed,
  }));
  addBuilt(root, lod, buildInstances({
    geometry: grimeGeo,
    material: getMaterial('weatheredWood'),
    items: grime,
    name: 'quay-grime',
    size: 'small',
  }));

  const discGeo = new THREE.CircleGeometry(0.16, 10);
  discGeo.rotateX(-Math.PI / 2);
  const contactY = faceBottom + 0.32;
  const discs = keptPiles.map((p) => ({
    x: p.x, y: contactY, z: p.z - 0.02,
    yaw: 0,
    tint: [0.04, 0.04, 0.045],
    seed: p.seed,
    wear: 0.2,
  }));
  addBuilt(root, lod, buildInstances({
    geometry: discGeo,
    material: getMaterial('rubber'),
    items: discs,
    name: 'quay-contact',
    size: 'tiny',
  }));

  const bollardGeo = new THREE.CylinderGeometry(0.12, 0.16, 0.55, 8);
  bollardGeo.translate(0, 0.275, 0);
  const bollards = stations.map((s) => ({
    x: s.x, y: copeY, z: SEAWALL_Z + 0.18, baseX: s.base,
    yaw: yaw2(s.x, 8.8),
    scale: unitScale(s.x, 4.4),
    atlas: hash01(s.x, 12.5) < 0.5 ? 0.05 : 0.75,
    tint: [0.96, 0.93, 0.88],
    seed: hash01(s.x, 14),
  }));
  const keptBollards = keep(bollards, 'moor', profile);
  addBuilt(root, lod, buildInstances({
    geometry: bollardGeo,
    material: steel,
    items: keptBollards,
    name: 'quay-moor',
    size: 'large',
    shadows: true,
  }));

  const cleats = stations.map((s) => ({
    x: s.x + 0.34, y: copeY, z: SEAWALL_Z + 0.36, baseX: s.base,
    yaw: yaw2(s.x, 18.2),
    scale: unitScale(s.x, 6.6),
    atlas: hash01(s.x, 21.0) < 0.45 ? 0.05 : 0.75,
    tint: [0.82, 0.88, 0.92],
    seed: hash01(s.x, 15),
  }));
  const keptCleats = keep(cleats, 'cleat', profile);
  addBuilt(root, lod, buildInstances({
    geometry: cleatGeometry(),
    material: galv,
    items: keptCleats,
    name: 'quay-cleat',
    size: 'small',
  }));

  const fenderGeo = new THREE.CapsuleGeometry(0.15, 0.32, 3, 8);
  const fenderItems = [];
  for (let i = 0; i < 8; i++) {
    const x = -9.2 + (i / 7) * 18.4;
    const sy = 0.62 + hash01(x, 2.8) * 0.16;
    const sx = 1.05 + hash01(x, 3.9) * 0.2;
    fenderItems.push({
      x, y: 0.42, z: SEAWALL_Z + 0.25,
      yaw: yaw2(x, 11.1),
      scale3: [sx, sy, sx],
      tint: [0.75 + hash01(x, 4.7) * 0.2, 0.76, 0.78],
      seed: hash01(x, 8.4),
    });
  }
  const keptFenders = keep(fenderItems, 'fender', profile);
  addBuilt(root, lod, buildInstances({
    geometry: fenderGeo,
    material: getMaterial('rubber'),
    items: keptFenders,
    name: 'quay-fender',
    size: 'small',
  }));

  const plankGeo = new THREE.BoxGeometry(1, 0.045, 0.24);
  plankGeo.translate(0, 0.0225, 0);
  const rawPlanks = [];
  for (let i = 0; i < 18; i++) {
    rawPlanks.push({
      len: 0.9 + Math.pow(hash01(i + 0.2, 2.2), 1.35) * 0.7,
      gap: i === 0 ? 0 : 0.04 + hash01(i, 6.6) * 0.08,
      tintK: 0.78 + hash01(i, 1.7) * 0.28,
      seed: hash01(i, 9.4),
      yaw: (hash01(i, 3.1) - 0.5) * 2 * DEG15,
    });
  }
  let plankSum = 0;
  for (let i = 0; i < rawPlanks.length; i++) plankSum += rawPlanks[i].len + rawPlanks[i].gap;
  const plankFit = 21.2 / plankSum;
  const planks = [];
  let cursor = -10.6;
  for (let i = 0; i < rawPlanks.length; i++) {
    const len = rawPlanks[i].len * plankFit;
    const gap = rawPlanks[i].gap * plankFit;
    cursor += gap;
    const x = cursor + len * 0.5;
    cursor += len;
    const k = rawPlanks[i].tintK;
    planks.push({
      x, y: faceTop + 0.12, z: SEAWALL_Z + 0.12,
      yaw: rawPlanks[i].yaw,
      scale3: [len, 1, 0.9 + hash01(i, 4.4) * 0.25],
      tint: [k, k * 0.9, k * 0.72],
      seed: rawPlanks[i].seed,
    });
  }
  const keptPlanks = keep(planks, 'plank', profile);
  addBuilt(root, lod, buildInstances({
    geometry: plankGeo,
    material: getMaterial('weatheredWood'),
    items: keptPlanks,
    name: 'quay-plank',
    size: 'small',
  }));

  const foamMat = createKitMaterial('quayFoam', {
    color: 0xd5dee6,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    roughness: 0.25,
    metalness: 0.0,
  });
  foamMat.toneMapped = true;
  const foamGeo = new THREE.TorusGeometry(0.22, 0.02, 6, 16);
  foamGeo.rotateX(Math.PI / 2);
  const foamItems = keptPiles.map((p) => ({
    x: p.x, y: WATER_Y + 0.14, z: p.z,
    yaw: 0,
    seed: p.seed,
    tint: [0.85, 0.9, 0.95],
  }));
  const keptFoam = keep(foamItems, 'foam', profile);
  const foamBuilt = addBuilt(root, lod, buildInstances({
    geometry: foamGeo,
    material: foamMat,
    items: keptFoam,
    name: 'quay-foam',
    size: 'tiny',
  }));
  const foamAnim = [];
  {
    const byName = new Map();
    for (let i = 0; i < foamBuilt.meshes.length; i++) byName.set(foamBuilt.meshes[i].name, foamBuilt.meshes[i]);
    const buckets = new Map();
    for (let i = 0; i < keptFoam.length; i++) {
      const it = keptFoam[i];
      const key = Math.floor(it.x / 8) + ':' + Math.floor(it.z / 8);
      let list = buckets.get(key);
      if (!list) { list = []; buckets.set(key, list); }
      list.push(it);
    }
    buckets.forEach((list, key) => {
      const mesh = byName.get('quay-foam-' + key);
      if (!mesh) return;
      for (let i = 0; i < list.length; i++) foamAnim.push({ mesh, index: i, it: list[i] });
    });
  }
  for (let i = 0; i < foamBuilt.meshes.length; i++) foamBuilt.meshes[i].renderOrder = 2;

  const usedCleats = new Set();
  const taut = [];
  const boatIds = ['quay-skiff', 'harbor-launch', 'basin-tender'];
  for (let i = 0; i < boatIds.length; i++) {
    const id = boatIds[i];
    const want = BOAT_BASE[id];
    let best = null;
    let bestD = 1e9;
    for (let c = 0; c < keptCleats.length; c++) {
      const d = Math.abs(keptCleats[c].baseX - want);
      if (d < bestD) { bestD = d; best = keptCleats[c]; }
    }
    if (best) usedCleats.add(best);
    taut.push({ id, cleat: best, phase: hash01(want, 2.2) * Math.PI * 2 });
  }
  const slack = [];
  for (let i = 0; i < keptCleats.length; i++) {
    if (usedCleats.has(keptCleats[i])) continue;
    slack.push({
      cleat: keptCleats[i],
      phase: hash01(keptCleats[i].x, 1.7) * Math.PI * 2,
    });
  }
  const lines = [];
  for (let i = 0; i < taut.length + slack.length; i++) {
    const mesh = makeRibbon();
    root.add(mesh);
    lines.push(mesh);
  }

  const hullU = [
    waterMat.uniforms.uHull0, waterMat.uniforms.uHull1, waterMat.uniforms.uHull2,
  ];
  const extU = [
    waterMat.uniforms.uHullExt0, waterMat.uniforms.uHullExt1, waterMat.uniforms.uHullExt2,
  ];

  function bowOf(index) {
    const pose = window.__harborCraft && window.__harborCraft.pose ? window.__harborCraft.pose() : null;
    const hull = hullU[index] && hullU[index].value;
    const ext = extU[index] && extU[index].value;
    const row = pose && pose[index];
    if (!hull || !ext || !row || hull.w < 0.5) return null;
    const yaw = hull.z;
    const reach = ext.x * 0.92;
    return {
      x: hull.x + Math.sin(yaw) * reach,
      z: hull.y + Math.cos(yaw) * reach,
      // Follow-up for Fleet: pose() has no bow. Stand-in until a bow point is published.
      y: row.y + 0.08,
    };
  }

  function updateLines(t) {
    const time = freezeMotion ? 1.25 : t;
    let n = 0;
    for (let i = 0; i < taut.length; i++) {
      const spec = taut[i];
      const mesh = lines[n++];
      if (!spec.cleat) { mesh.visible = false; continue; }
      const bow = bowOf(i);
      if (!bow) { mesh.visible = false; continue; }
      mesh.visible = true;
      const a = { x: spec.cleat.x, y: spec.cleat.y + 0.12, z: spec.cleat.z };
      const sag = sagAbove(a, bow, WATER_Y + 0.05);
      const sway = 0.04 * Math.sin(Math.PI * 2 * 0.1 * time + spec.phase);
      writeRibbon(mesh, sampleCosh(a, bow, sag, sway));
    }
    for (let i = 0; i < slack.length; i++) {
      const spec = slack[i];
      const mesh = lines[n++];
      mesh.visible = true;
      const a = { x: spec.cleat.x, y: spec.cleat.y + 0.12, z: spec.cleat.z };
      const b = { x: spec.cleat.x, y: WATER_Y - 0.12, z: spec.cleat.z + 1.2 };
      const mid = (a.y + b.y) * 0.5;
      const sag = Math.max(0.12, mid - (WATER_Y - 0.18));
      const sway = 0.04 * Math.sin(Math.PI * 2 * 0.1 * time + spec.phase);
      writeRibbon(mesh, sampleCosh(a, b, sag, sway));
    }
  }

  function updateFoam(t) {
    const time = freezeMotion ? 1.25 : t;
    foamMat.opacity = 0.42 + 0.2 * Math.sin(time * Math.PI * 2 * 0.4);
    const dirty = new Set();
    for (let i = 0; i < foamAnim.length; i++) {
      const row = foamAnim[i];
      const pulse = 1 + 0.12 * Math.sin(Math.PI * 2 * 0.4 * time + row.it.seed * 6.28318);
      dummy.position.set(row.it.x, row.it.y, row.it.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(pulse, pulse, pulse);
      dummy.updateMatrix();
      row.mesh.setMatrixAt(row.index, dummy.matrix);
      dirty.add(row.mesh);
    }
    dirty.forEach((mesh) => { mesh.instanceMatrix.needsUpdate = true; });
  }

  const stone = new THREE.MeshStandardMaterial({
    color: 0x4a5160,
    roughness: 0.9,
    metalness: 0.04,
  });
  stone.name = 'quay-stone';
  bindStone(stone);
  stampAKit(seawallFace.geometry, 0.82);
  stampAKit(seawallCap.geometry, 0.55);
  seawallFace.material = stone;
  seawallCap.material = stone;

  function update(t) {
    const on = kitIsOn();
    root.visible = on;
    if (typeof setEdgeHardwareVisible === 'function') setEdgeHardwareVisible(!on);
    if (!on) return;
    lod.update();
    updateLines(t);
    updateFoam(t);
  }

  update(freezeMotion ? 1.25 : 0);
  window.__quayEdge = {
    profile,
    counts: {
      piling: keptPiles.length,
      moor: keptBollards.length,
      cleat: keptCleats.length,
      fender: keptFenders.length,
      plank: keptPlanks.length,
      foam: foamAnim.length,
      line: lines.length,
    },
  };

  return { update, root };
}
