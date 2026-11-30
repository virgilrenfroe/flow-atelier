/**
 * One dim night probe. A few emissive cards and a blue-gray gradient live
 * only inside the PMREM scene. Harbor lamps, fog, bloom, and the wet deck
 * stay as they are. ACES and sRGB were already the harbor output; this
 * module pins them and parks exposure next to a low environment intensity.
 */
import * as THREE from 'three';

const INTENSITY = 0.3;
const EXPOSURE_ON = 0.98;
const EXPOSURE_OFF = 1.05;

export function createNightEnvironment(renderer) {
  const probe = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(12, 20, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x243044) },
        uBot: { value: new THREE.Color(0x07080e) },
      },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        varying vec3 vDir;
        uniform vec3 uTop;
        uniform vec3 uBot;
        void main() {
          float h = normalize(vDir).y * 0.5 + 0.5;
          gl_FragColor = vec4(mix(uBot, uTop, smoothstep(0.0, 0.75, h)), 1.0);
        }
      `,
    })
  );
  probe.add(sky);

  const lampMat = new THREE.MeshBasicMaterial({ color: 0xf0c24b });
  const windowMat = new THREE.MeshBasicMaterial({ color: 0xc5d0df });
  const lampGeo = new THREE.PlaneGeometry(1.4, 0.45);
  const windowGeo = new THREE.PlaneGeometry(0.7, 0.9);
  const lamps = [[-3.2, 1.6, 4], [4.4, 2.2, -1.5], [0.4, 3.1, -5]];
  const windows = [[-1.2, 2.4, -3.2], [2.6, 1.8, 2.4], [5.1, 2.6, -4], [-4.5, 1.4, 1]];
  for (let i = 0; i < lamps.length; i++) {
    const mesh = new THREE.Mesh(lampGeo, lampMat);
    mesh.position.set(lamps[i][0], lamps[i][1], lamps[i][2]);
    mesh.lookAt(0, 1.2, 0);
    probe.add(mesh);
  }
  for (let i = 0; i < windows.length; i++) {
    const mesh = new THREE.Mesh(windowGeo, windowMat);
    mesh.position.set(windows[i][0], windows[i][1], windows[i][2]);
    mesh.lookAt(0, 1.4, 0);
    probe.add(mesh);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();
  const target = pmrem.fromScene(probe, 0.04);
  pmrem.dispose();
  sky.geometry.dispose();
  sky.material.dispose();
  lampGeo.dispose();
  windowGeo.dispose();
  lampMat.dispose();
  windowMat.dispose();

  let on = false;
  function apply(next) {
    on = !!next;
    if (on) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMappingExposure = EXPOSURE_ON;
      probe.parent = null;
      return target.texture;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMappingExposure = EXPOSURE_OFF;
    return null;
  }

  return {
    texture: target.texture,
    intensity: INTENSITY,
    apply,
    get on() { return on; },
  };
}
