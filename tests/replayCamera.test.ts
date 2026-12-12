import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { COURT } from '../src/config';
import { Effects } from '../src/fx/effects';
import type { FollowTarget } from '../src/camera/cameraRig';

// What the camera follows in a replay seen behind you or through your eyes: over on their side it is
// with you, as it was in play (`pastTheNet`).

/** the replay at a moment when your body was drawn at (x, z), bent `then` under the net; live, it is bent `now` */
function follow(x: number, z: number, then = 0, now = 0): FollowTarget {
  const me = { side: 1, height: 1.95, duck: now };
  const fx = Object.assign(Object.create(Effects.prototype) as object, {
    replaying: true,
    replayView: 'eyes',
    g: { me, views: new Map([[me, { root: { position: new THREE.Vector3(x, 0, z) } }]]) },
    follow: { root: new THREE.Vector3(), eye: new THREE.Vector3(), sprint: 0, height: 1.95, side: 1 },
    replayCam: { eye: new THREE.Vector3(x, 1.75, z), yaw: 0, pitch: 0, duck: then },
  }) as unknown as Effects;
  return fx.replayFollow()!;
}

describe('the replay’s camera and the net', () => {
  it('behind their end line it is with you, not held at our side of the net', () => {
    expect(follow(1, -(COURT.halfLength + 1.5)).freeOfNet).toBe(true);
  });

  it('it goes under the net with you when you were ducking then, whatever your body does now', () => {
    expect(follow(5, 0.3, 0.8, 0).freeOfNet).toBe(true);
    expect(follow(5, 0.3, 0, 0.8).freeOfNet).toBe(false);
  });

  it('at the net on your own side it is held back as before', () => {
    expect(follow(1, 0.4).freeOfNet).toBe(false);
  });
});
