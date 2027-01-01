import * as THREE from 'three';
import { COURT, FX } from '../config';
import { damp } from '../core/mathx';
import type { RotationView } from '../game/rotation';

/** a player has three to stay in order with at most (`neighbours`) */
const MOST = 3;
/** the longest line there can be, corner to corner of our half, in pieces */
const PIECES = Math.ceil(Math.hypot(COURT.halfWidth * 2, COURT.halfLength) / FX.rotationLines.dash / 2) + 1;

/**
 * Your order at their serve, on the floor: a line to each team-mate you must stay in front of,
 * behind or beside, green while you are and red and broken once you are not (`FX.rotationLines`).
 * It is there only while it can still cost the point, and the ball is then in their server's hands.
 */
export class RotationLines {
  private lines: { mesh: THREE.InstancedMesh; mat: THREE.MeshBasicMaterial; back: THREE.InstancedMesh; dark: THREE.MeshBasicMaterial }[] =
    [];
  private fade = 0;

  constructor(scene: THREE.Scene) {
    const L = FX.rotationLines;
    // (lying on the floor, along z)
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const strip = (color: number, order: number) => {
      // the court and its lines are pulled towards the camera with polygon offset: pull harder (as the set's spot does)
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const mesh = new THREE.InstancedMesh(geo, mat, PIECES);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, mat };
    };
    for (let i = 0; i < MOST; i++) {
      const back = strip(L.dark, 3);
      const top = strip(L.ok, 4);
      this.lines.push({ ...top, back: back.mesh, dark: back.mat });
    }
  }

  /** `v`: null hides them */
  update(v: RotationView | null, dt: number): void {
    const L = FX.rotationLines;
    this.fade += ((v ? 1 : 0) - this.fade) * damp(L.fade, dt);
    const show = this.fade > 0.02;
    const me = v?.players.find((p) => p.you);
    this.lines.forEach((l, i) => {
      const link = v?.links[i];
      const to = link && v?.players.find((p) => p.pos === link.to);
      if (link && to && me) {
        l.mat.color.set(link.ok ? L.ok : L.bad);
        this.lay(l.mesh, me, to, L.wide, 0, link.ok);
        this.lay(l.back, me, to, L.wide + L.edge * 2, L.edge, link.ok);
      } else if (v) l.mesh.count = l.back.count = 0;
      l.mesh.visible = l.back.visible = show && l.mesh.count > 0;
      l.mat.opacity = L.opacity * this.fade;
      l.dark.opacity = L.opacity * this.fade * 0.6;
    });
  }

  /** lay one strip from `a` to `b`, `wide` across and `over` m longer at each end of each piece; whole, or in pieces */
  private lay(
    mesh: THREE.InstancedMesh,
    a: { x: number; z: number },
    b: { x: number; z: number },
    wide: number,
    over: number,
    whole: boolean,
  ): void {
    const L = FX.rotationLines;
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const len = d - L.gap * 2;
    if (len <= 0) {
      mesh.count = 0;
      return;
    }
    const ux = (b.x - a.x) / d;
    const uz = (b.z - a.z) / d;
    _q.setFromAxisAngle(_up, Math.atan2(ux, uz));
    const n = whole ? 1 : Math.min(PIECES, Math.ceil(len / (L.dash * 2)));
    for (let i = 0; i < n; i++) {
      const from = whole ? 0 : i * L.dash * 2;
      const to = whole ? len : Math.min(len, from + L.dash);
      const mid = L.gap + (from + to) / 2;
      _p.set(a.x + ux * mid, over ? 0.011 : 0.012, a.z + uz * mid);
      mesh.setMatrixAt(i, _m.compose(_p, _q, _s.set(wide, 1, to - from + over * 2)));
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }

  hide(): void {
    this.fade = 0;
    for (const l of this.lines) l.mesh.visible = l.back.visible = false;
  }
}

const _up = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
