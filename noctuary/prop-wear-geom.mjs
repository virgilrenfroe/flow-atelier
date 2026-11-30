/**
 * Pure helpers for Harbor prop wear (no Three.js).
 * Scene scale: shop storey 12 ft ≈ 0.76, so 1 unit ≈ 15.79 ft ≈ 4.813 m.
 * 1 cm ≈ 0.002078 scene units. Chamfer stays in the 1–2 cm band.
 */

export const FEET_PER_UNIT = 12 / 0.76;
export const METERS_PER_UNIT = FEET_PER_UNIT * 0.3048;
export const CM = 0.01 / METERS_PER_UNIT;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FLUSH = new Set(["manhole", "grate", "inlet"]);

/** Per-instance yaw (radians, added to the facing yaw), tilt, and uniform scale. */
export function propJitter(seed, index, kind) {
  const rng = mulberry32((seed + Math.imul(index + 1, 0x9e3779b1)) >>> 0);
  const scale = 0.9 + rng() * 0.2;
  if (FLUSH.has(kind)) {
    return {
      yaw: (rng() - 0.5) * 0.12,
      tiltX: 0,
      tiltZ: 0,
      scale,
    };
  }
  const deg = (1 + rng() * 2) * (Math.PI / 180);
  const ang = rng() * Math.PI * 2;
  const roundish = kind === "can" || kind === "bag" || kind === "dumpster" || kind === "planter";
  const yaw = roundish ? (rng() - 0.5) * 1.4 : (rng() - 0.5) * 0.5;
  return {
    yaw,
    tiltX: Math.cos(ang) * deg,
    tiltZ: Math.sin(ang) * deg,
    scale,
  };
}

/**
 * Chamfered box centered on the origin. The bottom face stays at y = -sy/2
 * so the visual still meets the same ground plane as the unchamfered box.
 * Returns non-indexed position / normal / uv and a face code per vertex
 * (0 +X, 1 −X, 2 +Y, 3 −Y, 4 +Z, 5 −Z). Normals are area-weighted.
 */
export function buildChamferBox(sx, sy, sz, chamfer) {
  const hx = Math.abs(sx) * 0.5;
  const hy = Math.abs(sy) * 0.5;
  const hz = Math.abs(sz) * 0.5;
  const c = Math.min(Math.abs(chamfer), hx * 0.45, hy * 0.45, hz * 0.45);
  const pos = [];
  const nrm = [];
  const uv = [];
  const face = [];
  const accum = new Map();

  function k(x, y, z) {
    const q = 1e4;
    return `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}`;
  }

  function push(p, uvsIn, f, outward) {
    const verts = [p[0], p[1], p[2]];
    const uvs = [uvsIn[0], uvsIn[1], uvsIn[2]];
    let abx = verts[1][0] - verts[0][0];
    let aby = verts[1][1] - verts[0][1];
    let abz = verts[1][2] - verts[0][2];
    let acx = verts[2][0] - verts[0][0];
    let acy = verts[2][1] - verts[0][1];
    let acz = verts[2][2] - verts[0][2];
    let nx = aby * acz - abz * acy;
    let ny = abz * acx - abx * acz;
    let nz = abx * acy - aby * acx;
    if (nx * outward[0] + ny * outward[1] + nz * outward[2] < 0) {
      verts.reverse();
      uvs.reverse();
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const area = 0.5 * Math.hypot(nx, ny, nz);
    for (let i = 0; i < 3; i++) {
      const x = verts[i][0];
      const y = verts[i][1];
      const z = verts[i][2];
      pos.push(x, y, z);
      uv.push(uvs[i][0], uvs[i][1]);
      face.push(f);
      const key = k(x, y, z);
      let bin = accum.get(key);
      if (!bin) {
        bin = { nx: 0, ny: 0, nz: 0 };
        accum.set(key, bin);
      }
      bin.nx += nx * area;
      bin.ny += ny * area;
      bin.nz += nz * area;
    }
  }

  function tri(a, b, c, ua, ub, uc, f, outward) {
    push([a, b, c], [ua, ub, uc], f, outward);
  }

  function quad(a, b, c, d, ua, ub, uc, ud, f, outward) {
    tri(a, b, c, ua, ub, uc, f, outward);
    tri(a, c, d, ua, uc, ud, f, outward);
  }

  const x0 = -hx + c;
  const x1 = hx - c;
  const y0 = -hy + c;
  const y1 = hy - c;
  const z0 = -hz + c;
  const z1 = hz - c;
  const u = (x) => (x + hx) / (hx * 2);
  const v = (y) => (y + hy) / (hy * 2);
  const w = (z) => (z + hz) / (hz * 2);

  quad(
    [x0, y0, hz], [x1, y0, hz], [x1, y1, hz], [x0, y1, hz],
    [u(x0), v(y0)], [u(x1), v(y0)], [u(x1), v(y1)], [u(x0), v(y1)],
    4, [0, 0, 1]
  );
  quad(
    [x1, y0, -hz], [x0, y0, -hz], [x0, y1, -hz], [x1, y1, -hz],
    [1 - u(x1), v(y0)], [1 - u(x0), v(y0)], [1 - u(x0), v(y1)], [1 - u(x1), v(y1)],
    5, [0, 0, -1]
  );
  quad(
    [hx, y0, z1], [hx, y0, z0], [hx, y1, z0], [hx, y1, z1],
    [w(z1), v(y0)], [w(z0), v(y0)], [w(z0), v(y1)], [w(z1), v(y1)],
    0, [1, 0, 0]
  );
  quad(
    [-hx, y0, z0], [-hx, y0, z1], [-hx, y1, z1], [-hx, y1, z0],
    [w(z0), v(y0)], [w(z1), v(y0)], [w(z1), v(y1)], [w(z0), v(y1)],
    1, [-1, 0, 0]
  );
  quad(
    [x0, hy, z1], [x1, hy, z1], [x1, hy, z0], [x0, hy, z0],
    [u(x0), w(z1)], [u(x1), w(z1)], [u(x1), w(z0)], [u(x0), w(z0)],
    2, [0, 1, 0]
  );
  quad(
    [x0, -hy, z0], [x1, -hy, z0], [x1, -hy, z1], [x0, -hy, z1],
    [u(x0), w(z0)], [u(x1), w(z0)], [u(x1), w(z1)], [u(x0), w(z1)],
    3, [0, -1, 0]
  );

  // 12 bevel edges. UV stays on the first face so the atlas window does not jump.
  const edges = [
    // +Z / +X
    [[x1, y0, hz], [hx, y0, z1], [hx, y1, z1], [x1, y1, hz], 4, [1, 0, 1]],
    // +Z / −X
    [[-hx, y0, z1], [x0, y0, hz], [x0, y1, hz], [-hx, y1, z1], 4, [-1, 0, 1]],
    // +Z / +Y
    [[x0, y1, hz], [x1, y1, hz], [x1, hy, z1], [x0, hy, z1], 4, [0, 1, 1]],
    // +Z / −Y
    [[x0, -hy, z1], [x1, -hy, z1], [x1, y0, hz], [x0, y0, hz], 4, [0, -1, 1]],
    // −Z / +X
    [[hx, y0, z0], [x1, y0, -hz], [x1, y1, -hz], [hx, y1, z0], 5, [1, 0, -1]],
    // −Z / −X
    [[x0, y0, -hz], [-hx, y0, z0], [-hx, y1, z0], [x0, y1, -hz], 5, [-1, 0, -1]],
    // −Z / +Y
    [[x1, y1, -hz], [x0, y1, -hz], [x0, hy, z0], [x1, hy, z0], 5, [0, 1, -1]],
    // −Z / −Y
    [[x1, -hy, z0], [x0, -hy, z0], [x0, y0, -hz], [x1, y0, -hz], 5, [0, -1, -1]],
    // +X / +Y
    [[x1, hy, z1], [hx, y1, z1], [hx, y1, z0], [x1, hy, z0], 0, [1, 1, 0]],
    // +X / −Y
    [[hx, y0, z1], [x1, -hy, z1], [x1, -hy, z0], [hx, y0, z0], 0, [1, -1, 0]],
    // −X / +Y
    [[-hx, y1, z1], [x0, hy, z1], [x0, hy, z0], [-hx, y1, z0], 1, [-1, 1, 0]],
    // −X / −Y
    [[x0, -hy, z1], [-hx, y0, z1], [-hx, y0, z0], [x0, -hy, z0], 1, [-1, -1, 0]],
  ];

  function uvFor(f, p) {
    if (f === 4 || f === 5) return [u(p[0]), v(p[1])];
    if (f === 0 || f === 1) return [w(p[2]), v(p[1])];
    return [u(p[0]), w(p[2])];
  }

  for (let e = 0; e < edges.length; e++) {
    const ed = edges[e];
    const f = ed[4];
    const outward = ed[5];
    const pts = [ed[0], ed[1], ed[2], ed[3]];
    const uvs = pts.map((p) => uvFor(f, p));
    quad(pts[0], pts[1], pts[2], pts[3], uvs[0], uvs[1], uvs[2], uvs[3], f, outward);
  }

  // 8 corner triangles.
  const corners = [
    [[x1, y1, hz], [hx, y1, z1], [x1, hy, z1], 4, [1, 1, 1]],
    [[x0, y1, hz], [x0, hy, z1], [-hx, y1, z1], 4, [-1, 1, 1]],
    [[x1, y0, hz], [x1, -hy, z1], [hx, y0, z1], 4, [1, -1, 1]],
    [[x0, y0, hz], [-hx, y0, z1], [x0, -hy, z1], 4, [-1, -1, 1]],
    [[hx, y1, z0], [x1, y1, -hz], [x1, hy, z0], 5, [1, 1, -1]],
    [[x0, y1, -hz], [-hx, y1, z0], [x0, hy, z0], 5, [-1, 1, -1]],
    [[x1, y0, -hz], [hx, y0, z0], [x1, -hy, z0], 5, [1, -1, -1]],
    [[-hx, y0, z0], [x0, y0, -hz], [x0, -hy, z0], 5, [-1, -1, -1]],
  ];
  for (let i = 0; i < corners.length; i++) {
    const cn = corners[i];
    const f = cn[3];
    const outward = cn[4];
    const pts = [cn[0], cn[1], cn[2]];
    const uvs = pts.map((p) => uvFor(f, p));
    tri(pts[0], pts[1], pts[2], uvs[0], uvs[1], uvs[2], f, outward);
  }

  for (let i = 0; i < pos.length; i += 3) {
    const bin = accum.get(k(pos[i], pos[i + 1], pos[i + 2]));
    let nx = bin.nx;
    let ny = bin.ny;
    let nz = bin.nz;
    const len = Math.hypot(nx, ny, nz) || 1;
    nrm.push(nx / len, ny / len, nz / len);
  }

  return {
    position: new Float32Array(pos),
    normal: new Float32Array(nrm),
    uv: new Float32Array(uv),
    face: new Uint8Array(face),
    chamfer: c,
  };
}

/** Exactly `n` points. `wear` clumps them; classic is an even row. */
export function layoutAlong(n, mode, seed, spec) {
  const rng = mulberry32(seed);
  const out = [];
  if (mode !== "wear") {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      out.push({
        x: spec.x0 + t * (spec.x1 - spec.x0),
        z: spec.z0 + (i % 2) * (spec.z1 - spec.z0) * 0.65,
        yaw: (i % 5) * 0.04,
        tiltX: 0,
        tiltZ: 0,
        scale: 1,
        sy: spec.sy0 + (i % 5) * spec.syStep,
      });
    }
    return out;
  }
  const clumps = spec.clumps || 5;
  const centers = [];
  for (let i = 0; i < clumps; i++) {
    const t = (i + 0.28 + rng() * 0.44) / clumps;
    centers.push({
      x: spec.x0 + t * (spec.x1 - spec.x0),
      z: (spec.z0 + spec.z1) * 0.5 + (rng() - 0.5) * (spec.z1 - spec.z0) * 0.35,
    });
  }
  const avoid = spec.avoid || [];
  let guard = 0;
  while (out.length < n && guard < 8000) {
    guard++;
    const c = centers[Math.floor(rng() * centers.length)];
    const ang = rng() * Math.PI * 2;
    const rad = 0.08 + rng() * (spec.radius || 0.48);
    const x = Math.min(spec.x1, Math.max(spec.x0, c.x + Math.cos(ang) * rad));
    const z = Math.min(spec.z1, Math.max(spec.z0, c.z + Math.sin(ang) * rad * 0.42));
    let ok = true;
    for (let i = 0; i < out.length; i++) {
      const dx = out[i].x - x;
      const dz = out[i].z - z;
      if (dx * dx + dz * dz < spec.minDist * spec.minDist) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (let i = 0; i < avoid.length; i++) {
      const dx = avoid[i].x - x;
      const dz = avoid[i].z - z;
      if (dx * dx + dz * dz < avoid[i].r * avoid[i].r) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const jitter = propJitter(seed, out.length, spec.kind || "can");
    out.push({
      x,
      z,
      yaw: jitter.yaw,
      tiltX: jitter.tiltX,
      tiltZ: jitter.tiltZ,
      scale: jitter.scale,
      sy: spec.sy0 + rng() * (spec.syStep * 4),
    });
  }
  while (out.length < n) {
    const i = out.length;
    const t = (i + 0.5) / n;
    const jitter = propJitter(seed, i, spec.kind || "can");
    out.push({
      x: spec.x0 + t * (spec.x1 - spec.x0),
      z: (spec.z0 + spec.z1) * 0.5,
      yaw: jitter.yaw,
      tiltX: jitter.tiltX,
      tiltZ: jitter.tiltZ,
      scale: jitter.scale,
      sy: spec.sy0,
    });
  }
  return out;
}
