import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AI, COURT, HIT_STYLES, SIM, type HitStyle } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { HitMotion } from '../src/character/hitMotion';
import { makeKit } from '../src/character/kits';
import { HitterBrain } from '../src/ai/hitter';
import { planToPoint } from '../src/game/approach';
import { Athlete } from '../src/game/athlete';
import { attackHeight, laneFor } from '../src/game/plays';
import { scene } from './scene';

describe('how a hit is drawn (HIT_STYLES)', () => {
  it('there are five hitters to pick from for each position, their poses in the order they happen', () => {
    const order = ['go', 'plant', 'off', 'hit', 'down'];
    for (const [pos, styles] of Object.entries(HIT_STYLES)) {
      expect(styles, pos).toHaveLength(5);
      for (const s of styles)
        for (const [name, size] of [
          ['trunk', 5],
          ['hit', 5],
          ['off', 5],
          ['legs', 6],
        ] as const) {
          s[name].forEach(([when, t, v], i) => {
            expect(v, `${s.after} ${name} ${i}`).toHaveLength(size);
            const was = s[name][i - 1];
            if (!was) return;
            const later = order.indexOf(when) - order.indexOf(was[0]);
            expect(later > 0 || (later === 0 && t > was[1]), `${s.after} ${name} ${when} ${t}`).toBe(true);
          });
        }
    }
  });

  it('a run-up is drawn once: a hitter who has come down does not draw the arm again', () => {
    const a = new Athlete('MB', 1);
    const lane = laneFor('MB', 1);
    const { start } = new HitterBrain(a, lane);
    a.place(start.x, start.z, 0);
    const plan = planToPoint(a, 0, new THREE.Vector3(lane.x, attackHeight(a), lane.z), 2.4, 0, 0, undefined, 0, true)!;
    const drawn = (now: number) => {
      const m = new HitMotion(a, a.height);
      a.hitting = { at: now, plan, meets: null, from: null, lost: false };
      m.update(1 / SIM.hz, now, true, 0);
      return !!m.style;
    };
    expect(drawn(plan.tStart - 1)).toBe(false);
    expect(drawn(plan.tStart + 0.1)).toBe(true);
    // on the floor after it, the plan still there until the next play
    expect(drawn(plan.tc + 0.8)).toBe(false);
  });

  it('a middle opens to where the ball comes from: more on a shoot than on a quick, square on a ball set behind it; a left-hander the other way about', () => {
    /** how far (degrees) the hips are open to the hitting side as it leaves the floor, set from `inFront` m to the right (a right-hander's hitting side) */
    const open = (hand: 1 | -1, inFront: number) => {
      const a = new Athlete('MB', 1);
      a.hand = hand;
      const lane = laneFor('MB', 1);
      const { start } = new HitterBrain(a, lane);
      a.place(start.x, start.z, 0);
      const plan = planToPoint(a, 0, new THREE.Vector3(lane.x, attackHeight(a), lane.z), 2.4, 0, 0, undefined, 0, true)!;
      const m = new HitMotion(a, a.height);
      const from = { x: plan.contact.x + inFront, z: 0.5 };
      for (let t = plan.tStart; t < plan.tPress + 0.2; t += 1 / SIM.hz) {
        a.hitting = { at: t, plan, meets: null, from, lost: false };
        m.update(1 / SIM.hz, t, true, 0);
      }
      return (-m.trunk.hips * hand * 180) / Math.PI;
    };
    expect(open(1, 2.4)).toBeGreaterThan(open(1, 0.85) + 12);
    expect(open(1, 0.85)).toBeGreaterThan(open(1, -0.85) + 25);
    expect(open(-1, -0.85)).toBeGreaterThan(open(-1, 2.4) + 25);
  });

  it('on a pipe the shins fold back in the air and the legs are down again for the hit, under the hips, not behind them', () => {
    const s = scene({ seed: 3 });
    const lane = laneFor('L', 1);
    const a = s.athlete(
      'OH',
      1,
      { x: lane.sx, z: lane.sz + AI.approach.start.back },
      { brain: (b) => Object.assign(new HitterBrain(b, lane), { backRow: true, isMySet: () => true }) },
    );
    const y = attackHeight(a);
    s.send(
      { from: { x: 1.1, y: 2.6, z: 0.65 }, to: { x: lane.x, y, z: lane.z }, apex: y + lane.apexAbove },
      { athlete: null, kind: 'set', side: 1 },
    );
    const v = new AthleteView(a, makeKit(0, false, 1));
    const ball = new THREE.Vector3();
    /** how far (m) the feet are ahead of the hips, and the higher foot off the lower knee's height */
    const legs = () => {
      const at = (b: 'hips' | 'footL' | 'footR' | 'shinL' | 'shinR') => v.rig.bones[b].getWorldPosition(new THREE.Vector3());
      const [h, l, r] = [at('hips'), at('footL'), at('footR')];
      return { ahead: h.z - (l.z + r.z) / 2, folded: Math.max(l.y - at('shinL').y, r.y - at('shinR').y) };
    };
    let folded = -1;
    let hit: number | null = null;
    let from = 0;
    for (let i = 0; i < 4 * SIM.hz && hit === null; i++) {
      s.step();
      a.interpolate(1);
      a.ballPos = s.sim.ball.active ? ball.copy(s.sim.ball.pos) : null;
      v.update(1 / SIM.hz, s.sim.simTime);
      v.root.updateMatrixWorld(true);
      if (a.state !== 'air') continue;
      from ||= a.pos.z;
      folded = Math.max(folded, legs().folded);
      if (a.action?.kind === 'swing' && s.sim.simTime >= a.action.contactT) hit = legs().ahead;
    }
    expect(from).toBeGreaterThan(COURT.attackLine);
    // (a shin level with its knee)
    expect(folded).toBeGreaterThan(-0.1);
    expect(hit).not.toBeNull();
    expect(hit!).toBeGreaterThan(-0.08);
  });

  /** an outside's hit in this style, 120 frames a second: how fast (a second) the hand goes past the hips, and the hips and the chest turn; how far behind the chest the hand is (m) */
  const drawn = (style: HitStyle, own = false) => {
    const s = scene({ seed: 3 });
    const lane = laneFor('OH', 1);
    const at = { x: lane.sx, z: lane.sz };
    const a = s.athlete('OH', 1, at, { brain: (b) => Object.assign(new HitterBrain(b, lane), { isMySet: () => true }) });
    const y = attackHeight(a);
    s.send(
      { from: { x: 1.1, y: 2.6, z: 0.65 }, to: { x: lane.x, y, z: lane.z }, apex: y + lane.apexAbove },
      { athlete: null, kind: 'set', side: 1 },
    );
    const v = new AthleteView(a, makeKit(0, false, 1));
    v.hit.technique = style;
    const ball = new THREE.Vector3();
    const bone = (b: 'hips' | 'chest' | 'handR') => v.rig.bones[b].getWorldPosition(new THREE.Vector3());
    const ahead = (b: 'hips' | 'chest') =>
      new THREE.Vector3(0, 0, -1).applyQuaternion(v.rig.bones[b].getWorldQuaternion(new THREE.Quaternion()));
    const seen: { t: number; state: string; hand: number; hips: number; chest: number; behind: number }[] = [];
    let was: { hand: THREE.Vector3; hips: THREE.Vector3; chest: THREE.Vector3 } | null = null;
    let hit = Infinity;
    for (let i = 0; i < 4 * SIM.hz && s.sim.simTime < hit + 0.1; i++) {
      s.step();
      a.interpolate(1);
      a.ballPos = s.sim.ball.active ? ball.copy(s.sim.ball.pos) : null;
      // (drawn as a player's own: nobody knows of it before the jump)
      const { hitting, isUser, airIntent } = a;
      if (own) Object.assign(a, { hitting: null, isUser: true, airIntent: hitting ? 'attack' : airIntent });
      v.update(1 / SIM.hz, s.sim.simTime);
      Object.assign(a, { hitting, isUser, airIntent });
      v.root.updateMatrixWorld(true);
      const now = { hand: bone('handR').sub(bone('hips')), hips: ahead('hips').setY(0), chest: ahead('chest').setY(0) };
      const behind = -bone('handR').sub(bone('chest')).dot(ahead('chest'));
      if (was)
        seen.push({
          t: s.sim.simTime,
          state: a.state,
          hand: now.hand.distanceTo(was.hand) * SIM.hz,
          hips: now.hips.angleTo(was.hips) * SIM.hz,
          chest: now.chest.angleTo(was.chest) * SIM.hz,
          behind,
        });
      was = now;
      if (a.action?.kind === 'swing') hit = a.action.contactT;
    }
    return { hit, seen };
  };

  it('a hit goes from the floor up and through the ball: the hips turn, then the chest, then the hand, no slower on the ball than on its way', () => {
    for (const style of Object.values(HIT_STYLES).flat()) {
      const { hit, seen } = drawn(style);
      expect(hit, style.id).toBeLessThan(Infinity);
      const on = (from: number, to: number) => seen.filter((o) => o.t >= hit + from && o.t <= hit + to);
      const top = (k: 'hand' | 'hips' | 'chest') => on(-0.2, 0.1).reduce((m, o) => (o[k] > m[k] ? o : m));
      expect(top('hips').t, style.id).toBeLessThan(top('chest').t);
      expect(top('chest').t, style.id).toBeLessThan(top('hand').t);
      // (just before the ball and just after: in the step between, the palm is held on the ball, `CHARACTER.serve.meet`)
      const through = Math.min(...[...on(-0.012, 0), ...on(0.01, 0.02)].map((o) => o.hand));
      expect(through, style.id).toBeGreaterThan(16);
      expect(through / top('hand').hand, style.id).toBeGreaterThan(0.7);
    }
  });

  it('the arms are thrown back in the plant, and yours too, though it only begins with your press: in one swing, not a jump', () => {
    for (const style of HIT_STYLES.OH) {
      const plant = (own: boolean) => drawn(style, own).seen.filter((o) => o.state === 'load');
      expect(Math.max(...plant(false).map((o) => o.behind)), style.id).toBeGreaterThan(0.4);
      const yours = plant(true);
      expect(Math.max(...yours.map((o) => o.behind)), style.id).toBeGreaterThan(0.35);
      expect(Math.max(...yours.map((o) => o.hand)), style.id).toBeLessThan(28);
    }
  });
});
