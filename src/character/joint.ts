import * as THREE from 'three';

/**
 * A bone that works its matrices out again only when what they are made of has changed. A pose is built up a joint at a time,
 * and three's own bone works out every matrix up to the hips each time somebody asks where a joint is, and every matrix down
 * to the fingertips each time one turns: a third of the time a body took to pose. What comes out is the same to the
 * last bit (`tests/joint.test.ts`).
 *
 * `rotation` can be set and not read: it does not follow the quaternion back.
 */
export class Joint extends THREE.Bone {
  /** goes up each time `matrixWorld` is written: a child knows by it whether its own still holds */
  private stamp = 0;
  /** the parent's `stamp` this `matrixWorld` was made from (-1: none yet, or a parent that is no joint) */
  private from = -1;
  /** the first joint hangs from the body's mesh, which has no `stamp`: that one's `matrixWorld` as it was */
  private root: THREE.Matrix4 | null = null;
  /** the quaternion was written to since `matrix` was made (to something else, or to the same) */
  private turned = true;
  /** the position, quaternion and scale `matrix` was made from (NaN: none yet) */
  private px = NaN;
  private py = 0;
  private pz = 0;
  private qx = 0;
  private qy = 0;
  private qz = 0;
  private qw = 0;
  private sx = 0;
  private sy = 0;
  private sz = 0;

  /** `loose`: nothing is hung from it while a body is posed (the knuckles and the thumb), so `poseFrom` leaves it for later */
  constructor(readonly loose = false) {
    super();
    // (three works the three angles out after every turn, for a reader of `rotation`: there is none)
    this.quaternion._onChange(() => {
      this.turned = true;
    });
    // (set by its angles, the quaternion follows without a word)
    this.rotation._onChange(() => {
      this.quaternion.setFromEuler(this.rotation, false);
      this.turned = true;
    });
  }

  /** `matrix` from the position, quaternion and scale. True when it changed */
  private remake(): boolean {
    const p = this.position;
    const q = this.quaternion;
    const s = this.scale;
    if (
      p.x === this.px &&
      p.y === this.py &&
      p.z === this.pz &&
      s.x === this.sx &&
      s.y === this.sy &&
      s.z === this.sz &&
      (!this.turned || (q.x === this.qx && q.y === this.qy && q.z === this.qz && q.w === this.qw))
    ) {
      this.turned = false;
      return false;
    }
    this.turned = false;
    this.px = p.x;
    this.py = p.y;
    this.pz = p.z;
    this.qx = q.x;
    this.qy = q.y;
    this.qz = q.z;
    this.qw = q.w;
    this.sx = s.x;
    this.sy = s.y;
    this.sz = s.z;
    this.matrix.compose(p, q, s);
    return true;
  }

  /** `matrixWorld` from `matrix` and the parent's `matrixWorld` as that stands now */
  private place(): void {
    const changed = this.remake();
    const parent = this.parent;
    if (parent instanceof Joint) {
      if (!changed && parent.stamp === this.from) return;
      this.from = parent.stamp;
      this.matrixWorld.multiplyMatrices(parent.matrixWorld, this.matrix);
    } else {
      const at = parent?.matrixWorld ?? NOWHERE;
      if (!changed && this.root?.equals(at)) return;
      this.root = (this.root ?? new THREE.Matrix4()).copy(at);
      this.from = -1;
      this.matrixWorld.multiplyMatrices(at, this.matrix);
    }
    this.stamp++;
  }

  override updateMatrix(): void {
    if (!this.remake()) return;
    // (`matrixWorld` is to follow, whoever asks for it next)
    this.from = -1;
    this.root = null;
  }

  override updateMatrixWorld(_force?: boolean): void {
    this.place();
    for (const child of this.children) child.updateMatrixWorld(true);
  }

  override updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void {
    if (updateParents && this.parent) this.parent.updateWorldMatrix(true, false);
    this.place();
    if (updateChildren) for (const child of this.children) child.updateWorldMatrix(false, true);
  }
}

const NOWHERE = new THREE.Matrix4();

/**
 * The matrices of `node` and all it carries, but for the fingers: a pose turns the shoulder, the elbow and the wrist many times
 * before the fingers are looked at, and whoever asks where one of them is (or draws it) has it worked out then.
 */
export function poseFrom(node: THREE.Object3D): void {
  node.updateWorldMatrix(false, false);
  for (const child of node.children) if (!(child as Joint).loose) poseFrom(child);
}
