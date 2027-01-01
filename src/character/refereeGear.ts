import * as THREE from 'three';
import type { BoneName, Rig } from './rig';

/**
 * What a referee carries, made in code and hung on the body's bones: the whistle in the mouth on its
 * cord, a headset, a watch. No maker's mark or federation's badge on any of it.
 */
export function refereeGear(rig: Rig): { bone: BoneName; mesh: THREE.Mesh }[] {
  const H = rig.dims.H;
  const black = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.5 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xd9a21b, roughness: 0.4 });
  const add = (bone: BoneName, geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const mesh = new THREE.Mesh(geo, mat);
    return { bone, mesh };
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x * H, y * H, z * H);
  const tube = (pts: THREE.Vector3[], r: number, closed = false) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), pts.length * 5, r * H, 5, closed);
  // (the head bone is at the base of the skull; the mouth is in front of it and a little up)
  const mouth = V(0, 0.0085, -0.06);
  return [
    add('head', new THREE.BoxGeometry(0.011 * H, 0.008 * H, 0.022 * H).translate(mouth.x, mouth.y, mouth.z), steel),
    add('head', tube([V(0.045, 0.045, 0.004), V(0.047, 0.03, -0.02), V(0.03, 0.01, -0.055)], 0.0013), black),
    add('head', new THREE.SphereGeometry(0.0085 * H, 10, 8).translate(0.045 * H, 0.048 * H, 0.004 * H), black),
    add('lowerArmL', new THREE.TorusGeometry(0.0185 * H, 0.0042 * H, 6, 18).rotateX(Math.PI / 2).translate(0, -0.13 * H, 0), black),
  ];
}
