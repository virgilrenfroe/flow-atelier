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
import { getMaterial, bindKitProgram, setKitCols } from './kit/materials.js';
import { createLod } from './kit/lod.js';
import { takeBudget, resolveProfile } from './kit/budgets.js';

const DEG2 = 2 * Math.PI / 180;
const DEG15 = 1.5 * Math.PI / 180;
const ATLAS_COLS = 5;
const TILE = { plank: 0.05, pile: 0.25, rubber: 0.45, rope: 0.65, stone: 0.85 };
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

// One photo per this many scene units, then the atlas shader fracts inside the column.
const STONE_TILE = 1.7;

function tileStoneUv(geo) {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const nz = Math.abs(nrm.getZ(i));
    let u;
    let v;
    if (nx >= ny && nx >= nz) {
      u = pos.getZ(i);
      v = pos.getY(i);
    } else if (ny >= nx && ny >= nz) {
      u = pos.getX(i);
      v = pos.getZ(i);
    } else {
      u = pos.getX(i);
      v = pos.getY(i);
    }
    uv.setXY(i, u / STONE_TILE, v / STONE_TILE);
  }
  uv.needsUpdate = true;
}

function stampAKit(geo, wear, atlas) {
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 4);
  const tile = atlas == null ? 0 : atlas;
  for (let i = 0; i < n; i++) {
    arr[i * 4] = tile;
    arr[i * 4 + 1] = wear;
    arr[i * 4 + 2] = 0.02;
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

const ROPE_R = 0.012;
const ROPE_V = 0.16;
const COSH_K = 1.55;
const LOBE = 0.14;
const LOD_NEAR = 64;
const NEAR_PARTS = [
  { name: 'lock', rings: 9, sides: 8 },
  { name: 'cross', rings: 6, sides: 8 },
  { name: 'horn', rings: 8, sides: 8 },
  { name: 'diag', rings: 6, sides: 8 },
  { name: 'round', rings: 9, sides: 8 },
  { name: 'span', rings: 13, sides: 10 },
];
const FAR_PARTS = [
  { name: 'lock', rings: 7, sides: 6 },
  { name: 'cross', rings: 5, sides: 6 },
  { name: 'horn', rings: 6, sides: 6 },
  { name: 'diag', rings: 5, sides: 6 },
  { name: 'round', rings: 7, sides: 6 },
  { name: 'span', rings: 11, sides: 8 },
];
const tubeT = new THREE.Vector3();
const tubeS = new THREE.Vector3();
const tubeB = new THREE.Vector3();
const tubeUp = new THREE.Vector3(0, 1, 0);
const tubeAlt = new THREE.Vector3(1, 0, 0);
const tubePrev = new THREE.Vector3();

function makeRope(material, parts) {
  let count = 0;
  const layout = [];
  for (let p = 0; p < parts.length; p++) {
    layout.push({
      name: parts[p].name,
      start: count,
      rings: parts[p].rings,
      sides: parts[p].sides,
    });
    count += parts[p].rings * parts[p].sides;
  }
  const geo = new THREE.BufferGeometry();
  const idx = [];
  for (let p = 0; p < layout.length; p++) {
    const part = layout[p];
    const sides = part.sides;
    for (let i = 0; i < part.rings - 1; i++) {
      for (let s = 0; s < sides; s++) {
        const a = part.start + i * sides + s;
        const b = part.start + i * sides + (s + 1) % sides;
        const c = part.start + (i + 1) * sides + s;
        const d = part.start + (i + 1) * sides + (s + 1) % sides;
        idx.push(a, c, b, b, c, d);
      }
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.getAttribute('position').setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.getAttribute('normal').setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  geo.getAttribute('uv').setUsage(THREE.DynamicDrawUsage);
  geo.setIndex(idx);
  stampAKit(geo, 0.08, TILE.rope);
  geo.getAttribute('aKit').setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.name = 'quay-line';
  mesh.userData.layout = layout;
  return mesh;
}

function writePart(mesh, part, points, arc0, seed, tail) {
  const pos = mesh.geometry.getAttribute('position');
  const nrm = mesh.geometry.getAttribute('normal');
  const uv = mesh.geometry.getAttribute('uv');
  const ak = mesh.geometry.getAttribute('aKit');
  const pa = pos.array;
  const na = nrm.array;
  const ua = uv.array;
  const n = points.length;
  const sides = part.sides;
  const arc = new Float32Array(n);
  arc[0] = arc0;
  for (let i = 1; i < n; i++) {
    const p = points[i];
    const q = points[i - 1];
    arc[i] = arc[i - 1] + Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  }
  const lay = (Math.PI * 2) / (0.145 + seed * 0.045);
  const girth = 0.9 + seed * 0.18;
  let framed = false;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    tubeT.set(next.x - prev.x, next.y - prev.y, next.z - prev.z);
    if (tubeT.lengthSq() < 1e-8) tubeT.set(0, 1, 0);
    else tubeT.normalize();
    if (!framed) {
      const up = Math.abs(tubeT.y) > 0.92 ? tubeAlt : tubeUp;
      tubeS.crossVectors(up, tubeT);
      if (tubeS.lengthSq() < 1e-8) tubeS.crossVectors(tubeAlt, tubeT);
      tubeS.normalize();
      framed = true;
    } else {
      const drop = tubePrev.dot(tubeT);
      tubeS.copy(tubePrev).addScaledVector(tubeT, -drop);
      if (tubeS.lengthSq() < 1e-8) {
        const up = Math.abs(tubeT.y) > 0.92 ? tubeAlt : tubeUp;
        tubeS.crossVectors(up, tubeT);
      }
      tubeS.normalize();
    }
    tubeB.crossVectors(tubeT, tubeS).normalize();
    tubePrev.copy(tubeS);
    const along = arc[i];
    const pitch = along * lay * (1 + 0.08 * Math.sin(along * 5.5 + seed * 9));
    const chafe = 0.5 + 0.5 * Math.sin(along * 7.5 + seed * 13);
    const diam = girth * (1 + 0.045 * Math.sin(along * 11 + seed * 4));
    const handled = part.name === 'span' ? 0 : 0.35;
    for (let s = 0; s < sides; s++) {
      const beta = (s / sides) * Math.PI * 2;
      const ang = beta + pitch;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      const lobe = 1 + LOBE * Math.cos(3 * ang);
      const dLobe = -LOBE * 3 * Math.sin(3 * ang);
      let yarn = 1 + 0.04 * Math.sin(s * 2.3 + along * 47 + seed * 6);
      if (s % 3 === 0) yarn += 0.035;
      if (chafe > 0.78) yarn += 0.05;
      if (tail && i === 0) {
        const whisk = ((s * 5) % 7) / 6;
        yarn *= 0.86 + whisk * 0.4;
      }
      const rad = ROPE_R * diam * lobe * yarn;
      const dRad = ROPE_R * diam * yarn * dLobe;
      const rx = tubeS.x * c + tubeB.x * sn;
      const ry = tubeS.y * c + tubeB.y * sn;
      const rz = tubeS.z * c + tubeB.z * sn;
      const ax = tubeS.x * -sn + tubeB.x * c;
      const ay = tubeS.y * -sn + tubeB.y * c;
      const az = tubeS.z * -sn + tubeB.z * c;
      const vi = part.start + i * sides + s;
      const o = vi * 3;
      pa[o] = p.x + rx * rad;
      pa[o + 1] = p.y + ry * rad;
      pa[o + 2] = p.z + rz * rad;
      const nx = rx * rad - ax * dRad + ax * 0.12;
      const ny = ry * rad - ay * dRad + ay * 0.12;
      const nz = rz * rad - az * dRad + az * 0.12;
      const nl = Math.hypot(nx, ny, nz) || 1;
      na[o] = nx / nl;
      na[o + 1] = ny / nl;
      na[o + 2] = nz / nl;
      ua[vi * 2] = s / sides;
      ua[vi * 2 + 1] = along / ROPE_V;
      ak.setXYZW(vi, TILE.rope, 0.05, -0.02 - handled * 0.08, seed);
    }
  }
  return arc[n - 1];
}

function curveMinY(a, b, sag) {
  const cEnd = Math.cosh(COSH_K * 0.5);
  const denom = 1 - cEnd;
  let minY = Infinity;
  for (let i = 0; i <= 8; i++) {
    const u = i / 8;
    const dip = (Math.cosh(COSH_K * (u - 0.5)) - cEnd) / denom;
    const y = a.y + (b.y - a.y) * u - sag * dip;
    if (y < minY) minY = y;
  }
  return minY;
}

function sampleArc(n, ang0, ang1, cx, cy, cz, radius, plane) {
  const pts = [];
  const steps = Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const ang = ang0 + (ang1 - ang0) * (i / steps);
    if (plane === 'xz') {
      pts.push({ x: cx + Math.sin(ang) * radius, y: cy, z: cz + Math.cos(ang) * radius });
    } else {
      pts.push({ x: cx, y: cy + Math.cos(ang) * radius, z: cz + Math.sin(ang) * radius });
    }
  }
  return pts;
}

function sampleArch(n, a, b, lift) {
  const pts = [];
  const steps = Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const u = i / steps;
    const bow = Math.sin(Math.PI * u) * lift;
    pts.push({
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u + bow,
      z: a.z + (b.z - a.z) * u,
    });
  }
  return pts;
}

function hitchParts(ox, oy, oz, counts) {
  const round = sampleArc(counts.round, 0.4, 0.4 + Math.PI * 1.2, ox, oy - 0.01, oz, 0.07, 'xz');
  const diagEnd = { x: ox + 0.052, y: oy + 0.034, z: oz + 0.006 };
  const diag = sampleArch(counts.diag, round[round.length - 1], diagEnd, 0.012);
  const horn = sampleArc(counts.horn, -0.2, 2.15, ox + 0.055, oy + 0.004, oz, 0.04, 'yz');
  const crossEnd = { x: ox - 0.05, y: oy + 0.016, z: oz + 0.03 };
  const cross = sampleArch(counts.cross, horn[horn.length - 1], crossEnd, 0.008);
  const lock = sampleArc(counts.lock, 0.35, 0.35 + Math.PI * 1.15, ox - 0.055, oy + 0.002, oz + 0.008, 0.04, 'yz');
  const tip = lock[0];
  const nxt = lock[1];
  const tx = tip.x - nxt.x;
  const ty = tip.y - nxt.y;
  const tz = tip.z - nxt.z;
  lock[0] = { x: tip.x + tx * 0.85, y: tip.y + ty * 0.85, z: tip.z + tz * 0.85 };
  return { lock, cross, horn, diag, round, leave: round[0] };
}

function spanPoints(n, a, b, sag, sway) {
  const pts = [];
  const cEnd = Math.cosh(COSH_K * 0.5);
  const denom = 1 - cEnd;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const span = Math.hypot(dx, dz) || 1;
  const px = -dz / span;
  const pz = dx / span;
  const steps = Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const u = i / steps;
    const dip = (Math.cosh(COSH_K * (u - 0.5)) - cEnd) / denom;
    const wobble = sway * Math.sin(Math.PI * u);
    pts.push({
      x: a.x + dx * u + px * wobble,
      y: a.y + dy * u - sag * dip,
      z: a.z + dz * u + pz * wobble,
    });
  }
  return pts;
}

function writeLine(mesh, cleat, end, sway, waterY, slack, seed) {
  const counts = {};
  const layout = mesh.userData.layout;
  for (let i = 0; i < layout.length; i++) counts[layout[i].name] = layout[i].rings;
  const hitch = hitchParts(cleat.x, cleat.y + 0.008, cleat.z, counts);
  const spanLen = Math.hypot(end.x - hitch.leave.x, end.z - hitch.leave.z);
  let sag = slack
    ? Math.min(0.7, Math.max(0.28, spanLen * 0.1))
    : Math.min(0.55, Math.max(0.2, spanLen * 0.06));
  const floorY = waterY + 0.02;
  for (let i = 0; i < 6; i++) {
    if (curveMinY(hitch.leave, end, sag) >= floorY - 1e-3) break;
    sag *= 0.7;
  }
  const parts = {
    lock: hitch.lock,
    cross: hitch.cross,
    horn: hitch.horn,
    diag: hitch.diag,
    round: hitch.round,
    span: spanPoints(counts.span, hitch.leave, end, Math.max(0.05, sag), sway),
  };
  let arc = 0;
  for (let i = 0; i < layout.length; i++) {
    const part = layout[i];
    arc = writePart(mesh, part, parts[part.name], arc, seed, part.name === 'lock');
  }
  const geo = mesh.geometry;
  geo.getAttribute('position').needsUpdate = true;
  geo.getAttribute('normal').needsUpdate = true;
  geo.getAttribute('uv').needsUpdate = true;
  geo.getAttribute('aKit').needsUpdate = true;
}

export function installQuayEdge(deps) {
  const {
    renderer, scene, camera, waterMat, SEAWALL_Z, faceTop, faceBottom, WATER_Y, freezeMotion,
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
  const atlas = new THREE.Texture();
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.wrapS = THREE.ClampToEdgeWrapping;
  atlas.wrapT = THREE.RepeatWrapping;
  atlas.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const atlasImg = new Image();
  atlasImg.onload = () => {
    let source = atlasImg;
    if (profile === 'phone' && atlasImg.width > 512) {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      canvas.getContext('2d').drawImage(atlasImg, 0, 0, 512, 512);
      source = canvas;
    }
    atlas.image = source;
    atlas.needsUpdate = true;
  };
  atlasImg.src = new URL('./assets/quay-edge-atlas.png', import.meta.url).href;
  // The kit remap writes vMapUv only. emissiveMap samples vEmissiveMapUv,
  // which stayed on the full sheet, so a 0–1 face showed the wood column
  // beside the stone column. Fract U inside the chosen column for both.
  const ATLAS_UV = /* glsl */`
vMapUv.x = (kitTile + clamp(fract(vMapUv.x), 0.02, 0.98)) * kitCell;
#ifdef USE_EMISSIVEMAP
  vEmissiveMapUv.x = (kitTile + clamp(fract(vEmissiveMapUv.x), 0.02, 0.98)) * kitCell;
#endif
`;
  function atlasMaterial(roughness, metalness, emissiveIntensity) {
    const mat = new THREE.MeshStandardMaterial({
      map: atlas,
      color: 0xffffff,
      roughness,
      metalness,
      emissive: 0xffffff,
      emissiveMap: atlas,
      emissiveIntensity,
    });
    bindKitProgram(mat);
    setKitCols(mat, ATLAS_COLS);
    const prev = mat.onBeforeCompile;
    const prevKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (shader) => {
      if (prev) prev(shader);
      shader.vertexShader = shader.vertexShader.replace(
        'vMapUv.x = (kitTile + clamp(vMapUv.x, 0.02, 0.98)) * kitCell;',
        ATLAS_UV.trim()
      );
    };
    mat.customProgramCacheKey = function quayAtlasKey() {
      const base = prevKey ? prevKey.call(this) : '';
      return base + '|quay-atlas-col-v1';
    };
    mat.needsUpdate = true;
    return mat;
  }
  const wood = atlasMaterial(0.84, 0.02, 0.22);
  const rubber = atlasMaterial(0.55, 0.08, 0.16);
  const ropeMat = atlasMaterial(0.94, 0.0, 0.14);
  {
    const prev = ropeMat.onBeforeCompile;
    const prevKey = ropeMat.customProgramCacheKey;
    const ROPE_VERT = /* glsl */`
vRopeUv = uv;
vRopeN = normalize(mat3(modelMatrix) * normal);
`;
    const ROPE_FRAG = /* glsl */`
float ropeAround = fract(vRopeUv.x);
float ropeGroove = pow(clamp(0.5 - 0.5 * cos(ropeAround * 18.849556), 0.0, 1.0), 1.55);
float ropeStrand = floor(ropeAround * 3.0);
float ropeN = fract(sin(dot(floor(vRopeUv * vec2(3.0, 14.0)), vec2(127.1, 311.7))) * 43758.5453);
float ropeUp = clamp(vRopeN.y, 0.0, 1.0);
float ropeCrown = 1.0 - ropeGroove;
float ropeH = vKitWorld.y - uRopeWater;
float ropeBand = 1.0 - smoothstep(0.32, 0.48, ropeH);
float ropeStreak = smoothstep(0.22, 0.62, fract(vRopeUv.y * 5.5 + ropeAround * 1.6));
ropeStreak *= smoothstep(0.05, 0.45, fract(sin(floor(vRopeUv.y * 3.5 + ropeN * 4.0) * 19.2) * 91.7));
float ropeAlgae = smoothstep(0.42, 0.72, fract(sin(dot(floor(vRopeUv * vec2(1.6, 4.5) + ropeN), vec2(41.3, 17.7))) * 43758.5));
float ropeChafe = smoothstep(0.7, 0.92, fract(sin(dot(floor(vRopeUv * vec2(1.4, 3.6)), vec2(19.1, 73.4))) * 43758.5));
diffuseColor.rgb *= mix(1.0, 0.34, ropeGroove);
diffuseColor.rgb *= mix(0.94, 1.05, ropeStrand / 2.0);
diffuseColor.rgb *= 0.94 + 0.08 * ropeN;
float ropeBleach = ropeUp * ropeCrown * (0.35 + 0.65 * ropeN);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.5, 1.32, 1.05) + vec3(0.04, 0.03, 0.015), ropeBleach * 0.7);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.22, 1.1, 0.86), ropeChafe * ropeCrown);
vec3 ropeSlime = mix(vec3(0.22, 0.48, 0.16), vec3(0.08, 0.28, 0.08), ropeAlgae);
float ropeWetMix = ropeBand * max(ropeStreak, ropeAlgae * 0.75);
diffuseColor.rgb = mix(diffuseColor.rgb, ropeSlime * (0.55 + 0.45 * ropeCrown), ropeWetMix);
float ropeLine = smoothstep(0.0, 0.012, ropeH) * (1.0 - smoothstep(0.018, 0.05, ropeH));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.66, 0.46), ropeLine * 0.9);
float ropeBead = smoothstep(0.84, 0.98, fract(sin(dot(floor(vRopeUv * vec2(9.0, 24.0)), vec2(12.9, 45.2))) * 910.1));
ropeBead *= smoothstep(0.05, -0.35, vRopeN.y) * ropeBand;
diffuseColor.rgb += vec3(0.07, 0.08, 0.055) * ropeBead;
float ropeFray = smoothstep(0.045, 0.0, vRopeUv.y);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.66, 0.46), ropeFray * 0.5);
float ropeBelly = clamp(-vRopeN.y, 0.0, 1.0);
diffuseColor.rgb *= mix(1.0, 0.72, ropeBelly * 0.4);
`;
    ropeMat.userData.water = { value: WATER_Y };
    ropeMat.onBeforeCompile = (shader) => {
      if (prev) prev(shader);
      shader.uniforms.uRopeWater = ropeMat.userData.water;
      shader.vertexShader = 'varying vec2 vRopeUv;\nvarying vec3 vRopeN;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n' + ROPE_VERT
      );
      shader.fragmentShader = 'uniform float uRopeWater;\nvarying vec2 vRopeUv;\nvarying vec3 vRopeN;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\n' + ROPE_FRAG
        )
        .replace(
          'roughnessFactor = clamp(roughnessFactor + (kitN - 0.5) * 0.16 + vKit.z + kitWear * 0.1, 0.05, 1.0);',
          'roughnessFactor = clamp(roughnessFactor + (kitN - 0.5) * 0.06 + vKit.z * 0.2, 0.5, 1.0);\n  roughnessFactor = clamp(mix(roughnessFactor, 0.97, ropeGroove) - ropeBead * 0.22 - ropeBand * ropeStreak * 0.08 + (ropeN - 0.5) * 0.08, 0.42, 1.0);'
        )
        .replace(
          '#include <metalnessmap_fragment>',
          '#include <metalnessmap_fragment>\n  metalnessFactor = 0.0;\n'
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= mix(1.0, 0.55, clamp(ropeWetMix, 0.0, 1.0));\n'
        );
    };
    ropeMat.customProgramCacheKey = function ropeLaidKey() {
      const base = prevKey ? prevKey.call(this) : '';
      return base + '|rope-laid-v3';
    };
    ropeMat.needsUpdate = true;
  }
  const stone = atlasMaterial(0.82, 0.04, 0.34);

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
      tint: [0.74 + warm * 0.12, 0.76 + warm * 0.1, 0.78 + warm * 0.08],
      atlas: TILE.pile,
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
    size: 'tiny',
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
      tint: [0.82 + wear * 0.08, 0.82 + wear * 0.08, 0.84 + wear * 0.06],
      atlas: TILE.rubber,
      seed: hash01(x, 8.4),
    });
  }
  const keptFenders = keep(fenderItems, 'fender', profile);
  addBuilt(root, lod, buildInstances({
    geometry: fenderGeo,
    material: rubber,
    items: keptFenders,
    name: 'quay-fender',
    size: 'tiny',
  }));
  const hangerGeo = new THREE.CylinderGeometry(0.012, 0.014, 1, 6);
  hangerGeo.translate(0, 0.5, 0);
  const hangers = keptFenders.map((f) => {
    const top = f.y + 0.22 * f.scale3[1];
    return {
      x: f.x, y: top, z: f.z - 0.02,
      yaw: 0,
      scale3: [1, Math.max(0.08, copeY - top), 1],
      tint: [0.9, 0.88, 0.8],
      atlas: TILE.rope,
      seed: f.seed,
    };
  });
  addBuilt(root, lod, buildInstances({
    geometry: hangerGeo,
    material: ropeMat,
    items: hangers,
    name: 'quay-hanger',
    size: 'tiny',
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
      tint: [0.78 + k * 0.12, 0.8 + k * 0.1, 0.82 + k * 0.08],
      atlas: TILE.plank,
      seed: rawPlanks[i].seed,
    });
  }
  const keptPlanks = keep(planks, 'plank', profile);
  addBuilt(root, lod, buildInstances({
    geometry: plankGeo,
    material: wood,
    items: keptPlanks,
    name: 'quay-plank',
    size: 'tiny',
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
    const seed = hash01(i + 0.4, 4.2);
    const near = makeRope(ropeMat, NEAR_PARTS);
    const far = makeRope(ropeMat, FAR_PARTS);
    near.userData.seed = seed;
    far.userData.seed = seed;
    far.visible = false;
    root.add(near, far);
    lines.push({ near, far, seed });
  }

  const ropeShadowGeo = new THREE.CircleGeometry(0.18, 12);
  ropeShadowGeo.rotateX(-Math.PI / 2);
  const ropeShadowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vec2 q = vUv - vec2(0.5);
        float r = length(q * vec2(1.35, 2.05));
        float alpha = smoothstep(0.58, 0.02, r) * 0.42;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(0.015, 0.010, 0.006, alpha);
      }
    `,
  });
  const ropeShadow = new THREE.InstancedMesh(ropeShadowGeo, ropeShadowMat, keptCleats.length);
  ropeShadow.name = 'quay-rope-shadow';
  ropeShadow.frustumCulled = false;
  ropeShadow.renderOrder = 1;
  for (let i = 0; i < keptCleats.length; i++) {
    const c = keptCleats[i];
    dummy.position.set(c.x, faceTop + 0.168, c.z - 0.14);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1.45, 1, 1.05);
    dummy.updateMatrix();
    ropeShadow.setMatrixAt(i, dummy.matrix);
  }
  ropeShadow.instanceMatrix.needsUpdate = true;
  root.add(ropeShadow);

  const hullU = [
    waterMat.uniforms.uHull0, waterMat.uniforms.uHull1, waterMat.uniforms.uHull2,
  ];
  const extU = [
    waterMat.uniforms.uHullExt0, waterMat.uniforms.uHullExt1, waterMat.uniforms.uHullExt2,
  ];

  function bowOf(index) {
    const pose = window.__harborCraft && window.__harborCraft.pose ? window.__harborCraft.pose() : null;
    const row = pose && pose[index];
    // Fleet will publish pose()[i].bow as a world point. It is not built yet.
    if (row && row.bow && typeof row.bow.x === 'number') {
      return { x: row.bow.x, y: row.bow.y, z: row.bow.z };
    }
    const hull = hullU[index] && hullU[index].value;
    const ext = extU[index] && extU[index].value;
    if (!hull || !ext || !row || hull.w < 0.5) return null;
    const yaw = hull.z;
    const reach = ext.x * 0.92;
    return {
      x: hull.x + Math.sin(yaw) * reach,
      z: hull.y + Math.cos(yaw) * reach,
      y: row.y + 0.08,
    };
  }

  function showLine(spec, cleat, end, sway, slack) {
    const dx = camera.position.x - cleat.x;
    const dy = camera.position.y - cleat.y;
    const dz = camera.position.z - cleat.z;
    const near = dx * dx + dy * dy + dz * dz < LOD_NEAR;
    spec.near.visible = near;
    spec.far.visible = !near;
    writeLine(near ? spec.near : spec.far, cleat, end, sway, WATER_Y, slack, spec.seed);
  }

  function updateLines(t) {
    const time = freezeMotion ? 1.25 : t;
    let n = 0;
    for (let i = 0; i < taut.length; i++) {
      const spec = taut[i];
      const specMesh = lines[n++];
      if (!spec.cleat) {
        specMesh.near.visible = false;
        specMesh.far.visible = false;
        continue;
      }
      const bow = bowOf(i);
      if (!bow) {
        specMesh.near.visible = false;
        specMesh.far.visible = false;
        continue;
      }
      const a = { x: spec.cleat.x, y: spec.cleat.y + 0.12, z: spec.cleat.z };
      const sway = 0.04 * Math.sin(Math.PI * 2 * 0.1 * time + spec.phase);
      showLine(specMesh, a, { x: bow.x, y: bow.y, z: bow.z }, sway, false);
    }
    for (let i = 0; i < slack.length; i++) {
      const spec = slack[i];
      const specMesh = lines[n++];
      const a = { x: spec.cleat.x, y: spec.cleat.y + 0.12, z: spec.cleat.z };
      const side = spec.cleat.baseX >= 0 ? 1 : -1;
      const b = {
        x: spec.cleat.x + side * (Math.abs(spec.cleat.baseX) < 4 ? 3.4 : 1.4),
        y: WATER_Y + 0.08,
        z: spec.cleat.z + 1.05,
      };
      const sway = 0.04 * Math.sin(Math.PI * 2 * 0.1 * time + spec.phase);
      showLine(specMesh, a, b, sway, true);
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

  stone.name = 'quay-stone';
  function stoneStrip(width, height, depth, y, z, name) {
    const n = Math.max(1, Math.round(width / 2.2));
    const piece = width / n;
    const parts = [];
    for (let i = 0; i < n; i++) {
      const geo = new THREE.BoxGeometry(piece * 0.985, height, depth);
      geo.translate(-width * 0.5 + piece * (i + 0.5), y, z);
      parts.push(geo);
    }
    const geo = mergeGeometries(parts, false);
    for (let i = 0; i < parts.length; i++) parts[i].dispose();
    tileStoneUv(geo);
    const mesh = new THREE.Mesh(geo, stone);
    mesh.name = name;
    stampAKit(mesh.geometry, 0.3, TILE.stone);
    root.add(mesh);
  }
  tileStoneUv(seawallFace.geometry);
  tileStoneUv(seawallCap.geometry);
  stampAKit(seawallFace.geometry, 0.4, TILE.stone);
  stampAKit(seawallCap.geometry, 0.25, TILE.stone);
  seawallFace.material = stone;
  seawallCap.material = stone;
  stoneStrip(20.4, 0.34, 0.06, faceBottom + 0.2, SEAWALL_Z + 0.2, 'quay-stone-skirt');
  stoneStrip(20.6, 0.05, 0.34, faceTop + 0.14, SEAWALL_Z + 0.1, 'quay-stone-cap');
  stoneStrip(20.6, 0.22, 0.05, faceTop + 0.02, SEAWALL_Z + 0.26, 'quay-stone-edge');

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
