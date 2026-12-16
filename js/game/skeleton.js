// Shared agent skeleton (rest pose: arms down, facing -Z, meters).
import * as THREE from 'three';

export const BONES = [
  ['root', -1, [0, 0, 0]],
  ['hips', 0, [0, 0.98, 0]],
  ['spine', 1, [0, 0.1, 0]],
  ['chest', 2, [0, 0.22, 0]],
  ['neck', 3, [0, 0.27, 0]],
  ['head', 4, [0, 0.08, 0]],
  ['armR', 3, [0.21, 0.2, 0]],
  ['foreR', 6, [0, -0.29, 0]],
  ['handR', 7, [0, -0.26, 0]],
  ['armL', 3, [-0.21, 0.2, 0]],
  ['foreL', 9, [0, -0.29, 0]],
  ['handL', 10, [0, -0.26, 0]],
  ['thighR', 1, [0.1, -0.04, 0]],
  ['shinR', 12, [0, -0.44, 0]],
  ['footR', 13, [0, -0.44, 0]],
  ['thighL', 1, [-0.1, -0.04, 0]],
  ['shinL', 15, [0, -0.44, 0]],
  ['footL', 16, [0, -0.44, 0]],
];
export const BI = Object.fromEntries(BONES.map((b, i) => [b[0], i]));
export const REST = BONES.map(() => new THREE.Vector3());
BONES.forEach(([, p, o], i) => REST[i].set(...o).add(p >= 0 ? REST[p] : new THREE.Vector3()));
