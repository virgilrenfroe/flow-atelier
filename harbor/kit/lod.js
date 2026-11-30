/**
 * Near / mid / far membership. Recomputed only after the camera moves
 * about a meter-band (1 scene unit ≈ 4.8 m), not every frame.
 * Small scatter dithers through the mid band. Tiny props cut off by radius.
 * Shadows are a flag on large items only. The harbor does not run a shadow pass.
 */
import * as THREE from 'three';

const NEAR = 8;
const MID = 18;
const TINY_CUTOFF = 10;
const MOVE = 1;

export function createLod(camera) {
  const items = [];
  const last = new THREE.Vector3(1e9, 1e9, 1e9);
  const center = new THREE.Vector3();

  function distanceOf(mesh) {
    const sphere = mesh.boundingSphere;
    if (!sphere) return 0;
    mesh.updateWorldMatrix(true, false);
    center.copy(sphere.center);
    center.applyMatrix4(mesh.matrixWorld);
    return camera.position.distanceTo(center);
  }

  return {
    add(mesh) {
      items.push(mesh);
    },
    remove(mesh) {
      const i = items.indexOf(mesh);
      if (i >= 0) items.splice(i, 1);
    },
    invalidate() {
      last.set(1e9, 1e9, 1e9);
    },
    update() {
      if (camera.position.distanceToSquared(last) < MOVE * MOVE) return;
      last.copy(camera.position);
      for (let i = 0; i < items.length; i++) {
        const mesh = items[i];
        const size = mesh.userData.kitSize || 'small';
        const d = distanceOf(mesh);
        let visible = true;
        let fade = 1;
        if (size === 'tiny') {
          visible = d < TINY_CUTOFF;
          fade = 1;
        } else if (size === 'small') {
          visible = d < MID;
          if (d <= NEAR) fade = 1;
          else fade = THREE.MathUtils.lerp(1, 0.38, (d - NEAR) / (MID - NEAR));
        } else {
          visible = d < 48;
          fade = 1;
        }
        mesh.visible = visible;
        mesh.userData.kitFade = fade;
      }
    },
  };
}
