import { HZ, type ContactRec, type HitRec, type Recording } from './record';

// How much notice the host has of a touch, read from a recording (./record.ts).
//
// The host knows a touch is coming once two things are true: the athlete has begun the action that
// will make it (the commit: a swing's release, a pass's or a set's press, a block's hands), and the
// ball it will meet is in the flight it will be met in (the touch before has happened). So the
// notice of a touch at tick T is `T - max(commit, the touch before)`.
//
// Its outcome is known that early only if nothing that decides it is still open in between:
// - the dice: the touch throws its own when it is resolved (`own`), from the one stream every brain
//   and every touch shares. If anything else throws in between (`others`), the numbers this touch
//   will get are not the next ones in the stream;
// - the body: an athlete in the air from the commit to the touch is on a path that is already
//   decided; one on the floor is still being steered (`drift`: how far it ends from where its
//   speed at the commit would have put it);
// - the aim (a swing): where the athlete aims is read when the hand meets the ball.

export interface Notice {
  c: ContactRec;
  hit: HitRec;
  /** ticks from the action's commit to the touch, and from the touch before to this one */
  sinceCommit: number;
  sinceBall: number;
  /** ticks of notice that a touch is coming: the lesser of the two */
  coming: number;
  /** the tick the host first knows it is coming */
  from: number;
  /** a swing: the tick it was scheduled for at its release was the tick it happened (null: not a swing) */
  exact: boolean | null;
  /** dice thrown by the touch itself, and by anything else between `from` and the touch */
  own: number;
  others: number;
  /** in the air at `from` and still at the touch */
  air: boolean;
  /** how far (m) the athlete is at the touch from where its speed at `from` would have put it */
  drift: number;
  /** a swing whose aim moved between `from` and the touch */
  aimMoved: boolean;
  /** the ball's speed as it came (m/s) */
  speedIn: number;
  /** ticks to the next touch of the same rally (-1: it was the last) */
  toNext: number;
  /** the outcome could be worked out at `from`: with the dice as they are, and if each touch had dice of its own */
  known: boolean;
  knownOwnDice: boolean;
  /**
   * The same when the host also flies the ball on from a touch whose outcome it already knows: the
   * ball this touch meets is then known from the tick the touch before it was known at, not from
   * the tick it happened. Ticks of notice, and whether the outcome is known that early.
   */
  chainComing: number;
  chainKnown: boolean;
}

const AIR = 2;

export function notices(rec: Recording): Notice[] {
  const out: Notice[] = [];
  const tr = rec.tracks;
  // every change of the ball's flight, in order: a touch is met in the flight the one before it left
  const flights = rec.hits.filter((h) => h.launch || h.contact);
  /** what is still open for a touch between `from` and its tick */
  const open = (c: ContactRec, hit: HitRec, from: number) => {
    const k0 = from * tr.n + c.who.index;
    const k1 = c.tick * tr.n + c.who.index;
    const span = (c.tick - from) / HZ;
    const air = tr.state[k0] === AIR && tr.state[k1] === AIR;
    const drift = Math.hypot(tr.x[k1] - (tr.x[k0] + tr.vx[k0] * span), tr.z[k1] - (tr.z[k0] + tr.vz[k0] * span));
    const aimMoved = c.act?.kind === 'swing' && Math.hypot(tr.aimX[k1] - tr.aimX[k0], tr.aimZ[k1] - tr.aimZ[k0]) > 1e-3;
    const others = Math.max(0, hit.drawsAtStart - tr.draws[from]);
    const still = air || drift < 0.02;
    // (a touch that throws no dice of its own does not care who else throws)
    return {
      air,
      drift,
      aimMoved,
      others,
      knownOwnDice: still && !aimMoved,
      known: still && !aimMoved && (others === 0 || hit.ownDraws === 0),
    };
  };
  for (const rally of rec.rallies) {
    const touches = rally.contacts.filter((c) => !c.miss && c.hit);
    /** the tick the ball's flight out of the touch before was known at (chained) */
    let ballKnownAt = rally.tossTick;
    touches.forEach((c, i) => {
      const hit = c.hit!;
      const at = flights.indexOf(hit);
      const before = at > 0 ? flights[at - 1].tick : rally.tossTick;
      const commit = c.act ? c.act.tick : c.tick;
      const from = Math.min(c.tick, Math.max(commit, before));
      const o = open(c, hit, from);
      const chainFrom = Math.min(c.tick, Math.max(commit, Math.min(before, ballKnownAt)));
      const chain = open(c, hit, chainFrom);
      ballKnownAt = chain.known ? chainFrom : c.tick;
      const next = touches[i + 1];
      out.push({
        c,
        hit,
        sinceCommit: c.tick - commit,
        sinceBall: c.tick - before,
        coming: c.tick - from,
        from,
        exact: c.act?.kind === 'swing' ? c.act.plannedTick === c.tick : null,
        own: hit.ownDraws,
        others: o.others,
        air: o.air,
        drift: o.drift,
        aimMoved: o.aimMoved,
        speedIn: Math.hypot(hit.pre.v.x, hit.pre.v.y, hit.pre.v.z),
        toNext: next ? next.tick - c.tick : -1,
        known: o.known,
        knownOwnDice: o.knownOwnDice,
        chainComing: c.tick - chainFrom,
        chainKnown: chain.known,
      });
    });
  }
  return out;
}
