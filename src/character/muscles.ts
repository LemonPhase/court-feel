import type * as THREE from 'three';
import { CHARACTER } from '../config';
import { clamp, clamp01, smoothstep } from '../core/mathx';

/**
 * What is under the skin moves too (`CHARACTER.muscle`): a muscle stands out as it shortens, and the soft parts of the legs shake a
 * moment after a landing. Each is one number a body hands to its surface (bodyMaterial.ts), which moves the skin over that
 * muscle out by as much (`Ring.flex`, sculpt.ts). Drawn only, on bare skin: cloth hangs over the rest.
 */
export const MUSCLES = ['biceps', 'triceps', 'quads', 'calf', 'elbow'] as const;
type Muscle = (typeof MUSCLES)[number];
/** where muscle `m` on side `s` (-1 left, +1 right) is in the numbers of a body */
export const muscle = (m: Muscle, s: number): number => MUSCLES.indexOf(m) * 2 + (s < 0 ? 0 : 1);

type Bones = Record<`${'upperArm' | 'lowerArm' | 'shin' | 'foot'}${'L' | 'R'}`, THREE.Bone>;
/** how far (rad) a joint is bent from where it rests */
const bent = (b: THREE.Bone) => 2 * Math.acos(Math.min(1, Math.abs(b.quaternion.w)));

/** the legs' soft parts after a knock: how far out they are (shares of a full muscle) and how fast that goes */
export interface Shake {
  x: number;
  v: number;
}

/** the shake `dt` s on, the body's fall stopped by `stop` m/s in them: a spring that dies down (`CHARACTER.muscle.shake`) */
export function stepShake(k: Shake, stop: number, dt: number): void {
  const S = CHARACTER.muscle.shake;
  const w = 2 * Math.PI * S.hz;
  k.v += Math.max(0, stop) * S.per * w;
  // (the spring solved exactly, so it is the same at any frame rate)
  const c = Math.exp(-S.damp * w * dt);
  const wd = w * Math.sqrt(1 - S.damp * S.damp);
  const [cs, sn] = [Math.cos(wd * dt), Math.sin(wd * dt)];
  const b = (k.v + S.damp * w * k.x) / wd;
  const x = c * (k.x * cs + b * sn);
  k.v = c * (wd * (b * cs - k.x * sn)) - S.damp * w * x;
  k.x = clamp(x, -1, 1);
}

/** how far each muscle stands out in the pose the bones are in (0..1, `MUSCLES`), and the legs' shake on top, into `out` */
export function flexMuscles(bones: Bones, shake: number, out: Float32Array): void {
  const M = CHARACTER.muscle;
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'L' : 'R';
    const elbow = bent(bones[`lowerArm${L}`]);
    const knee = bent(bones[`shin${L}`]);
    out[muscle('biceps', s)] = smoothstep(M.biceps[0], M.biceps[1], elbow);
    // (no muscle: the point of the elbow, the end of the ulna, which stands out behind a bent arm)
    out[muscle('elbow', s)] = smoothstep(M.elbow[0], M.elbow[1], elbow);
    // (straight, and the more the further the arm is up: it holds the forearm there)
    out[muscle('triceps', s)] = (1 - smoothstep(M.triceps[0], M.triceps[1], elbow)) * clamp01(bent(bones[`upperArm${L}`]) / M.triceps[2]);
    out[muscle('quads', s)] = smoothstep(M.quads[0], M.quads[1], knee) + shake;
    // (the toes pointed, up on them or off the floor)
    out[muscle('calf', s)] = smoothstep(M.calf[0], M.calf[1], -2 * bones[`foot${L}`].quaternion.x) + shake;
  }
}
