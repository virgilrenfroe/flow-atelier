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
import { getMaterial, bindKitProgram } from './kit/materials.js';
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

const DETAIL_VARY = /* glsl */`
float dHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float dNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = dHash(i);
  float b = dHash(i + vec2(1.0, 0.0));
  float c = dHash(i + vec2(0.0, 1.0));
  float d = dHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;

function detailMaterial(opts, body) {
  const mat = new THREE.MeshStandardMaterial(opts);
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec2 vDetailUv;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\nvDetailUv = uv;'
    );
    shader.fragmentShader = 'varying vec2 vDetailUv;\n' + DETAIL_VARY + shader.fragmentShader.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n' + body
    );
  };
  bindKitProgram(mat);
  return mat;
}

function cleatGeometry() {
  const base = new THREE.CylinderGeometry(0.085, 0.105, 0.032, 10);
  base.translate(0, 0.016, 0);
  const stem = new THREE.CylinderGeometry(0.026, 0.042, 0.09, 8);
  stem.translate(0, 0.072, 0);
  const horn = new THREE.CylinderGeometry(0.016, 0.03, 0.2, 8);
  horn.rotateZ(Math.PI / 2);
  horn.translate(0, 0.128, 0);
  const tipA = new THREE.SphereGeometry(0.026, 8, 6);
  tipA.scale(1.15, 0.85, 0.85);
  tipA.translate(0.1, 0.132, 0);
  const tipB = new THREE.SphereGeometry(0.026, 8, 6);
  tipB.scale(1.15, 0.85, 0.85);
  tipB.translate(-0.1, 0.132, 0);
  const geo = mergeGeometries([base, stem, horn, tipA, tipB], false);
  base.dispose();
  stem.dispose();
  horn.dispose();
  tipA.dispose();
  tipB.dispose();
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
vec3 stoneCol = mix(vec3(0.62, 0.63, 0.64), vec3(0.40, 0.41, 0.43), stoneN);
float jointX = smoothstep(0.06, 0.0, abs(fract(vStoneW.x * 0.62) - 0.5) - 0.44);
float jointY = smoothstep(0.07, 0.0, abs(fract(vStoneW.y * 1.8) - 0.5) - 0.43);
stoneCol = mix(stoneCol, vec3(0.16, 0.17, 0.18), max(jointX, jointY));
float stoneLow = smoothstep(0.2, -0.35, vStoneW.y);
stoneCol = mix(stoneCol, stoneCol * vec3(0.62, 0.7, 0.55), stoneLow * 0.65);
float seaFace = smoothstep(0.15, 0.85, vStoneN.z);
float streak = smoothstep(0.62, 0.86, stoneValue(vec3(vStoneW.x * 2.4, vStoneW.y * 0.35, 2.0)));
streak *= smoothstep(0.55, -0.3, vStoneW.y);
stoneCol = mix(stoneCol, vec3(0.55, 0.28, 0.12), seaFace * streak * 0.9);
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
  color: 0xe2c39a,
  roughness: 0.72,
  metalness: 0.04,
  emissive: 0x8a6240,
  emissiveIntensity: 0.45,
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
    arr[o + 1] = p.y + 0.035;
    arr[o + 2] = p.z + pz;
    arr[o + 3] = p.x - px;
    arr[o + 4] = p.y - 0.01;
    arr[o + 5] = p.z - pz;
  }
  attr.needsUpdate = true;
}

function sampleDrop(a, b, sway) {
  const points = [];
  const waterY = b.y;
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    const drop = Math.min(1, u / 0.2);
    const ease = drop * drop * (3 - 2 * drop);
    const along = u < 0.2 ? (u / 0.2) * 0.16 : 0.16 + ((u - 0.2) / 0.8) * 0.84;
    const wobble = sway * Math.sin(Math.PI * Math.min(1, u / 0.2));
    points.push({
      x: a.x + (b.x - a.x) * along + wobble,
      y: a.y + (waterY - a.y) * ease,
      z: a.z + (b.z - a.z) * along,
    });
  }
  return points;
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

  const chipBody = /* glsl */`
    float chipN = dNoise(vDetailUv * vec2(7.0, 5.0));
    float chipN2 = dNoise(vDetailUv * vec2(16.0, 13.0) + 4.0);
    float chip = smoothstep(0.46, 0.58, chipN * 0.7 + chipN2 * 0.3);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.32, 0.1), chip);
  `;
  const steel = detailMaterial({
    color: 0x3a4048, roughness: 0.46, metalness: 0.42,
    emissive: 0x221810, emissiveIntensity: 0.2,
  }, chipBody);
  const galv = detailMaterial({
    color: 0x5a5048, roughness: 0.5, metalness: 0.38,
    emissive: 0x24160e, emissiveIntensity: 0.28,
  }, chipBody);
  const wood = detailMaterial({
    color: 0xb87a48, roughness: 0.76, metalness: 0.02,
    emissive: 0x3a2414, emissiveIntensity: 0.12,
  }, /* glsl */`
    float stripe = sin(vDetailUv.x * 70.0 + dNoise(vDetailUv * vec2(2.0, 10.0)) * 8.0);
    diffuseColor.rgb *= mix(0.32, 1.55, stripe * 0.5 + 0.5);
    diffuseColor.rgb *= mix(0.82, 1.05, dNoise(vDetailUv * vec2(8.0, 2.0)));
  `);
  const slime = detailMaterial({
    color: 0xffffff, roughness: 0.9, metalness: 0.0,
    emissive: 0xffffff, emissiveIntensity: 0.4,
  }, /* glsl */`
    float barn = step(0.86, vDetailUv.y) * step(0.4, dNoise(vDetailUv * vec2(28.0, 6.0)));
    vec3 slimeCol = mix(vec3(0.07, 0.2, 0.11), vec3(0.9, 0.86, 0.74), barn);
    diffuseColor.rgb *= slimeCol;
  `);
  const rubber = detailMaterial({
    color: 0x2a3038, roughness: 0.55, metalness: 0.12,
    emissive: 0x12161c, emissiveIntensity: 0.15,
  }, /* glsl */`
    float scuff = smoothstep(0.8, 0.92, dNoise(vDetailUv * vec2(11.0, 7.0)));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(2.6, 2.5, 2.4), scuff);
  `);

  const pileGeo = new THREE.CylinderGeometry(0.075, 0.095, 1.85, 12);
  const pileTop = faceTop - 0.05;
  const pileY = pileTop - 0.925;
  // +0.32 sits inside the toe box and the shaft disappears. Just seaward of the toe.
  const pileZ = SEAWALL_Z + 0.62;
  const piles = [];
  for (let i = 0; i < 15; i++) {
    const x = -10.15 + i * 1.45;
    const rad = 0.92 + hash01(x, 6.1) * 0.16;
    const ht = 0.90 + hash01(x, 7.2) * 0.22;
    const warm = hash01(x, 2.4);
    piles.push({
      x, y: pileY, z: pileZ,
      yaw: hash01(x, 4.2) * Math.PI * 2,
      tiltX: (hash01(x, 3.3) - 0.5) * 2 * DEG15,
      tiltZ: (hash01(x, 5.5) - 0.5) * 2 * DEG15,
      scale3: [rad, ht, rad],
      tint: [0.7 + warm * 0.55, 0.58 + hash01(x, 2.9) * 0.35, 0.42 + hash01(x, 3.4) * 0.22],
      seed: hash01(x, 9.1),
    });
  }
  const keptPiles = keep(piles, 'piling', profile);
  addBuilt(root, lod, buildInstances({
    geometry: pileGeo,
    material: wood,
    items: keptPiles,
    name: 'quay-piling',
    size: 'large',
    shadows: true,
  }));

  const slimeGeo = new THREE.CylinderGeometry(0.122, 0.116, 0.28, 12);
  const grime = keptPiles.map((p) => ({
    x: p.x, y: WATER_Y + 0.02, z: p.z,
    yaw: p.yaw,
    scale3: [p.scale3[0], 1, p.scale3[2]],
    tint: [1, 1, 1],
    wear: 0.15,
    seed: p.seed,
  }));
  addBuilt(root, lod, buildInstances({
    geometry: slimeGeo,
    material: slime,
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

  const fenderGeo = new THREE.CapsuleGeometry(0.12, 0.26, 4, 10);
  const fenderZ = SEAWALL_Z + 0.22;
  const fenderItems = [];
  for (let i = 0; i < 8; i++) {
    const x = -9.2 + (i / 7) * 18.4;
    const sy = 0.78 + hash01(x, 2.8) * 0.16;
    const sx = 1.02 + hash01(x, 3.9) * 0.16;
    const wear = 0.72 + hash01(x, 4.7) * 0.4;
    fenderItems.push({
      x, y: 0.34, z: fenderZ,
      yaw: yaw2(x, 11.1),
      scale3: [sx, sy, 0.82 + hash01(x, 5.1) * 0.12],
      tint: [wear, wear * 0.98, wear * 0.94],
      seed: hash01(x, 8.4),
    });
  }
  const keptFenders = keep(fenderItems, 'fender', profile);
  addBuilt(root, lod, buildInstances({
    geometry: fenderGeo,
    material: rubber,
    items: keptFenders,
    name: 'quay-fender',
    size: 'small',
  }));
  const hangerGeo = new THREE.CylinderGeometry(0.012, 0.014, 1, 6);
  hangerGeo.translate(0, 0.5, 0);
  const hangers = keptFenders.map((f) => {
    const top = f.y + 0.22 * f.scale3[1];
    return {
      x: f.x, y: top, z: f.z - 0.02,
      yaw: 0,
      scale3: [1, Math.max(0.08, copeY - top), 1],
      tint: [0.75, 0.78, 0.82],
      seed: f.seed,
    };
  });
  addBuilt(root, lod, buildInstances({
    geometry: hangerGeo,
    material: steel,
    items: hangers,
    name: 'quay-hanger',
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
    material: wood,
    items: keptPlanks,
    name: 'quay-plank',
    size: 'small',
  }));

  const foamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { uOp: { value: 0.8 } },
    vertexShader: /* glsl */`
      attribute vec4 aKit;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = aKit.w;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      varying float vSeed;
      uniform float uOp;
      float foamN(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
        float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
        float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
        float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      void main() {
        vec2 q = vUv - vec2(0.5);
        float radial = length(q) * 2.0;
        float ang = atan(q.y, q.x);
        float n = foamN(vec2(ang * 2.4 + vSeed * 8.0, radial * 6.0));
        float n2 = foamN(vec2(ang * 0.7 + vSeed * 3.0, radial * 2.5));
        float broken = radial + (n - 0.5) * 0.42;
        float alpha = smoothstep(0.18, 0.34, radial);
        alpha *= 1.0 - smoothstep(0.52, 0.98, broken);
        alpha *= 0.28 + 0.72 * n2;
        if (alpha < 0.04) discard;
        vec3 col = mix(vec3(0.62, 0.70, 0.74), vec3(0.9, 0.93, 0.95), n2);
        gl_FragColor = vec4(col, alpha * uOp);
      }
    `,
  });
  const foamGeo = new THREE.RingGeometry(0.1, 0.46, 28);
  foamGeo.rotateX(-Math.PI / 2);
  const foamItems = keptPiles.map((p) => ({
    x: p.x, y: WATER_Y + 0.03, z: p.z,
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
      const sway = 0.04 * Math.sin(Math.PI * 2 * 0.1 * time + spec.phase);
      const end = { x: bow.x, y: WATER_Y + 0.08, z: bow.z };
      writeRibbon(mesh, sampleDrop(a, end, sway));
    }
    for (let i = 0; i < slack.length; i++) {
      const spec = slack[i];
      const mesh = lines[n++];
      mesh.visible = true;
      const a = { x: spec.cleat.x, y: spec.cleat.y + 0.12, z: spec.cleat.z };
      const side = spec.cleat.baseX >= 0 ? 1 : -1;
      const b = {
        x: spec.cleat.x + side * (Math.abs(spec.cleat.baseX) < 4 ? 3.4 : 1.4),
        y: WATER_Y + 0.08,
        z: spec.cleat.z + 1.05,
      };
      const sway = 0.04 * Math.sin(Math.PI * 2 * 0.1 * time + spec.phase);
      writeRibbon(mesh, sampleDrop(a, b, sway));
    }
  }

  function updateFoam(t) {
    const time = freezeMotion ? 1.25 : t;
    foamMat.uniforms.uOp.value = 0.55 + 0.3 * Math.sin(time * Math.PI * 2 * 0.4);
    const dirty = new Set();
    for (let i = 0; i < foamAnim.length; i++) {
      const row = foamAnim[i];
      const pulse = 1 + 0.14 * Math.sin(Math.PI * 2 * 0.4 * time + row.it.seed * 6.28318);
      dummy.position.set(row.it.x, row.it.y, row.it.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(pulse, 1, pulse);
      dummy.updateMatrix();
      row.mesh.setMatrixAt(row.index, dummy.matrix);
      dirty.add(row.mesh);
    }
    dirty.forEach((mesh) => { mesh.instanceMatrix.needsUpdate = true; });
  }

  const stone = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.04,
    emissive: 0x2a2c30,
    emissiveIntensity: 0.18,
  });
  stone.name = 'quay-stone';
  bindStone(stone);
  stampAKit(seawallFace.geometry, 0.82);
  stampAKit(seawallCap.geometry, 0.55);
  seawallFace.material = stone;
  seawallCap.material = stone;
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(20.4, 0.34, 0.06), stone);
  skirt.position.set(0, faceBottom + 0.2, SEAWALL_Z + 0.2);
  skirt.name = 'quay-stone-skirt';
  stampAKit(skirt.geometry, 0.35);
  const capTop = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.05, 0.34), stone);
  capTop.position.set(0, faceTop + 0.14, SEAWALL_Z + 0.1);
  capTop.name = 'quay-stone-cap';
  stampAKit(capTop.geometry, 0.2);
  const capEdge = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.22, 0.05), stone);
  capEdge.position.set(0, faceTop + 0.02, SEAWALL_Z + 0.26);
  capEdge.name = 'quay-stone-edge';
  stampAKit(capEdge.geometry, 0.25);
  root.add(skirt, capTop, capEdge);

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
