import { yawFromDir } from '../../core/mathx';
import { solveApex } from '../../physics/solve';
import { HitterBrain } from '../../ai/hitter';
import type { AiHost } from '../brains';
import { SetterBrain } from '../../ai/setter';
import { BLOCK_DRILL, COACH_TOSS, type PositionId } from '../../config';
import { Athlete } from '../athlete';
import type { ContactEvent } from '../contact';
import type { Outcome } from '../judge';
import { attackHeight, laneFor, quickSetFor, quickSpot, SETTER_SPOT, SETTER_TARGET, setterTouchY } from '../plays';
import { kbd } from '../../core/kbd';
import { Mode } from './mode';

type Phase = 'intro' | 'feed' | 'live' | 'result';

/** where the user starts blocking, by position (x along the net, home side) */
/**
 * Base block position: every rep starts at the net in front of their middle
 * (where their quick is hit, in front of their setter), reading the set from there.
 */
const BASE = { x: quickSpot(-SETTER_TARGET.x, -1).x, z: BLOCK_DRILL.cast.baseZ };
/** the hitter each position is responsible for at the net (gets the extra sets) */
const MY_HITTER: Record<PositionId, 'OH' | 'MB' | 'OPP'> = { OH: 'OPP', OPP: 'OH', MB: 'MB', S: 'OH', L: 'MB' };

/**
 * Block drill: the opponent setter sets one of three hitters; read the set,
 * shuffle, and time the jump + hands. Stuffs, soft blocks and touches score.
 */
export class BlockDrill extends Mode {
  readonly id = 'block' as const;
  private setter!: Athlete;
  private coach!: Athlete;
  private hitters: { a: Athlete; brain: HitterBrain; pos: 'OH' | 'MB' | 'OPP' }[] = [];
  private target: Athlete | null = null;
  private phase: Phase = 'intro';
  private t = 0;
  private tossed = false;
  private block: ContactEvent | null = null;
  private attacked = false;

  setup(): void {
    const g = this.g;
    const cast = BLOCK_DRILL.cast;
    g.placeUser(BASE.x, BASE.z, 0);
    // opponent setter (far side, faces +x = their left)
    const sx = -SETTER_SPOT.x;
    const sz = -SETTER_SPOT.z;
    this.setter = new Athlete('S', -1);
    this.setter.place(sx, sz, -Math.PI / 2);
    g.addAthlete(this.setter, cast.seed.setter);
    this.spawned.push(this.setter);
    const sb = new SetterBrain(this.setter, { x: sx, z: sz }, -Math.PI / 2);
    sb.shouldPlay = () => this.g.ball.lastTouch?.kind === 'feed';
    sb.call = () => {
      const h = this.pickHitter();
      this.target = h.a;
      if (h.pos === 'MB') return quickSetFor(h.a, this.g.simTime, this.g.ball.pos, h.brain.releaseAt);
      const lane = laneFor(h.pos, -1);
      const y = attackHeight(h.a);
      return { target: { x: lane.x, y, z: lane.z }, apex: y + lane.apexAbove, hitter: h.a };
    };
    g.setBrain(this.setter, sb);
    // three hitters
    let seed: number = cast.seed.hitters;
    for (const pos of ['OH', 'MB', 'OPP'] as const) {
      const a = new Athlete(pos, -1);
      const lane = laneFor(pos, -1);
      const brain = new HitterBrain(a, lane);
      a.place(brain.start.x, brain.start.z, Math.PI);
      g.addAthlete(a, seed++);
      this.spawned.push(a);
      brain.isMySet = () => this.target === a && this.g.ball.lastTouch?.kind === 'set';
      brain.blockers = () => [this.g.me];
      // their middle runs a quick on every ball (a decoy when the set goes wide)
      brain.setAt = (gm) => this.feedToSetter(gm)?.t ?? null;
      if (pos === 'MB') brain.passToSetter = (gm) => this.feedToSetter(gm);
      g.setBrain(a, brain);
      this.hitters.push({ a, brain, pos });
    }
    // coach on their back court
    this.coach = new Athlete('OPP', -1);
    this.coach.place(cast.coach.x, cast.coach.z, Math.PI);
    g.addAthlete(this.coach, cast.seed.coach, 'coach');
    this.spawned.push(this.coach);
    this.coach.airIntent = 'neutral';
    g.hud.setTitle('Block Drill');
    this.updateScore();
    g.hud.message(
      this.position === 'MB'
        ? 'Their middle hits quicks: if they jump with the setter, jump with them · otherwise read the set'
        : 'Read the set · shuffle A/D · hold RMB for hands · Space to jump',
      BLOCK_DRILL.say.intro,
      true,
    );
    this.toPhase('intro');
  }

  private pickHitter() {
    // `feed.mine` of the sets: the hitter your position would block in a match, otherwise any of the three
    const mine = this.hitters.find((h) => h.pos === MY_HITTER[this.position]) ?? this.hitters[0];
    if (this.g.rng.next() < BLOCK_DRILL.feed.mine) return mine;
    return this.hitters[Math.floor(this.g.rng.next() * this.hitters.length)];
  }

  hint(): string {
    const me = this.g.me;
    if (me.state === 'air')
      return `hold ${kbd('RMB')} hands over the net · ${kbd('1 2 3 4')} left, right, wide, hide · ${kbd('LMB')} hit their tip down`;
    if (me.closing) return `let go of ${kbd('Space')}: plant and jump · let go of ${kbd('A')}${kbd('D')} first: come up straighter`;
    return `${kbd('A')}${kbd('D')} shuffle · ${kbd('RMB')} hands up · ${kbd('Space')} block jump (vs the quick: go up with their middle), held on the move: run and close · ${kbd('V')} camera · ${kbd('N')} reset`;
  }

  private updateScore(): void {
    this.g.hud.setScore(`${this.score} pts · rep ${this.reps}`);
  }

  restartRep(): void {
    this.nextRep();
  }

  step(dt: number): void {
    const g = this.g;
    this.t += dt;
    const T = BLOCK_DRILL.timing;
    this.coach.cmd.faceYaw = yawFromDir(-SETTER_TARGET.x - this.coach.pos.x, -SETTER_TARGET.z - this.coach.pos.z);
    switch (this.phase) {
      case 'intro':
        if (this.t > T.intro) this.toPhase('feed');
        break;
      case 'feed':
        if (g.userReturning) {
          this.t = 0;
          break;
        }
        if (!this.tossed && this.t > T.toss) {
          this.coach.startAction('toss', g.simTime);
          this.tossed = true;
        }
        if (this.tossed && this.t > T.release) {
          this.coach.endAction();
          const from = { x: this.coach.pos.x + COACH_TOSS.hand.x, y: COACH_TOSS.hand.y, z: this.coach.pos.z + COACH_TOSS.hand.z };
          const v = { x: 0, y: 0, z: 0 };
          solveApex(
            from,
            { x: -SETTER_TARGET.x, y: COACH_TOSS.targetY, z: -SETTER_TARGET.z },
            SETTER_TARGET.height + COACH_TOSS.apexAbove,
            { x: 0, y: 0, z: 0 },
            v,
          );
          g.ball.launch(from, v, { x: COACH_TOSS.spin, y: 0, z: 0 }, 0, g.simTime);
          g.ball.lastTouch = { athlete: this.coach, kind: 'feed', t: g.simTime, side: -1 };
          this.block = null;
          this.attacked = false;
          this.toPhase('live');
        }
        break;
      case 'live':
        if (g.ball.state.rest || this.t > T.liveMax) this.finish(null);
        break;
      case 'result':
        if (this.t > T.result) this.nextRep();
        break;
    }
  }

  private feedToSetter(g: AiHost): { t: number; x: number } | null {
    const lt = g.ball.lastTouch;
    if (!g.ball.active || lt?.kind !== 'feed' || lt.side !== -1) return null;
    const pred = g.ball.ensurePrediction(g.env);
    const t = pred.descendThrough(setterTouchY(this.setter), g.simTime);
    if (t < 0) return null;
    const p = { x: 0, y: 0, z: 0 };
    pred.posAt(t, p);
    return { t, x: p.x };
  }

  onContact(ev: ContactEvent): void {
    // (a joust is their attack and your block at once)
    if (ev.kind === 'spike' || ev.kind === 'tip' || ev.shot === 'joust') this.attacked = true;
    if (ev.athlete === this.g.me && ev.kind === 'block') this.block = ev;
    if (ev.fault === 'lift' && this.phase === 'live') this.finish(null, ev.athlete);
  }

  /** their hitter swung and missed: they had their go, and the rep ends where the ball comes down */
  onMiss(ev: ContactEvent): void {
    if (ev.athlete !== this.g.me) this.attacked = true;
  }

  onOutcome(o: Outcome): void {
    if (this.phase !== 'live' || !this.attacked) return;
    this.finish(o);
  }

  private finish(o: Outcome | null, lift: Athlete | null = null): void {
    const g = this.g;
    this.toPhase('result');
    this.reps++;
    const b = this.block;
    const P = BLOCK_DRILL.points;
    const C = BLOCK_DRILL.crowd;
    let pts = 0;
    let label: string;
    let good = false;
    const lastByMe = g.ball.lastTouch?.athlete === g.me;
    if (lift === g.me) {
      label = 'LIFT';
    } else if (lift) {
      pts = P.hitterError;
      label = 'THEIR LIFT';
      good = true;
    } else if (b?.shot === 'joust' && o) {
      // (whoever touched it last: one swept out off their hands is won as well)
      good = o.winner === 1;
      label = good ? 'JOUST WON' : 'JOUST LOST';
      if (good) {
        pts = b.grade === 'Perfect' ? P.stuff : P.block;
        g.crowd(b.grade === 'Perfect' ? C.stuff : C.block);
      }
    } else if (b && o && o.kind === 'in' && o.side === -1) {
      pts = b.grade === 'Perfect' ? P.stuff : P.block;
      label = b.grade === 'Perfect' ? 'STUFF BLOCK!' : 'BLOCK POINT';
      good = true;
      g.crowd(b.grade === 'Perfect' ? C.stuff : C.block);
    } else if (b && (!o || o.kind === 'in')) {
      pts = P.soft;
      label = 'SOFT BLOCK · TOUCH';
      good = true;
      g.crowd(C.soft);
    } else if (b && lastByMe) {
      pts = P.tooled;
      label = 'TOOLED';
    } else if (!b && o && o.kind !== 'in') {
      pts = P.hitterError;
      label = 'HITTER ERROR';
    } else if (!b && o && o.kind === 'in' && o.side === 1) {
      label = 'KILLED';
    } else {
      label = 'NO TOUCH';
    }
    this.score += pts;
    this.bumpStreak(good);
    g.hud.showBanner(pts > 0 ? `${label}  +${pts}` : label, good ? 'good' : 'bad');
    this.updateScore();
  }

  private nextRep(): void {
    const g = this.g;
    g.judge.disarm();
    g.ball.hide();
    for (const h of this.hitters) {
      h.brain.reset();
      h.a.place(h.brain.start.x, h.brain.start.z, Math.PI);
    }
    this.setter.place(-SETTER_SPOT.x, -SETTER_SPOT.z, -Math.PI / 2);
    this.target = null;
    const me = g.me;
    // always back to the same base spot so every read starts from the same place
    if (Math.hypot(me.pos.x - BASE.x, me.pos.z - BASE.z) > BLOCK_DRILL.slack || me.state !== 'ground') g.returnUser(BASE.x, BASE.z, 0);
    this.toPhase('feed');
  }

  private toPhase(p: Phase): void {
    this.phase = p;
    this.t = 0;
    if (p === 'feed') this.tossed = false;
  }
}
