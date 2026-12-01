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

const TUBE_SIDES = 12;
const TUBE_SEGS = 30;
const TUBE_RINGS = TUBE_SEGS + 1;
const HITCH_N = 18;
const ROPE_R = 0.012;
const LAY = (Math.PI * 2) / 0.16;
const ROPE_V = 0.16;
const COSH_K = 1.55;
const LOBE = 0.24;
const tubeT = new THREE.Vector3();
const tubeS = new THREE.Vector3();
const tubeB = new THREE.Vector3();
const tubeUp = new THREE.Vector3(0, 1, 0);
const tubeAlt = new THREE.Vector3(1, 0, 0);
const tubePrev = new THREE.Vector3();
const ropePool = [];
for (let i = 0; i < TUBE_RINGS; i++) ropePool.push({ x: 0, y: 0, z: 0 });
const ropeArc = new Float32Array(TUBE_RINGS);

function makeTube(material) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(TUBE_RINGS * TUBE_SIDES * 3);
  const nrm = new Float32Array(TUBE_RINGS * TUBE_SIDES * 3);
  const uv = new Float32Array(TUBE_RINGS * TUBE_SIDES * 2);
  const idx = [];
  for (let i = 0; i < TUBE_SEGS; i++) {
    for (let s = 0; s < TUBE_SIDES; s++) {
      const a = i * TUBE_SIDES + s;
      const b = i * TUBE_SIDES + (s + 1) % TUBE_SIDES;
      const c = (i + 1) * TUBE_SIDES + s;
      const d = (i + 1) * TUBE_SIDES + (s + 1) % TUBE_SIDES;
      idx.push(a, c, b, b, c, d);
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.getAttribute('position').setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.getAttribute('normal').setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.getAttribute('uv').setUsage(THREE.DynamicDrawUsage);
  geo.setIndex(idx);
  stampAKit(geo, 0.08, TILE.rope);
  geo.getAttribute('aKit').setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.name = 'quay-line';
  return mesh;
}

function writeTube(mesh, waterY) {
  const pos = mesh.geometry.getAttribute('position');
  const nrm = mesh.geometry.getAttribute('normal');
  const uv = mesh.geometry.getAttribute('uv');
  const ak = mesh.geometry.getAttribute('aKit');
  const pa = pos.array;
  const na = nrm.array;
  const ua = uv.array;
  const n = TUBE_RINGS;
  ropeArc[0] = 0;
  for (let i = 1; i < n; i++) {
    const p = ropePool[i];
    const q = ropePool[i - 1];
    ropeArc[i] = ropeArc[i - 1] + Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  }
  let framed = false;
  for (let i = 0; i < n; i++) {
    const p = ropePool[i];
    const prev = ropePool[Math.max(0, i - 1)];
    const next = ropePool[Math.min(n - 1, i + 1)];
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
    const height = p.y - waterY;
    const nearWater = height <= 0.05 ? 1 : (height >= 0.42 ? 0 : 1 - (height - 0.05) / 0.37);
    const handled = i < HITCH_N ? 0.7 : 0;
    const wet = Math.max(handled, nearWater);
    const wear = 0.05;
    const rough = -0.02 - wet * 0.06;
    for (let s = 0; s < TUBE_SIDES; s++) {
      const beta = (s / TUBE_SIDES) * Math.PI * 2;
      const ang = beta + ropeArc[i] * LAY;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      const lobe = 1 + LOBE * Math.cos(3 * ang);
      const dLobe = -LOBE * 3 * Math.sin(3 * ang);
      let fray = 1;
      if (i === 0) {
        const whisk = ((s * 5) % 7) / 6;
        fray = 0.88 + whisk * 0.36;
      }
      const rad = ROPE_R * lobe * fray;
      const dRad = ROPE_R * fray * dLobe;
      const rx = tubeS.x * c + tubeB.x * sn;
      const ry = tubeS.y * c + tubeB.y * sn;
      const rz = tubeS.z * c + tubeB.z * sn;
      const ax = tubeS.x * -sn + tubeB.x * c;
      const ay = tubeS.y * -sn + tubeB.y * c;
      const az = tubeS.z * -sn + tubeB.z * c;
      const vi = i * TUBE_SIDES + s;
      const o = vi * 3;
      pa[o] = p.x + rx * rad;
      pa[o + 1] = p.y + ry * rad;
      pa[o + 2] = p.z + rz * rad;
      const nx = rx * rad - ax * dRad + ax * 0.16;
      const ny = ry * rad - ay * dRad + ay * 0.16;
      const nz = rz * rad - az * dRad + az * 0.16;
      const nl = Math.hypot(nx, ny, nz) || 1;
      na[o] = nx / nl;
      na[o + 1] = ny / nl;
      na[o + 2] = nz / nl;
      ua[vi * 2] = s / TUBE_SIDES;
      ua[vi * 2 + 1] = ropeArc[i] / ROPE_V;
      ak.setXYZW(vi, TILE.rope, wear, rough, 0.5);
    }
  }
  pos.needsUpdate = true;
  nrm.needsUpdate = true;
  uv.needsUpdate = true;
  ak.needsUpdate = true;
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

function writeCatenary(i0, i1, a, b, sag, sway) {
  const cEnd = Math.cosh(COSH_K * 0.5);
  const denom = 1 - cEnd;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const span = Math.hypot(dx, dz) || 1;
  const px = -dz / span;
  const pz = dx / span;
  const steps = i1 - (i0 - 1);
  for (let i = i0; i <= i1; i++) {
    const u = (i - (i0 - 1)) / steps;
    const dip = (Math.cosh(COSH_K * (u - 0.5)) - cEnd) / denom;
    const wobble = sway * Math.sin(Math.PI * u);
    const p = ropePool[i];
    p.x = a.x + dx * u + px * wobble;
    p.y = a.y + dy * u - sag * dip;
    p.z = a.z + dz * u + pz * wobble;
  }
}

function buildLine(cleat, end, sway, waterY, slack) {
  const ox = cleat.x;
  const oy = cleat.y + 0.008;
  const oz = cleat.z;
  // Bight over the near horn: tail, then a smooth hook down toward
  // the camera, then the standing part. Tangents stay continuous.
  const hornX = 0.06;
  const loopR = 0.044;
  const ang0 = -0.25;
  const ang1 = 1.05;
  const put = (i, x, y, z) => {
    const p = ropePool[i];
    p.x = ox + x;
    p.y = oy + y;
    p.z = oz + z;
  };
  const yAt = (ang) => Math.cos(ang) * loopR;
  const zAt = (ang) => Math.sin(ang) * loopR;
  const tY = -Math.sin(ang0);
  const tZ = Math.cos(ang0);
  put(0, hornX + 0.01, yAt(ang0) - tY * 0.034, zAt(ang0) - tZ * 0.034);
  put(1, hornX + 0.004, yAt(ang0) - tY * 0.016, zAt(ang0) - tZ * 0.016);
  for (let j = 0; j < 12; j++) {
    const ang = ang0 + (ang1 - ang0) * (j / 11);
    put(2 + j, hornX, yAt(ang), zAt(ang));
  }
  const eY = -Math.sin(ang1);
  const eZ = Math.cos(ang1);
  for (let k = 1; k <= 4; k++) {
    put(
      13 + k,
      hornX * (1 - k / 5),
      yAt(ang1) + eY * 0.028 * k - k * k * 0.003,
      zAt(ang1) + eZ * 0.032 * k
    );
  }
  const a = ropePool[HITCH_N - 1];
  const span = Math.hypot(end.x - a.x, end.z - a.z);
  let sag = slack
    ? Math.min(0.62, Math.max(0.22, span * 0.09))
    : Math.min(0.42, Math.max(0.14, span * 0.045));
  const floorY = waterY + 0.02;
  for (let i = 0; i < 6; i++) {
    if (curveMinY(a, end, sag) >= floorY - 1e-3) break;
    sag *= 0.7;
  }
  writeCatenary(HITCH_N, TUBE_RINGS - 1, a, end, Math.max(0.045, sag), sway);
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
float ropeSlime = smoothstep(0.16, -0.34, vKitWorld.y);
float ropeHandled = clamp(-vKit.z / 0.16, 0.0, 1.0);
float ropeWet = max(ropeSlime, ropeHandled * 0.35);
float ropeDrip = smoothstep(0.28, -0.02, vKitWorld.y) * smoothstep(-0.5, -0.08, vKitWorld.y);
ropeDrip *= ropeCrown * smoothstep(0.2, 0.82, fract(vRopeUv.y * 4.5 + ropeAround * 1.7 + ropeN));
diffuseColor.rgb *= mix(1.0, 0.34, ropeGroove);
diffuseColor.rgb *= mix(0.94, 1.05, ropeStrand / 2.0);
diffuseColor.rgb *= 0.94 + 0.08 * ropeN;
float ropeBleach = ropeUp * ropeCrown * (0.4 + 0.6 * ropeN);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.55, 1.38, 1.08) + vec3(0.04, 0.035, 0.02), ropeBleach * 0.75);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.50, 0.36), ropeWet);
diffuseColor.rgb += vec3(0.045, 0.05, 0.038) * ropeDrip;
float ropeFray = smoothstep(0.07, 0.0, vRopeUv.y);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.66, 0.46), ropeFray * 0.55);
float ropeBelly = clamp(-vRopeN.y, 0.0, 1.0);
diffuseColor.rgb *= mix(1.0, 0.62, ropeBelly * 0.55);
`;
    ropeMat.onBeforeCompile = (shader) => {
      if (prev) prev(shader);
      shader.vertexShader = 'varying vec2 vRopeUv;\nvarying vec3 vRopeN;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n' + ROPE_VERT
      );
      shader.fragmentShader = 'varying vec2 vRopeUv;\nvarying vec3 vRopeN;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\n' + ROPE_FRAG
        )
        .replace(
          'roughnessFactor = clamp(roughnessFactor + (kitN - 0.5) * 0.16 + vKit.z + kitWear * 0.1, 0.05, 1.0);',
          'roughnessFactor = clamp(roughnessFactor + (kitN - 0.5) * 0.06 + vKit.z * 0.2, 0.5, 1.0);\n  roughnessFactor = clamp(mix(roughnessFactor, 0.97, ropeGroove) - ropeDrip * 0.18 + (ropeN - 0.5) * 0.08, 0.46, 1.0);'
        )
        .replace(
          '#include <metalnessmap_fragment>',
          '#include <metalnessmap_fragment>\n  metalnessFactor = 0.0;\n'
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= mix(1.0, 0.45, ropeWet);\n'
        );
    };
    ropeMat.customProgramCacheKey = function ropeLaidKey() {
      const base = prevKey ? prevKey.call(this) : '';
      return base + '|rope-laid-v2';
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
    const mesh = makeTube(ropeMat);
    root.add(mesh);
    lines.push(mesh);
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
      buildLine(a, end, sway, WATER_Y, false);
      writeTube(mesh, WATER_Y);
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
      buildLine(a, b, sway, WATER_Y, true);
      writeTube(mesh, WATER_Y);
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
