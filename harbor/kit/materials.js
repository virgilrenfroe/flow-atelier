/**
 * Named MeshStandard materials. One onBeforeCompile path, one cache key,
 * so lanes that share features share a program. instanceColor is the tint.
 * aKit is (atlas tile, wear, roughness offset, seed), tile from a hash of
 * world XZ. Low-frequency world-XZ noise moves albedo and roughness.
 */
import * as THREE from 'three';

export const kitOnUniform = { value: 1 };
export const kitFadeUniform = { value: 1 };

const registry = {};

const ASSIGN = /* glsl */`
vKit = aKit;
vKit.x += uKitCols * 0.0;
#if defined(USE_INSTANCING)
  vKitWorld = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
#elif defined(USE_BATCHING)
  vKitWorld = (modelMatrix * batchingMatrix * vec4(position, 1.0)).xyz;
#else
  vKitWorld = (modelMatrix * vec4(position, 1.0)).xyz;
#endif
#ifdef USE_MAP
  if (uKitCols > 1.5) {
    float kitTile = floor(aKit.x * uKitCols + 0.001);
    kitTile = clamp(kitTile, 0.0, uKitCols - 1.0);
    float kitCell = 1.0 / uKitCols;
    vMapUv.x = (kitTile + clamp(vMapUv.x, 0.02, 0.98)) * kitCell;
  }
#endif
`;

const SHADE = /* glsl */`
{
  if (uKitFade < 0.995) {
    float kitDither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + vKit.w * 43.0) * 43758.5453);
    if (kitDither > uKitFade) discard;
  }
  if (uKitOn > 0.5) {
    vec2 kitG = vKitWorld.xz * 0.11;
    vec2 kitI = floor(kitG);
    vec2 kitF = fract(kitG);
    kitF = kitF * kitF * (3.0 - 2.0 * kitF);
    float kit00 = fract(sin(dot(kitI, vec2(127.1, 311.7))) * 43758.5453);
    float kit10 = fract(sin(dot(kitI + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
    float kit01 = fract(sin(dot(kitI + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float kit11 = fract(sin(dot(kitI + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float kitN = mix(mix(kit00, kit10, kitF.x), mix(kit01, kit11, kitF.x), kitF.y);
    float kitWear = clamp(vKit.y, 0.0, 1.0);
    float kitSea = smoothstep(-4.0, 8.0, vKitWorld.z);
    float kitLow = smoothstep(0.85, 0.02, vKitWorld.y);
    diffuseColor.rgb *= mix(0.90, 1.06, kitN);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.56, 0.48), kitWear * 0.4);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.2, 0.58, 0.28), kitWear * kitSea * kitLow * 0.5);
    roughnessFactor = clamp(roughnessFactor + (kitN - 0.5) * 0.16 + vKit.z + kitWear * 0.1, 0.05, 1.0);
  }
}
`;

export function bindKitProgram(mat) {
  if (!mat || mat.userData.kitBound) return mat;
  mat.userData.kitBound = true;
  if (!mat.userData.kitColsUniform) mat.userData.kitColsUniform = { value: 0 };
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (shader) => {
    if (prev) prev(shader);
    shader.uniforms.uKitOn = kitOnUniform;
    shader.uniforms.uKitFade = kitFadeUniform;
    shader.uniforms.uKitCols = mat.userData.kitColsUniform;
    if (shader.vertexShader.includes('vKitWorld')) return;
    shader.vertexShader = 'attribute vec4 aKit;\nvarying vec4 vKit;\nvarying vec3 vKitWorld;\nuniform float uKitCols;\n' + shader.vertexShader;
    const vertHook = shader.vertexShader.includes('vWearN = normalize(mat3(modelMatrix) * wearNw);')
      ? 'vWearN = normalize(mat3(modelMatrix) * wearNw);'
      : '#include <project_vertex>';
    shader.vertexShader = shader.vertexShader.replace(vertHook, vertHook + '\n' + ASSIGN);
    shader.fragmentShader = 'varying vec4 vKit;\nvarying vec3 vKitWorld;\nuniform float uKitOn;\nuniform float uKitFade;\nuniform float uKitCols;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_begin>',
      SHADE + '\n#include <lights_fragment_begin>'
    );
  };
  mat.customProgramCacheKey = function kitKey() {
    const base = prevKey ? prevKey.call(this) : '';
    return base + '|harbor-kit-v1';
  };
  mat.needsUpdate = true;
  return mat;
}

export function setKitCols(mat, cols) {
  if (!mat.userData.kitColsUniform) mat.userData.kitColsUniform = { value: 0 };
  mat.userData.kitColsUniform.value = cols;
  return mat;
}

const FAMILY = {
  paintedSteel: { color: 0x3c434c, metalness: 0.72, roughness: 0.48 },
  galvanized: { color: 0x646b70, metalness: 0.84, roughness: 0.4 },
  rust: { color: 0x6a3a22, metalness: 0.22, roughness: 0.84 },
  rubber: { color: 0x1a1c1e, metalness: 0.0, roughness: 0.94 },
  weatheredWood: { color: 0x5a4532, metalness: 0.0, roughness: 0.86 },
  crateWood: { color: 0x6b5340, metalness: 0.02, roughness: 0.8 },
};

export function createKitMaterial(name, extra) {
  const base = FAMILY[name] || { color: 0x888888, metalness: 0.0, roughness: 0.7 };
  const mat = new THREE.MeshStandardMaterial(Object.assign({
    color: base.color,
    metalness: base.metalness,
    roughness: base.roughness,
  }, extra || {}));
  mat.name = 'harbor-' + name;
  mat.userData.kitName = name;
  bindKitProgram(mat);
  registry[name] = mat;
  return mat;
}

for (const name of Object.keys(FAMILY)) createKitMaterial(name);

export function getMaterial(name) {
  return registry[name] || null;
}

export function materialNames() {
  return Object.keys(registry);
}

export { registry as materials };
