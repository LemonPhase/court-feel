/// <reference types="node" />
import { describe, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { AI, type ServeKind } from '../src/config';
import { ServerBrain } from '../src/ai/server';
import type { Athlete } from '../src/game/athlete';
import type { TouchKind } from '../src/game/ballEntity';
import type { ContactEvent } from '../src/game/contact';
import type { Outcome } from '../src/game/judge';
import { passZone } from '../src/game/passZone';
import { headlessGame } from './headlessGame';

// A measuring probe, not a test: PROBE=1 npx vitest run tests/firstTouch.probe.test.ts
// All-AI Mini Rally: every reception bucketed by serve kind and speed into where the setter takes
// it (passZone), every dig by the attack's speed into to a hand set / kept up / lost, and every
// attack's result (kill, dug, error). PROBE_SERVES=mix serves the three serves in turn.

type Ev = { kind: TouchKind; side: 1 | -1; a: Athlete; note?: string; grade?: string | null; serve?: ServeKind; speed: number };

const SECONDS = Number(process.env.PROBE_SECONDS ?? 1800);
const SEEDS = (process.env.PROBE_SEEDS ?? '1,2,3,4').split(',').map(Number);
const MIX = process.env.PROBE_SERVES === 'mix';

// It holds nothing and takes minutes, so `npm test` passes it by: no test is skipped to get CI green.
// eslint-disable-next-line no-restricted-syntax
describe.skipIf(!process.env.PROBE)('first touch probe', () => {
  it('measures', () => {
    const recv: Record<string, Record<string, number>> = {};
    const digs: Record<string, Record<string, number>> = {};
    const recvPerfect: Record<string, Record<string, number>> = {};
    const arrivals: { kind: string; kmh: number; inMs: number }[] = [];
    const grades: Record<string, Record<string, number>> = {};
    const attacks: Record<string, number> = { kill: 0, kept: 0, error: 0, covered: 0 };
    const passShape: { kind: string; apex: number; off: number; x: number; grade: string }[] = [];
    const freeShape: { apex: number; off: number; x: number; grade: string; zone: string }[] = [];
    const digShape: { speed: number; apex: number; off: number; x: number; dx: number; grade: string }[] = [];
    let rallies = 0;
    const real = ServerBrain.prototype.serve;
    let turn = 0;
    if (MIX)
      ServerBrain.prototype.serve = function (t, x, _k) {
        const kinds: ServeKind[] = ['float', 'jumpFloat', 'jump'];
        return real.call(this, t, x, kinds[turn++ % 3]);
      };
    void AI;
    try {
      for (const seed of SEEDS) {
        // pending: the open first touch and what it is waiting for
        let serve: { kind: ServeKind; kmh: number; side: 1 | -1 } | null = null;
        let reception: { bucket: string; zone: string; perfect: boolean } | null = null;
        let dig: { bucket: string; side: 1 | -1; zone: string } | null = null;
        let attack: { side: 1 | -1 } | null = null;
        let last: Ev | null = null;
        let inSpeed = 0;
        let pendingShape: {
          kind: 'pass' | 'dig' | 'free';
          side: 1 | -1;
          speed: number;
          grade: string;
          at: { x: number; z: number };
        } | null = null;
        const add = (t: Record<string, Record<string, number>>, b: string, k: string) => {
          t[b] ??= {};
          t[b][k] = (t[b][k] ?? 0) + 1;
        };
        const bucketOf = (kind: ServeKind, kmh: number) => {
          const band = kmh < 70 ? '<70' : kmh < 84 ? '70-83' : kmh < 98 ? '84-97' : '98+';
          return `${kind} ${band}`;
        };
        const digBucket = (ms: number) => (ms < 12 ? '<12' : ms < 17 ? '12-17' : ms < 22 ? '17-22' : ms < 27 ? '22-27' : '27+');
        const onTouch = (e: Ev) => {
          const prev = last;
          last = e;
          if (e.kind === 'serve') {
            rallies++;
            serve = { kind: e.serve ?? 'float', kmh: e.speed * 3.6, side: e.side };
            reception = null;
            dig = null;
            attack = null;
            return;
          }
          // a reception still open: this touch settles it
          if (reception) {
            const z = e.side !== serve!.side ? reception.zone : 'over';
            add(recv, reception.bucket, z);
            if (reception.perfect) add(recvPerfect, reception.bucket, z);
            reception = null;
          }
          if (dig) {
            if (e.side === dig.side) add(digs, dig.bucket, e.kind === 'set' ? 'set' : 'kept');
            else add(digs, dig.bucket, 'over');
            dig = null;
          }
          if (attack && e.kind !== 'block') {
            if (e.side !== attack.side && (e.kind === 'set' || e.kind === 'spike' || e.kind === 'tip' || e.kind === 'free')) {
              attacks.kept++;
              attack = null;
            } else if (e.side === attack.side && (e.kind === 'pass' || e.kind === 'dig')) {
              attacks.covered++;
              attack = null;
            }
          }
          if (serve && prev?.kind === 'serve' && (e.kind === 'pass' || e.kind === 'dig') && e.side !== serve.side) {
            reception = {
              bucket: bucketOf(serve.kind, serve.kmh),
              zone: e.note === 'Shanked' ? 'error' : 'pending',
              perfect: e.grade === 'Perfect',
            };
            arrivals.push({ kind: serve.kind, kmh: serve.kmh, inMs: inSpeed });
            add(grades, serve.kind, e.note === 'Shanked' ? 'Shanked' : (e.grade ?? '?'));
            if (e.note !== 'Shanked') pendingShape = { kind: 'pass', side: e.side, speed: inSpeed, grade: e.grade ?? '', at: e.a.pos };
          } else if (
            prev &&
            (prev.kind === 'spike' || prev.kind === 'tip') &&
            prev.side !== e.side &&
            (e.kind === 'pass' || e.kind === 'dig')
          ) {
            dig = { bucket: digBucket(inSpeed), side: e.side, zone: '' };
            if (e.note !== 'Shanked')
              pendingShape = { kind: 'dig', side: e.side, speed: inSpeed, grade: e.grade ?? '', at: { x: e.a.pos.x, z: e.a.pos.z } };
          } else if (
            prev &&
            prev.side !== e.side &&
            prev.kind !== 'serve' &&
            prev.kind !== 'spike' &&
            prev.kind !== 'tip' &&
            prev.kind !== 'block' &&
            (e.kind === 'pass' || e.kind === 'dig') &&
            e.note !== 'Shanked'
          )
            // a free ball: one the other team sent over without attacking it
            pendingShape = { kind: 'free', side: e.side, speed: inSpeed, grade: e.grade ?? '', at: { x: e.a.pos.x, z: e.a.pos.z } };
          if (e.kind === 'spike' || e.kind === 'tip') attack = { side: e.side };
        };
        const onOutcome = (o: Outcome) => {
          if (reception) {
            add(recv, reception.bucket, 'error');
            if (reception.perfect) add(recvPerfect, reception.bucket, 'error');
          }
          reception = null;
          if (dig) add(digs, dig.bucket, 'lost');
          dig = null;
          if (attack) {
            if (o.winner === attack.side) attacks.kill++;
            else attacks.error++;
            attack = null;
          }
          // an ace: the serve was the last touch
          if (last?.kind === 'serve' && serve) add(recv, bucketOf(serve.kind, serve.kmh), o.winner === serve.side ? 'ace' : 'serveErr');
          serve = null;
        };
        const g = headlessGame('rally', 'L', seed, {
          autoUser: true,
          watch: {
            contact: (ev: ContactEvent) =>
              onTouch({
                kind: ev.kind,
                side: ev.athlete.side,
                a: ev.athlete,
                note: ev.note,
                grade: ev.grade,
                serve: ev.serve,
                speed: ev.speed,
              }),
            aiContact: (a, kind, speed) => onTouch({ kind, side: a.side, a, speed }),
            outcome: onOutcome,
          },
        });
        const { sim } = g;
        const frames = SECONDS * 60;
        for (let f = 0; f < frames; f++) {
          g.frame(undefined, () => {
            if (pendingShape) {
              const p = pendingShape;
              pendingShape = null;
              const pred = sim.ball.ensurePrediction(sim.env);
              const ap = pred.apex();
              const t = pred.descendThrough(2.35, sim.simTime);
              const at = { x: 0, y: 0, z: 0 };
              if (t > 0) pred.posAt(t, at);
              const off = t > 0 ? at.z * p.side : NaN;
              const zone = t < 0 ? 'out' : off < 0 ? 'over' : passZone(at, p.side) === 'tight' ? 'in' : passZone(at, p.side);
              if (p.kind === 'free') freeShape.push({ apex: ap.y, off, x: at.x * p.side, grade: p.grade, zone });
              else if (p.kind === 'pass') {
                if (reception && reception.zone === 'pending') reception.zone = zone;
                passShape.push({ kind: serve ? bucketOf(serve.kind, serve.kmh) : '?', apex: ap.y, off, x: at.x * p.side, grade: p.grade });
              } else {
                if (dig) dig.zone = zone;
                digShape.push({
                  speed: p.speed,
                  apex: ap.y,
                  off,
                  x: at.x * p.side,
                  dx: Math.hypot(at.x - p.at.x, at.z - p.at.z),
                  grade: p.grade,
                });
              }
            }
            inSpeed = sim.ball.speed();
          });
        }
      }
    } finally {
      ServerBrain.prototype.serve = real;
    }
    const pct = (o: Record<string, number>) => {
      const n = Object.values(o).reduce((a, b) => a + b, 0);
      const k = ['in', 'semi', 'out', 'over', 'error', 'ace'];
      return `n=${String(n).padStart(4)}  ` + k.map((x) => `${x} ${(((o[x] ?? 0) / n) * 100).toFixed(0).padStart(3)}%`).join('  ');
    };
    const pctD = (o: Record<string, number>) => {
      const n = Object.values(o).reduce((a, b) => a + b, 0);
      return (
        `n=${String(n).padStart(4)}  ` +
        ['set', 'kept', 'over', 'lost'].map((x) => `${x} ${(((o[x] ?? 0) / n) * 100).toFixed(0).padStart(3)}%`).join('  ')
      );
    };
    const lines: string[] = [
      `rallies ${rallies}  seeds ${SEEDS.join(',')}  ${SECONDS}s each  serves ${MIX ? 'mix' : 'game'}`,
      '',
      'Receptions (zone where the setter takes it):',
    ];
    const kinds: Record<string, Record<string, number>> = {};
    for (const b of Object.keys(recv).sort()) {
      lines.push(`  ${b.padEnd(18)} ${pct(recv[b])}`);
      const k = b.split(' ')[0];
      kinds[k] ??= {};
      for (const [z, n] of Object.entries(recv[b])) kinds[k][z] = (kinds[k][z] ?? 0) + n;
    }
    lines.push('', 'By serve kind:');
    for (const k of Object.keys(kinds)) lines.push(`  ${k.padEnd(18)} ${pct(kinds[k])}`);
    lines.push('', 'Digs by attack speed at the defender (m/s): next touch');
    for (const b of Object.keys(digs).sort()) lines.push(`  ${b.padEnd(8)} ${pctD(digs[b])}`);
    const na = attacks.kill + attacks.kept + attacks.error;
    lines.push(
      '',
      `Attacks: kill ${((attacks.kill / na) * 100).toFixed(1)}%  kept in play ${((attacks.kept / na) * 100).toFixed(1)}%  error/stuffed ${((attacks.error / na) * 100).toFixed(1)}%  (n=${na}, covered ${attacks.covered})`,
    );
    const stat = (xs: number[]) => {
      const v = xs.filter(Number.isFinite).sort((a, b) => a - b);
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
      return `mean ${m.toFixed(2)} sd ${sd.toFixed(2)} p10 ${v[Math.floor(v.length * 0.1)]?.toFixed(2)} p90 ${v[Math.floor(v.length * 0.9)]?.toFixed(2)}`;
    };
    lines.push('', 'Pass shape (Perfect grade):');
    for (const k of ['float', 'jumpFloat', 'jump']) {
      const ps = passShape.filter((p) => p.kind.startsWith(k + ' ') && p.grade === 'Perfect');
      if (!ps.length) continue;
      lines.push(
        `  ${k} n=${ps.length} apex ${stat(ps.map((p) => p.apex))} | off ${stat(ps.map((p) => p.off))} | x ${stat(ps.map((p) => p.x))}`,
      );
    }
    lines.push('Dig shape (not shanked):');
    for (const [lo, hi] of [
      [0, 12],
      [12, 20],
      [20, 99],
    ]) {
      const ds = digShape.filter((d) => d.speed >= lo && d.speed < hi);
      if (!ds.length) continue;
      lines.push(
        `  ${lo}-${hi} m/s n=${ds.length} apex ${stat(ds.map((d) => d.apex))} | off ${stat(ds.map((d) => d.off))} | from digger ${stat(ds.map((d) => d.dx))}`,
      );
    }
    const out = lines.join('\n');
    if (process.env.PROBE_JSON)
      writeFileSync(
        process.env.PROBE_JSON,
        JSON.stringify({ rallies, recv, recvPerfect, digs, attacks, passShape, digShape, freeShape, arrivals, grades }),
      );
    console.log(out);
    if (process.env.PROBE_OUT) writeFileSync(process.env.PROBE_OUT, out + '\n');
  }, 3_600_000);
});
