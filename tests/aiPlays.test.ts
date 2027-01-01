import { afterEach, describe, expect, it } from 'vitest';
import { AI, SIM, type PositionId } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { COMBOS } from '../src/game/combos';
import { SET_PLAYS, SETTER_SPOT, SETTER_TARGET } from '../src/game/plays';
import { clashes, hitX } from '../src/game/setterCalls';
import { Simulation } from '../src/game/simulation';
import { solveApex } from '../src/physics/solve';
import { SLOT_ROLE, SLOTS, TeamAI, USER_SLOT, type Slot } from '../src/ai/team';
import { scene } from './scene';
import { NO_HOOKS } from './simHooks';

const DT = 1 / SIM.hz;
const PLAYS = { ...AI.plays };
afterEach(() => Object.assign(AI.plays, PLAYS));

/**
 * A Mini Rally team on `side` (the user in `pos`, or all AI), its setter running plays, in a real
 * simulation built with no browser: the team reads its ball, its clock and its random stream.
 */
function team(side: 1 | -1, pos: PositionId | null) {
  const g = new Simulation(NO_HOOKS);
  g.rng.reseed(7);
  const ball = g.ball;
  const t = new TeamAI(side, g, AI);
  t.playsOn = true;
  for (const slot of SLOTS) {
    const mine = !!pos && slot === USER_SLOT[pos];
    const a = new Athlete(SLOT_ROLE[slot], side);
    if (mine) a.isUser = true;
    t.add(slot, a, mine);
  }
  /** one step as the game orders it for a team: the clock, the ball (its flight is dated from its own step), then the team */
  const step = () => {
    g.simTime += DT;
    ball.step(DT, g.env, g.simTime);
    t.step();
  };
  /** a new rally: we receive their serve (the ball dead until it is served) */
  const rally = () => {
    g.ballLive = false;
    t.place('receive');
    t.step();
  };
  /** the libero passes to (x, z) on our side (home-side numbers, mirrored for the far team) */
  const pass = (x: number, z: number) => {
    const from = { x: 2.4 * side, y: 0.85, z: 6.0 * side };
    const out = { x: 0, y: 0, z: 0 };
    solveApex(from, { x: x * side, y: 2.5, z: z * side }, 4.1, { x: 0, y: 0, z: 0 }, out);
    ball.launch(from, out, undefined, 0, g.simTime);
    g.ballLive = true;
    ball.lastTouch = { athlete: t.players.get('L')!, kind: 'pass', t: g.simTime, side };
    step();
  };
  /** their free ball coming over to the middle of our court */
  const theirFree = () => {
    const from = { x: 0, y: 2.6, z: -3 * side };
    const out = { x: 0, y: 0, z: 0 };
    solveApex(from, { x: 0, y: 0.5, z: 5 * side }, 5.5, { x: 0, y: 0, z: 0 }, out);
    ball.launch(from, out, undefined, 0, g.simTime);
    g.ballLive = true;
    ball.lastTouch = { athlete: null, kind: 'free', t: g.simTime, side: -side as 1 | -1 };
    step();
  };
  const flight = () => {
    for (let i = 0; i < SIM.hz * 0.6; i++) step();
  };
  return { g, team: t, rally, pass, theirFree, flight };
}

describe('AI setters run combination plays (Mini Rally)', () => {
  it('the setter signals a play before about a quarter of the serves, and calls one on most free balls', () => {
    const { team: t, rally, theirFree } = team(1, null);
    let receive = 0;
    let free = 0;
    const N = 600;
    for (let i = 0; i < N; i++) {
      rally();
      if (t.play) receive++;
      // (a free ball is the other team's possession: the serve-receive play is over by then)
      rally();
      t.play = null;
      theirFree();
      if (t.play) free++;
    }
    expect(receive / N).toBeGreaterThan(AI.plays.receive - 0.06);
    expect(receive / N).toBeLessThan(AI.plays.receive + 0.06);
    expect(free / N).toBeGreaterThan(AI.plays.free - 0.06);
    expect(free / N).toBeLessThan(AI.plays.free + 0.06);
  });

  it('a play signalled before the serve runs off a perfect pass', () => {
    AI.plays.receive = 1;
    const { team: t, rally, pass } = team(1, null);
    rally();
    expect(t.play?.state).toBe('signalled');
    pass(SETTER_TARGET.x, SETTER_TARGET.z);
    expect(t.play?.state).toBe('running');
  });

  it('off a pass that is in system but not perfect, the serve-receive play is off and the hitters go back to their own lanes', () => {
    AI.plays.receive = 1;
    const { team: t, rally, pass } = team(1, null);
    rally();
    pass(SETTER_SPOT.x, SETTER_SPOT.z + 1.2);
    expect(t.play?.state).toBe('off');
    const mb = t.brains.get(t.players.get('MB')!)!.hitter!;
    expect(mb.inFront).toBeUndefined();
    const oh = t.brains.get(t.players.get('OH1')!)!.hitter!;
    expect(oh.lane.label).toBe('Outside high ball (4)');
  });

  it('a free-ball play runs off any pass in system, not only a perfect one', () => {
    AI.plays.free = 1;
    const { team: t, theirFree, pass } = team(1, null);
    theirFree();
    expect(t.play?.on).toBe('free');
    // (1.4 m off the net and to the setter's left: in system, but further off the spot than perfect)
    pass(SETTER_SPOT.x - 0.6, SETTER_SPOT.z + 0.75);
    expect(t.play?.state).toBe('running');
  });

  it('a free-ball play runs off a semi-system pass: each hitter runs the set the pass allows (a go or a hut, a shoot, a bic)', () => {
    AI.plays.free = 1;
    const { team: t, theirFree, pass } = team(1, null);
    theirFree();
    expect(t.play?.on).toBe('free');
    pass(SETTER_SPOT.x, 2.5);
    expect(t.play?.state).toBe('running');
    const hitter = (slot: Slot) => t.brains.get(t.players.get(slot)!)!.hitter!;
    expect(['Outside go', 'Outside hut', 'Outside high ball (4)']).toContain(hitter('OH1').lane.label);
    expect(hitter('MB').inFront).toBeCloseTo(SET_PLAYS.MB!.find((p) => p.short === 'Shoot')!.inFront!, 6);
    // (the pipe: a bic in front of the setter, or the high pipe the play called: a high ball stays high)
    expect(['Back-row bic', 'Back-row high pipe']).toContain(hitter('OH2').lane.label);
  });

  it('your call wins: the play is built around your route, and no two front-row hitters hit from one spot', () => {
    AI.plays.receive = 1;
    const { team: t, rally } = team(1, 'OPP');
    t.userPlay = SET_PLAYS.OPP!.find((p) => p.short === 'X')!;
    const names = new Set<string>();
    for (let i = 0; i < 200; i++) {
      rally();
      const v = t.playView()!;
      expect(v.calls.OPP).toBe('X');
      expect(clashes(v.calls)).toBe(false);
      names.add(v.name);
    }
    // the tandem sends the outside to the same spot as your X: it is never called round it
    expect(names.has('Tandem')).toBe(false);
    expect(names.size).toBeGreaterThan(3);
  });

  it('you change your route after the play is signalled: the setter calls one that fits round it', () => {
    AI.plays.receive = 1;
    const { team: t, rally } = team(1, 'OH');
    const X = COMBOS.find((c) => c.name === 'X')!;
    const tandem = COMBOS.find((c) => c.name === 'Tandem')!;
    t.playPool = () => [X];
    rally();
    expect(t.playView()?.name).toBe('X');
    // the 2 is hit where the opposite's X is: the X no longer fits, the tandem does
    t.playPool = () => [X, tandem];
    t.userPlay = SET_PLAYS.OH!.find((p) => p.short === '2')!;
    const v = t.playView()!;
    expect(v.name).toBe('Tandem');
    expect(v.state).toBe('signalled');
    expect(clashes(v.calls)).toBe(false);
    // and the opposite runs the tandem's route, not the X
    const opp = t.brains.get(t.players.get('OPP')!)!.hitter!;
    expect(opp.lane.label).toBe('Opposite back set (red)');
  });

  it('you change your route and no play fits round it: the setter drops the play, every hitter back on their own lane', () => {
    AI.plays.receive = 1;
    const { team: t, rally } = team(1, 'OH');
    t.playPool = () => COMBOS.filter((c) => c.name === 'X');
    rally();
    t.userPlay = SET_PLAYS.OH!.find((p) => p.short === '2')!;
    expect(t.play).toBeNull();
    const opp = t.brains.get(t.players.get('OPP')!)!.hitter!;
    expect(opp.lane.label).toBe('Opposite back set (red)');
  });

  it('you change your route once the play is running: the team-mate in your way gives way (no set to their spot)', () => {
    AI.plays.receive = 1;
    const { team: t, rally, pass } = team(1, 'OH');
    t.playPool = () => COMBOS.filter((c) => c.name === 'X');
    rally();
    pass(SETTER_TARGET.x, SETTER_TARGET.z);
    expect(t.play?.state).toBe('running');
    t.userPlay = SET_PLAYS.OH!.find((p) => p.short === '2')!;
    const v = t.playView()!;
    expect(v.calls.OH).toBe('2');
    expect(v.calls.OPP).not.toBe('X');
    expect(clashes(v.calls)).toBe(false);
    const x = SET_PLAYS.OPP!.find((p) => p.short === 'X')!;
    expect(t.brains.get(t.players.get('OPP')!)!.hitter!.lane.label).not.toBe(x.lane.label);
  });

  it('a route you call after the setter has called the pass waits for the next ball: the team-mate set on the play still runs in', () => {
    AI.plays.receive = 1;
    const { g, team: t, rally, pass } = team(1, 'OH');
    t.playPool = () => COMBOS.filter((c) => c.name === 'X');
    rally();
    pass(SETTER_TARGET.x, SETTER_TARGET.z);
    expect(t.play?.state).toBe('running');
    // the setter calls the pass in system
    for (let i = 0; i < SIM.hz * 0.5 && !t.read; i++) {
      g.simTime += DT;
      g.ball.step(DT, g.env, g.simTime);
      t.step();
    }
    expect(t.read?.call).toBe('in');
    const mine = t.userPlay;
    // too late for this ball: your 2 (where the opposite's X is hit) is the next ball's
    t.userPlay = SET_PLAYS.OH!.find((p) => p.short === '2')!;
    expect(t.userPlay).toBe(mine);
    const x = SET_PLAYS.OPP!.find((p) => p.short === 'X')!;
    const opp = t.brains.get(t.players.get('OPP')!)!.hitter!;
    // the setter sets the opposite their X, and the ball is in the air: they keep their approach
    g.ball.lastTouch = { athlete: t.players.get('S')!, kind: 'set', t: g.simTime, side: 1 };
    for (let i = 0; i < SIM.hz * 0.3; i++) {
      g.simTime += DT;
      t.step();
    }
    expect(t.playView()?.calls.OPP).toBe('X');
    expect(opp.lane.label).toBe(x.lane.label);
    expect(t.userPlay).toBe(mine);
    // their touch: the attack is over, and your 2 is on for the next ball
    g.ball.lastTouch = { athlete: null, kind: 'dig', t: g.simTime, side: -1 };
    g.simTime += DT;
    t.step();
    expect(t.userPlay?.short).toBe('2');
  });

  it('our first touch on their free ball is an attack (an overpass hit straight back): the play is off, and over at their touch', () => {
    AI.plays.free = 1;
    const { g, team: t, theirFree } = team(1, null);
    theirFree();
    expect(t.play?.state).toBe('signalled');
    g.ball.lastTouch = { athlete: t.players.get('OH1')!, kind: 'spike', t: g.simTime, side: 1 };
    g.simTime += DT;
    t.step();
    expect(t.play?.state).toBe('off');
    // (their attack back: a dig of theirs coming over would be a free ball, and a new play on it)
    g.ball.lastTouch = { athlete: null, kind: 'spike', t: g.simTime, side: -1 };
    g.simTime += DT;
    t.step();
    expect(t.play).toBeNull();
    // and their next free ball can bring a new play
    theirFree();
    expect(t.play?.state).toBe('signalled');
  });

  it('a running play off a pass its setter then cannot get to (HELP!): the play is off, and a pin standing at the start of its called fast set waits for the high ball instead', () => {
    AI.plays.receive = 1;
    // (the whole game: the players move, and nobody's touch meets the ball, so what is watched is who runs)
    const s = scene({ seed: 3, touches: 'none' });
    const t = s.team(1, { place: 'receive' });
    t.playsOn = true;
    t.playPool = () => COMBOS.filter((c) => c.name === 'Go · 1 · Red');
    s.sim.ballLive = false;
    s.step();
    expect(t.play?.state).toBe('signalled');
    // the setter is nowhere near our pass (it dug the serve, say), and the pins wait at the start of their runs
    t.players.get('S')!.place(-4, 8, 0);
    const pins = (['OH1', 'OPP'] as const).map((slot) => {
      const a = t.players.get(slot)!;
      const h = t.brains.get(a)!.hitter!;
      a.place(h.start.x, h.start.z, a.yaw);
      return h;
    });
    // a pass to the setter's spot, coming down there (left alone it drops at the net): the play runs
    s.send(
      { from: { x: 2.4, y: 0.85, z: 6 }, to: { x: SETTER_SPOT.x - 0.1, y: 0.1, z: 0.3 }, apex: 4.1 },
      { athlete: t.players.get('L')!, kind: 'pass', side: 1 },
    );
    s.step();
    expect(t.play?.state).toBe('running');
    // their runs planned, not yet under way: each stands at its start, as the setter reads the pass
    let waiting = 0;
    s.run(0.5, () => {
      if (!t.read) waiting = pins.filter((h) => h.phase === 'approach' && s.sim.simTime < h.plan!.tStart).length;
      return !!t.read;
    });
    expect(waiting).toBe(2);
    expect(t.read?.call).toBe('help');
    // HELP! the play is off, and nobody runs a fast set nobody will give: each waits for the high ball
    expect(t.play?.state).toBe('off');
    for (const h of pins) expect(h.phase).toBe('ready');
    expect(pins.map((h) => h.lane.label)).toEqual(['Outside high ball (4)', 'Opposite back set (red)']);
  });

  it('a running play with nobody left to set on it: the play is off, so the hitters are back on the lanes the base sets go to', () => {
    AI.plays.receive = 1;
    const { g, team: t, rally, pass } = team(1, null);
    t.playPool = () => COMBOS.filter((c) => c.name === 'X');
    rally();
    pass(SETTER_TARGET.x, SETTER_TARGET.z);
    expect(t.play?.state).toBe('running');
    const S = t.players.get('S')!;
    S.place(SETTER_SPOT.x, SETTER_SPOT.z, Math.PI / 2);
    for (const slot of ['OH1', 'MB', 'OPP', 'OH2'] as const) t.players.get(slot)!.state = 'dive';
    t.callSet(g, S);
    expect(t.play?.state).toBe('off');
    expect(t.brains.get(t.players.get('OPP')!)!.hitter!.lane.label).toBe('Opposite back set (red)');
  });

  it("their setter's play is run on their side of the net: their opposite's X crosses on their court", () => {
    AI.plays.receive = 1;
    const { team: t, rally } = team(-1, null);
    t.playPool = () => COMBOS.filter((c) => c.name === 'X');
    rally();
    const opp = t.brains.get(t.players.get('OPP')!)!.hitter!;
    const x = SET_PLAYS.OPP!.find((p) => p.short === 'X')!;
    expect(opp.lane.z).toBeLessThan(0);
    expect(opp.lane.x).toBeCloseTo(-hitX(x), 6);
    expect(opp.lane.sx).toBeCloseTo(-x.lane.sx, 6);
  });

  it('a new rally ends the play: every hitter is back on their own lane', () => {
    AI.plays.receive = 1;
    const { team: t, rally, pass } = team(1, null);
    rally();
    pass(SETTER_TARGET.x, SETTER_TARGET.z);
    AI.plays.receive = 0;
    rally();
    expect(t.play).toBeNull();
    const opp = t.brains.get(t.players.get('OPP')!)!.hitter!;
    expect(opp.lane.label).toBe('Opposite back set (red)');
    expect(t.brains.get(t.players.get('MB')!)!.hitter!.inFront).toBeUndefined();
  });

  it("picking a play never shifts the game's own random draws", () => {
    AI.plays.receive = 1;
    const plays = team(1, null);
    const none = team(1, null);
    none.team.playsOn = false;
    plays.rally();
    none.rally();
    expect(plays.team.play).not.toBeNull();
    expect(plays.g.rng.next()).toBe(none.g.rng.next());
  });
});
