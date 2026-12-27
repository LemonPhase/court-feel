import * as THREE from 'three';
import type { QualityLevel, Surface } from '../config';
import { flatMaterial } from '../fx/flatMaterial';

/**
 * What a graphics level leaves out of a venue or draws in another's place. A venue marks its pieces with
 * `part`, and the arena shows and hides them (`Arena.setDetail`): nothing is built again, so the level can
 * change in the middle of a game.
 */
export type Part =
  /** chairs a full crowd hides nearly all of */
  | 'seats'
  /** chairs of a stand with empty rows: they show, so they stay as long as there are fans to sit on them */
  | 'openSeats'
  /** what only dresses the venue */
  | 'prop'
  /** the crowd, a figure for each */
  | 'fans'
  /** the crowd as rows in one picture */
  | 'paintedCrowd';

/** mark `o` as this part of the venue */
export function part<T extends THREE.Object3D>(o: T, p: Part): T {
  o.userData.part = p;
  return o;
}

/** is this part drawn at `q`? */
export function shows(p: Part, q: QualityLevel): boolean {
  switch (p) {
    case 'seats':
      return q.seats;
    case 'openSeats':
    case 'fans':
      return q.crowd === 'fans';
    case 'prop':
      return q.props;
    case 'paintedCrowd':
      return q.crowd === 'painted';
  }
}

/** `m` without its sheen (`plain`), or lit at its corners (`flat`): the same colours, textures and place in the drawing */
export function simpler(m: THREE.MeshStandardMaterial, surface: 'plain' | 'flat'): THREE.MeshLambertMaterial {
  const like: THREE.MeshLambertMaterialParameters = {
    color: m.color,
    map: m.map,
    emissive: m.emissive,
    emissiveMap: m.emissiveMap,
    emissiveIntensity: m.emissiveIntensity,
    alphaTest: m.alphaTest,
    transparent: m.transparent,
    side: m.side,
    depthWrite: m.depthWrite,
    polygonOffset: m.polygonOffset,
    polygonOffsetFactor: m.polygonOffsetFactor,
    polygonOffsetUnits: m.polygonOffsetUnits,
    vertexColors: m.vertexColors,
  };
  return surface === 'flat' ? flatMaterial(like) : new THREE.MeshLambertMaterial(like);
}

/** the materials of the things under a group, each in the ways a graphics level can ask for, made when first asked for */
export class Surfaces {
  private readonly full = new Map<THREE.Mesh, THREE.MeshStandardMaterial>();
  private readonly made = new Map<THREE.MeshStandardMaterial, Partial<Record<Surface, THREE.Material>>>();

  /** note every mesh under `group` whose surface can be made simpler (one with a shader of its own cannot: the net) */
  add(group: THREE.Object3D): void {
    group.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (mat?.isMeshStandardMaterial && !Object.hasOwn(mat, 'onBeforeCompile')) this.full.set(o as THREE.Mesh, mat);
    });
  }

  /** `mesh` gets `make`'s material at each surface (one that is more than its full material made simpler: the floor) */
  own(mesh: THREE.Mesh, full: THREE.MeshStandardMaterial, others: Partial<Record<Surface, THREE.Material>>): void {
    this.full.set(mesh, full);
    this.made.set(full, others);
  }

  set(surface: Surface): void {
    for (const [mesh, full] of this.full) {
      if (surface === 'full') {
        mesh.material = full;
        continue;
      }
      let made = this.made.get(full);
      if (!made) this.made.set(full, (made = {}));
      mesh.material = made[surface] ??= simpler(full, surface);
    }
  }

  /** every material, those not in use too (their textures are the full one's) */
  dispose(): void {
    for (const m of this.full.values()) m.dispose();
    for (const made of this.made.values()) for (const m of Object.values(made)) m.dispose();
  }
}
