/**
 * Per-type instance caps. Phone is 45% of desktop, rounded, at least 1.
 * Keys are shared across lanes. Drain covers manhole, inlet, and grate.
 * Pole covers signal poles and quay posts. Iron covers the bollard row.
 */

export const PHONE_RATIO = 0.45;

export const DESKTOP_BUDGETS = {
  crate: 28,
  can: 16,
  hydrant: 12,
  bench: 16,
  drain: 24,
  pole: 24,
  iron: 48,
  dumpster: 8,
  bag: 10,
  litter: 12,
  cardboard: 12,
  weed: 12,
  pit: 12,
  planter: 10,
  piling: 16,
  moor: 8,
  cleat: 8,
  fender: 10,
  plank: 24,
  foam: 16,
};

export const PHONE_BUDGETS = {};
for (const key of Object.keys(DESKTOP_BUDGETS)) {
  PHONE_BUDGETS[key] = Math.max(1, Math.round(DESKTOP_BUDGETS[key] * PHONE_RATIO));
}
// Quay-edge stations stay a full set of 6 on phone. The loop above is unchanged.
PHONE_BUDGETS.moor = 6;
PHONE_BUDGETS.cleat = 6;

export const BUDGETS = {
  desktop: DESKTOP_BUDGETS,
  phone: PHONE_BUDGETS,
};

export function resolveProfile() {
  if (typeof matchMedia !== 'function') return 'desktop';
  const phone = matchMedia('(max-width: 720px), (pointer: coarse)').matches;
  return phone ? 'phone' : 'desktop';
}

export function budgetFor(profile) {
  return BUDGETS[profile] || DESKTOP_BUDGETS;
}

/** Keep earlier items. Callers should put heroes first. Unknown keys are uncapped.
 *  Pass `used` to share one cap across several meshes (poles, then posts). */
export function takeBudget(items, keyOf, profile, used) {
  const caps = budgetFor(profile);
  const book = used || {};
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const key = keyOf(item);
    const cap = Object.prototype.hasOwnProperty.call(caps, key) ? caps[key] : Infinity;
    const n = book[key] || 0;
    if (n >= cap) continue;
    book[key] = n + 1;
    out.push(item);
  }
  return out;
}
