import { idleIntent, type Intent, type UserAction } from '../../../../src/game/intent';

// Scripted hands: what a stand-in for a player does, as a list of dated edits to the intent their
// seat is handed (a button down, a button up, the stick, the look). Every tick the seat hears the
// intent the edits delivered so far add up to, exactly as it hears a person's (`Seat.hear`), so a
// press goes through the controller, its buffer and the player's actions like any other.
//
// A tick is one fixed step (1/120 s). An edit dated `tick` is heard before step `tick` is played:
// the simulation's clock then reads `(tick - 1) / 120`, which is the time the press is counted from.

export interface HandEdit {
  tick: number;
  press?: UserAction;
  release?: UserAction;
  /** the stick, in the court's frame */
  move?: { x: number; z: number; sprint?: boolean };
  yaw?: number;
  /** a label a delay rule can tell edits apart by (the toss of a serve, the push of a set) */
  group?: string;
}

/** how many ticks late an edit is delivered */
export type Shift = (e: HandEdit) => number;

/**
 * The intent for each tick, asked for in order (1, 2, 3, ...): the edits delivered `shift` ticks
 * after their date. With no shift it is the hands as scripted.
 */
export function handsStream(edits: readonly HandEdit[], yaw: number, shift: Shift = () => 0): (tick: number) => Intent {
  const due = edits.map((e, i) => ({ e, at: e.tick + shift(e), i })).sort((a, b) => a.at - b.at || a.i - b.i);
  let next = 0;
  const held = new Set<UserAction>();
  const state = { x: 0, z: 0, sprint: false, yaw };
  return (tick: number): Intent => {
    const intent = idleIntent();
    for (; next < due.length && due[next].at <= tick; next++) {
      const e = due[next].e;
      if (e.press) {
        intent.pressed.push(e.press);
        held.add(e.press);
      }
      if (e.release) {
        intent.released.push(e.release);
        held.delete(e.release);
      }
      if (e.move) {
        state.x = e.move.x;
        state.z = e.move.z;
        state.sprint = e.move.sprint ?? false;
      }
      if (e.yaw !== undefined) state.yaw = e.yaw;
    }
    intent.moveX = state.x;
    intent.moveZ = state.z;
    intent.sprint = state.sprint;
    intent.steering = state.x !== 0 || state.z !== 0;
    intent.yaw = state.yaw;
    for (const a of held) {
      intent.held.push(a);
      // the right button is the block and the set at once (`readIntent`)
      if (a === 'block') intent.held.push('set');
    }
    return intent;
  };
}
