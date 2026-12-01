import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { live } from './live.js';

// Quay-tied modern boats and a quieter pair of fish schools.
// Hulls are Cannon bodies on the crate Archimedes path. Sealed soles and the
// water footprint discard stay with the meshes and water.js.
// Boats carry horn cleats only. Dock lines are drawn by the quay-edge rope
// module (#55) from pose()[i].bow / .stern; nothing here draws a rope.
// Shells sample a boat atlas per type (RIB, open tender, cabin launch).
// Near-white cells take the gelcoat tint. Marks are original name boards only:
// HARBOR, SIGNAL, QUAY, FENESTRA. Crate wood stays off the hulls.
export function installHarborCraft(deps) {
  const {
    scene, camera, controls, params, BLOOM_LAYER,
    ORBIT_FOV, WATER_NEAR_Z, WATER_D, WATER_AMP, WATER_Y, waterMat, freezeMotion,
    SEAWALL_Z, faceTop, atlasBase, atlasLoader,
    basinBuoy, physFreeze, physCrateMat, physAdd, physHooks, physCrates, crateInBasinXZ,
    crateWearMat, stampHarborCrateUVs, CRATE_FACE_ROW,
  } = deps;

  // ——— Basin craft: working boats + surface fish ———
  // Hulls join the crate buoyancy path. Cleat points are published in pose().
  // Wave height copies the water shader's Gerstner vertical.
  const harborCraftRoot = new THREE.Group();
  harborCraftRoot.name = 'harbor-craft';
  scene.add(harborCraftRoot);

  const harborFishTime = { value: 0 };
  const harborA = new THREE.Vector3();
  const harborB = new THREE.Vector3();
  const harborC = new THREE.Vector3();
  const harborD = new THREE.Vector3();
  const harborBasis = new THREE.Matrix4();
  const harborDummy = new THREE.Object3D();
  const harborBoatWorld = new THREE.Vector3();
  const harborBoatQuat = new THREE.Quaternion();
  const HARBOR_WAVE_MESH_Z = WATER_NEAR_Z + WATER_D * 0.5;

  function harborWaveY(x, z, t) {
    const a = WATER_AMP;
    if (!(a > 0)) return WATER_Y;
    const lx = x;
    const ly = HARBOR_WAVE_MESH_Z - z;
    const gy = (dx, dz, amp, len, speed, phase) => {
      const k = 6.28318530718 / Math.max(len, 0.001);
      const inv = 1 / Math.hypot(dx, dz);
      const f = k * ((dx * inv) * lx + (dz * inv) * ly - speed * t) + phase;
      return amp * Math.sin(f);
    };
    return WATER_Y
      + gy(1.00, 0.35, a * 0.95, 4.20, 0.48, 0.0)
      + gy(-0.55, 1.00, a * 0.58, 2.40, 0.65, 1.3)
      + gy(0.40, -0.85, a * 0.32, 1.35, 0.85, 2.1)
      + gy(0.90, 0.70, a * 0.18, 0.75, 1.20, 0.7);
  }

  function harborOrientShell(positions, indices) {
    const kept = [];
    for (let t = 0; t < indices.length; t += 3) {
      let ia = indices[t];
      let ib = indices[t + 1];
      let ic = indices[t + 2];
      const ax = positions[ia * 3], ay = positions[ia * 3 + 1], az = positions[ia * 3 + 2];
      const bx = positions[ib * 3], by = positions[ib * 3 + 1], bz = positions[ib * 3 + 2];
      const cx = positions[ic * 3], cy = positions[ic * 3 + 1], cz = positions[ic * 3 + 2];
      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const acx = cx - ax, acy = cy - ay, acz = cz - az;
      let nx = aby * acz - abz * acy;
      let ny = abz * acx - abx * acz;
      let nz = abx * acy - aby * acx;
      if (Math.abs(nx) + Math.abs(ny) + Math.abs(nz) < 1e-7) continue;
      const mx = (ax + bx + cx) / 3;
      const my = (ay + by + cy) / 3;
      const mz = (az + bz + cz) / 3;
      if (nx * mx + ny * my + nz * mz < 0) {
        const swap = ib; ib = ic; ic = swap;
      }
      kept.push(ia, ib, ic);
    }
    return kept;
  }

  // Same cell math as crateAtlasUV, with the 2% inset the box stamper uses.
  function harborAtlasUV(col, row, lu, lv) {
    const du = 0.2;
    const dv = 0.25;
    const inset = 0.02;
    const u = inset + THREE.MathUtils.clamp(lu, 0, 1) * (1 - inset * 2);
    const v = inset + THREE.MathUtils.clamp(lv, 0, 1) * (1 - inset * 2);
    return [
      col * du + u * du,
      (1 - (row + 1) * dv) + v * dv,
    ];
  }

  function harborFinishGeo(geo) {
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    try {
      geo.computeTangents();
    } catch (err) {
      /* a tube can skip tangents; the normal map still has a usable basis */
    }
    return geo;
  }

  // Boat atlases are 4×4. Row 0 is the top of the PNG, same as harborAtlasUV.
  // Cells: hull, tube, trim, transom / deck, seat, console, roof /
  // glass, metal, cowl, rubber / HARBOR, SIGNAL, QUAY, FENESTRA.
  function harborCellUV(col, row, lu, lv) {
    const d = 0.25;
    const inset = 0.015;
    const u = inset + THREE.MathUtils.clamp(lu, 0, 1) * (1 - inset * 2);
    const v = inset + THREE.MathUtils.clamp(lv, 0, 1) * (1 - inset * 2);
    return [
      col * d + u * d,
      (1 - (row + 1) * d) + v * d,
    ];
  }

  function harborStampBoat(geo, col, row) {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const at = harborCellUV(col, row, uv.getX(i), uv.getY(i));
      uv.setXY(i, at[0], at[1]);
    }
    uv.needsUpdate = true;
    return harborFinishGeo(geo);
  }

  function harborStampRepeat(geo, col, row, reps) {
    const uv = geo.attributes.uv;
    const n = reps || 1;
    for (let i = 0; i < uv.count; i++) {
      const lu = uv.getX(i) * n;
      const at = harborCellUV(col, row, lu - Math.floor(lu), uv.getY(i));
      uv.setXY(i, at[0], at[1]);
    }
    uv.needsUpdate = true;
    return harborFinishGeo(geo);
  }

  function harborStampCell(geo, col, row) {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const at = harborAtlasUV(col, row, uv.getX(i), uv.getY(i));
      uv.setXY(i, at[0], at[1]);
    }
    uv.needsUpdate = true;
    return harborFinishGeo(geo);
  }

  // Plank scale of a quay crate. Packed UV is (column * 16 + repeats, row * 16 + repeats).
  // The fragment fold lives in harborInstallRepeat so a quad can cross a seam
  // without smearing into the next atlas cell.
  const HARBOR_PLANK = 0.38;
  function harborPackedUV(col, row, lu, lv) {
    return [col * 16 + lu, row * 16 + lv];
  }

  function harborInstallRepeat(mat) {
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          'void main() {',
          `vec2 harborCrateUv(vec2 p) {
            float col = floor(p.x / 16.0);
            float row = floor(p.y / 16.0);
            float lu = fract(p.x - col * 16.0);
            float lv = fract(p.y - row * 16.0);
            return vec2(
              (col + 0.02 + lu * 0.96) * 0.2,
              (1.0 - (row + 1.0) * 0.25) + (0.02 + lv * 0.96) * 0.25
            );
          }
          void main() {`
        )
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          #ifdef USE_MAP
            vMapUv = harborCrateUv(uv);
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv = harborCrateUv(uv);
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv = harborCrateUv(uv);
          #endif
          #ifdef USE_EMISSIVEMAP
            vEmissiveMapUv = harborCrateUv(uv);
          #endif`
        );
    };
    mat.customProgramCacheKey = () => 'harbor-crate-repeat-v1';
  }

  // Per-type profile. The planform (beam station curve, transom, bowPow) is the
  // same harborBeamK family water.js uses for its discard, so the footprint
  // still matches. Silhouette comes from section, keel line, sheer and rake.
  //   section  'round' soft bilge | 'chine' hard chine | 'deepv' RIB bottom
  //   planing  0 rockered keel, 1 straight keel aft with the forefoot rising
  //   stemRake forward travel of the stem per unit height above the waterline
  //   transomRake aft travel of the transom per unit height
  function harborProfile(spec) {
    const p = spec.profile || {};
    const pick = (v, d) => (v == null ? d : v);
    return {
      section: pick(p.section, spec.kind === 'rib' ? 'deepv' : 'chine'),
      chineV: pick(p.chineV, spec.kind === 'rib' ? 0.42 : spec.kind === 'cabin' ? 0.46 : 0.5),
      chineX: pick(p.chineX, 0.86),
      chineK: pick(p.chineK, 0.32),
      keelX: pick(p.keelX, 0.06),
      planing: pick(p.planing, 0),
      spring: pick(p.spring, 0.16),
      stemRake: pick(p.stemRake, 0.3),
      transomRake: pick(p.transomRake, 0.15),
    };
  }

  // Section in the station plane. x is half-breadth, y is height.
  // Sheer lands on halfB so the planform still matches the water footprint.
  function harborSection(pr, v, halfB, keelY, sheer) {
    if (pr.section === 'round') {
      // Soft round bilge: no chine, the side turns into the bottom.
      const a = v * Math.PI * 0.5;
      const sx = Math.pow(Math.sin(a), 0.6);
      return {
        x: halfB * (pr.keelX + (1 - pr.keelX) * sx),
        y: keelY + (sheer - keelY) * Math.pow(1 - Math.cos(a), 0.85),
      };
    }
    const chine = pr.chineV;
    const chineY = Math.min(-0.012, keelY * pr.chineK);
    if (v <= chine) {
      const u = v / chine;
      return {
        x: halfB * (pr.keelX + (pr.chineX - pr.keelX) * Math.pow(u, 0.92)),
        y: keelY + (chineY - keelY) * Math.pow(u, 1.08),
      };
    }
    const u = (v - chine) / (1 - chine);
    return {
      x: halfB * (pr.chineX + (1 - pr.chineX) * Math.pow(u, 0.7)),
      y: chineY + (sheer - chineY) * Math.pow(u, 0.85),
    };
  }

  // Shared by the hull, the sole, the foredeck and the cleat points.
  function harborStation(spec, pr, t) {
    let beamK;
    const bowPow = spec.bowPow == null ? 0.8 : spec.bowPow;
    if (t < 0.14) beamK = spec.transom * 0.82 + (0.94 - spec.transom * 0.82) * (t / 0.14);
    else if (t < 0.56) beamK = 0.94 + 0.06 * Math.sin(((t - 0.14) / 0.42) * Math.PI);
    else beamK = Math.max(0.04, Math.pow(1 - (t - 0.56) / 0.44, bowPow));
    const rock = 0.52 + 0.48 * Math.sin(Math.min(t, 0.94) * Math.PI);
    const plane = t < 0.55 ? 0.94 + 0.06 * (t / 0.55) : 1 - 0.78 * Math.pow((t - 0.55) / 0.45, 1.5);
    const keelY = -spec.draft * (rock + (plane - rock) * pr.planing);
    const sheer = spec.freeboard * (0.86 + spec.bowRise * Math.pow(t, 1.4) + pr.spring * Math.pow(1 - t, 2));
    return { halfB: spec.beam * 0.5 * beamK, keelY, sheer, z: -spec.length * 0.5 + t * spec.length };
  }
  // Stem and transom rake. Zero at the waterline, so the water footprint holds.
  function harborRakeZ(pr, t, y) {
    const bow = THREE.MathUtils.smoothstep(t, 0.62, 1.0);
    const aft = 1 - THREE.MathUtils.smoothstep(t, 0.0, 0.1);
    return pr.stemRake * y * bow - pr.transomRake * y * aft;
  }
  // Hull atlas v is height, not section index: 0 keel, HARBOR_WL_V waterline,
  // 1 sheer. Boot top, waterline grime and the sheer band land where they
  // would on a real hull at every station.
  const HARBOR_WL_V = 0.3;
  function harborHullV(y, keelY, sheer) {
    if (y <= 0) return HARBOR_WL_V * (1 - THREE.MathUtils.clamp(y / Math.min(keelY, -1e-4), 0, 1));
    return HARBOR_WL_V + (1 - HARBOR_WL_V) * THREE.MathUtils.clamp(y / Math.max(sheer, 1e-4), 0, 1);
  }

  function harborHull(spec) {
    // Two strips that meet at the chine but do not share vertices, so the
    // chine stays a crease instead of a smoothed blob.
    const pr = harborProfile(spec);
    const S = 22;
    const chineV = pr.section === 'round' ? 0.5 : pr.chineV;
    const nBot = 7;
    const nTop = 6;
    const positions = [];
    const uvs = [];
    const indices = [];
    const sheerS = [];
    const sheerP = [];
    const wlS = [];
    const wlP = [];
    const sternRing = [];
    const sternZ = -spec.length * 0.5;
    const tile = 0.48;
    const push = (x, y, z, lv) => {
      positions.push(x, y, z);
      const along = (z - sternZ) / Math.max(spec.length, 1e-4);
      const lu = along * Math.max(2.4, spec.length / tile);
      const at = harborCellUV(0, 0, lu - Math.floor(lu), lv);
      uvs.push(at[0], at[1]);
      return positions.length / 3 - 1;
    };

    const stations = [];
    for (let i = 0; i < S; i++) {
      const t = i / (S - 1);
      const st = harborStation(spec, pr, t);
      const sample = (v) => {
        const s = harborSection(pr, v, st.halfB, st.keelY, st.sheer);
        return { x: s.x, y: s.y, z: st.z + harborRakeZ(pr, t, s.y), v: harborHullV(s.y, st.keelY, st.sheer) };
      };
      const bot = [];
      for (let j = 0; j < nBot; j++) bot.push(sample((chineV * j) / (nBot - 1)));
      const top = [];
      for (let j = 0; j < nTop; j++) top.push(sample(chineV + ((1 - chineV) * j) / (nTop - 1)));
      stations.push({ bot, top });
      const sh = top[nTop - 1];
      sheerS.push({ x: sh.x, y: sh.y, z: sh.z, t });
      sheerP.push({ x: -sh.x, y: sh.y, z: sh.z, t });
      if (i === 0) {
        for (let j = nTop - 1; j >= 0; j--) sternRing.push({ x: top[j].x, y: top[j].y, z: top[j].z });
        for (let j = nBot - 2; j >= 0; j--) sternRing.push({ x: bot[j].x, y: bot[j].y, z: bot[j].z });
        for (let j = 1; j < nBot; j++) sternRing.push({ x: -bot[j].x, y: bot[j].y, z: bot[j].z });
        for (let j = 1; j < nTop; j++) sternRing.push({ x: -top[j].x, y: top[j].y, z: top[j].z });
      }
      const ring = bot.concat(top.slice(1));
      let wlX = ring[0].x;
      for (let j = 0; j < ring.length - 1; j++) {
        const y0 = ring[j].y;
        const y1 = ring[j + 1].y;
        if ((y0 <= 0 && y1 >= 0) || (y0 >= 0 && y1 <= 0)) {
          const u = (0 - y0) / (y1 - y0 || 1e-4);
          wlX = ring[j].x + (ring[j + 1].x - ring[j].x) * THREE.MathUtils.clamp(u, 0, 1);
          break;
        }
      }
      wlS.push({ x: Math.max(wlX, 0.012), z: st.z });
      wlP.push({ x: -Math.max(wlX, 0.012), z: st.z });
    }

    const addStrip = (key) => {
      const n = stations[0][key].length;
      const P = n * 2 - 1;
      const base = positions.length / 3;
      for (let i = 0; i < S; i++) {
        const ring = stations[i][key];
        for (let j = n - 1; j >= 0; j--) {
          const p = ring[j];
          push(p.x, p.y, p.z, p.v);
        }
        for (let j = 1; j < n; j++) {
          const p = ring[j];
          push(-p.x, p.y, p.z, p.v);
        }
      }
      for (let i = 0; i < S - 1; i++) {
        for (let k = 0; k < P - 1; k++) {
          const a = base + i * P + k;
          const b = base + i * P + k + 1;
          const c = base + (i + 1) * P + k + 1;
          const d = base + (i + 1) * P + k;
          indices.push(a, d, b, b, d, c);
        }
      }
      return { base, P };
    };
    const botStrip = addStrip('bot');
    const topStrip = addStrip('top');

    // Stem: a short line from forefoot to the sheer, not a single point,
    // so a raked bow reads as a stem and not a pinch.
    const bowSheer = sheerS[S - 1].y;
    const stemBaseZ = spec.length * 0.5 + spec.length * 0.028;
    const stemTop = { y: bowSheer, z: stemBaseZ + pr.stemRake * bowSheer };
    const stemY = bowSheer * 0.42 + (-spec.draft * 0.25);
    const stemIndex = push(0, stemY, stemBaseZ + harborRakeZ(pr, 1, stemY), harborHullV(stemY, -spec.draft * 0.5, bowSheer));
    const fan = (strip) => {
      const bowRing = strip.base + (S - 1) * strip.P;
      for (let k = 0; k < strip.P - 1; k++) indices.push(stemIndex, bowRing + k, bowRing + k + 1);
    };
    fan(botStrip);
    fan(topStrip);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(harborOrientShell(positions, indices));
    harborFinishGeo(geo);
    return { geo, sheerS, sheerP, wlS, wlP, sternRing, stemTop, pr };
  }

  // Stern is its own mesh so the front-row stencil does not share vertices
  // with the side planks (that interpolation would smear across atlas cells).
  function harborTransomMesh(spec, ring) {
    const positions = [];
    const uvs = [];
    const indices = [];
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      sx += p.x;
      sy += p.y;
      sz += p.z;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const n = ring.length;
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    const push = (p) => {
      positions.push(p.x, p.y, p.z);
      const at = harborCellUV(3, 0, (p.x - minX) / spanX, (p.y - minY) / spanY);
      uvs.push(at[0], at[1]);
    };
    push({ x: sx / n, y: sy / n, z: sz / n - 0.012 });
    for (let i = 0; i < n; i++) push(ring[i]);
    for (let k = 0; k < n; k++) indices.push(0, k + 1, ((k + 1) % n) + 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(harborOrientShell(positions, indices));
    harborFinishGeo(geo);
    const mesh = new THREE.Mesh(geo, harborBoatRole(spec.kind, 'hull', spec.gel));
    mesh.name = 'transom';
    mesh.renderOrder = 2;
    return mesh;
  }

  // Clones of the quay crate material. UVs pick the column; maps arrive
  // asynchronously and syncHarborBoatWear copies them onto every clone.
  // Polygon offset stays off the shared crateWearMat.
  const harborBoatWear = [];
  function harborWearClone(side, factor) {
    const mat = crateWearMat.clone();
    mat.vertexColors = false;
    mat.side = side;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = factor;
    mat.polygonOffsetUnits = -2;
    harborBoatWear.push(mat);
    return mat;
  }
  const harborHullWear = harborWearClone(THREE.FrontSide, -1.5);
  const harborDeckWear = harborWearClone(THREE.DoubleSide, -2);
  const harborFitWear = harborWearClone(THREE.DoubleSide, -2);
  harborInstallRepeat(harborHullWear);
  harborInstallRepeat(harborDeckWear);
  // Gelcoat stands in for the crate plank on the shell. Night emissive is the
  // same warm key as crateWearMat, without the wood grain. Atlas sampling stays
  // on name plates and the odd deck crate.
  const harborGelcoats = new Map();
  function harborGelcoat(hex, opts) {
    const side = (opts && opts.side) || THREE.FrontSide;
    const deck = !!(opts && opts.deck);
    const key = (hex >>> 0) + (deck ? ':d' : ':h') + side;
    let mat = harborGelcoats.get(key);
    if (mat) return mat;
    const color = new THREE.Color(hex >>> 0);
    if (deck) color.multiplyScalar(0.72);
    const emissive = color.clone().lerp(new THREE.Color(0xfff1dc), deck ? 0.22 : 0.35);
    mat = new THREE.MeshStandardMaterial({
      color,
      roughness: deck ? 0.62 : 0.36,
      metalness: 0.02,
      emissive,
      emissiveIntensity: 0.08,
      side,
      polygonOffset: true,
      polygonOffsetFactor: -1.4,
      polygonOffsetUnits: -2,
    });
    harborGelcoats.set(key, mat);
    return mat;
  }
  function syncHarborBoatWear() {
    for (let i = 0; i < harborBoatWear.length; i++) {
      const mat = harborBoatWear[i];
      mat.map = crateWearMat.map;
      mat.emissiveMap = crateWearMat.emissiveMap;
      mat.normalMap = crateWearMat.normalMap;
      if (crateWearMat.normalMap) mat.normalScale.copy(crateWearMat.normalScale);
      mat.roughnessMap = crateWearMat.roughnessMap;
      mat.roughness = crateWearMat.roughness;
      mat.metalness = crateWearMat.metalness;
      mat.color.copy(crateWearMat.color);
      mat.emissive.copy(crateWearMat.emissive);
      mat.emissiveIntensity = crateWearMat.emissiveIntensity;
      mat.needsUpdate = true;
    }
  }
  live.syncBoatWear = syncHarborBoatWear;
  syncHarborBoatWear();

  // One sheet per type. Tinted roles multiply a near-white cell by the gelcoat.
  // Baked roles (tube, vinyl, glass, metal, marks) stay at white so the atlas color holds.
  const HARBOR_BOAT_TINT = { hull: 1, deck: 1, console: 1, roof: 1 };
  const harborBoatMats = [];
  const harborRoleMats = [];
  const harborBoatSheets = { rib: null, tender: null, cabin: null };
  const harborAtlasPx = { rib: 0, tender: 0, cabin: 0 };

  // One lit material per type and surface state carries every finish on a
  // boat. What used to be separate materials (tint, metalness, glow, normal
  // strength) rides on vertex attributes, set when the boat is merged, so a
  // hull is a couple of draws instead of one per finish.
  function harborBoatShade(shader) {
    const normalChunk = THREE.ShaderChunk.normal_fragment_maps;
    const normalFin = normalChunk.indexOf('mapN.xy *= normalScale;') >= 0
      ? normalChunk.replace('mapN.xy *= normalScale;', 'mapN.xy *= vBoatMN.y;')
      : '#include <normal_fragment_maps>';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aBoatEmi;\nattribute vec2 aBoatMN;\nvarying vec3 vBoatEmi;\nvarying vec2 vBoatMN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBoatEmi = aBoatEmi;\nvBoatMN = aBoatMN;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBoatEmi;\nvarying vec2 vBoatMN;')
      .replace('#include <emissivemap_fragment>',
        '#ifdef USE_EMISSIVEMAP\n  totalEmissiveRadiance = vBoatEmi * texture2D( emissiveMap, vEmissiveMapUv ).rgb;\n#else\n  totalEmissiveRadiance = vBoatEmi;\n#endif')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vBoatMN.x;')
      .replace('#include <normal_fragment_maps>', normalFin);
  }
  function harborBoatShared(kind, side, poly) {
    const key = kind + '|' + side + '|' + poly;
    for (let i = 0; i < harborBoatMats.length; i++) {
      if (harborBoatMats[i].key === key) return harborBoatMats[i].mat;
    }
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.03,
      side,
      polygonOffset: true,
      polygonOffsetFactor: poly,
      polygonOffsetUnits: -2,
    });
    mat.onBeforeCompile = harborBoatShade;
    mat.customProgramCacheKey = () => 'harbor-boat-fin-v1';
    mat.name = 'harbor-boat-' + kind;
    const entry = { key, kind, mat };
    harborBoatMats.push(entry);
    const sheet = harborBoatSheets[kind];
    if (sheet) harborBindBoatMat(entry, sheet);
    return mat;
  }

  function harborBindBoatMat(entry, sheet) {
    const mat = entry.mat;
    mat.map = sheet.color;
    mat.normalMap = sheet.normal;
    mat.roughnessMap = sheet.rough;
    mat.roughness = 1;
    mat.emissiveMap = sheet.emit;
    mat.needsUpdate = true;
  }

  // A role is a finish description. The material it returns is never drawn;
  // harborMergeBoat reads it and bakes it into the boat's vertex attributes.
  function harborBoatRole(kind, role, hex, opts) {
    const tinted = !!HARBOR_BOAT_TINT[role];
    const colorHex = tinted ? (hex >>> 0) : 0xffffff;
    const side = (opts && opts.side) || THREE.FrontSide;
    const color = new THREE.Color(colorHex);
    if (role === 'deck') color.multiplyScalar(0.94);
    const glass = role === 'glass';
    const metal = role === 'metal';
    const metalness = metal ? 0.7 : 0.03;
    const ei = glass ? 0.62 : role === 'mark' ? 0.16 : 0.035;
    const poly = role === 'deck' ? -2 : -1.4;
    const n = role === 'deck' ? 1.25 : role === 'hull' ? 0.95 : 0.6;
    const emi = new THREE.Color(glass ? 0xffb15e : 0xfff1dc).multiplyScalar(ei);
    const key = [kind, color.getHexString(), metalness, emi.getHexString(), poly, n, side].join(':');
    for (let i = 0; i < harborRoleMats.length; i++) {
      if (harborRoleMats[i].userData.boatFin.key === key) return harborRoleMats[i];
    }
    const mat = new THREE.MeshBasicMaterial();
    mat.userData.boatFin = { key, kind, side, poly, color, emi, metalness, n };
    harborRoleMats.push(mat);
    return mat;
  }
  const HARBOR_DECK_Y = 0.052;
  const harborIronMat = new THREE.MeshStandardMaterial({
    color: 0x2c3138, roughness: 0.42, metalness: 0.64,
    emissive: 0x2a2824, emissiveIntensity: 0.08,
  });
  const harborAlumMat = new THREE.MeshStandardMaterial({
    color: 0xc5ccd2, roughness: 0.28, metalness: 0.72,
    emissive: 0x8d8880, emissiveIntensity: 0.05,
  });
  const harborTubeMat = new THREE.MeshStandardMaterial({
    color: 0x4c545c, roughness: 0.72, metalness: 0.03,
    emissive: 0x3e3934, emissiveIntensity: 0.08,
  });
  const harborFenderMat = new THREE.MeshStandardMaterial({
    color: 0x16181c, roughness: 0.74, metalness: 0.06,
  });
  const harborGlassMat = new THREE.MeshStandardMaterial({
    color: 0xffe2b8, emissive: 0xffb15e, emissiveIntensity: 1.15,
    roughness: 0.22, metalness: 0.0,
  });
  const harborPortMat = new THREE.MeshStandardMaterial({
    color: 0xff4040, emissive: 0xff2020, emissiveIntensity: 1.8, roughness: 0.35,
  });
  const harborStbdMat = new THREE.MeshStandardMaterial({
    color: 0x3dff7a, emissive: 0x1ec85a, emissiveIntensity: 1.6, roughness: 0.35,
  });
  // Dock-line gauge (3/8 in), kept here as the shared figure for the quay-edge
  // rope module. The boats themselves draw no rope.
  const HARBOR_ROPE_D = 0.009525;

  function harborNamePlate(spec, w, h) {
    const geo = harborStampBoat(new THREE.PlaneGeometry(w, h), spec.atlasCol, 3);
    const plate = new THREE.Mesh(geo, harborBoatRole(spec.kind, 'mark'));
    plate.name = 'mark-plate';
    return plate;
  }

  // Closed sole on the sheer planform, plus a coaming up to the rail.
  // The sole meets the stem and the transom. Water inside that outline is
  // discarded in the basin shader, so a crest cannot draw over the sole.
  function harborSeal(spec, sheerS, sheerP, stemZ) {
    const group = new THREE.Group();
    const positions = [];
    const uvs = [];
    const indices = [];
    const n = sheerS.length;
    const deckY = HARBOR_DECK_Y;
    const push = (x, y, z) => {
      positions.push(x, y, z);
      const tile = Math.max(spec.beam * 0.48, 0.32);
      const lu = (x + spec.beam * 0.5) / tile;
      const lv = (z + spec.length * 0.5) / tile;
      const at = harborCellUV(0, 1, lu - Math.floor(lu), lv - Math.floor(lv));
      uvs.push(at[0], at[1]);
      return positions.length / 3 - 1;
    };
    const ring = [];
    for (let i = 0; i < n; i++) ring.push(sheerS[i]);
    ring.push({ x: 0, y: sheerS[n - 1].y, z: stemZ });
    for (let i = n - 1; i >= 0; i--) ring.push(sheerP[i]);
    // Cap rail a hair outside the sheer so the sole covers the water clip.
    const cap = 0.028;
    const rim = ring.map((p, i) => {
      const prev = ring[(i + ring.length - 1) % ring.length];
      const next = ring[(i + 1) % ring.length];
      let ax = p.x - prev.x;
      let az = p.z - prev.z;
      let bx = next.x - p.x;
      let bz = next.z - p.z;
      const al = Math.hypot(ax, az) || 1;
      const bl = Math.hypot(bx, bz) || 1;
      ax /= al; az /= al; bx /= bl; bz /= bl;
      const rx = az;
      const rz = -ax;
      let mx = rx + bz;
      let mz = rz - bx;
      const ml = Math.hypot(mx, mz) || 1;
      mx /= ml; mz /= ml;
      const denom = Math.max(0.5, mx * rx + mz * rz);
      const m = Math.min(cap / denom, cap);
      return { x: p.x + mx * m, y: p.y, z: p.z + mz * m };
    });
    const port = [];
    const stbd = [];
    for (let i = 0; i < n; i++) {
      const pRim = rim[ring.length - 1 - i];
      const sRim = rim[i];
      port.push(push(pRim.x, deckY, pRim.z));
      stbd.push(push(sRim.x, deckY, sRim.z));
    }
    const stemRim = rim[n];
    const stem = push(stemRim.x, deckY, stemRim.z);
    for (let i = 0; i < n - 1; i++) {
      indices.push(port[i], stbd[i], stbd[i + 1], port[i], stbd[i + 1], port[i + 1]);
    }
    indices.push(port[n - 1], stbd[n - 1], stem);
    const gBot = [];
    const gTop = [];
    for (let i = 0; i < rim.length; i++) {
      const p = rim[i];
      const yTop = Math.max(p.y, deckY + 0.02);
      gBot.push(push(p.x, deckY, p.z));
      gTop.push(push(p.x, yTop, p.z));
    }
    for (let i = 0; i < rim.length; i++) {
      const j = (i + 1) % rim.length;
      indices.push(gBot[i], gBot[j], gTop[j], gBot[i], gTop[j], gTop[i]);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    harborFinishGeo(geo);
    const sole = new THREE.Mesh(geo, harborBoatRole(spec.kind, 'deck', spec.gel, { side: THREE.DoubleSide }));
    sole.renderOrder = 2;
    sole.frustumCulled = false;
    sole.name = 'hull-seal';
    group.add(sole);
    return group;
  }

  function harborMark(group, spec, x, y, z, ry, w, h) {
    const plate = harborNamePlate(spec, w, h);
    plate.position.set(x, y, z);
    plate.rotation.y = ry;
    group.add(plate);
    return plate;
  }

  function harborBench(group, spec, deckY, z, depth) {
    const w = spec.beam * (spec.kind === 'rib' ? 0.52 : 0.62);
    const cushion = 0.032;
    const base = 0.08;
    const d = depth || 0.18;
    const vinyl = harborBoatRole(spec.kind, 'seat');
    const seat = new THREE.Mesh(harborStampBoat(new THREE.BoxGeometry(w, cushion, d), 1, 1), vinyl);
    seat.position.set(0, deckY + base + cushion * 0.5, z);
    group.add(seat);
    const ped = new THREE.Mesh(
      harborStampBoat(new THREE.BoxGeometry(w * 0.7, base, d * 0.7), 2, 1),
      harborBoatRole(spec.kind, 'console', spec.gel),
    );
    ped.position.set(0, deckY + base * 0.5, z);
    group.add(ped);
  }

  function harborOutboard(group, spec) {
    const motor = new THREE.Group();
    const cowlMat = harborBoatRole(spec.kind, 'cowl');
    const metal = harborBoatRole(spec.kind, 'metal');
    const clampY = Math.max(0.08, spec.freeboard * 0.62);
    const clamp = new THREE.Mesh(
      harborStampBoat(new THREE.BoxGeometry(0.09, 0.04, 0.038), 1, 2),
      metal,
    );
    clamp.position.set(0, clampY, 0.008);
    motor.add(clamp);
    const cowl = new THREE.Mesh(
      harborStampBoat(new THREE.BoxGeometry(0.11, 0.15, 0.125), 2, 2),
      cowlMat,
    );
    cowl.position.set(0, clampY + 0.095, -0.008);
    motor.add(cowl);
    const hood = new THREE.Mesh(
      harborStampBoat(new THREE.BoxGeometry(0.088, 0.04, 0.1), 2, 2),
      cowlMat,
    );
    hood.position.set(0, clampY + 0.185, -0.004);
    motor.add(hood);
    const shaftLen = Math.max(0.14, spec.freeboard * 0.9);
    const leg = new THREE.Mesh(
      harborStampBoat(new THREE.BoxGeometry(0.026, shaftLen, 0.03), 1, 2),
      metal,
    );
    leg.position.set(0, clampY - shaftLen * 0.42, 0.012);
    motor.add(leg);
    const gear = new THREE.Mesh(
      harborStampBoat(new THREE.BoxGeometry(0.038, 0.042, 0.125), 1, 2),
      metal,
    );
    gear.position.set(0, 0.012, 0.028);
    motor.add(gear);
    const skeg = new THREE.Mesh(
      harborStampBoat(new THREE.BoxGeometry(0.007, 0.048, 0.07), 1, 2),
      metal,
    );
    skeg.position.set(0, -0.018, 0.012);
    motor.add(skeg);
    motor.position.set(0, 0, -spec.length * 0.5 - 0.012);
    group.add(motor);
  }

  function harborConsole(group, spec, deckY, z, size) {
    const w = (size && size.w) || spec.beam * 0.36;
    const h = (size && size.h) || 0.32;
    const d = (size && size.d) || 0.2;
    const box = new THREE.Mesh(
      harborStampBoat(new THREE.BoxGeometry(w, h, d), 2, 1),
      harborBoatRole(spec.kind, 'console', spec.gel),
    );
    box.position.set(0, deckY + h * 0.5 + 0.012, z);
    group.add(box);
    const dash = new THREE.Mesh(
      harborStampBoat(new THREE.BoxGeometry(w * 0.96, 0.016, d * 0.62), 2, 1),
      harborBoatRole(spec.kind, 'console', spec.gel),
    );
    dash.position.set(0, deckY + h * 0.78, z + d * 0.08);
    dash.rotation.x = -0.62;
    group.add(dash);
    const wheel = new THREE.Mesh(
      harborStampBoat(new THREE.TorusGeometry(0.052, 0.005, 8, 18), 1, 2),
      harborBoatRole(spec.kind, 'metal'),
    );
    wheel.position.set(0, deckY + h * 0.58, z + d * 0.5 + 0.012);
    group.add(wheel);
    const screen = new THREE.Mesh(
      harborStampBoat(new THREE.PlaneGeometry(Math.min(w * 0.5, 0.14), 0.055), 0, 2),
      harborBoatRole(spec.kind, 'glass'),
    );
    screen.position.set(0, deckY + h * 0.78, z + d * 0.5 + 0.008);
    screen.layers.enable(BLOOM_LAYER);
    group.add(screen);
    harborMark(group, spec, 0, deckY + h * 0.34, z + d * 0.5 + 0.01, 0, Math.min(w * 0.62, 0.16), 0.04);
  }

  function harborCooler(group, spec, deckY, x, z, s) {
    const box = new THREE.Mesh(
      harborStampBoat(new THREE.BoxGeometry(s, s * 0.72, s * 0.9), 3, 2),
      harborBoatRole(spec.kind, 'rubber'),
    );
    box.position.set(x, deckY + s * 0.36, z);
    box.name = 'deck-cooler';
    group.add(box);
  }

  // profile(a) -> [up, out] multipliers of the radius at angle a, where a = 0 is
  // up and a = PI/2 is outboard (the binormal). Default is a round section.
  // UV v follows a, so v 0.25 is the outboard equator and v 0.5 the bottom.
  function harborSweptTube(samples, radius, radial, baffles, profile) {
    const positions = [];
    const uvs = [];
    const indices = [];
    const n = samples.length;
    let normal = new THREE.Vector3(0, 1, 0);
    const tangent = new THREE.Vector3();
    const binormal = new THREE.Vector3();
    const frames = [];
    for (let i = 0; i < n; i++) {
      if (i < n - 1) tangent.subVectors(samples[i + 1], samples[i]);
      else tangent.subVectors(samples[i], samples[i - 1]);
      if (tangent.lengthSq() < 1e-10) tangent.set(0, 0, 1);
      tangent.normalize();
      binormal.crossVectors(tangent, normal);
      if (binormal.lengthSq() < 1e-8) {
        normal.set(1, 0, 0);
        binormal.crossVectors(tangent, normal);
      }
      binormal.normalize();
      normal.crossVectors(binormal, tangent).normalize();
      frames.push({ n: normal.clone(), b: binormal.clone() });
    }
    for (let i = 0; i < n; i++) {
      const along = i / (n - 1);
      const end = Math.min(i, n - 1 - i);
      const taper = end < 4 ? 0.62 + 0.38 * (end / 4) : 1;
      const baffle = 1 + 0.05 * Math.sin(along * Math.PI * baffles);
      const r = radius * taper * baffle;
      const f = frames[i];
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        let c = Math.cos(a);
        let s = Math.sin(a);
        if (profile) {
          const q = profile(a);
          c = q[0];
          s = q[1];
        }
        const p = samples[i];
        positions.push(
          p.x + (f.n.x * c + f.b.x * s) * r,
          p.y + (f.n.y * c + f.b.y * s) * r,
          p.z + (f.n.z * c + f.b.z * s) * r,
        );
        uvs.push(along, j / radial);
      }
    }
    const stride = radial + 1;
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * stride + j;
        const b = a + 1;
        const d = a + stride;
        const c = d + 1;
        indices.push(a, d, b, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  // D-section collar. The inboard third is flat where it bonds to the hull
  // side; the outboard face is round. Tubes kick up at the bow and run past
  // the transom as tapered cones, the way a RIB collar does.
  const HARBOR_D_FLAT = -0.42;
  function harborDProfile(a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    if (s >= HARBOR_D_FLAT) return [c, s];
    // Flat bonded face, eased into the round with a small fillet.
    const k = (HARBOR_D_FLAT - s) / (1 + HARBOR_D_FLAT);
    return [c * (1 - 0.06 * k), HARBOR_D_FLAT - 0.04 * k * k];
  }
  function harborRibCollarPath(spec, sheerS, sheerP, radius) {
    const nest = radius * 0.32;
    const out = radius * 0.46;
    const n = sheerS.length;
    const kick = (i) => {
      const t = i / (n - 1);
      return t > 0.72 ? radius * 0.75 * Math.pow((t - 0.72) / 0.28, 2) : 0;
    };
    const tail = spec.tubeTail == null ? radius * 1.5 : spec.tubeTail;
    const pts = [];
    const p0 = sheerP[0];
    pts.push(new THREE.Vector3(p0.x - out * 0.9, p0.y - nest + radius * 0.06, p0.z - tail));
    for (let i = 0; i < n; i++) {
      const p = sheerP[i];
      pts.push(new THREE.Vector3(p.x - out, p.y - nest + kick(i), p.z));
    }
    const bow = sheerS[n - 1];
    pts.push(new THREE.Vector3(0, bow.y - nest + kick(n - 1) + radius * 0.1, bow.z + radius * 0.5));
    for (let i = n - 1; i >= 0; i--) {
      const p = sheerS[i];
      pts.push(new THREE.Vector3(p.x + out, p.y - nest + kick(i), p.z));
    }
    const s0 = sheerS[0];
    pts.push(new THREE.Vector3(s0.x + out * 0.9, s0.y - nest + radius * 0.06, s0.z - tail));
    return new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  }
  function harborRibCollar(spec, sheerS, sheerP, radius) {
    const curve = harborRibCollarPath(spec, sheerS, sheerP, radius);
    const group = new THREE.Group();
    const geo = harborSweptTube(curve.getPoints(64), radius, 14, 8, harborDProfile);
    harborStampRepeat(geo, 1, 0, 5);
    const mesh = new THREE.Mesh(geo, harborBoatRole(spec.kind, 'tube'));
    mesh.name = 'rib-collar';
    group.add(mesh);
    // Rubbing strake on the outboard equator, and the tube end cones.
    const pts = curve.getPoints(64);
    const strake = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const tx = b.x - a.x;
      const tz = b.z - a.z;
      const tl = Math.hypot(tx, tz) || 1;
      strake.push(new THREE.Vector3(
        pts[i].x + (-tz / tl) * radius * 0.97,
        pts[i].y - radius * 0.1,
        pts[i].z + (tx / tl) * radius * 0.97,
      ));
    }
    const sGeo = harborSweptTube(strake.slice(4, -4), radius * 0.16, 5, 0);
    harborStampRepeat(sGeo, 2, 0, 9);
    const sMesh = new THREE.Mesh(sGeo, harborBoatRole(spec.kind, 'trim'));
    sMesh.name = 'rib-rubstrake';
    group.add(sMesh);
    const rubber = harborBoatRole(spec.kind, 'rubber');
    for (const end of [pts[0], pts[pts.length - 1]]) {
      const cone = new THREE.Mesh(
        harborStampBoat(new THREE.SphereGeometry(radius * 0.62, 9, 6), 3, 2),
        rubber,
      );
      cone.scale.set(1, 1, 0.8);
      cone.position.copy(end);
      cone.name = 'tube-cone';
      group.add(cone);
    }
    return group;
  }

  function harborRibHardware(group, spec, sheerS, sheerP, radius) {
    const metal = harborBoatRole(spec.kind, 'metal');
    const rubber = harborBoatRole(spec.kind, 'rubber');
    const sides = [sheerS, sheerP];
    for (let s = 0; s < sides.length; s++) {
      const side = sides[s];
      const valves = [0.28, 0.62];
      for (let k = 0; k < valves.length; k++) {
        const p = side[Math.round(valves[k] * (side.length - 1))];
        const sign = p.x >= 0 ? 1 : -1;
        const cx = p.x + sign * radius * 0.46;
        const cy = p.y - radius * 0.32;
        const valve = new THREE.Mesh(
          harborStampBoat(new THREE.CylinderGeometry(0.011, 0.012, 0.018, 8), 1, 2),
          metal,
        );
        valve.position.set(cx, cy + radius + 0.004, p.z);
        valve.name = 'inflation-valve';
        group.add(valve);
      }
      const grabs = [0.36, 0.7];
      for (let k = 0; k < grabs.length; k++) {
        const p = side[Math.round(grabs[k] * (side.length - 1))];
        const sign = p.x >= 0 ? 1 : -1;
        const cx = p.x + sign * radius * 0.46;
        const cy = p.y - radius * 0.32;
        const handle = new THREE.Mesh(
          harborStampBoat(new THREE.TorusGeometry(0.026, 0.004, 6, 10, Math.PI), 3, 2),
          rubber,
        );
        handle.position.set(cx + sign * radius * 0.82, cy + radius * 0.55, p.z);
        handle.rotation.y = Math.PI / 2;
        handle.rotation.z = sign > 0 ? -0.55 : 0.55;
        handle.name = 'grab-handle';
        group.add(handle);
      }
    }
  }

  // Horn cleat, about 8 in (0.064 units) along the horns. Base pad, two
  // tapered stanchions and a horn bar that thins toward both tips.
  // Horns run fore and aft. The line belays at the waist, HARBOR_CLEAT_H up.
  const HARBOR_CLEAT_L = 0.064;
  const HARBOR_CLEAT_H = 0.019;
  const harborCleatGeo = (() => {
    const L = HARBOR_CLEAT_L;
    const parts = [];
    const base = new THREE.CylinderGeometry(0.011, 0.012, 0.004, 8);
    base.scale(1, 1, (L * 0.62) / 0.024);
    base.translate(0, 0.002, 0);
    parts.push(base);
    for (const z of [-L * 0.2, L * 0.2]) {
      const post = new THREE.CylinderGeometry(0.0042, 0.0062, 0.013, 6, 1, true);
      post.translate(0, 0.0105, z);
      parts.push(post);
    }
    for (const sign of [-1, 1]) {
      const horn = new THREE.CylinderGeometry(0.0024, 0.0058, L * 0.5, 6);
      horn.rotateX(sign * Math.PI / 2);
      horn.translate(0, HARBOR_CLEAT_H, sign * L * 0.25);
      parts.push(horn);
    }
    const positions = [];
    const normals = [];
    const indices = [];
    let off = 0;
    for (const g of parts) {
      const gi = g.toNonIndexed();
      gi.computeVertexNormals();
      const pa = gi.attributes.position.array;
      const na = gi.attributes.normal.array;
      for (let k = 0; k < pa.length; k++) { positions.push(pa[k]); normals.push(na[k]); }
      for (let k = 0; k < pa.length / 3; k++) indices.push(off + k);
      off += pa.length / 3;
      g.dispose();
      gi.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setIndex(indices);
    return geo;
  })();
  const harborCleatMat = new THREE.MeshStandardMaterial({
    color: 0xb9c0c6, roughness: 0.3, metalness: 0.82,
    emissive: 0x6d6a64, emissiveIntensity: 0.05,
  });
  function harborBoatCleat(group, p, ry) {
    const m = new THREE.Mesh(harborCleatGeo, harborCleatMat);
    m.position.set(p.x, p.y, p.z);
    m.rotation.y = ry || 0;
    m.name = 'horn-cleat';
    group.add(m);
    return m;
  }

  // Sheer point at fraction t, port (-1) or starboard (+1), linearly between stations.
  function harborSheerAt(sheer, t) {
    const n = sheer.length;
    const f = THREE.MathUtils.clamp(t, 0, 1) * (n - 1);
    const i = Math.min(n - 2, Math.floor(f));
    const u = f - i;
    const a = sheer[i];
    const b = sheer[i + 1];
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u };
  }

  // Foredeck / bow locker lid at the sheer, from fraction `from` to the stem,
  // with a little crown. Returns the deck height at the centreline for z.
  function harborForedeck(group, spec, hull, from) {
    const S = hull.sheerS;
    const P = hull.sheerP;
    const crown = Math.max(0.006, spec.beam * 0.012);
    const drop = 0.006;
    const positions = [];
    const uvs = [];
    const indices = [];
    const push = (x, y, z) => {
      positions.push(x, y, z);
      const tile = Math.max(spec.beam * 0.48, 0.32);
      const lu = (x + spec.beam * 0.5) / tile;
      const lv = (z + spec.length * 0.5) / tile;
      const at = harborCellUV(0, 1, lu - Math.floor(lu), lv - Math.floor(lv));
      uvs.push(at[0], at[1]);
      return positions.length / 3 - 1;
    };
    const rows = [];
    const first = harborSheerAt(S, from);
    const startRow = { s: first, p: { x: -first.x, y: first.y, z: first.z } };
    rows.push(startRow);
    for (let i = 0; i < S.length; i++) if (S[i].t > from) rows.push({ s: S[i], p: P[i] });
    const row = (r) => {
      const y = r.s.y - drop;
      return [push(r.p.x, y, r.p.z), push(0, y + crown, r.s.z), push(r.s.x, y, r.s.z)];
    };
    const ids = rows.map(row);
    for (let i = 0; i < ids.length - 1; i++) {
      const a = ids[i];
      const b = ids[i + 1];
      indices.push(a[0], b[0], a[1], a[1], b[0], b[1], a[1], b[1], a[2], a[2], b[1], b[2]);
    }
    const tip = push(0, hull.stemTop.y - drop + crown * 0.5, hull.stemTop.z);
    const last = ids[ids.length - 1];
    indices.push(last[0], tip, last[1], last[1], tip, last[2]);
    // Aft fascia down to the sole, so the deck reads as a lid, not a sheet.
    const fy = first.y - drop;
    const f0 = push(-first.x, HARBOR_DECK_Y, first.z);
    const f1 = push(first.x, HARBOR_DECK_Y, first.z);
    const f2 = push(first.x, fy, first.z);
    const f3 = push(0, fy + crown, first.z);
    const f4 = push(-first.x, fy, first.z);
    indices.push(f0, f1, f2, f0, f2, f3, f0, f3, f4);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    harborFinishGeo(geo);
    const mesh = new THREE.Mesh(geo, harborBoatRole(spec.kind, 'deck', spec.gel, { side: THREE.DoubleSide }));
    mesh.name = 'foredeck';
    mesh.renderOrder = 2;
    group.add(mesh);
    return (z) => {
      // Centreline deck height at z (rows are monotone in z).
      for (let i = 0; i < rows.length - 1; i++) {
        const a = rows[i].s;
        const b = rows[i + 1].s;
        if (z >= a.z && z <= b.z) {
          const u = (z - a.z) / Math.max(b.z - a.z, 1e-5);
          return a.y + (b.y - a.y) * u - drop + crown;
        }
      }
      return rows[rows.length - 1].s.y - drop + crown;
    };
  }

  // Where the horn cleats sit, hull-local (waterline y = 0, +Z bow, +X starboard).
  // Attach points are the cleat waist, where a line belays.
  //   bow           centreline foredeck cleat
  //   stern         starboard aft quarter cleat
  //   bowQuarter    starboard forward-shoulder (spring) cleat
  //   sternQuarter  port aft quarter cleat (mirror of stern)
  const HARBOR_FOREDECK_FROM = { rib: 0.8, tender: 0.78, cabin: 0.62 };
  const harborAttachCache = new Map();
  function harborAttachLocal(spec) {
    if (typeof spec === 'string') spec = HARBOR_BOAT_DEFS.find((d) => d.id === spec);
    if (!spec) return null;
    if (harborAttachCache.has(spec.id)) return harborAttachCache.get(spec.id);
    const hull = harborHull(spec);
    hull.geo.dispose();
    const out = harborAttachFromHull(spec, hull);
    return out;
  }
  function harborAttachFromHull(spec, hull) {
    const from = spec.foredeckFrom == null ? HARBOR_FOREDECK_FROM[spec.kind] : spec.foredeckFrom;
    const S = hull.sheerS;
    // Foredeck centreline height, same math as harborForedeck.
    const crown = Math.max(0.006, spec.beam * 0.012);
    const bowT = spec.kind === 'rib' ? 0.9 : 0.92;
    const bowS = harborSheerAt(S, Math.max(bowT, from + 0.02));
    const rail = spec.kind === 'rib' ? 0.03 : 0.016;
    const aftT = spec.kind === 'rib' ? 0.07 : 0.06;
    const aft = harborSheerAt(S, aftT);
    const shoulder = harborSheerAt(S, 0.7);
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    const out = {
      bow: v(0, bowS.y - 0.006 + crown + HARBOR_CLEAT_H, bowS.z),
      stern: v(aft.x - rail, aft.y + HARBOR_CLEAT_H, aft.z),
      bowQuarter: v(shoulder.x - rail, shoulder.y + HARBOR_CLEAT_H, shoulder.z),
      sternQuarter: v(-(aft.x - rail), aft.y + HARBOR_CLEAT_H, aft.z),
    };
    harborAttachCache.set(spec.id, out);
    return out;
  }
  function harborFitCleats(group, spec, hull) {
    const at = harborAttachFromHull(spec, hull);
    const seat = (p) => ({ x: p.x, y: p.y - HARBOR_CLEAT_H, z: p.z });
    harborBoatCleat(group, seat(at.bow), 0);
    harborBoatCleat(group, seat(at.stern), 0);
    harborBoatCleat(group, seat(at.sternQuarter), 0);
    harborBoatCleat(group, seat(at.bowQuarter), 0);
    const port = at.bowQuarter.clone();
    port.x = -port.x;
    harborBoatCleat(group, seat(port), 0);
    return at;
  }

  function harborScuppers(group, spec) {
    const mat = harborBoatRole(spec.kind, 'trim');
    const z = -spec.length * 0.5 + 0.015;
    const x = spec.beam * 0.28;
    for (let s = -1; s <= 1; s += 2) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.01, 0.008), mat);
      slot.position.set(s * x, 0.028, z);
      slot.name = 'scupper';
      group.add(slot);
    }
  }

  function harborGunwaleTrim(spec, sheerS, sheerP) {
    // About 50 mm across, on the outside of the sheer. A rub rail, not a rope.
    const radius = 0.008;
    const pts = [];
    for (let i = 0; i < sheerP.length; i++) {
      const p = sheerP[i];
      pts.push(new THREE.Vector3(p.x - radius * 0.35, p.y, p.z));
    }
    const bow = sheerS[sheerS.length - 1];
    pts.push(new THREE.Vector3(0, bow.y, bow.z + radius));
    for (let i = sheerS.length - 1; i >= 0; i--) {
      const p = sheerS[i];
      pts.push(new THREE.Vector3(p.x + radius * 0.35, p.y, p.z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, 44, radius, 4, false);
    harborStampRepeat(geo, 2, 0, 5);
    const mesh = new THREE.Mesh(geo, harborBoatRole(spec.kind, 'trim'));
    mesh.name = 'rub-rail';
    return mesh;
  }

  function harborFitRib(group, spec, hull, deckY) {
    const tubeR = spec.tube || 0.09;
    group.add(harborRibCollar(spec, hull.sheerS, hull.sheerP, tubeR));
    harborRibHardware(group, spec, hull.sheerS, hull.sheerP, tubeR);
    harborForedeck(group, spec, hull, spec.foredeckFrom == null ? HARBOR_FOREDECK_FROM.rib : spec.foredeckFrom);
    harborBench(group, spec, deckY, -spec.length * 0.16, 0.2);
    harborConsole(group, spec, deckY, spec.length * 0.05, {
      w: spec.beam * 0.4,
      h: 0.32,
      d: 0.2,
    });
    harborOutboard(group, spec);
    harborScuppers(group, spec);
  }

  function harborFitTender(group, spec, hull, deckY) {
    group.add(harborGunwaleTrim(spec, hull.sheerS, hull.sheerP));
    harborForedeck(group, spec, hull, spec.foredeckFrom == null ? HARBOR_FOREDECK_FROM.tender : spec.foredeckFrom);
    harborBench(group, spec, deckY, -spec.length * 0.18, 0.16);
    harborBench(group, spec, deckY, spec.length * 0.14, 0.14);
    if (spec.console) {
      harborConsole(group, spec, deckY, spec.length * 0.02, {
        w: spec.beam * 0.34,
        h: 0.3,
        d: 0.18,
      });
    } else {
      harborMark(
        group, spec,
        0, spec.freeboard * 0.48, -spec.length * 0.5 - 0.01,
        Math.PI, 0.16, 0.04,
      );
    }
    harborOutboard(group, spec);
    harborScuppers(group, spec);
    if (spec.crate) harborCooler(group, spec, deckY, spec.beam * 0.12, -spec.length * 0.02, 0.14);
  }

  // Cabin as a loft between a deck outline and a smaller, set-back roof
  // outline: tapered forward, raked windscreen, a pointed front on the sport
  // cabin. Glazing is cut on the actual faces so it follows the rake.
  //   c.L / c.W  length and width as fractions of hull length / beam
  //   c.H        height above the sole (units)
  //   c.cz       centre as a fraction of length
  //   c.rakeF    windscreen set-back at the roof, fraction of cabin length
  //   c.rakeA    aft face set-forward at the roof (negative = overhang)
  //   c.taper    forward width / aft width
  //   c.point    forward point beyond the front corners, fraction of cabin length
  //   c.tumble   roof inset per side, fraction of width
  function harborCabinRings(spec, c) {
    const L = spec.length * c.L;
    const W = spec.beam * c.W;
    const hw = W * 0.5;
    const hl = L * 0.5;
    const cz = spec.length * c.cz;
    const bot = [
      [0, 0, cz + hl + L * c.point],
      [hw * c.taper, 0, cz + hl],
      [hw, 0, cz - hl],
      [-hw, 0, cz - hl],
      [-hw * c.taper, 0, cz + hl],
    ];
    const ins = 1 - c.tumble * 2;
    const fz = cz + hl - L * c.rakeF;
    const az = cz - hl + L * c.rakeA;
    const top = [
      [0, c.H, fz + L * c.point * 0.55],
      [hw * c.taper * ins, c.H, fz],
      [hw * ins, c.H, az],
      [-hw * ins, c.H, az],
      [-hw * c.taper * ins, c.H, fz],
    ];
    return { bot, top, L, W, cz };
  }
  function harborCabinShell(rings) {
    const { bot, top } = rings;
    const positions = [];
    const uvs = [];
    const indices = [];
    const push = (p, lu, lv) => {
      positions.push(p[0], p[1], p[2]);
      const at = harborCellUV(2, 1, lu, lv);
      uvs.push(at[0], at[1]);
      return positions.length / 3 - 1;
    };
    const n = bot.length;
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const ia = push(bot[k], 0.02, 0.02);
      const ib = push(bot[k2], 0.98, 0.02);
      const ic = push(top[k2], 0.98, 0.98);
      const id = push(top[k], 0.02, 0.98);
      indices.push(ia, ib, ic, ia, ic, id);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(harborOrientShell(positions, indices));
    return harborFinishGeo(geo);
  }
  // Hardtop: the roof outline grown by an overhang, thicker at the edge
  // than a sheet, with a slight crown.
  function harborCabinRoof(rings, over, aftOver) {
    const top = rings.top;
    let cx = 0;
    let cz = 0;
    for (const p of top) { cx += p[0]; cz += p[2]; }
    cx /= top.length;
    cz /= top.length;
    const grow = top.map((p) => {
      const dx = p[0] - cx;
      const dz = p[2] - cz;
      const l = Math.hypot(dx, dz) || 1;
      const extra = dz < 0 ? aftOver : 0;
      return [p[0] + (dx / l) * over, p[1], p[2] + (dz / l) * over - extra];
    });
    const t = 0.02;
    const crown = 0.012;
    const positions = [];
    const uvs = [];
    const indices = [];
    const push = (x, y, z, lu, lv) => {
      positions.push(x, y, z);
      const at = harborCellUV(3, 1, lu, lv);
      uvs.push(at[0], at[1]);
      return positions.length / 3 - 1;
    };
    const y0 = top[0][1];
    const c = push(cx, y0 + t + crown, cz, 0.5, 0.5);
    const up = grow.map((p) => push(p[0], y0 + t, p[2], 0.5 + p[0], 0.5 + p[2] * 0.5));
    const dn = grow.map((p) => push(p[0], y0, p[2], 0.5 + p[0], 0.5 + p[2] * 0.5));
    const n = grow.length;
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      indices.push(c, up[k], up[k2]);
      indices.push(dn[k], dn[k2], up[k2], dn[k], up[k2], up[k]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(harborOrientShell(positions, indices));
    return harborFinishGeo(geo);
  }
  // Glass cut into a face (bottom a→b, top d→c), proud of it by 3 mm.
  function harborFaceGlass(out, a, b, c, d, u0, u1, v0, v1) {
    const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    const at = (u, v) => lerp(lerp(a, b, u), lerp(d, c, u), v);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1];
    let ny = e1[2] * e2[0] - e1[0] * e2[2];
    let nz = e1[0] * e2[1] - e1[1] * e2[0];
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    // Outward: away from the cabin centre line.
    const mid = at(0.5, 0.5);
    if (nx * mid[0] + nz * (mid[2] - out.cz) < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const q = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
    const base = out.positions.length / 3;
    const uvq = [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]];
    for (let k = 0; k < 4; k++) {
      out.positions.push(q[k][0] + nx * 0.003, q[k][1] + ny * 0.003, q[k][2] + nz * 0.003);
      const uv = harborCellUV(0, 2, uvq[k][0], uvq[k][1]);
      out.uvs.push(uv[0], uv[1]);
    }
    out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    return { n: [nx, ny, nz], at };
  }

  function harborFitCabin(group, spec, hull, deckY) {
    const c = Object.assign({
      L: 0.42, W: 0.74, H: 0.46, cz: 0.04, rakeF: 0.3, rakeA: 0.06,
      taper: 0.72, point: 0.06, tumble: 0.06, over: 0.03, aftOver: 0.1,
    }, spec.cabin || {});
    const rings = harborCabinRings(spec, c);
    group.add(harborGunwaleTrim(spec, hull.sheerS, hull.sheerP));
    const fore = harborForedeck(group, spec, hull, spec.foredeckFrom == null ? HARBOR_FOREDECK_FROM.cabin : spec.foredeckFrom);
    void fore;
    const cab = new THREE.Mesh(harborCabinShell(rings), harborBoatRole(spec.kind, 'console', spec.gel));
    cab.position.y = deckY;
    cab.name = 'cabin';
    group.add(cab);
    const roof = new THREE.Mesh(harborCabinRoof(rings, c.over, c.aftOver), harborBoatRole(spec.kind, 'roof', spec.gel));
    roof.position.y = deckY;
    roof.name = 'hardtop';
    group.add(roof);
    // Glazing on the real faces: two windscreen panels, a long side light, a
    // small aft door light.
    const glass = { positions: [], uvs: [], indices: [], cz: rings.cz };
    const B = rings.bot;
    const T = rings.top;
    const face = (k) => [B[k], B[(k + 1) % 5], T[(k + 1) % 5], T[k]];
    const [a0, b0, c0, d0] = face(0);
    harborFaceGlass(glass, a0, b0, c0, d0, 0.1, 0.92, 0.5, 0.9);
    const [a4, b4, c4, d4] = face(4);
    harborFaceGlass(glass, a4, b4, c4, d4, 0.08, 0.9, 0.5, 0.9);
    const side = [];
    for (const k of [1, 3]) {
      const [a, b, cc, d] = face(k);
      side.push(harborFaceGlass(glass, a, b, cc, d, 0.08, 0.78, 0.5, 0.86));
    }
    const [a2, b2, c2, d2] = face(2);
    harborFaceGlass(glass, a2, b2, c2, d2, 0.32, 0.68, 0.36, 0.88);
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.Float32BufferAttribute(glass.positions, 3));
    gGeo.setAttribute('uv', new THREE.Float32BufferAttribute(glass.uvs, 2));
    gGeo.setIndex(glass.indices);
    harborFinishGeo(gGeo);
    const gMesh = new THREE.Mesh(gGeo, harborBoatRole(spec.kind, 'glass', 0xffffff, { side: THREE.DoubleSide }));
    gMesh.position.y = deckY;
    gMesh.layers.enable(BLOOM_LAYER);
    gMesh.name = 'cabin-glass';
    group.add(gMesh);
    // Name boards on the hull topsides, aft, where a hailing port would sit.
    const mid = harborSheerAt(hull.sheerS, 0.3);
    harborMark(group, spec, mid.x * 0.987 + 0.004, mid.y - 0.035, mid.z, Math.PI / 2, 0.18, 0.04);
    harborMark(group, spec, -mid.x * 0.987 - 0.004, mid.y - 0.035, mid.z, -Math.PI / 2, 0.18, 0.04);
    const wy = deckY + c.H + 0.04;
    const whip = new THREE.Mesh(
      harborStampBoat(new THREE.CylinderGeometry(0.003, 0.004, 0.22, 5), 1, 2),
      harborBoatRole(spec.kind, 'metal'),
    );
    whip.position.set(rings.W * 0.22, wy + 0.1, rings.cz - rings.L * 0.25);
    group.add(whip);
    // Nav lights on the hardtop edge, red to port and green to starboard.
    const fwd = T[1];
    const port = new THREE.Mesh(new THREE.SphereGeometry(0.011, 6, 4), harborPortMat);
    port.position.set(-fwd[0] - c.over * 0.5, deckY + c.H + 0.012, fwd[2]);
    port.layers.enable(BLOOM_LAYER);
    group.add(port);
    const stbd = new THREE.Mesh(new THREE.SphereGeometry(0.011, 6, 4), harborStbdMat);
    stbd.position.set(fwd[0] + c.over * 0.5, deckY + c.H + 0.012, fwd[2]);
    stbd.layers.enable(BLOOM_LAYER);
    group.add(stbd);
    const lamp = new THREE.PointLight(0xffc48a, 0.55, 2.4, 2);
    lamp.position.set(0, deckY + c.H * 0.45, rings.cz);
    group.add(lamp);
    harborBench(group, spec, deckY, rings.cz - rings.L * 0.5 - spec.length * 0.1, 0.26);
    harborOutboard(group, spec);
    harborScuppers(group, spec);
    if (spec.crate) harborCooler(group, spec, deckY, -spec.beam * 0.16, -spec.length * 0.36, 0.13);
  }

  // Bake a finished boat into a few meshes. Every part is static inside the
  // hull frame, so the group only ever moves as a whole. Parts that use a role
  // finish merge into one mesh per (type, side, polygon offset), with the
  // finish carried per vertex; anything else merges by material.
  function harborMergeBoat(group) {
    group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const buckets = new Map();
    const parts = [];
    group.traverse((o) => { if (o.isMesh) parts.push(o); });
    parts.forEach((o) => {
      const fin = o.material.userData && o.material.userData.boatFin;
      const base = fin ? ('fin|' + fin.kind + '|' + fin.side + '|' + fin.poly) : o.material.uuid;
      const key = [base, o.layers.mask, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0].join('|');
      let b = buckets.get(key);
      if (!b) { b = { first: o, fin: !!fin, list: [] }; buckets.set(key, b); }
      b.list.push(o);
    });
    const merged = [];
    buckets.forEach((b) => {
      const first = b.first;
      const geos = b.list.map((o) => {
        const g = o.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
        const n = g.getAttribute('position').count;
        if (b.fin) {
          const f = o.material.userData.boatFin;
          const col = new Float32Array(n * 3);
          const emi = new Float32Array(n * 3);
          const mn = new Float32Array(n * 2);
          for (let i = 0; i < n; i++) {
            col[i * 3] = f.color.r; col[i * 3 + 1] = f.color.g; col[i * 3 + 2] = f.color.b;
            emi[i * 3] = f.emi.r; emi[i * 3 + 1] = f.emi.g; emi[i * 3 + 2] = f.emi.b;
            mn[i * 2] = f.metalness; mn[i * 2 + 1] = f.n;
          }
          g.setAttribute('color', new THREE.BufferAttribute(col, 3));
          g.setAttribute('aBoatEmi', new THREE.BufferAttribute(emi, 3));
          g.setAttribute('aBoatMN', new THREE.BufferAttribute(mn, 2));
        }
        return g;
      });
      geos.forEach((g) => {
        if (!g.getAttribute('tangent') && g.getAttribute('uv') && g.getAttribute('normal') && g.index) {
          try { g.computeTangents(); } catch (err) { /* keep the derivative basis */ }
        }
      });
      const names = ['position', 'normal', 'uv', 'tangent', 'color', 'aBoatEmi', 'aBoatMN'].filter((n) =>
        geos.every((g) => !!g.getAttribute(n)));
      let verts = 0;
      let idx = 0;
      geos.forEach((g) => {
        verts += g.getAttribute('position').count;
        idx += g.index ? g.index.count : g.getAttribute('position').count;
      });
      const out = new THREE.BufferGeometry();
      names.forEach((n) => {
        const size = geos[0].getAttribute(n).itemSize;
        const arr = new Float32Array(verts * size);
        let at = 0;
        geos.forEach((g) => {
          const a = g.getAttribute(n);
          for (let i = 0; i < a.count; i++) {
            for (let c = 0; c < size; c++) arr[at++] = a.array[i * a.itemSize + c];
          }
        });
        out.setAttribute(n, new THREE.BufferAttribute(arr, size));
      });
      const index = verts > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
      let io = 0;
      let vo = 0;
      geos.forEach((g) => {
        const count = g.getAttribute('position').count;
        if (g.index) { for (let i = 0; i < g.index.count; i++) index[io++] = vo + g.index.getX(i); }
        else { for (let i = 0; i < count; i++) index[io++] = vo + i; }
        vo += count;
        g.dispose();
      });
      out.setIndex(new THREE.BufferAttribute(index, 1));
      out.computeBoundingSphere();
      const fin = first.material.userData && first.material.userData.boatFin;
      const mesh = new THREE.Mesh(out, fin ? harborBoatShared(fin.kind, fin.side, fin.poly) : first.material);
      mesh.name = first.name && first.name !== '' ? first.name : 'boat-part';
      mesh.renderOrder = first.renderOrder;
      mesh.layers.mask = first.layers.mask;
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      merged.push(mesh);
    });
    parts.forEach((o) => { o.geometry.dispose(); if (o.parent) o.parent.remove(o); });
    // Drop the emptied sub-groups (lights and other direct children stay),
    // then hang the merged meshes off the hull group.
    const prune = (o) => {
      for (let i = o.children.length - 1; i >= 0; i--) {
        const ch = o.children[i];
        prune(ch);
        if (ch.isGroup && ch.children.length === 0) o.remove(ch);
      }
    };
    prune(group);
    merged.forEach((m) => group.add(m));
    return merged.length;
  }

  function harborAddBoat(spec) {
    const group = new THREE.Group();
    group.name = spec.id;
    const hull = harborHull(spec);
    const shell = new THREE.Mesh(hull.geo, harborBoatRole(spec.kind, 'hull', spec.gel));
    shell.castShadow = false;
    shell.renderOrder = 1;
    shell.name = 'hull-shell';
    group.add(shell);
    group.add(harborTransomMesh(spec, hull.sternRing));
    group.add(harborSeal(spec, hull.sheerS, hull.sheerP, hull.stemTop.z));

    const deckY = HARBOR_DECK_Y;
    if (spec.kind === 'rib') harborFitRib(group, spec, hull, deckY);
    else if (spec.kind === 'tender') harborFitTender(group, spec, hull, deckY);
    else harborFitCabin(group, spec, hull, deckY);

    // Horn cleats at the bow, both stern quarters and both shoulders. The
    // quay-edge rope module reads pose()[i].bow / .stern and draws the lines.
    const attach = harborFitCleats(group, spec, hull);
    harborMergeBoat(group);

    group.position.set(spec.x, WATER_Y, spec.z);
    group.rotation.y = spec.yaw;
    harborCraftRoot.add(group);
    return {
      spec, group, attach,
      phase: spec.x * 0.37 + spec.z * 0.11,
    };
  }

  // Alongside, off the coping. Lengths stay in scene units (a door is ~0.60,
  // so 1 unit ≈ 3.3 m): these are ~7–12 m harbor boats, and the lengths are
  // right against the quay crates. Beams are now real length/beam ratios for
  // that size: about 2.8–3.2 for the hulls, ~2.4–2.5 for a RIB over its tubes.
  // Each type has its own section, keel line, sheer and rake (harborProfile).
  const berthZ = (beam) => 8.05 + beam * 0.5;
  const HARBOR_BOAT_DEFS = [
    {
      // Round-bilge harbor tender, tiller outboard, springy sheer, near-plumb stem.
      id: 'harbor-tender', kind: 'tender', mark: 'HARBOR', atlasCol: 0,
      x: -8.2, z: berthZ(0.78), yaw: Math.PI / 2,
      length: 2.2, beam: 0.78, draft: 0.12, freeboard: 0.21,
      bilge: 0.55, transom: 0.82, bowRise: 0.16, bowPow: 0.62,
      gel: 0xe4dcd0, clear: 1.3,
      profile: { section: 'round', keelX: 0.08, spring: 0.3, stemRake: 0.14, transomRake: 0.1, planing: 0 },
    },
    {
      // Deep-V RIB: straight planing keel aft, raked stem, D-section tubes.
      id: 'quay-rib', kind: 'rib', mark: 'QUAY', atlasCol: 2,
      x: -5.15, z: berthZ(0.9), yaw: -Math.PI / 2,
      length: 2.9, beam: 0.9, draft: 0.15, freeboard: 0.15,
      bilge: 0.7, transom: 0.98, bowRise: 0.05, bowPow: 0.46,
      gel: 0xd4a15a, tube: 0.1, clear: 1.6,
      profile: { section: 'deepv', chineV: 0.5, chineX: 0.92, chineK: 0.12, keelX: 0.03, planing: 1, spring: 0.04, stemRake: 0.55, transomRake: 0.22 },
    },
    {
      // Centre-console tender: hard chine, modest V, raked stem, flat sheer.
      id: 'fenestra-tender', kind: 'tender', mark: 'FENESTRA', atlasCol: 3,
      x: -2.0, z: berthZ(0.84), yaw: Math.PI / 2,
      length: 2.4, beam: 0.84, draft: 0.12, freeboard: 0.22,
      bilge: 0.52, transom: 0.92, bowRise: 0.14, bowPow: 0.56,
      gel: 0xc8bfb6, clear: 1.4, console: true, crate: true,
      profile: { section: 'chine', chineV: 0.46, chineX: 0.82, chineK: 0.28, keelX: 0.04, planing: 0.8, spring: 0.08, stemRake: 0.42, transomRake: 0.18 },
    },
    {
      // Pilothouse launch: fuller sections, near-plumb stem, upright wheelhouse
      // with a short raked screen and a hardtop that overhangs the cockpit.
      id: 'harbor-cabin', kind: 'cabin', mark: 'HARBOR', atlasCol: 0,
      x: 1.55, z: berthZ(1.14), yaw: -Math.PI / 2,
      length: 3.6, beam: 1.14, draft: 0.18, freeboard: 0.28,
      bilge: 0.58, transom: 0.86, bowRise: 0.16, bowPow: 0.66,
      gel: 0xe7e0d4, clear: 1.9, foredeckFrom: 0.6,
      profile: { section: 'chine', chineV: 0.4, chineX: 0.8, chineK: 0.45, keelX: 0.1, planing: 0.35, spring: 0.2, stemRake: 0.12, transomRake: 0.06 },
      cabin: { L: 0.36, W: 0.8, H: 0.5, cz: -0.04, rakeF: 0.14, rakeA: -0.06, taper: 0.86, point: 0.0, tumble: 0.05, over: 0.035, aftOver: 0.16 },
    },
    {
      // Sport RIB: lower, flatter sheer, long tube cones past the transom.
      id: 'signal-rib', kind: 'rib', mark: 'SIGNAL', atlasCol: 1,
      x: 5.2, z: berthZ(0.84), yaw: Math.PI / 2,
      length: 2.6, beam: 0.84, draft: 0.13, freeboard: 0.13,
      bilge: 0.68, transom: 0.99, bowRise: 0.04, bowPow: 0.4,
      gel: 0xc4b5a6, tube: 0.088, tubeTail: 0.2, clear: 1.45,
      profile: { section: 'deepv', chineV: 0.46, chineX: 0.94, chineK: 0.1, keelX: 0.05, planing: 1, spring: 0.02, stemRake: 0.6, transomRake: 0.25 },
    },
    {
      // Sport cabin: strongly raked stem and screen, pointed swept cabin,
      // sheer that falls aft, hardtop reaching back over the cockpit.
      id: 'quay-cabin', kind: 'cabin', mark: 'QUAY', atlasCol: 2,
      x: 8.45, z: berthZ(0.96), yaw: -Math.PI / 2,
      length: 2.8, beam: 0.96, draft: 0.16, freeboard: 0.26,
      bilge: 0.55, transom: 0.94, bowRise: 0.2, bowPow: 0.5,
      gel: 0xd7a45e, clear: 1.6, crate: true, foredeckFrom: 0.62,
      profile: { section: 'chine', chineV: 0.44, chineX: 0.86, chineK: 0.22, keelX: 0.04, planing: 0.9, spring: 0.02, stemRake: 0.7, transomRake: 0.2 },
      cabin: { L: 0.44, W: 0.8, H: 0.38, cz: 0.1, rakeF: 0.45, rakeA: 0.1, taper: 0.6, point: 0.14, tumble: 0.07, over: 0.02, aftOver: 0.22 },
    },
  ];

  const harborBoats = HARBOR_BOAT_DEFS.map(harborAddBoat);

  function harborFishGeometry() {
    const positions = [];
    const colors = [];
    const uvs = [];
    const indices = [];
    const paper = new THREE.Color(0xffffff);
    const shade = new THREE.Color(0xd5dbe2);
    const bodySeg = 16;
    const radial = 10;
    const fishUv = (x, z) => {
      // Top-down into one atlas row. u stays under 0.90 so the HARBOR margin is not sampled.
      const u = THREE.MathUtils.clamp(0.46 + x / 0.24, 0.04, 0.90);
      const v = THREE.MathUtils.clamp((z + 0.82) / 1.56, 0.04, 0.96);
      uvs.push(u, v);
    };
    // Planform is the night read (camera is above). Wide shoulder, fine nose,
    // narrow peduncle. Height stays modest so the break is a back, not a balloon.
    const profile = (t) => {
      const body = Math.pow(Math.sin(Math.min(Math.max(t, 0), 1) * Math.PI), 0.72);
      const ped = THREE.MathUtils.smoothstep(0, 0.14, t);
      const nose = 1 - THREE.MathUtils.smoothstep(0.8, 1, t);
      return Math.max(0.011, 0.078 * body * (0.28 + 0.72 * ped) * (0.22 + 0.78 * nose));
    };
    for (let i = 0; i <= bodySeg; i++) {
      const t = i / bodySeg;
      const z = -0.42 + t * 1.02;
      const ry = profile(t);
      const rx = ry * (t > 0.72 ? 0.7 : 1.15);
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const y = Math.sin(a) * ry;
        const x = Math.cos(a) * rx;
        positions.push(x, y, z);
        fishUv(x, z);
        const up = y / Math.max(ry, 1e-4);
        const col = paper.clone().lerp(shade, up > 0.2 ? 0.0 : 0.22);
        colors.push(col.r, col.g, col.b);
      }
    }
    for (let i = 0; i < bodySeg; i++) {
      for (let j = 0; j < radial; j++) {
        const j2 = (j + 1) % radial;
        const a = i * radial + j;
        const b = i * radial + j2;
        const c = (i + 1) * radial + j2;
        const d = (i + 1) * radial + j;
        indices.push(a, d, b, b, d, c);
      }
    }
    const tip = positions.length / 3;
    positions.push(0, 0.012, 0.66);
    fishUv(0, 0.66);
    colors.push(paper.r, paper.g, paper.b);
    const noseRing = bodySeg * radial;
    for (let j = 0; j < radial; j++) {
      indices.push(tip, noseRing + j, noseRing + ((j + 1) % radial));
    }
    const pushVert = (x, y, z, col) => {
      positions.push(x, y, z);
      fishUv(x, z);
      colors.push(col.r, col.g, col.b);
    };
    const pushTri = (a, b, c, col) => {
      const base = positions.length / 3;
      for (const p of [a, b, c]) pushVert(p[0], p[1], p[2], col);
      indices.push(base, base + 1, base + 2);
    };
    // Horizontal caudal fork — readable from above, not an edge-on vertical fin.
    pushTri([0.0, 0.012, -0.36], [0.11, 0.01, -0.78], [0.0, 0.012, -0.52], paper);
    pushTri([0.0, 0.012, -0.36], [-0.11, 0.01, -0.78], [0.0, 0.012, -0.52], paper);
    pushTri([0.0, 0.006, -0.36], [0.11, 0.004, -0.78], [0.0, 0.006, -0.52], paper);
    pushTri([0.0, 0.006, -0.36], [-0.11, 0.004, -0.78], [0.0, 0.006, -0.52], paper);
    // Low dorsal: a dark ridge with a little thickness so the top-down outline holds.
    pushTri([-0.012, 0.05, -0.02], [0.012, 0.05, 0.16], [0.0, 0.15, 0.05], shade);
    pushTri([-0.012, 0.045, -0.02], [0.0, 0.14, 0.05], [0.012, 0.045, 0.16], shade);
    // Pectoral flashes, held out flat.
    pushTri([0.05, 0.0, 0.08], [0.2, -0.008, 0.0], [0.16, 0.008, 0.12], paper);
    pushTri([-0.05, 0.0, 0.08], [-0.2, -0.008, 0.0], [-0.16, 0.008, 0.12], paper);
    // Eyes, so the head has a facing.
    const eye = new THREE.Color(0x14181c);
    pushTri([0.028, 0.012, 0.4], [0.04, 0.02, 0.43], [0.03, 0.008, 0.45], eye);
    pushTri([-0.028, 0.012, 0.4], [-0.04, 0.02, 0.43], [-0.03, 0.008, 0.45], eye);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function harborRibbon(def) {
    const out = [];
    const mid = (def.count - 1) * 0.5;
    for (let i = 0; i < def.count; i++) {
      out.push({
        cx: def.cx,
        cz: def.cz,
        rx: def.rx,
        rz: def.rz,
        speed: def.speed,
        phase: def.phase,
        lat: (i - mid) * def.spread,
        lag: i * def.lag,
        scale: def.scale * (0.92 + (i % 3) * 0.05),
        depth: (def.depth || 0.04) + (i % 3) * 0.012,
        skin: ((def.skin0 || 0) + i) % 4,
        nose: def.nose || 0,
      });
    }
    return out;
  }

  const harborFishPaths = [
    // One loose school in the deeper basin, clear of the quay berths.
    ...harborRibbon({
      cx: -1.6, cz: 18.4, rx: 2.15, rz: 0.82, speed: 0.16,
      phase: 0.5, count: 4, spread: 0.62, lag: 0.7, scale: 0.92,
      depth: 0.016, skin0: 0,
    }),
    // A second, smaller school farther out and a little deeper.
    ...harborRibbon({
      cx: 5.2, cz: 23.2, rx: 1.65, rz: 0.95, speed: 0.11,
      phase: 1.9, count: 3, spread: 0.7, lag: 0.85, scale: 1.05,
      depth: 0.024, skin0: 2, nose: -0.04,
    }),
  ];
  const harborFishGeo = harborFishGeometry();
  const harborFishPhases = new Float32Array(harborFishPaths.length);
  const harborFishSkins = new Float32Array(harborFishPaths.length);
  harborFishPaths.forEach((f, i) => {
    harborFishPhases[i] = f.phase + f.lag * 2.6 + f.lat;
    harborFishSkins[i] = f.skin;
  });
  harborFishGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(harborFishPhases, 1));
  harborFishGeo.setAttribute('aSkin', new THREE.InstancedBufferAttribute(harborFishSkins, 1));

  const fishPlaceholder = new THREE.DataTexture(new Uint8Array([176, 186, 196, 255]), 1, 1);
  fishPlaceholder.colorSpace = THREE.SRGBColorSpace;
  fishPlaceholder.needsUpdate = true;
  const harborFishMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: fishPlaceholder,
    roughness: 0.58,
    metalness: 0.16,
    emissive: 0x1a2834,
    emissiveIntensity: 0.28,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  harborFishMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = harborFishTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uTime;\nattribute float aPhase;\nattribute float aSkin;\n'
      )
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = ( mapTransform * vec3( uv.x, ( uv.y + aSkin ) * 0.25, 1.0 ) ).xy;\n#endif\n'
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n' +
        'float along = transformed.z;\n' +
        'float tail = smoothstep(0.12, -0.7, along);\n' +
        'float wag = sin(uTime * 3.2 + aPhase - along * 7.0) * (0.008 + 0.14 * tail);\n' +
        'transformed.x += wag;\n' +
        'transformed.y += -0.03 * smoothstep(-0.05, 0.5, along);\n' +
        'transformed.y += -0.035 * smoothstep(0.0, -0.45, along);\n'
      );
    harborFishMat.userData.shader = shader;
  };
  harborFishMat.customProgramCacheKey = () => 'harbor-fish-atlas-v2';

  const harborFishMesh = new THREE.InstancedMesh(harborFishGeo, harborFishMat, harborFishPaths.length);
  harborFishMesh.name = 'harbor-fish';
  harborFishMesh.frustumCulled = false;
  harborFishMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const harborFishTint = new THREE.Color(0xffffff);
  harborFishPaths.forEach((f, i) => {
    harborFishMesh.setColorAt(i, harborFishTint);
  });
  if (harborFishMesh.instanceColor) harborFishMesh.instanceColor.needsUpdate = true;
  harborCraftRoot.add(harborFishMesh);
  function harborPrepBoatColor(tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }
  function harborPrepBoatData(tex) {
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }
  function harborPublishAtlases() {
    const craft = window.__harborCraft;
    if (!craft) return;
    craft.atlases = {
      rib: harborAtlasPx.rib,
      tender: harborAtlasPx.tender,
      cabin: harborAtlasPx.cabin,
    };
    if (harborAtlasPx.rib && harborAtlasPx.tender && harborAtlasPx.cabin) craft.finish = 'boat-atlas';
  }
  // Every boat sheet and the fish skin live in two packed images (see
  // 06-intermediate-assets/pack-boat-atlases.py): one sRGB, one linear data.
  // Each map is a clone of the image with its own offset/repeat. Clones share
  // one source, so the GPU holds two uploads for all of it.
  const HARBOR_PACK = {
    srgb: [2048, 2560],
    data: [2048, 2048],
    color: { rib: [0, 0, 1024, 1024], tender: [1024, 0, 1024, 1024], cabin: [0, 1024, 1024, 1024] },
    emit: { rib: [0, 2048, 512, 512], tender: [512, 2048, 512, 512], cabin: [1024, 2048, 512, 512] },
    normal: { rib: [0, 0, 1024, 1024], tender: [1024, 0, 1024, 1024], cabin: [0, 1024, 1024, 1024] },
    rough: { rib: [1024, 1024, 512, 512], tender: [1536, 1024, 512, 512], cabin: [1024, 1536, 512, 512] },
    fish: [1024, 1024, 1024, 512],
  };
  function harborRegion(base, size, r) {
    const t = base.clone();
    t.offset.set(r[0] / size[0], 1 - (r[1] + r[3]) / size[1]);
    t.repeat.set(r[2] / size[0], r[3] / size[1]);
    t.needsUpdate = true;
    return t;
  }
  if (atlasLoader && atlasBase) {
    const q = '?boat=5';
    Promise.all([
      atlasLoader.loadAsync(new URL('boat-pack-srgb.png' + q, atlasBase).href),
      atlasLoader.loadAsync(new URL('boat-pack-data.png' + q, atlasBase).href),
    ]).then(([srgb, data]) => {
      harborPrepBoatColor(srgb);
      harborPrepBoatData(data);
      ['rib', 'tender', 'cabin'].forEach((kind) => {
        const P = HARBOR_PACK;
        const sheet = {
          color: harborRegion(srgb, P.srgb, P.color[kind]),
          emit: harborRegion(srgb, P.srgb, P.emit[kind]),
          normal: harborRegion(data, P.data, P.normal[kind]),
          rough: harborRegion(data, P.data, P.rough[kind]),
        };
        harborBoatSheets[kind] = sheet;
        harborAtlasPx[kind] = P.color[kind][2];
        for (let i = 0; i < harborBoatMats.length; i++) {
          if (harborBoatMats[i].kind === kind) harborBindBoatMat(harborBoatMats[i], sheet);
        }
      });
      const fishTex = harborRegion(srgb, HARBOR_PACK.srgb, HARBOR_PACK.fish);
      const placeholder = harborFishMat.map;
      harborFishMat.map = fishTex;
      harborFishMat.needsUpdate = true;
      if (placeholder && placeholder !== fishTex) placeholder.dispose();
      if (window.__harborCraft) window.__harborCraft.fishAtlas = HARBOR_PACK.fish[2];
      harborPublishAtlases();
    }).catch((err) => {
      console.warn('Harbor boat atlas failed', err);
    });
  }

  function harborFishAt(f, t) {
    const a = f.phase + t * f.speed - f.lag;
    const x0 = f.cx + Math.sin(a) * f.rx;
    const z0 = f.cz + Math.sin(a * 2.0) * f.rz;
    const dx = Math.cos(a) * f.rx;
    const dz = Math.cos(a * 2.0) * 2.0 * f.rz;
    const len = Math.hypot(dx, dz) || 1;
    return {
      x: x0 + (-dz / len) * f.lat,
      z: z0 + (dx / len) * f.lat,
    };
  }

  function harborClearCraft(x, z) {
    for (let i = 0; i < harborBoats.length; i++) {
      const b = harborBoats[i].spec;
      let dx = x - b.x;
      let dz = z - b.z;
      const r = b.clear + 0.28;
      const d = Math.hypot(dx, dz);
      if (d < r && d > 1e-4) {
        const k = (r - d) / d;
        x += dx * k;
        z += dz * k;
      }
    }
    x = Math.max(-10.3, Math.min(10.3, x));
    z = Math.max(7.6, Math.min(25.6, z));
    return { x, z };
  }

  const harborHullPoseU = [
    waterMat.uniforms.uHull0, waterMat.uniforms.uHull1, waterMat.uniforms.uHull2,
    waterMat.uniforms.uHull3, waterMat.uniforms.uHull4, waterMat.uniforms.uHull5,
  ];
  const harborHullExtU = [
    waterMat.uniforms.uHullExt0, waterMat.uniforms.uHullExt1, waterMat.uniforms.uHullExt2,
    waterMat.uniforms.uHullExt3, waterMat.uniforms.uHullExt4, waterMat.uniforms.uHullExt5,
  ];
  const harborHullBowU = [
    waterMat.uniforms.uBow0, waterMat.uniforms.uBow1, waterMat.uniforms.uBow2,
    waterMat.uniforms.uBow3, waterMat.uniforms.uBow4, waterMat.uniforms.uBow5,
  ];

  function harborPoseCraft() {
    for (let i = 0; i < harborBoats.length; i++) {
      const boat = harborBoats[i];
      const spec = boat.spec;
      if (boat.anchor) boat.anchor.updateMatrixWorld(true);
      else boat.group.updateMatrixWorld(true);
      boat.group.getWorldPosition(harborBoatWorld);
      boat.group.getWorldQuaternion(harborBoatQuat);
      const x = harborBoatWorld.x;
      const z = harborBoatWorld.z;
      if (i < harborHullPoseU.length) {
        harborD.set(0, 0, 1).applyQuaternion(harborBoatQuat);
        harborHullPoseU[i].value.set(x, z, Math.atan2(harborD.x, harborD.z), 1);
        harborHullExtU[i].value.set(spec.length * 0.5, spec.beam * 0.5, spec.transom, 0.034);
        harborHullBowU[i].value = spec.bowPow == null ? 0.8 : spec.bowPow;
      }
    }
  }

  // Same Archimedes entry as a quay crate: box hull, mass/volume sets the draft,
  // buoyancyApplyForces supplies the lift and the wave couple.
  function harborFloatCraft() {
    for (let i = 0; i < harborBoats.length; i++) {
      const boat = harborBoats[i];
      const spec = boat.spec;
      const height = spec.draft + spec.freeboard;
      const hx = spec.beam * 0.5;
      const hy = height * 0.5;
      const hz = spec.length * 0.5;
      const volume = Math.max(spec.length * spec.beam * height, 1e-4);
      const frac = spec.draft / height;
      const mass = frac * basinBuoy.density * volume;
      const centerY = basinBuoy.waterY + (spec.freeboard - spec.draft) * 0.5;
      const body = new CANNON.Body({
        mass: physFreeze ? 0 : mass,
        material: physCrateMat,
        shape: new CANNON.Box(new CANNON.Vec3(hx, hy, hz)),
        position: new CANNON.Vec3(spec.x, centerY, spec.z),
        linearDamping: 0.22,
        // Loose enough that a hull rolls and settles on its own.
        angularDamping: 0.35,
        allowSleep: true,
      });
      body.quaternion.setFromEuler(0, spec.yaw, 0);
      if (physFreeze) {
        body.type = CANNON.Body.STATIC;
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);
      }
      const anchor = new THREE.Object3D();
      anchor.name = spec.id + '-float';
      harborCraftRoot.remove(boat.group);
      boat.group.position.set(0, (spec.draft - spec.freeboard) * 0.5, 0);
      boat.group.rotation.set(0, 0, 0);
      anchor.add(boat.group);
      const entry = physAdd(anchor, body, 'boat', mass);
      entry.halfExtents = new CANNON.Vec3(hx, hy, hz);
      entry.volume = volume;
      entry.density = mass / volume;
      entry.densityLabel = spec.id;
      entry.floatable = true;
      entry.craft = true;
      entry.moor = { x: spec.x, z: spec.z, yaw: spec.yaw };
      entry.spawn.position.copy(body.position);
      entry.spawn.quaternion.copy(body.quaternion);
      physCrates.push(entry);
      boat.anchor = anchor;
      boat.entry = entry;
    }
    const prevAfter = physHooks.afterStep;
    physHooks.afterStep = () => {
      if (typeof prevAfter === 'function') prevAfter();
      harborPoseCraft();
    };
  }

  function updateHarborCraft(t) {
    harborFishTime.value = t;
    harborPoseCraft();

    const dummy = harborDummy;
    for (let i = 0; i < harborFishPaths.length; i++) {
      const f = harborFishPaths[i];
      const now = harborClearCraft(harborFishAt(f, t).x, harborFishAt(f, t).z);
      const ahead = harborClearCraft(harborFishAt(f, t + 0.12).x, harborFishAt(f, t + 0.12).z);
      const x = now.x;
      const z = now.z;
      // Fewer schools, farther out. High enough that the back and atlas read above the sheet.
      const y = harborWaveY(x, z, t) + 0.07 - f.depth * 0.25 + Math.sin(t * 0.55 + f.phase) * 0.004;
      const fwd = harborA.set(ahead.x - x, 0, ahead.z - z);
      if (fwd.lengthSq() < 1e-8) fwd.set(Math.cos(f.phase), 0, Math.sin(f.phase));
      else fwd.normalize();
      const up = harborB.set(0, 1, 0);
      const right = harborC.crossVectors(up, fwd).normalize();
      up.crossVectors(fwd, right).normalize();
      const bank = Math.max(-0.35, Math.min(0.35, (ahead.x - x) * -1.4));
      const cr = Math.cos(bank);
      const sr = Math.sin(bank);
      const rx = right.x, ry = right.y, rz = right.z;
      const ux = up.x, uy = up.y, uz = up.z;
      right.set(rx * cr + ux * sr, ry * cr + uy * sr, rz * cr + uz * sr);
      up.set(ux * cr - rx * sr, uy * cr - ry * sr, uz * cr - rz * sr);
      // Nose slightly down into the surface so the shoulder is what breaks it.
      fwd.addScaledVector(up, f.nose || 0);
      fwd.normalize();
      right.crossVectors(up, fwd).normalize();
      up.crossVectors(fwd, right).normalize();
      harborBasis.makeBasis(right, up, fwd);
      dummy.position.set(x, y, z);
      dummy.quaternion.setFromRotationMatrix(harborBasis);
      dummy.scale.set(f.scale, f.scale * 0.92, f.scale);
      dummy.updateMatrix();
      harborFishMesh.setMatrixAt(i, dummy.matrix);
    }
    harborFishMesh.instanceMatrix.needsUpdate = true;
  }

  // Local cleat point -> world, from the hull's current matrix. Falls back to
  // the hull origin + 0.08 (the quay module's own fallback) if anything is off.
  function harborAttachWorld(b, local) {
    b.group.updateWorldMatrix(true, false);
    const w = local.clone().applyMatrix4(b.group.matrixWorld);
    if (Number.isFinite(w.x) && Number.isFinite(w.y) && Number.isFinite(w.z)) return w;
    b.group.getWorldPosition(w);
    if (!Number.isFinite(w.x)) w.set(b.spec.x, WATER_Y, b.spec.z);
    w.y += 0.08;
    return w;
  }

  harborFloatCraft();
  updateHarborCraft(freezeMotion ? 1.25 : 0);
  window.__harborCraft = {
    boats: harborBoats.length,
    fish: harborFishPaths.length,
    schools: 2,
    waterPosts: 0,
    moor: 'quay-coping',
    // Boats carry cleats only; the dock lines belong to the quay-edge module.
    rope: 'quay-edge',
    cleats: 'horn',
    ropeD: HARBOR_ROPE_D,
    harborAttachLocal,
    finish: harborAtlasPx.rib && harborAtlasPx.tender && harborAtlasPx.cabin ? 'boat-atlas' : 'boat-atlas-pending',
    atlases: { rib: harborAtlasPx.rib, tender: harborAtlasPx.tender, cabin: harborAtlasPx.cabin },
    marks: harborBoats.map((b) => b.spec.mark),
    waveY: (x, z) => harborWaveY(x, z, harborFishTime.value),
    fishNow() {
      const t = harborFishTime.value;
      return harborFishPaths.map((f) => {
        const p = harborClearCraft(harborFishAt(f, t).x, harborFishAt(f, t).z);
        return {
          x: +p.x.toFixed(2),
          z: +p.z.toFixed(2),
          y: +(harborWaveY(p.x, p.z, t) + 0.07 - f.depth * 0.25).toFixed(3),
          skin: f.skin,
        };
      });
    },
    pose() {
      return harborBoats.map((b) => {
        b.group.updateWorldMatrix(true, false);
        b.group.getWorldPosition(harborBoatWorld);
        const e = b.entry;
        return {
          id: b.spec.id,
          kind: b.spec.kind,
          mark: b.spec.mark,
          atlasCol: b.spec.atlasCol,
          x: +harborBoatWorld.x.toFixed(3),
          y: +harborBoatWorld.y.toFixed(3),
          z: +harborBoatWorld.z.toFixed(3),
          mass: e ? +e.mass.toFixed(1) : 0,
          floatable: !!(e && e.floatable),
          inBasin: !!(e && crateInBasinXZ(e.body.position)),
          // Cleat contract with the quay-edge rope module (#55): world-space,
          // recomputed from the current hull pose on every call, never NaN.
          bow: harborAttachWorld(b, b.attach.bow),
          stern: harborAttachWorld(b, b.attach.stern),
          bowQuarter: harborAttachWorld(b, b.attach.bowQuarter),
          sternQuarter: harborAttachWorld(b, b.attach.sternQuarter),
          bowLocal: b.attach.bow.clone(),
          sternLocal: b.attach.stern.clone(),
        };
      });
    },
  };
  window.__frameHarborBasin = (mode) => {
    camera.up.set(0, 1, 0);
    camera.fov = ORBIT_FOV;
    const boatAt = (id) => {
      const b = harborBoats.find((boat) => boat.spec.id === id);
      b.group.updateWorldMatrix(true, false);
      b.group.getWorldPosition(harborBoatWorld);
      return harborBoatWorld;
    };
    const top = (id, dist) => {
      const p = boatAt(id);
      camera.position.set(p.x, dist, p.z + 0.04);
      controls.target.set(p.x, -0.12, p.z);
    };
    const beside = (id, zOff, y) => {
      const p = boatAt(id);
      camera.position.set(p.x + 0.15, y, p.z + zOff);
      controls.target.set(p.x, 0.05, p.z);
    };
    if (mode === 'launch' || mode === 'cabin') beside('quay-cabin', 3.4, 1.55);
    else if (mode === 'skiff' || mode === 'tender') beside('fenestra-tender', 3.1, 1.35);
    else if (mode === 'dory' || mode === 'rib') beside('quay-rib', 3.6, 1.7);
    else if (mode === 'scow') beside('quay-cabin', 3.8, 1.85);
    else if (mode === 'pram') beside('harbor-tender', 2.6, 1.25);
    else if (mode === 'fish') {
      camera.position.set(-2.4, 2.6, 16.05);
      controls.target.set(-1.5, -0.32, 18.5);
    } else if (mode === 'fish-top') {
      camera.position.set(-1.5, 3.4, 18.46);
      controls.target.set(-1.5, -0.36, 18.35);
    } else if (mode === 'above' || mode === 'lineup') {
      camera.position.set(-0.6, 10.4, 19.2);
      controls.target.set(0.3, 0.0, 8.2);
    } else if (mode === 'moor') {
      // Along the berth, so the quay lines read across the water to the coping.
      camera.position.set(-12.6, 2.6, 12.4);
      controls.target.set(-2.2, 0.2, 7.4);
    } else if (mode === 'painter') {
      // East cabin, quayward line, and coping cleat. Pulled back so a
      // 3/8 in line still has the hull beside it for scale.
      camera.position.set(11.0, 1.85, 6.15);
      controls.target.set(8.55, 0.32, 7.55);
    } else if (mode === 'scale') {
      // From the basin: west tender and RIB in profile, quay crates behind them.
      camera.fov = 50;
      camera.position.set(-9.0, 2.05, 13.4);
      controls.target.set(-5.6, 0.28, 6.3);
    } else if (mode === 'skiff-top' || mode === 'tender-top') top('fenestra-tender', 4.6);
    else if (mode === 'launch-top' || mode === 'cabin-top') top('quay-cabin', 6.4);
    else if (mode === 'dory-top' || mode === 'rib-top') top('quay-rib', 5.2);
    else if (mode === 'scow-top') top('harbor-cabin', 6.2);
    else if (mode === 'match') {
      // Alongside the scow, looking quayward: hull planks and the east pile share the frame.
      camera.position.set(6.2, 1.85, 7.9);
      controls.target.set(8.5, 0.18, 7.4);
    } else if (mode === 'match-close') {
      // Quayward side of the scow, hull planks and the cargo crate.
      camera.position.set(8.55, 1.15, 6.15);
      controls.target.set(8.55, 0.16, 8.72);
    } else if (mode === 'match-west') {
      // QUAY skiff and worn HARBOR pram beside the west pile.
      camera.position.set(-4.4, 1.95, 2.3);
      controls.target.set(-7.1, 0.28, 7.2);
    } else if (mode === 'match-top') {
      camera.position.set(8.5, 5.4, 6.7);
      controls.target.set(8.48, 0.08, 6.55);
    } else if (mode === 'orbit') {
      camera.position.set(11.2, 4.6, 14.4);
      controls.target.set(0.4, 0.05, 7.2);
    } else {
      camera.position.set(10.4, 5.6, 18.2);
      controls.target.set(0.2, 0.0, 6.8);
    }
    camera.updateProjectionMatrix();
    controls.update();
  };
  if (params.has('frame')) window.__frameHarborBasin(params.get('frame'));

  return { update: updateHarborCraft, harborAttachLocal };
}
