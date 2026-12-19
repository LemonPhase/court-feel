import { COURT, type AiTuning } from '../config';
import { clamp } from '../core/mathx';

/**
 * Perimeter defence: where each defender reads to as the other team's set flies. Everything is in
 * the defending team's own frame: x > 0 is our right (facing the net), z is metres off the net on
 * our side. Back row: the setter plays right back, the libero left back, the back-row outside
 * middle back. Sources and the inferred numbers: AI-movement notes, section 9.
 */

/** where their hitter meets the ball: x along the net (our frame), `off` metres off the net on their side */
export interface Attack {
  x: number;
  off: number;
  kind: AttackKind;
  /** on a pin attack, how far outside it our pin blocker lines up (`pinShade`; below 0: inside it). Unknown: as against a hitter it has not seen */
  shade?: number;
}
export type AttackKind = 'pin' | 'middle' | 'back';
export type Spot = { x: number; z: number };
/** the defenders' read spots by team slot; null: a front-row player blocks, a back-row player holds its base */
export type ReadSpots = Record<'S' | 'L' | 'OH2' | 'OH1' | 'OPP', Spot | null>;

/**
 * Where a pin blocker lines up on a pin attack, against a hitter it has seen hit cross `cross` of
 * the time (0: always line, 1: always cross; `AI.wing.scout`): this far (m) outside the ball,
 * taking the line from a line hitter, inside it taking the cross from a cross hitter, square on the
 * ball when it cannot tell. Never more than `AI.defence.shade` off the ball: it blocks the hitter
 * first, and the ball stays on its hands.
 */
export function pinShade(ai: AiTuning, cross: number = ai.wing.scoutStart): number {
  return ai.defence.shade * (1 - 2 * cross);
}

/** a pin attack outside the middle of the net (a back-row one from zone 1 or 5 too); a back-row attack well off the net; else a middle attack (the quick, an inside ball) */
export function attackKind(ai: AiTuning, x: number, off: number): AttackKind {
  const D = ai.defence;
  if (Math.abs(x) > D.pinX) return 'pin';
  return off > D.backOff ? 'back' : 'middle';
}

export function readSpots(ai: AiTuning, a: Attack): ReadSpots {
  const D = ai.defence;
  const W = COURT.halfWidth;
  if (a.kind === 'middle') {
    // the quick: no time to move. The corners hold their base, the wings stay at the net to help the
    // middle, the middle back cheats up
    return { S: null, L: null, OH2: { x: 0, z: D.quickMiddleBack }, OH1: null, OPP: null };
  }
  if (a.kind === 'back') {
    // a pipe: all three at the net block it (the wings close beside the middle, `AI.wing`), the
    // back row steps into the court and forward
    return {
      S: { x: D.pipeCornerX, z: D.pipeCornerZ },
      L: { x: -D.pipeCornerX, z: D.pipeCornerZ },
      OH2: { x: 0, z: D.pipeMiddleBack },
      OH1: null,
      OPP: null,
    };
  }
  // a pin attack on our right (r = 1) or left (r = -1): the pin blocker lines up on it, shaded to
  // the side the hitter hits, and the middle closes inside it
  const r = a.x >= 0 ? 1 : -1;
  const pinBlocker = a.x + r * (a.shade ?? pinShade(ai));
  const middle = pinBlocker - r * ai.middle.closeGap;
  const insideHand = middle - r * D.handHalf;
  const seam = (middle + r * D.handHalf + pinBlocker - r * D.handHalf) / 2;
  // where a straight ball from the hitter past `xNet` (at the net) is, `depth` m into our court
  const along = (xNet: number, depth: number) => a.x + (xNet - a.x) * ((a.off + depth) / Math.max(0.3, a.off));
  const line: Spot = { x: r * (W - D.lineIn), z: D.digDepth };
  const crossX = clamp(along(insideHand, D.digDepth) - r * D.crossOutside, -(W - D.sideIn), W - D.sideIn);
  const cross: Spot = { x: crossX, z: D.digDepth };
  // the middle back plays deep, at the end line: on the seam if the block leaves one (shallower, at
  // middleBackSeam), else beside the block's inside edge, towards the cross (a closed block's shadow
  // is no place to stand). (This is the spot planned from the read of their set, for a seam our
  // block is drawn up to leave: a fixed depth, at most `middleBackMaxX` off the middle. A seam that
  // opens as it forms, a middle late to close, is `seamSpot`'s: the nearest point of the seam's line,
  // from where the middle back is then (`TeamAI.readBlockSeam`). Two moments, two answers: one is not
  // a copy of the other to bring into line.)
  const seamWidth = Math.abs(pinBlocker - middle) - 2 * D.handHalf;
  const mbX = seamWidth > 0 ? along(seam, D.middleBackSeam) : insideHand - r * D.middleBackCross;
  const middleBack: Spot = { x: clamp(mbX, -D.middleBackMaxX, D.middleBackMaxX), z: seamWidth > 0 ? D.middleBackSeam : D.middleBack };
  const off: Spot = { x: -r * (W - D.offIn), z: D.offOff };
  return {
    S: r > 0 ? line : cross,
    L: r > 0 ? cross : line,
    OH2: middleBack,
    OH1: r > 0 ? off : null,
    OPP: r > 0 ? null : off,
  };
}

/**
 * Where the middle back goes when our block leaves a seam: onto the seam's line (a ball through a
 * seam is a hard, straight ball that lands shorter than a deep cross shot over a closed block —
 * MatusGib, 2026-11-10), at the point of it nearest `from` (where the middle back is), so it comes
 * up and into the gap (MatusGib, 2026-12-03), no shallower than `seamMin` and no deeper than
 * `middleBack`, and `sideIn` inside the sideline. Off a pin the line runs across the court: one that
 * has left it by `seamMin` (a sharp seam ball, the cross digger's) gets the middle back to `seamMin`
 * at that sideline, as far into the gap as it goes. `a` is the attack and `pinX` /
 * `midX` the two blockers' hands at the net, all in the defending team's frame. Null when the block
 * is closed (the middle back stays deep, cross, as `readSpots` placed it).
 */
export function seamSpot(ai: AiTuning, a: Attack, pinX: number, midX: number, from: Spot): Spot | null {
  const D = ai.defence;
  if (Math.abs(pinX - midX) - 2 * D.handHalf <= 0) return null;
  const seam = (pinX + midX) / 2;
  // the line from the contact (a.x, -off) through the seam (seam, 0): x = a.x + k (z + off)
  const k = (seam - a.x) / Math.max(0.3, a.off);
  // the depth on it nearest `from`
  const z0 = (from.z + k * (from.x - a.x) - k * k * a.off) / (1 + k * k);
  // where it leaves the court (sideIn inside the sideline), and the band it is kept in
  const W = COURT.halfWidth - D.sideIn;
  const edge = k !== 0 ? (Math.sign(k) * W - a.x) / k - a.off : Infinity;
  const zMax = Math.min(D.middleBack, Math.max(D.seamMin, edge));
  const z = clamp(z0, D.seamMin, zMax);
  return { x: clamp(a.x + k * (z + a.off), -W, W), z };
}
