/**
 * Awake-only sync. Static bodies write once. A dynamic body that has gone
 * to sleep (cannon sleepState 2) is not written again until it wakes.
 * Returns true when the caller should copy the body onto the mesh.
 */
export function shouldSync(entry) {
  const body = entry && entry.body;
  if (!body) return true;
  if (body.type !== 1) {
    if (entry.kitClean) return false;
    entry.kitClean = true;
    return true;
  }
  const sleeping = body.sleepState === 2;
  if (sleeping && entry.kitClean) return false;
  entry.kitClean = sleeping;
  return true;
}
