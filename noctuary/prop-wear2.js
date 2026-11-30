/**
 * Harbor prop wear — materials, chamfer, contact discs, rig variation.
 * Toggle: ?wear2=0 starts on the previous look. Key K swaps. Default is on.
 * No extra render pass. Colliders stay the caller's boxes.
 */
import * as THREE from "three";
import { buildChamferBox, CM, mulberry32 } from "./prop-wear-geom.mjs";

export { CM, mulberry32 };

export const wearUniform = { value: 1 };
export const wearTintUniform = { value: new THREE.Color(1, 1, 1) };

const listeners = [];
let wearFlag = true;

export function onWear2(fn) {
  listeners.push(fn);
}

export function wear2On() {
  return wearFlag;
}

export function setWear2(on) {
  wearFlag = !!on;
  wearUniform.value = wearFlag ? 1 : 0;
  for (let i = 0; i < listeners.length; i++) listeners[i](wearFlag);
  if (typeof window !== "undefined") {
    window.__propWear2 = {
      on: wearFlag,
      key: "K",
      query: "?wear2=0",
      toggle: () => setWear2(!wearFlag),
    };
  }
  return wearFlag;
}

const WEAR_VERT = /* glsl */`
varying vec3 vWearWorld;
varying vec3 vWearN;
`;

const WEAR_FRAG_HEAD = /* glsl */`
varying vec3 vWearWorld;
varying vec3 vWearN;
uniform float uWear2;
uniform vec3 uWearTint;
`;

const WEAR_FRAG = /* glsl */`
{
  float wearLuma = dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11));
  wearH = wearLuma;
  wearPhotoG = clamp(diffuseColor.rgb, vec3(0.04), vec3(0.55));
  vec2 wearG = vWearWorld.xz * 1.7;
  vec2 wearI = floor(wearG);
  vec2 wearF = fract(wearG);
  wearF = wearF * wearF * (3.0 - 2.0 * wearF);
  float wearN00 = fract(sin(dot(wearI, vec2(127.1, 311.7))) * 43758.5453);
  float wearN10 = fract(sin(dot(wearI + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
  float wearN01 = fract(sin(dot(wearI + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  float wearN11 = fract(sin(dot(wearI + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  float wearId = mix(mix(wearN00, wearN10, wearF.x), mix(wearN01, wearN11, wearF.x), wearF.y);
  float wearCurv = clamp(length(fwidth(normalize(vWearN))) * 24.0, 0.0, 1.0);
  float wearColX = smoothstep(0.78, 0.96, fract(sin(floor(vWearWorld.x * 8.0 + wearId * 5.0) * 12.9898) * 43758.5));
  float wearColZ = smoothstep(0.78, 0.96, fract(sin(floor(vWearWorld.z * 8.0 + wearId * 3.0) * 78.233) * 24634.6));
  float wearRun = smoothstep(0.72, 0.05, fract(vWearWorld.y * 2.2 + wearId * 2.7));
  float wearDrip = max(wearColX, wearColZ) * wearRun;
  float wearCrev = smoothstep(0.40, 0.05, wearLuma);
#if WEAR_ROLE == 1
  vec3 wearPhoto = clamp(diffuseColor.rgb, vec3(0.04), vec3(0.48));
  float wearSat = max(wearPhoto.r, max(wearPhoto.g, wearPhoto.b)) - min(wearPhoto.r, min(wearPhoto.g, wearPhoto.b));
  float wearOrange = smoothstep(0.03, 0.16, wearPhoto.r - wearPhoto.b);
  wearOrange *= smoothstep(0.04, 0.2, wearPhoto.g);
  float wearRed = smoothstep(0.05, 0.2, wearPhoto.r - wearPhoto.g);
  float wearRust = clamp(wearOrange * (0.35 + 0.65 * wearCrev) + wearDrip * 0.75 * (0.35 + wearCrev), 0.0, 1.0);
  wearRust = clamp(wearRust * mix(0.75, 1.2, wearId), 0.0, 1.0);
  float wearChip = smoothstep(0.28, 0.82, wearCurv);
  float wearGrey = 1.0 - smoothstep(0.035, 0.16, wearSat);
  float wearPaint = clamp(wearRed * (1.0 - wearChip) * (1.0 - wearRust * 0.5), 0.0, 1.0);
  float wearMetal = clamp(wearGrey * (1.0 - wearRust) * (1.0 - wearPaint) + wearChip * (1.0 - wearRust) * 0.85, 0.0, 1.0);
  vec3 wearRustC = mix(wearPhoto, vec3(0.32, 0.12, 0.04), 0.45);
  vec3 wearAlbedo = mix(wearPhoto, wearRustC, wearRust * 0.55);
  diffuseColor.rgb = mix(diffuseColor.rgb, wearAlbedo, uWear2);
  metalnessFactor = mix(metalnessFactor, mix(0.0, 1.0, wearMetal), uWear2);
  float wearRough = mix(0.38, 0.58, wearCrev);
  wearRough = mix(wearRough, mix(0.70, 0.90, wearCrev), wearRust);
  wearRough = mix(wearRough, mix(0.48, 0.82, wearCrev), wearPaint * (1.0 - wearMetal));
  wearRough = mix(wearRough, 0.22, wearChip * wearMetal);
  roughnessFactor = mix(roughnessFactor, clamp(wearRough, 0.18, 0.95), uWear2);
#else
  vec3 wearDirt = clamp(diffuseColor.rgb * uWearTint, vec3(0.04), vec3(0.50));
  float wearEdge = smoothstep(0.18, 0.72, wearCurv);
  float wearRoughD = mix(0.62, 0.93, wearCrev);
  wearRoughD = mix(wearRoughD, 0.34, wearEdge * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, wearDirt, uWear2);
  roughnessFactor = mix(roughnessFactor, clamp(wearRoughD, 0.28, 0.95), uWear2);
  metalnessFactor = mix(metalnessFactor, 0.0, uWear2);
#endif
}
`;

const WEAR_NORMAL = /* glsl */`
{
  vec3 wearN0 = normalize(normal);
  float wearDh1 = dFdx(wearH);
  float wearDh2 = dFdy(wearH);
  vec3 wearDp1 = dFdx(vWearWorld);
  vec3 wearDp2 = dFdy(vWearWorld);
  vec3 wearR1 = cross(wearDp2, wearN0);
  vec3 wearR2 = cross(wearN0, wearDp1);
  float wearDet = dot(wearDp1, wearR1);
  vec3 wearGrad = (wearR1 * wearDh1 + wearR2 * wearDh2) / max(abs(wearDet), 1e-5);
  if (wearDet < 0.0) wearGrad = -wearGrad;
  vec3 wearNp = normalize(wearN0 - wearGrad * 1.25);
  normal = normalize(mix(wearN0, wearNp, uWear2));
}
`;

export function bindPropWear(mat, role) {
  const roleBit = role === "iron" ? 1 : 0;
  mat.userData.wearRole = role;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (shader) => {
    if (prev) prev(shader, undefined);
    shader.uniforms.uWear2 = wearUniform;
    shader.uniforms.uWearTint = wearTintUniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${WEAR_VERT}`)
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>\nvec3 wearObjN = objectNormal;`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
vec4 wearW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  wearW = instanceMatrix * wearW;
#endif
#ifdef USE_BATCHING
  wearW = batchingMatrix * wearW;
#endif
wearW = modelMatrix * wearW;
vWearWorld = wearW.xyz;
vec3 wearNw = wearObjN;
#ifdef USE_INSTANCING
  wearNw = mat3(instanceMatrix) * wearNw;
#endif
#ifdef USE_BATCHING
  wearNw = mat3(batchingMatrix) * wearNw;
#endif
vWearN = normalize(mat3(modelMatrix) * wearNw);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n#define WEAR_ROLE ${roleBit}\n${WEAR_FRAG_HEAD}\nfloat wearH = 0.0;\nvec3 wearPhotoG = vec3(0.2);`
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>\n${WEAR_FRAG}`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>\n${WEAR_NORMAL}`
      )
      .replace(
        "vec3 totalEmissiveRadiance = emissive;",
        "vec3 totalEmissiveRadiance = emissive * mix(1.0, WEAR_ROLE == 1 ? 0.0 : 0.22, uWear2);"
      )
      .replace(
        "vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;",
        "vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;\n#if WEAR_ROLE == 1\n\toutgoingLight += wearPhotoG * (0.22 + 0.2 * (1.0 - metalnessFactor)) * uWear2;\n#endif"
      );
  };
  mat.customProgramCacheKey = () => {
    const base = prevKey ? prevKey.call(mat) : "";
    return `${base}|harbor-wear2|${roleBit}`;
  };
  mat.needsUpdate = true;
  return mat;
}

let contactGeo = null;
let contactMat = null;

function contactTexture() {
  const s = 64;
  const canvas = document.createElement("canvas");
  canvas.width = s;
  canvas.height = s;
  const g = canvas.getContext("2d");
  const grd = g.createRadialGradient(s / 2, s / 2, s * 0.04, s / 2, s / 2, s * 0.5);
  grd.addColorStop(0, "rgba(0,0,0,0.42)");
  grd.addColorStop(0.35, "rgba(0,0,0,0.16)");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function contactMaterial() {
  if (!contactMat) {
    contactMat = new THREE.MeshBasicMaterial({
      map: contactTexture(),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  }
  return contactMat;
}

export function contactPlane() {
  if (!contactGeo) {
    contactGeo = new THREE.PlaneGeometry(1, 1);
    contactGeo.rotateX(-Math.PI / 2);
  }
  return contactGeo;
}

export function makeContactMesh(count) {
  const mesh = new THREE.InstancedMesh(contactPlane(), contactMaterial(), count);
  mesh.name = "prop-contact";
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _p = new THREE.Vector3();

export function makeRig(poleX, poleZ, seed) {
  const rng = mulberry32(seed >>> 0);
  const deg = (1 + rng() * 2) * (Math.PI / 180);
  const ang = rng() * Math.PI * 2;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    Math.cos(ang) * deg,
    (rng() - 0.5) * 0.2,
    Math.sin(ang) * deg,
    "YXZ"
  ));
  return {
    poleX,
    poleZ,
    scale: 0.94 + rng() * 0.12,
    q,
    shiftX: 0,
    shiftZ: 0,
  };
}

export function varyMatrix(matrix, rig, target) {
  matrix.decompose(_pos, _quat, _scl);
  _p.set(_pos.x - rig.poleX, _pos.y, _pos.z - rig.poleZ);
  _p.multiplyScalar(Math.abs(rig.scale));
  _p.applyQuaternion(rig.q);
  _p.x += rig.poleX + rig.shiftX;
  _p.z += rig.poleZ + rig.shiftZ;
  _quat.premultiply(rig.q);
  _scl.multiplyScalar(Math.abs(rig.scale));
  target.compose(_p, _quat, _scl);
  return target;
}

export function varyPoint(x, y, z, rig, target) {
  target.set(x - rig.poleX, y, z - rig.poleZ);
  target.multiplyScalar(Math.abs(rig.scale));
  target.applyQuaternion(rig.q);
  target.x += rig.poleX + rig.shiftX;
  target.z += rig.poleZ + rig.shiftZ;
  return target;
}

export function chamferGeometry(sx, sy, sz, chamfer, mapUV) {
  const data = buildChamferBox(sx, sy, sz, chamfer);
  const uv = new Float32Array(data.uv.length);
  for (let i = 0; i < data.face.length; i++) {
    const u = data.uv[i * 2];
    const v = data.uv[i * 2 + 1];
    if (mapUV) {
      const m = mapUV(data.face[i], u, v);
      uv[i * 2] = m[0];
      uv[i * 2 + 1] = m[1];
    } else {
      uv[i * 2] = u;
      uv[i * 2 + 1] = v;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(data.position, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(data.normal, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const index = new Uint16Array(data.face.length);
  for (let i = 0; i < index.length; i++) index[i] = i;
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  try { geo.computeTangents(); } catch (err) { /* normal map still has a derivative backup */ }
  return geo;
}

export function cmChamfer(rng) {
  const cm = 1 + rng() * 1;
  return Math.min(2 * CM, Math.max(CM, cm * CM));
}

if (typeof window !== "undefined") {
  window.__propWear2 = {
    on: true,
    key: "K",
    query: "?wear2=0",
    toggle: () => setWear2(!wearFlag),
  };
}
