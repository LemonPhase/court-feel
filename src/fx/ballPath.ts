import * as THREE from 'three';
import { FX } from '../config';
import { clamp01, lerp } from '../core/mathx';
import { makeBlobTexture } from '../world/textures';
import type { BallPoint } from './replay';

const OURS = new THREE.Color(0xff8a3d);
const THEIRS = new THREE.Color(0x4fd1ff);

/**
 * The ball's flight hanging over the court while the rewind slider is open (#62): dots along where it
 * has come from and where it goes next (`FX.rewind.path` s either way), bigger and brighter ahead of the
 * ball than behind it, in the colour of the side it is over.
 */
export class BallPath {
  private readonly pts: THREE.Points;
  private readonly pos: THREE.BufferAttribute;
  private readonly col: THREE.BufferAttribute;
  private path: readonly BallPoint[] = [];

  constructor(scene: THREE.Scene) {
    const n = FX.rewind.pathDots;
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('color', this.col);
    const mat = new THREE.PointsMaterial({
      size: FX.rewind.pathSize,
      sizeAttenuation: false,
      map: makeBlobTexture(0.35, 0.8),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    });
    this.pts = new THREE.Points(geo, mat);
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 6;
    this.pts.visible = false;
    scene.add(this.pts);
  }

  show(path: readonly BallPoint[]): void {
    this.path = path;
    this.pts.visible = true;
  }

  hide(): void {
    this.pts.visible = false;
  }

  /** the flight round the moment `t` */
  update(t: number, pixelRatio: number): void {
    const { path, pathDots: n, pathSize } = FX.rewind;
    (this.pts.material as THREE.PointsMaterial).size = pathSize * pixelRatio;
    // dots at fixed times of the tape, so they stand still in the air while the ball runs through them
    const gap = (2 * path) / n;
    const first = Math.ceil((t - path) / gap);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const at = (first + i) * gap;
      while (k < this.path.length - 1 && this.path[k + 1].t <= at) k++;
      const a = this.path[k];
      const b = this.path[k + 1];
      const seen = !!a && !!b && a.t <= at && !b.start;
      const far = Math.abs(at - t) / path;
      let alpha = seen ? clamp01(1 - far) * (at > t ? 0.95 : 0.4) : 0;
      if (seen) {
        const u = (at - a.t) / (b.t - a.t);
        this.pos.setXYZ(i, lerp(a.x, b.x, u), lerp(a.y, b.y, u), lerp(a.z, b.z, u));
        // (clear of the ball itself)
        alpha *= clamp01(Math.abs(at - t) / 0.04 - 0.5);
      }
      const c = seen && a.z > 0 ? OURS : THEIRS;
      this.col.setXYZW(i, c.r, c.g, c.b, alpha);
    }
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
  }
}
