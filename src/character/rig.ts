import * as THREE from 'three';
import { CHARACTER, GRAPHICS_SECTIONS, type Picture } from '../config';
import { dimsFor, type RigDims } from '../game/proportions';
import { DIGITS, FINGER_END, FINGER_JOINT, FINGER_ROOT, FINGERS, THUMB_END, THUMB_JOINT, thumbPath, type Digit } from './hand';
import { makeBodyMaterial, type BodyMaterial } from './bodyMaterial';
import { makeKitTexture } from './kitTexture';
import { Joint } from './joint';
import { sculptBody } from './sculpt';

/**
 * Procedurally built athlete: a 51-bone skeleton (30 of them the fingers and thumbs) and one skinned mesh
 * (sculpt.ts) with a decal atlas for the face and the jersey number
 * (kitTexture.ts). Every bone has identity rest rotation, so local rotations
 * read in athlete space (x right, y up, -z fwd).
 */

export type BoneName =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'clavL'
  | 'upperArmL'
  | 'lowerArmL'
  | 'crossL'
  | 'radiusL'
  | 'handL'
  | 'fingersL'
  | `${Digit}${'L' | 'R'}`
  | `${Digit}Tip${'L' | 'R'}`
  | `${Digit}End${'L' | 'R'}`
  | 'clavR'
  | 'upperArmR'
  | 'lowerArmR'
  | 'crossR'
  | 'radiusR'
  | 'handR'
  | 'fingersR'
  | 'thighL'
  | 'shinL'
  | 'footL'
  | 'thighR'
  | 'shinR'
  | 'footR';

/** each digit has three bones: its base (the knuckle; a thumb's root), the part past its middle joint (a thumb's knuckle) and its last one */
function digitBones(side: 'L' | 'R'): BoneName[] {
  return DIGITS.flatMap((d) => [`${d}${side}`, `${d}Tip${side}`, `${d}End${side}`] as BoneName[]);
}

export const BONE_ORDER: BoneName[] = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'clavL',
  'upperArmL',
  'lowerArmL',
  'crossL',
  'radiusL',
  'handL',
  'fingersL',
  ...digitBones('L'),
  'clavR',
  'upperArmR',
  'lowerArmR',
  'crossR',
  'radiusR',
  'handR',
  'fingersR',
  ...digitBones('R'),
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
];

export interface Kit {
  jersey: number;
  jerseyTrim: number;
  shorts: number;
  skin: number;
  hair: number;
  shoes: number;
  socks: number;
  pads: number;
  /** shoe sole, and the toe cap / heel / side flash */
  sole: number;
  shoeAccent: number;
  /** iris colour */
  eyes: number;
  /** short crop, buzz cut, bun, ponytail, curls */
  hairStyle: 0 | 1 | 2 | 3 | 4;
  /** brow weight (1 = average) */
  brow: number;
  /** how solidly built (scales every girth; 1 = average) */
  build: number;
  /** jersey number */
  number: number;
  /** taped fingers on each hand (0 to 2) */
  tape: 0 | 1 | 2;
}

export interface Rig {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh;
  bones: Record<BoneName, THREE.Bone>;
  dims: RigDims;
  readonly material: BodyMaterial;
  /** its surface at each fineness, and the picture of its kit on it: a twin has the same ones */
  shapes: BodyShapes;
  atlas: ReturnType<typeof makeKitTexture>;
  /** fade the whole figure (1 = solid). Faded, only its outer surface shows: no limbs seen through the torso. */
  setOpacity(o: number): void;
  /** draw it as this graphics level does: how finely it is sculpted, and how it takes the light. False: it already was */
  setDetail(q: BodyLook): boolean;
  dispose(): void;
}

/** what a graphics level says about a body */
export type BodyLook = Pick<Picture, 'bodySurface' | 'bodyDetail'>;

/** one athlete's surface at each fineness asked for: sculpted once, kept for the next time the level changes */
class BodyShapes {
  private readonly made = new Map<number, THREE.BufferGeometry>();
  constructor(private readonly sculpt: (fine: number) => THREE.BufferGeometry) {}

  at(fine: number): THREE.BufferGeometry {
    let g = this.made.get(fine);
    if (!g) {
      g = this.sculpt(fine);
      if (fine > CHARACTER.unseenDetail) addCoarse(g, this.sculpt(CHARACTER.unseenDetail));
      this.made.set(fine, g);
    }
    return g;
  }

  dispose(): void {
    for (const g of this.made.values()) g.dispose();
  }
}

/**
 * Put the corners of `coarse` behind those of `g`, and keep its triangles beside it: a pass that takes them
 * (`coarsen`) changes which triangles are drawn and nothing else. Between passes `g` is always the whole body.
 */
function addCoarse(g: THREE.BufferGeometry, coarse: THREE.BufferGeometry): void {
  const first = g.attributes.position.count;
  const corners = first + coarse.attributes.position.count;
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) {
    const both = new (a.array.constructor as new (n: number) => Float32Array)(corners * a.itemSize);
    both.set(a.array);
    both.set(coarse.attributes[name].array, a.array.length);
    g.setAttribute(name, new THREE.BufferAttribute(both, a.itemSize, a.normalized));
  }
  const at = Array.from(coarse.index!.array, (i) => i + first);
  const index = corners > 0xffff ? new Uint32Array(at) : new Uint16Array(at);
  g.userData.triangles = { whole: g.index!, coarse: new THREE.BufferAttribute(index, 1) } satisfies Triangles;
}

type Triangles = { whole: THREE.BufferAttribute; coarse: THREE.BufferAttribute };

/** what is drawn of `mesh` until this is asked again: its coarse triangles, or all of them */
function coarsen(mesh: THREE.Mesh, on: boolean): void {
  const t = mesh.geometry.userData.triangles as Triangles | undefined;
  if (t) mesh.geometry.index = on ? t.coarse : t.whole;
}

/** `mesh`'s bones go to the GPU once for each time they were posed (three sends them again for every pass of a picture) */
function sendOnce(mesh: THREE.SkinnedMesh): void {
  const { skeleton } = mesh;
  let posed = true;
  const pose = mesh.updateMatrixWorld.bind(mesh);
  mesh.updateMatrixWorld = (force) => {
    posed = true;
    pose(force);
  };
  const send = skeleton.update.bind(skeleton);
  skeleton.update = () => {
    if (posed) send();
    posed = false;
  };
}

/**
 * a body `H` m tall in its kit, drawn as the graphics level `look` does; `twin`: one just like it, whose
 * surface and kit it shares (the two are freed together)
 */
export function buildRig(H: number, kit: Kit, look: BodyLook = GRAPHICS_SECTIONS.players.options.high.draws, twin?: Rig): Rig {
  const d = dimsFor(H);
  const bones = {} as Record<BoneName, THREE.Bone>;
  const mk = (name: BoneName, parent: THREE.Bone | null, x: number, y: number, z: number) => {
    const bn = new Joint(/^(fingers|cross|radius|thumb[LR])/.test(name));
    bn.name = name;
    bn.position.set(x, y, z);
    if (parent) parent.add(bn);
    bones[name] = bn;
    return bn;
  };
  const hips = mk('hips', null, 0, d.hipY, 0);
  const spine = mk('spine', hips, 0, d.spineY, 0);
  const chest = mk('chest', spine, 0, d.spineLen, 0);
  const neck = mk('neck', chest, 0, d.chestLen, 0.008 * H);
  mk('head', neck, 0, d.headLen, -0.004 * H);
  for (const s of [-1, 1] as const) {
    const L = s < 0 ? 'L' : 'R';
    const clav = mk(`clav${L}` as BoneName, chest, s * d.clavX, d.clavY, 0);
    const ua = mk(`upperArm${L}` as BoneName, clav, s * (d.shoulderX - d.clavX), 0.003 * H, 0.004 * H);
    const la = mk(`lowerArm${L}` as BoneName, ua, 0, -d.upperArm, 0);
    // (an elbow is a hinge: a palm turns because the radius crosses over the ulna, none of it at the elbow and all of it at the wrist.
    // Two bones that only turn about the forearm have that, its middle and its end; nothing hangs from them)
    mk(`cross${L}` as BoneName, la, 0, 0, 0);
    mk(`radius${L}` as BoneName, la, 0, 0, 0);
    const ha = mk(`hand${L}` as BoneName, la, 0, -d.foreArm, 0);
    // the knuckle line (all four fingers curl on it), then each finger's own base, middle and end joint
    const kn = mk(`fingers${L}` as BoneName, ha, 0, -d.knuckle, 0);
    for (const f of FINGERS) {
      const base = mk(`${f.name}${L}` as BoneName, kn, 0, f.y * H, f.z * H);
      const mid = mk(`${f.name}Tip${L}` as BoneName, base, 0, (FINGER_ROOT - f.len * FINGER_JOINT) * H, 0);
      mk(`${f.name}End${L}` as BoneName, mid, 0, -f.len * (FINGER_END - FINGER_JOINT) * H, 0);
    }
    const tp = thumbPath(s);
    const tb = mk(`thumb${L}` as BoneName, ha, tp[0].p[0] * H, tp[0].p[1] * H, tp[0].p[2] * H);
    const tj = tp[THUMB_JOINT].p;
    const te = tp[THUMB_END].p;
    const tm = mk(`thumbTip${L}` as BoneName, tb, (tj[0] - tp[0].p[0]) * H, (tj[1] - tp[0].p[1]) * H, (tj[2] - tp[0].p[2]) * H);
    mk(`thumbEnd${L}` as BoneName, tm, (te[0] - tj[0]) * H, (te[1] - tj[1]) * H, (te[2] - tj[2]) * H);
    const th = mk(`thigh${L}` as BoneName, hips, s * d.hipJointX, d.hipJointY - d.hipY, 0);
    const sh = mk(`shin${L}` as BoneName, th, 0, -d.thigh, 0);
    mk(`foot${L}` as BoneName, sh, 0, -d.shin, 0);
  }
  const idx = (n: BoneName) => BONE_ORDER.indexOf(n);
  hips.updateMatrixWorld(true);
  // (where the bones rest: another fineness is sculpted later, when they have moved)
  const rest = new Map(BONE_ORDER.map((n) => [n, bones[n].getWorldPosition(new THREE.Vector3())]));
  const shapes = twin?.shapes ?? new BodyShapes((fine) => sculptBody(d, kit, idx, (n) => rest.get(n)!.clone(), fine));
  const atlas = twin?.atlas ?? makeKitTexture(kit);
  let surface = look.bodySurface;
  let fine = look.bodyDetail;
  let material = makeBodyMaterial(atlas, surface);
  const mesh = new THREE.SkinnedMesh(shapes.at(look.bodyDetail), material);
  const skeleton = new THREE.Skeleton(BONE_ORDER.map((n) => bones[n]));
  mesh.add(hips);
  // (there is nothing to draw on a bone: three would go through all of them for it, in every pass)
  hips.visible = false;
  hips.updateMatrixWorld(true);
  mesh.bind(skeleton);
  sendOnce(mesh);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  // (not drawn where the camera does not see it: round the hips, wherever they are, no pose reaches further)
  mesh.boundingSphere = new THREE.Sphere(hips.position, CHARACTER.reach * H);
  // (but every body is in its first picture, so that none is made ready to draw in the middle of a rally)
  mesh.frustumCulled = false;
  // (its shadow is soft, and its image in the floor small and blurred: neither shows the whole body's triangles)
  mesh.onBeforeShadow = () => coarsen(mesh, true);
  mesh.onAfterShadow = () => coarsen(mesh, false);
  mesh.onBeforeRender = (_r, _s, camera) => coarsen(mesh, !!camera.userData.coarseBodies);
  mesh.onAfterRender = () => {
    coarsen(mesh, false);
    mesh.userData.drawn = true;
  };
  const root = new THREE.Group();
  root.add(mesh);

  // Fading: a depth-only copy is drawn first, so the see-through figure shows its outer
  // surface only (an arm behind the chest stays hidden, as it would in frosted glass).
  let depthMesh: THREE.SkinnedMesh | null = null;
  let depthMat: THREE.MeshBasicMaterial | null = null;
  let opacity = 1;
  const fade = () => {
    const ghost = opacity < 0.99;
    material.transparent = ghost;
    material.opacity = opacity;
    material.depthWrite = !ghost;
    return ghost;
  };
  const setOpacity = (o: number) => {
    if (Math.abs(o - opacity) < 0.01) return;
    opacity = o;
    const ghost = fade();
    if (ghost && !depthMesh) {
      depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
      depthMesh = new THREE.SkinnedMesh(mesh.geometry, depthMat);
      depthMesh.bind(skeleton, mesh.bindMatrix);
      depthMesh.boundingSphere = mesh.boundingSphere;
      depthMesh.renderOrder = GHOST_ORDER;
      root.add(depthMesh);
    }
    if (depthMesh) depthMesh.visible = ghost;
    mesh.renderOrder = ghost ? GHOST_ORDER + 1 : 0;
  };
  const setDetail = (q: BodyLook) => {
    if (q.bodySurface === surface && q.bodyDetail === fine) return false;
    fine = q.bodyDetail;
    mesh.geometry = shapes.at(fine);
    if (depthMesh) depthMesh.geometry = mesh.geometry;
    if (q.bodySurface === surface) return true;
    surface = q.bodySurface;
    const old = material;
    material = makeBodyMaterial(atlas, surface, old.flex);
    material.nearFade.copy(old.nearFade);
    fade();
    mesh.material = material;
    old.dispose();
    return true;
  };
  const dispose = () => {
    shapes.dispose();
    material.dispose();
    depthMat?.dispose();
    atlas?.dispose();
    skeleton.dispose();
  };
  return {
    root,
    mesh,
    bones,
    dims: d,
    get material() {
      return material;
    },
    shapes,
    atlas,
    setOpacity,
    setDetail,
    dispose,
  };
}

/** a faded athlete draws after the floor decals (their render orders are below this) */
const GHOST_ORDER = 10;
