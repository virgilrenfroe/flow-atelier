/**
 * Façade lane. Windows, sills, lintels, and room cards are kit instances
 * (tile-split, instanceColor, packed aKit). Far windows are emissive texels
 * in the building shader, not impostors. Bricks are a texture plus a normal
 * map. Rooftop tanks, HVAC, and vents use the same instancing path.
 *
 * 1 scene unit ≈ 15.79 ft ≈ 4.81 m. Textures are procedural. No external assets.
 * Shop glass, signs, and the entry bay stay on the building shader.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../noctuary/prop-wear-geom.mjs';
import { hash01 } from './kit/scatter.js';
import { takeBudget, resolveProfile } from './kit/budgets.js';
import { buildInstances } from './kit/instances.js';
import { bindKitProgram, createKitMaterial, kitFadeUniform } from './kit/materials.js';
import { createLod } from './kit/lod.js';

const CELL = 0.76;
const MULL_U = 0.05;
const MULL_V = 0.055;
export const FACADE_BUILDINGS = 128;
export const FACADE_FLOORS = 24;

const TINTS = [
  [1.00, 0.74, 0.42],
  [0.96, 0.52, 0.26],
  [0.86, 0.74, 0.52],
  [0.52, 0.68, 0.98],
];

const VIEW_X = 2.2;
const VIEW_Z = 6.8;

const GLASS_VS = /* glsl */`
attribute vec4 aKit;
varying vec4 vKit;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vColor;
void main() {
  vKit = aKit;
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(1.0);
  #endif
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  mat3 im = mat3(instanceMatrix);
  vNormalW = normalize(mat3(modelMatrix) * im * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const GLASS_FS = /* glsl */`
varying vec4 vKit;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFade;
void main() {
  if (uFade < 0.995) {
    float d = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + vKit.w * 43.0) * 43758.5453);
    if (d > uFade) discard;
  }
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = max(dot(N, V), 0.0);
  float rough = clamp(0.08 + vKit.z, 0.0, 0.22);
  float F0 = 0.04;
  float fres = F0 + (1.0 - F0) * pow(1.0 - ndv, 5.0);
  fres = mix(fres, 0.16, rough * 1.4);
  vec3 sky = vec3(0.10, 0.14, 0.22);
  vec3 street = vec3(0.16, 0.12, 0.07);
  vec3 refl = mix(street, sky, clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
  refl = mix(refl, refl * 0.55 + vec3(0.05), rough * 1.5);
  refl *= mix(vec3(1.0), vColor, 0.22);
  float alpha = clamp(fres * mix(0.92, 0.55, rough * 3.0) + rough * 0.28, 0.045, 0.62);
  float dist = length(vWorld - cameraPosition);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist * 12.0);
  refl = mix(refl, uFogColor, clamp(fog, 0.0, 0.85));
  gl_FragColor = vec4(refl, alpha);
}
`;

const CARD_VS = /* glsl */`
attribute vec4 aKit;
varying vec4 vKit;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vKit = aKit;
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(1.0);
  #endif
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const CARD_FS = /* glsl */`
varying vec4 vKit;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vColor;
uniform sampler2D uCurtain;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFade;
void main() {
  if (uFade < 0.995) {
    float d = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + vKit.w * 43.0) * 43758.5453);
    if (d > uFade) discard;
  }
  float tile = clamp(floor(vKit.x * 4.0 + 0.001), 0.0, 3.0);
  vec2 uv = vec2((tile + clamp(vUv.x, 0.02, 0.98)) / 4.0, clamp(vUv.y, 0.02, 0.98));
  vec4 cloth = texture2D(uCurtain, uv);
  float lit = step(0.5, vKit.y);
  float vig = smoothstep(0.0, 0.16, vUv.x) * smoothstep(0.0, 0.14, vUv.y);
  vig *= smoothstep(0.0, 0.16, 1.0 - vUv.x) * smoothstep(0.0, 0.12, 1.0 - vUv.y);
  vec3 col = cloth.rgb * vColor * mix(0.045, 0.95, lit);
  col *= mix(0.35, 1.0, vig);
  float alpha = cloth.a * mix(0.82, 1.0, lit) * mix(0.45, 1.0, vig);
  float dist = length(vWorld - cameraPosition);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist * 12.0);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.85));
  gl_FragColor = vec4(col, alpha);
}
`;

function px(canvas, paint) {
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(canvas.width, canvas.height);
  paint(img.data, canvas.width, canvas.height);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function brickMaps() {
  const W = 256;
  const H = 256;
  const cols = 8;
  const rows = 16;
  const bw = W / cols;
  const bh = H / rows;
  const height = new Float32Array(W * H);
  const albedo = document.createElement('canvas');
  albedo.width = W;
  albedo.height = H;
  px(albedo, (data) => {
    for (let y = 0; y < H; y++) {
      const row = Math.floor(y / bh);
      const shift = (row % 2) * (bw * 0.5);
      for (let x = 0; x < W; x++) {
        const xs = (x + shift) % W;
        const lx = xs % bw;
        const ly = y % bh;
        const mortar = lx < 3 || ly < 3;
        const col = Math.floor(xs / bw);
        const n = hash01(col + 0.2, row + 3.0);
        const stain = 0.82 + 0.18 * hash01(Math.floor(x / 32), Math.floor(y / 40));
        let lum = (mortar ? 0.105 : (0.20 + n * 0.09)) * stain;
        if (!mortar && hash01(col * 1.7, row * 2.1) > 0.86) lum *= 0.72;
        const kr = 1.22;
        const kg = 0.74;
        const kb = 0.58;
        const w = 0.30 * kr + 0.55 * kg + 0.15 * kb;
        const s = (lum / w) * 255;
        const i = (y * W + x) * 4;
        data[i] = Math.max(0, Math.min(255, s * kr));
        data[i + 1] = Math.max(0, Math.min(255, s * kg));
        data[i + 2] = Math.max(0, Math.min(255, s * kb));
        data[i + 3] = mortar ? 0 : 255;
        height[y * W + x] = mortar ? 0 : 1;
      }
    }
  });
  const normal = document.createElement('canvas');
  normal.width = W;
  normal.height = H;
  px(normal, (data) => {
    const at = (x, y) => height[((y + H) % H) * W + ((x + W) % W)];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const hx = at(x + 1, y) - at(x - 1, y);
        const hy = at(x, y + 1) - at(x, y - 1);
        const nx = -hx * 2.4;
        const ny = -hy * 2.4;
        const nz = 1;
        const len = Math.hypot(nx, ny, nz) || 1;
        const i = (y * W + x) * 4;
        data[i] = (nx / len * 0.5 + 0.5) * 255;
        data[i + 1] = (ny / len * 0.5 + 0.5) * 255;
        data[i + 2] = (nz / len * 0.5 + 0.5) * 255;
        data[i + 3] = 255;
      }
    }
  });
  return { albedo: repeatTexture(albedo), normal: repeatTexture(normal) };
}

function repeatTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function curtainTexture() {
  const tile = 64;
  const canvas = document.createElement('canvas');
  canvas.width = tile * 4;
  canvas.height = tile;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  function tileAt(i) { return i * tile; }

  ctx.fillStyle = 'rgba(92, 84, 74, 0.9)';
  ctx.fillRect(tileAt(0), 0, tile, 7);
  ctx.fillStyle = 'rgba(70, 64, 58, 0.7)';
  ctx.fillRect(tileAt(0) + 5, 7, 2, 8);
  ctx.fillRect(tileAt(0) + tile - 7, 7, 2, 8);

  ctx.fillStyle = 'rgba(168, 160, 148, 0.28)';
  ctx.fillRect(tileAt(1), 0, tile, tile);
  ctx.fillStyle = 'rgba(210, 204, 194, 0.16)';
  for (let x = 6; x < tile; x += 8) ctx.fillRect(tileAt(1) + x, 0, 1, tile);

  ctx.fillStyle = 'rgba(140, 132, 120, 0.1)';
  ctx.fillRect(tileAt(2), 0, tile, 24);
  ctx.fillStyle = 'rgba(78, 72, 64, 0.9)';
  for (let i = 0; i < 8; i++) ctx.fillRect(tileAt(2) + 3, 26 + i * 5, tile - 6, 3);

  ctx.fillStyle = 'rgba(64, 58, 52, 0.93)';
  ctx.fillRect(tileAt(3), 0, tile, tile);
  ctx.fillStyle = 'rgba(28, 24, 22, 0.7)';
  for (let x = 5; x < tile; x += 8) ctx.fillRect(tileAt(3) + x, 0, 2, tile);
  ctx.fillStyle = 'rgba(110, 102, 92, 0.28)';
  for (let x = 8; x < tile; x += 8) ctx.fillRect(tileAt(3) + x, 0, 1, tile);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function floorStyleTexture() {
  const data = new Uint8Array(FACADE_BUILDINGS * FACADE_FLOORS * 4);
  const tex = new THREE.DataTexture(data, FACADE_BUILDINGS, FACADE_FLOORS, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  tex.userData.bytes = data;
  return tex;
}

export function createFacadeTextures() {
  const brick = brickMaps();
  return {
    brick: brick.albedo,
    brickNorm: brick.normal,
    curtain: curtainTexture(),
    floorStyle: floorStyleTexture(),
  };
}

function curtainFrom(roll, lit) {
  if (!lit) return roll < 0.42 ? 3 : roll < 0.68 ? 2 : roll < 0.88 ? 1 : 0;
  return roll < 0.38 ? 0 : roll < 0.66 ? 1 : roll < 0.84 ? 2 : 3;
}

export function styleFor(id, floor) {
  const h = hash01(id * 1.7 + 0.3, floor * 2.3 + 4.1);
  const lit = h > 0.76;
  const t = hash01(id + 8.2, floor * 3.1 + 1.4);
  const tint = t > 0.75 ? 3 : Math.min(2, Math.floor((t / 0.75) * 3));
  const c = hash01(id * 2.2 + 5.5, floor + 9.0);
  return { lit, tint, curtain: curtainFrom(c, lit) };
}

function fillFloorStyles(buildings, tex) {
  const data = tex.userData.bytes;
  data.fill(0);
  const n = Math.min(buildings.length, FACADE_BUILDINGS);
  for (let i = 0; i < n; i++) {
    const maxFloor = Math.min(FACADE_FLOORS - 1, Math.floor(buildings[i].h / CELL));
    for (let floor = 1; floor <= maxFloor; floor++) {
      const s = styleFor(i, floor);
      const o = (floor * FACADE_BUILDINGS + i) * 4;
      data[o] = s.lit ? 255 : 0;
      data[o + 1] = Math.round((s.tint / 3) * 255);
      data[o + 2] = Math.round((s.curtain / 3) * 255);
      data[o + 3] = 255;
    }
  }
  tex.needsUpdate = true;
}

function yawOf(nx, nz) {
  if (nx > 0.5) return Math.PI / 2;
  if (nx < -0.5) return -Math.PI / 2;
  if (nz < -0.5) return Math.PI;
  return 0;
}

function collectWindows(buildings) {
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const bdist = Math.hypot(b.x - VIEW_X, b.z - VIEW_Z);
    const yMax = b.h - 0.2;
    const faces = [
      { nx: 1, nz: 0, half: b.d * 0.5, wallX: b.x + b.w * 0.5, along: 'z' },
      { nx: -1, nz: 0, half: b.d * 0.5, wallX: b.x - b.w * 0.5, along: 'z' },
      { nx: 0, nz: 1, half: b.w * 0.5, wallZ: b.z + b.d * 0.5, along: 'x' },
      { nx: 0, nz: -1, half: b.w * 0.5, wallZ: b.z - b.d * 0.5, along: 'x' },
    ];
    const maxFloor = Math.floor((yMax - 0.02) / CELL);
    for (let floor = 1; floor <= maxFloor; floor++) {
      const paneY0 = floor * CELL + MULL_V * CELL;
      const paneY1 = Math.min((floor + 1) * CELL - MULL_V * CELL, yMax);
      const paneH = paneY1 - paneY0;
      if (paneH < 0.22 || paneY0 < 0.12) continue;
      const style = styleFor(i, floor);
      for (let f = 0; f < faces.length; f++) {
        const face = faces[f];
        const faceMin = -face.half + 0.04;
        const faceMax = face.half - 0.04;
        const col0 = Math.floor(faceMin / CELL);
        const col1 = Math.floor((faceMax - 0.001) / CELL);
        for (let col = col0; col <= col1; col++) {
          const u0 = col * CELL + MULL_U * CELL;
          const u1 = (col + 1) * CELL - MULL_U * CELL;
          const a = Math.max(u0, faceMin);
          const b0 = Math.min(u1, faceMax);
          const paneW = b0 - a;
          if (paneW < 0.18) continue;
          const along = (a + b0) * 0.5;
          const curtain = curtainFrom(hash01(i * 1.4 + along * 2.2, floor * 1.8 + f + 6.0), style.lit);
          const x = face.along === 'z' ? face.wallX : b.x + along;
          const z = face.along === 'z' ? b.z + along : face.wallZ;
          const y = (paneY0 + paneY1) * 0.5;
          out.push({
            id: i,
            floor,
            x, y, z,
            paneW, paneH, paneY0, paneY1,
            nx: face.nx, nz: face.nz,
            yaw: yawOf(face.nx, face.nz),
            style,
            curtain,
            score: bdist * 100 + floor + f * 0.01,
            seed: hash01(x * 1.3 + i, z * 1.7 + floor),
          });
        }
      }
    }
  }
  out.sort((a, b) => a.score - b.score);
  return out;
}

function windowItems(win, kind) {
  const jitter = (win.seed - 0.5) * 0.01;
  const glassOut = 0.018 + jitter;
  const cardOut = glassOut - 0.009;
  const tint = TINTS[win.style.tint];
  const base = {
    yaw: win.yaw,
    tiltX: 0,
    tiltZ: 0,
    tint,
    seed: win.seed,
    atlas: (win.curtain != null ? win.curtain : win.style.curtain) / 4,
    wear: win.style.lit ? 1 : 0,
    rough: (hash01(win.x + 4.0, win.y) - 0.5) * 0.2,
  };
  if (kind === 'glass') {
    return Object.assign({}, base, {
      x: win.x + win.nx * glassOut,
      y: win.y,
      z: win.z + win.nz * glassOut,
      scale3: [win.paneW, win.paneH, 1],
    });
  }
  if (kind === 'card') {
    return Object.assign({}, base, {
      x: win.x + win.nx * cardOut,
      y: win.y,
      z: win.z + win.nz * cardOut,
      scale3: [win.paneW * 0.9, win.paneH * 0.88, 1],
    });
  }
  const sillH = 0.046;
  const sillD = 0.09;
  const lintelH = 0.034;
  const lintelD = 0.055;
  if (kind === 'lintel') {
    return Object.assign({}, base, {
      x: win.x + win.nx * (lintelD * 0.5 - 0.006),
      y: win.paneY1 + lintelH * 0.28,
      z: win.z + win.nz * (lintelD * 0.5 - 0.006),
      scale3: [win.paneW + 0.036, lintelH, lintelD],
      atlas: hash01(win.x, win.z),
      wear: hash01(win.x + 1.2, win.z) * 0.55,
      rough: (win.seed - 0.5) * 0.08,
      tint: [0.7, 0.74, 0.78],
    });
  }
  const roll = hash01(win.x * 2.7 + win.floor, win.z * 1.9 + win.id);
  if (roll < 1 / 80) return null;
  const broken = roll < 1 / 40;
  const shift = broken ? (roll * 40 - 0.5) * win.paneW * 0.35 : 0;
  const sx = win.nx !== 0 ? 0 : shift;
  const sz = win.nx !== 0 ? shift : 0;
  return Object.assign({}, base, {
    x: win.x + sx + win.nx * (sillD * 0.5 - 0.006),
    y: win.paneY0 - sillH * 0.35 - (broken ? 0.018 : 0),
    z: win.z + sz + win.nz * (sillD * 0.5 - 0.006),
    tiltZ: broken ? (roll < 0.018 ? -0.55 : 0.5) : 0,
    scale3: [(win.paneW + 0.05) * (broken ? 0.46 : 1), sillH, sillD],
    atlas: hash01(win.x, win.z + 2.0),
    wear: 0.08 + hash01(win.z, win.x) * 0.2,
    rough: (win.seed - 0.5) * 0.1,
    tint: [0.78 + win.seed * 0.08, 0.82 + win.seed * 0.06, 0.88],
    broken,
  });
}

function roofMaterial(name, color, metalness, roughness) {
  const mat = new THREE.MeshStandardMaterial({ color, metalness, roughness });
  mat.name = 'harbor-' + name;
  mat.userData.kitName = name;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
       {
         float roofRust = clamp(vKit.y, 0.0, 1.0);
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.38, 0.16), roofRust * 0.82);
         roughnessFactor = clamp(roughnessFactor + roofRust * 0.2, 0.04, 1.0);
       }
      `
    );
  };
  bindKitProgram(mat);
  return mat;
}

function merged(parts) {
  const geo = mergeGeometries(parts);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  return geo;
}

function roofGeometries() {
  const tankBody = new THREE.CylinderGeometry(0.24, 0.24, 0.42, 12);
  tankBody.translate(0, 0.21, 0);
  const tankLip = new THREE.CylinderGeometry(0.27, 0.27, 0.05, 12);
  tankLip.translate(0, 0.42, 0);
  const tankPipe = new THREE.CylinderGeometry(0.035, 0.035, 0.22, 6);
  tankPipe.rotateZ(Math.PI / 2);
  tankPipe.translate(0.28, 0.28, 0);
  const hvac = new THREE.BoxGeometry(0.58, 0.22, 0.38);
  hvac.translate(0, 0.11, 0);
  const ridge = new THREE.BoxGeometry(0.4, 0.07, 0.22);
  ridge.translate(0, 0.25, 0);
  const vent = new THREE.BoxGeometry(0.18, 0.14, 0.16);
  vent.translate(0, 0.07, 0);
  const cowl = new THREE.BoxGeometry(0.12, 0.08, 0.07);
  cowl.translate(0, 0.16, 0.07);
  return {
    tank: merged([tankBody, tankLip, tankPipe]),
    hvac: merged([hvac, ridge]),
    vent: merged([vent, cowl]),
  };
}

function collectRoofs(buildings) {
  const roofs = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.w < 0.95 || b.d < 0.95 || b.h < 1.6) continue;
    const score = b.h * 1.6 - Math.hypot(b.x - VIEW_X, b.z - VIEW_Z) * 0.45;
    roofs.push({ b, score });
  }
  roofs.sort((a, c) => c.score - a.score);
  const rng = mulberry32(0xFACADE);
  const tanks = [];
  const hvacs = [];
  const vents = [];
  const yawJitter = 6 * Math.PI / 180;
  function spot(b, slot, rustRng) {
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const c = corners[slot % 4];
    const mx = Math.max(0.06, b.w * 0.5 - 0.36);
    const mz = Math.max(0.06, b.d * 0.5 - 0.36);
    const jx = (0.58 + rustRng() * 0.34) * c[0];
    const jz = (0.58 + rustRng() * 0.34) * c[1];
    const snap = Math.floor(rustRng() * 4) * Math.PI / 2;
    const rust = 0.18 + rustRng() * 0.72;
    const s = 1 + (rustRng() - 0.5) * 0.08;
    return {
      x: b.x + jx * mx,
      y: b.h - 0.002,
      z: b.z + jz * mz,
      yaw: snap + (rustRng() - 0.5) * 2 * yawJitter,
      tiltX: 0,
      tiltZ: 0,
      scale: Math.abs(s),
      seed: rustRng(),
      wear: rust,
      rough: (rustRng() - 0.5) * 0.12,
      tint: [0.84 + (1 - rust) * 0.16, 0.8 + (1 - rust) * 0.12, 0.74 + (1 - rust) * 0.1],
    };
  }
  for (let i = 0; i < roofs.length; i++) {
    const b = roofs[i].b;
    const area = b.w * b.d;
    if (b.w > 1.2 && b.d > 1.15) tanks.push(spot(b, 0, rng));
    if (area > 1.05) hvacs.push(spot(b, 1, rng));
    if (area > 0.95) vents.push(spot(b, 2, rng));
    if (area > 1.8) hvacs.push(spot(b, 3, rng));
  }
  return { tanks, hvacs, vents };
}

function track(lod, built, order) {
  for (let i = 0; i < built.meshes.length; i++) {
    if (order != null) built.meshes[i].renderOrder = order;
    lod.add(built.meshes[i]);
  }
  return built.meshes.length;
}

export function installHarborFacades({
  scene, camera, buildings, fogColor, fogDensity, curtain, floorStyle,
}) {
  fillFloorStyles(buildings, floorStyle);
  const profile = resolveProfile();
  const kept = takeBudget(collectWindows(buildings), () => 'window', profile);
  let missing = 0;
  let broken = 0;
  const glassItems = [];
  const cardItems = [];
  const sillItems = [];
  const lintelItems = [];
  for (let i = 0; i < kept.length; i++) {
    glassItems.push(windowItems(kept[i], 'glass'));
    cardItems.push(windowItems(kept[i], 'card'));
    lintelItems.push(windowItems(kept[i], 'lintel'));
    const sill = windowItems(kept[i], 'sill');
    if (!sill) missing++;
    else {
      if (sill.broken) broken++;
      sillItems.push(sill);
    }
  }

  const glassMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uFogColor: fogColor,
      uFogDensity: fogDensity,
      uFade: kitFadeUniform,
    },
    vertexShader: GLASS_VS,
    fragmentShader: GLASS_FS,
  });
  glassMat.name = 'harbor-facade-glass';
  const cardMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uCurtain: { value: curtain },
      uFogColor: fogColor,
      uFogDensity: fogDensity,
      uFade: kitFadeUniform,
    },
    vertexShader: CARD_VS,
    fragmentShader: CARD_FS,
  });
  cardMat.name = 'harbor-facade-card';

  const plane = new THREE.PlaneGeometry(1, 1);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const lod = createLod(camera);
  const glass = buildInstances({
    geometry: plane, material: glassMat, items: glassItems,
    name: 'facade-glass', size: 'small', tile: 8,
  });
  const cards = buildInstances({
    geometry: plane, material: cardMat, items: cardItems,
    name: 'facade-rooms', size: 'small', tile: 8,
  });
  const sills = buildInstances({
    geometry: box,     material: createKitMaterial('sillStone', {
      color: 0x9aa4ab, roughness: 0.78, metalness: 0.05,
    }),
    items: sillItems, name: 'facade-sills', size: 'small', tile: 8,
  });
  const lintels = buildInstances({
    geometry: box,     material: createKitMaterial('lintelIron', {
      color: 0x3c444c, roughness: 0.46, metalness: 0.7,
    }),
    items: lintelItems, name: 'facade-lintels', size: 'small', tile: 8,
  });

  const roofs = collectRoofs(buildings);
  const capped = {
    tanks: takeBudget(roofs.tanks, () => 'tank', profile),
    hvacs: takeBudget(roofs.hvacs, () => 'hvac', profile),
    vents: takeBudget(roofs.vents, () => 'vent', profile),
  };
  const geos = roofGeometries();
  const metal = roofMaterial('roofGalvanized', 0x6a7176, 0.8, 0.42);
  const paint = roofMaterial('roofPaint', 0x3e4650, 0.64, 0.5);
  const tanks = buildInstances({
    geometry: geos.tank, material: metal, items: capped.tanks,
    name: 'facade-tanks', size: 'large', tile: 8,
  });
  const hvacs = buildInstances({
    geometry: geos.hvac, material: paint, items: capped.hvacs,
    name: 'facade-hvac', size: 'large', tile: 8,
  });
  const vents = buildInstances({
    geometry: geos.vent, material: metal, items: capped.vents,
    name: 'facade-vents', size: 'large', tile: 8,
  });

  const root = new THREE.Group();
  root.name = 'facade-lane';
  root.add(sills.group, lintels.group, cards.group, glass.group, tanks.group, hvacs.group, vents.group);
  scene.add(root);
  let tiles = 0;
  tiles += track(lod, sills);
  tiles += track(lod, lintels);
  tiles += track(lod, cards, 2);
  tiles += track(lod, glass, 3);
  tiles += track(lod, tanks);
  tiles += track(lod, hvacs);
  tiles += track(lod, vents);
  lod.invalidate();
  lod.update();

  const api = {
    ready: true,
    profile,
    update() { lod.update(); },
    counts: {
      profile,
      windows: kept.length,
      sills: sillItems.length,
      sillsMissing: missing,
      sillsBroken: broken,
      lintels: lintelItems.length,
      rooms: cardItems.length,
      tanks: capped.tanks.length,
      hvac: capped.hvacs.length,
      vents: capped.vents.length,
      tiles,
    },
    cardMat,
  };
  window.__harborFacades = api;
  return api;
}
