import * as THREE from 'three';
import { Snapshot } from '../game/snapshot';

/** three.js and the page: what is drawn with, never put back */
const isDrawing = (o: object): boolean =>
  o instanceof THREE.Object3D ||
  o instanceof THREE.Material ||
  o instanceof THREE.BufferGeometry ||
  o instanceof THREE.Texture ||
  (typeof Node !== 'undefined' && o instanceof Node);

/**
 * The running game at one moment, for a flashback (#62). `roots` are what goes back: the simulation,
 * the drill, and the drawn bodies (`AthleteView`), which remember when they last landed, where each
 * foot stands and how far each arm has come. Without them a body carried on from 5 s later, and one
 * that had landed since was drawn kilometres under the floor. `keep` is held as it is.
 * `last`: the one taken before it, whose unchanged parts it shares.
 */
export function snapshotGame(roots: readonly object[], keep: readonly object[], last: Snapshot | null = null): Snapshot {
  const held = new Set<object>(keep);
  return Snapshot.take(roots, (o) => held.has(o) || isDrawing(o), last);
}
