/**
 * Seeded placement. Same seed and same inputs return the same transforms.
 * Yaw default is ±3.5° (inside the 2–5° band). Scale default is ±4%, never negative.
 * 1 scene unit ≈ 15.79 ft.
 */
import { mulberry32 } from '../../noctuary/prop-wear-geom.mjs';

export function hash01(x, z) {
  const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function yawJitter(rng, radians) {
  const span = radians == null ? 3.5 * Math.PI / 180 : radians;
  return (rng() - 0.5) * 2 * span;
}

function scaleJitter(rng, amp) {
  const a = amp == null ? 0.04 : amp;
  return Math.abs(1 + (rng() - 0.5) * 2 * a);
}

/**
 * Scatter in an axis-aligned XZ box.
 * mask(x, z, rng) => false rejects a sample.
 * y may be a number or (x, z) => number.
 */
export function scatter({
  seed,
  count,
  bounds,
  y = 0,
  mask,
  yawRadians,
  scaleAmp,
  baseYaw = 0,
  tries,
}) {
  const rng = mulberry32((seed || 1) >>> 0);
  const out = [];
  const limit = tries || Math.max(count * 16, count);
  let n = 0;
  while (out.length < count && n < limit) {
    n++;
    const x = bounds.minX + rng() * (bounds.maxX - bounds.minX);
    const z = bounds.minZ + rng() * (bounds.maxZ - bounds.minZ);
    if (mask && !mask(x, z, rng)) continue;
    const s = scaleJitter(rng, scaleAmp);
    out.push({
      x,
      y: typeof y === 'function' ? y(x, z) : y,
      z,
      yaw: baseYaw + yawJitter(rng, yawRadians),
      tiltX: 0,
      tiltZ: 0,
      scale: s,
      seed: rng(),
    });
  }
  return out;
}

/**
 * Place `count` items on rects { x, z, hx, hz, top }.
 * Centers stay on the rect. avoid is { x, z, r }.
 * yLift is added above rect.top (half the prop height, times scale).
 */
export function scatterRects({
  seed,
  rects,
  count,
  avoid,
  yLift = 0,
  minGap = 0.45,
  yawRadians,
  scaleAmp,
}) {
  const rng = mulberry32((seed || 1) >>> 0);
  const out = [];
  if (!rects || !rects.length || count <= 0) return out;
  const limit = count * 24;
  let n = 0;
  while (out.length < count && n < limit) {
    n++;
    const rect = rects[Math.floor(rng() * rects.length)];
    const marginX = Math.min(rect.hx * 0.35, 0.12);
    const marginZ = Math.min(rect.hz * 0.35, 0.12);
    const x = rect.x + (rng() - 0.5) * 2 * Math.max(0, rect.hx - marginX);
    const z = rect.z + (rng() - 0.5) * 2 * Math.max(0, rect.hz - marginZ);
    let blocked = false;
    if (avoid) {
      for (let i = 0; i < avoid.length; i++) {
        const a = avoid[i];
        const dx = x - a.x;
        const dz = z - a.z;
        if (dx * dx + dz * dz < a.r * a.r) { blocked = true; break; }
      }
    }
    if (blocked) continue;
    for (let i = 0; i < out.length; i++) {
      const dx = x - out[i].x;
      const dz = z - out[i].z;
      if (dx * dx + dz * dz < minGap * minGap) { blocked = true; break; }
    }
    if (blocked) continue;
    const s = scaleJitter(rng, scaleAmp);
    out.push({
      x,
      y: rect.top + yLift * s,
      z,
      yaw: yawJitter(rng, yawRadians),
      tiltX: 0,
      tiltZ: 0,
      scale: s,
      seed: rng(),
      top: rect.top,
    });
  }
  return out;
}
