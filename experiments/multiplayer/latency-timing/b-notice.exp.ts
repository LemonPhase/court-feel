import { describe, expect, it } from 'vitest';
import { notices, type Notice } from './lib/notice';
import { playRallies } from './lib/rally';
import { RALLY_SECONDS, RALLY_SEEDS, eachRecording } from './lib/rallySet';
import { HZ, TICK_MS } from './lib/record';
import { csv, f0, f1, f2, mean, pc, pct, share, table, writeOut, type Cell } from './lib/report';
import { TOUCH_SCENES } from './lib/touchScenes';

// Experiment B: how much notice the host has of each contact.
//
// Whole rallies of the Mini Rally with twelve brains (./lib/rally.ts), every touch recorded with
// the tick its action was committed at, the dice thrown, and the athlete's path in between
// (./lib/record.ts, ./lib/notice.ts). Then the same for a player's seat, from the scripted hands of
// experiment A at no delay. Writes out/b-notice.md and out/b-notice.csv.

const AHEAD_MS = [25, 50, 75, 100, 150, 200, 300];
const KINDS = ['serve', 'pass', 'dig', 'set', 'spike', 'tip', 'block'];
const ROUND_TRIPS = [50, 100, 150];
/** a guest's jitter buffer (ms): two ticks, what a wired link with some loss needs (experiment D) */
const BUFFER_MS = 17;
const ms = (ticks: number): number => ticks * TICK_MS;

describe('B: the notice the host has of a contact', () => {
  it('the instrument changes nothing: a recorded game plays the same touches as a bare one', () => {
    const bare = playRallies({ seed: 3, seconds: 90, bare: true });
    const recorded = playRallies({ seed: 3, seconds: 90, paceFacts: true });
    expect(bare.lines.length).toBeGreaterThan(20);
    expect(recorded.lines).toEqual(bare.lines);
  });

  // Found while building the instrument, and kept as a check because a shared session has to know it:
  // the ball's prediction is computed for whoever asks first after a touch, dated from the clock as
  // that asker sees it (`BallEntity.ensurePrediction`). A brain asks inside a step, after the clock
  // has moved on; the frame loop asks between steps (`Game.fixedStep` and `Game.advance` read the
  // player's cue there). With only the reads the app makes of the player's athlete, made when it
  // makes them (./lib/record.ts, `readAsTheApp`), the same game plays other touches than it does
  // with nobody reading. The instrument therefore reads with the clock one step on.
  it('the reads the app’s frame loop makes of the player’s cue change the play', () => {
    const bare = playRallies({ seed: 3, seconds: 90, bare: true });
    const read = playRallies({ seed: 3, seconds: 90, readAsTheAppDoes: true });
    expect(read.lines).not.toEqual(bare.lines);
    const first = read.lines.findIndex((line, i) => line !== bare.lines[i]);
    console.info(
      `first touch that differs: #${first + 1} of ${bare.lines.length}: "${bare.lines[first]}" with nobody reading, "${read.lines[first]}" with the app's reads`,
    );
  });

  it('measures the rallies and the seat', () => {
    const all: Notice[] = [];
    let rallies = 0;
    let perRally: number[] = [];
    let lengths: number[] = [];
    let misses = 0;
    eachRecording({}, (rec) => {
      all.push(...notices(rec));
      const done = rec.rallies.filter((r) => r.endTick > 0);
      rallies += done.length;
      perRally = perRally.concat(done.map((r) => r.contacts.filter((c) => !c.miss).length));
      lengths = lengths.concat(done.map((r) => (r.endTick - r.tossTick) / HZ));
      misses += rec.contacts.filter((c) => c.miss).length;
    });
    expect(all.length).toBeGreaterThan(500);

    const of = (kind: string): Notice[] => (kind === 'all' ? all : all.filter((x) => x.c.kind === kind));
    const five = (v: number[]): Cell[] => [5, 25, 50, 75, 95].map((p) => f0(pct(v, p)));
    const out: string[] = ['# B. The notice the host has of a contact', ''];
    out.push(
      `${RALLY_SEEDS.length} games of the Mini Rally with twelve brains (seeds ${RALLY_SEEDS[0]} to ${RALLY_SEEDS[RALLY_SEEDS.length - 1]}, ${RALLY_SECONDS} s each): ${rallies} rallies played out, ${all.length} touches that changed the ball's flight (${f1(mean(perRally))} a rally, median ${f0(pct(perRally, 50))}, longest ${Math.max(...perRally)}), rallies ${f1(pct(lengths, 50))} s long at the median from the toss to the call (longest ${f1(Math.max(...lengths))} s). ${misses} swings that met nothing are left out. Every touch is a brain's: nobody's hands play here.`,
      '',
    );

    out.push('## From the commit to the contact (ms)', '');
    out.push(
      'The commit is the tick the athlete began the action that made the touch: a swing’s release, a pass’s or a dig’s platform, a set’s hands, a block’s hands (an AI blocker’s go up with its jump). Percentiles 5 / 25 / 50 / 75 / 95.',
      '',
    );
    out.push(
      table(
        [
          'Kind',
          'n',
          'Commit to contact',
          'Touch before to contact (the ball’s flight in)',
          'Notice: the lesser of the two',
          'Contact to the next touch (the flight out)',
        ],
        [...KINDS, 'all'].map((k) => {
          const v = of(k);
          return [
            k,
            v.length,
            five(v.map((x) => ms(x.sinceCommit))).join(' / '),
            five(v.map((x) => ms(x.sinceBall))).join(' / '),
            five(v.map((x) => ms(x.coming))).join(' / '),
            five(v.filter((x) => x.toNext >= 0).map((x) => ms(x.toNext))).join(' / '),
          ];
        }),
      ),
      '',
    );

    out.push('## What is still open between the commit and the contact', '');
    out.push(
      'Read between the first tick the host knows the touch is coming and the touch. "Own dice": rolls of the simulation’s one random stream thrown by the touch itself as it is resolved. "Others throw": the share of touches where something else rolled that stream in between, so the numbers the touch gets are not the next ones. "In the air": the athlete is off the floor the whole time (its path is decided). "Drift": for the others, how far the athlete ends from where its speed at the commit would have put it. "Timing slack": that drift over the ball’s speed, the error it puts on when the ball meets the body. "Aim moved": swings whose aim changed after the release. "On its tick": swings that met the ball on the tick scheduled at the release.',
      '',
    );
    out.push(
      table(
        [
          'Kind',
          'Own dice (median)',
          'Others throw',
          'In the air',
          'Drift on the floor, median / p95 (m)',
          'Timing slack, median / p95 (ms)',
          'Aim moved',
          'On its tick',
        ],
        KINDS.map((k) => {
          const v = of(k);
          const floor = v.filter((x) => !x.air);
          const slack = floor.map((x) => (x.drift / Math.max(1, x.speedIn)) * 1000);
          const swings = v.filter((x) => x.exact !== null);
          return [
            k,
            f0(
              pct(
                v.map((x) => x.own),
                50,
              ),
            ),
            pc(share(v, (x) => x.others > 0)),
            pc(share(v, (x) => x.air)),
            floor.length
              ? `${f2(
                  pct(
                    floor.map((x) => x.drift),
                    50,
                  ),
                )} / ${f2(
                  pct(
                    floor.map((x) => x.drift),
                    95,
                  ),
                )}`
              : '–',
            floor.length ? `${f0(pct(slack, 50))} / ${f0(pct(slack, 95))}` : '–',
            swings.length ? pc(share(swings, (x) => x.aimMoved)) : '–',
            swings.length ? pc(share(swings, (x) => x.exact === true)) : '–',
          ];
        }),
      ),
      '',
    );

    const aheadTable = (title: string, note: string, ok: (x: Notice) => boolean, ticks: (x: Notice) => number = (x) => x.coming): void => {
      const ahead = (v: Notice[]): Cell[] => AHEAD_MS.map((x) => pc(share(v, (n) => ok(n) && ms(ticks(n)) >= x - 1e-6)));
      out.push(`## ${title}`, '', note, '');
      out.push(
        table(
          ['Kind', 'n', ...AHEAD_MS.map((x) => `≥ ${x} ms`)],
          [...KINDS, 'all'].map((k) => [k, of(k).length, ...ahead(of(k))]),
        ),
        '',
      );
    };
    aheadTable(
      'Share of contacts the host could announce at least X ms ahead: "a contact is coming at tick T"',
      'The host knows the action is under way and the ball is in the flight it will be met in. For a swing T is exact; for the others it is where the ball’s flight meets the body (the slack above).',
      () => true,
    );
    aheadTable(
      'Share of contacts the host could announce at least X ms ahead: "and its outcome is known"',
      'As above, and nothing that decides the outcome is still open: nobody else throws the shared dice in between, the athlete is in the air or does not drift (under 2 cm), and a swing’s aim does not move. The host would work the outcome out by resolving the touch ahead of time; the game has no such code today.',
      (x) => x.known,
    );
    aheadTable(
      'The same, if every touch had dice of its own',
      'As above without the dice: what the table would be if a touch drew from a stream nobody else rolls (a change to the simulation).',
      (x) => x.knownOwnDice,
    );

    aheadTable(
      'If the host also flies the ball on from a touch whose outcome it already knows',
      'With the dice as they are. A touch whose outcome is known ahead gives the ball’s next flight ahead too, so the touch after it can be announced from then: a block from the spike’s release, not from its contact. "Coming" and "outcome known" are then the same table but for the touches that are still open.',
      (x) => x.chainKnown,
      (x) => x.chainComing,
    );
    aheadTable(
      'The same chain: "a contact is coming"',
      'As above, for the notice alone.',
      () => true,
      (x) => x.chainComing,
    );

    // ---- in time for a guest: the news has to be a round trip and a buffer ahead (experiment D)
    out.push('## In time for a guest that runs ahead', '');
    out.push(
      `A guest's clock is one way plus its buffer ahead of the host's, and the news takes one way to reach it: a touch is on its screen on time only if the host tells it a round trip plus the buffer ahead. With a ${BUFFER_MS} ms buffer (two ticks: a wired link with some loss, experiment D), the share of touches the host could tell of that early. "Coming": that a touch will happen at tick T. "Known": and what it does to the ball. "Chained": when the host also flies the ball on from a touch it already knows the outcome of.`,
      '',
    );
    out.push(
      table(
        [
          'Kind',
          'n',
          ...ROUND_TRIPS.flatMap((r) => [
            `${r} ms round trip (${r + BUFFER_MS} ms ahead): coming`,
            'known',
            'chained: coming',
            'chained: known',
          ]),
        ],
        [...KINDS, 'all'].map((k): Cell[] => {
          const v = of(k);
          return [
            k,
            v.length,
            ...ROUND_TRIPS.flatMap((r) => {
              const need = Math.round((r + BUFFER_MS) / TICK_MS);
              return [
                pc(share(v, (x) => x.coming >= need)),
                pc(share(v, (x) => x.known && x.coming >= need)),
                pc(share(v, (x) => x.chainComing >= need)),
                pc(share(v, (x) => x.chainKnown && x.chainComing >= need)),
              ];
            }),
          ];
        }),
      ),
      '',
    );

    // ---- a player's seat: the scripted hands of experiment A, heard on time
    const seat: Cell[][] = [];
    for (const id of ['pass', 'dig', 'set-easy-early-bar', 'set-easy-ontime-bar', 'spike', 'block', 'serve-toss']) {
      const sc = TOUCH_SCENES.find((s) => s.id === id)!;
      const r = sc.run(0);
      const c = r.rec!;
      const who = c.who;
      const row = (what: string, ticks: number, open: string): void => {
        seat.push([sc.label, what, f0(ms(ticks)), open]);
      };
      const lastBefore = (list: number[]): number => list.filter((t) => t <= c.tick).pop() ?? c.tick;
      if (id === 'pass' || id === 'dig')
        row(
          'pass button down → contact',
          c.tick - c.act!.tick,
          'the body (the stick still moves it, the look still turns it), 5 to 12 dice at the contact',
        );
      if (id.startsWith('set')) {
        const load = r.recording.hits.find((h) => !h.launch && !h.contact && h.tick >= c.act!.tick);
        const release = Math.round(c.act!.act.releaseT * HZ) + 1;
        if (load)
          row(
            'right button down → the catch (the ball stops in the hands)',
            load.tick - c.act!.tick,
            'nothing once the ball is in reach: the catch is the ball meeting the hands',
          );
        row(
          'right button up → the push (the ball leaves)',
          c.tick - release,
          'the push is resolved on the step the release is heard: no notice; 6 dice at the push',
        );
        if (load)
          row(
            'the catch → the push, for a release at the top of the bar',
            c.tick - load.tick,
            'the release itself: anywhere from at once to a lift 280 ms after the catch',
          );
      }
      if (id === 'spike' || id === 'serve-toss') {
        row(
          'attack button up (the release) → contact',
          c.tick - c.act!.tick,
          'the look (the aim is read at the contact), the stick’s air control, 2 dice at the contact (3 for a float serve)',
        );
        const wind = who.acts.filter((a) => a.kind === 'windup' && a.tick <= c.tick).pop();
        if (wind)
          row('attack button down (the wind-up) → contact', c.tick - wind.tick, 'the release: its moment decides the grade and the power');
      }
      if (id === 'spike') row('jump button down (the plant) → contact', c.tick - lastBefore(who.jumpPress), 'the release and the wind-up');
      if (id === 'serve-toss') {
        const toss = r.recording.hits.find((h) => h.launch);
        if (toss) row('toss button up (the toss) → contact', c.tick - toss.tick, 'the swing');
      }
      if (id === 'block') {
        row('right button down (hands up) → contact', c.tick - c.act!.tick, 'the jump, and the attack itself');
        row(
          'jump button down → contact',
          c.tick - lastBefore(who.jumpPress),
          'the attack itself: nothing is known of a block until the ball is hit at it',
        );
        const sent = r.recording.hits.find((h) => h.launch);
        if (sent)
          row(
            'their attack’s contact → the block’s',
            c.tick - sent.tick,
            'nothing: the blocker is in the air, the hands are where the jump has them, no dice',
          );
      }
    }
    out.push('## A player’s seat: from the hands to the contact', '');
    out.push(
      'The scripted hands of experiment A at no delay (the timing that earns the best grade). These are the game’s own leads: a player can be earlier or later inside the windows of A. A guest that runs ahead adds its jitter buffer to each of them, because its command reaches the host that much before its tick.',
      '',
    );
    out.push(table(['Touch', 'From → to', 'ms', 'Still open in between'], seat), '');

    writeOut('b-notice.md', out.join('\n'));
    writeOut(
      'b-notice.csv',
      csv(
        [
          'kind',
          'via',
          'tick',
          'commitMs',
          'ballMs',
          'noticeMs',
          'ownDice',
          'othersDice',
          'air',
          'drift',
          'aimMoved',
          'onItsTick',
          'known',
          'knownOwnDice',
          'chainMs',
          'chainKnown',
          'nextMs',
        ],
        all.map((x) => [
          x.c.kind,
          x.c.via,
          x.c.tick,
          Math.round(ms(x.sinceCommit)),
          Math.round(ms(x.sinceBall)),
          Math.round(ms(x.coming)),
          x.own,
          x.others,
          x.air,
          f2(x.drift),
          x.aimMoved,
          x.exact,
          x.known,
          x.knownOwnDice,
          Math.round(ms(x.chainComing)),
          x.chainKnown,
          x.toNext < 0 ? null : Math.round(ms(x.toNext)),
        ]),
      ),
    );
  });
});
