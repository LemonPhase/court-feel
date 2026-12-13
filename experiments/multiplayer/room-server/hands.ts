import { idleIntent, type Intent } from '../../../src/game/intent';

// What a bot's hands do, frame by frame (60 a second). Not an autopilot: it does not try to play
// volleyball. It is here so the input path carries intents that change every frame (a stick that
// turns, a look that sweeps, buttons going down and up), which is what the server has to decode,
// check and hand to a seat. The same frame and client always give the same intent.

/**
 * `buttons`: also press and hold buttons (a pass every three seconds, a jump and a swing every
 * five). With a human seat they move the athlete; under `autoUser` a brain plays the athlete and
 * buttons would fight it, so the capacity runs send the stick and the look only.
 */
export function botIntent(frame: number, client: number, buttons: boolean): Intent {
  const i = idleIntent();
  const t = frame / 60 + client * 0.37;
  i.moveX = Math.cos(t * 1.3);
  i.moveZ = Math.sin(t * 0.9);
  i.sprint = Math.floor(t) % 4 === 0;
  i.steering = true;
  i.helped = false;
  i.yaw = Math.sin(t * 0.5) * 0.6;
  i.pitch = Math.sin(t * 0.8) * 0.2;
  if (!buttons) return i;
  const f = (frame + client * 7) % 300;
  // a pass, held half a second, every three seconds (frames 0 and 180 of five seconds)
  for (const start of [0, 180]) {
    if (f === start) i.pressed.push('pass');
    if (f >= start && f < start + 30) i.held.push('pass');
    if (f === start + 30) i.released.push('pass');
  }
  // a jump at frame 90, a swing wound up in the air and let go
  if (f === 90) i.pressed.push('jump');
  if (f >= 90 && f < 100) i.held.push('jump');
  if (f === 100) i.released.push('jump');
  if (f === 105) i.pressed.push('attack');
  if (f >= 105 && f < 118) i.held.push('attack');
  if (f === 118) i.released.push('attack');
  return i;
}
