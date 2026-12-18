import { BEST_OF, POSITIONS, type PositionId } from '../config';
import type { Grade } from '../game/athlete';
import { GRADES, reviewOf, SKILLS, type MatchReport, type MatchStats, type Skill } from '../game/matchStats';
import type { ModeId } from '../game/modes/mode';
import { MATCH_LENGTHS } from './drillInfo';

/**
 * The end of a match, as the screen says it: who won and by what, the player's own numbers by
 * what they played, the timing of every touch, and one thing to work on next. Words and numbers
 * only (`matchEndView`), and the elements that show them (`matchEndSide`). The buttons are the
 * pause panel's (src/ui/menu.ts), which is the dialog this is shown in.
 *
 * Every number is the player's own, counted by `MatchStats` (src/game/matchStats.ts has what each
 * one is). Turned down: a team box score (kills, aces and errors of both sides, side-out share).
 * It says how the match went and not how you played, and the player is one of six.
 */

/** one skill's numbers: a big one with what it counts, and a line of the rest */
export interface EndTile {
  title: string;
  /** the number to read first ('': the skill was never tried, and `unit` says so) */
  big: string;
  unit: string;
  small: string;
}

export interface EndView {
  /** 'Match over · Best of 3' */
  label: string;
  title: 'YOU WIN' | 'THEY WIN';
  won: boolean;
  /** sets won and lost, the player's first. A one-set match: the points of the set. */
  score: string;
  /** each set's points, the player's first, and who took it (none for a one-set match: `score` is it) */
  sets: { text: string; won: boolean }[];
  /** the position the numbers are of */
  position: string;
  tiles: EndTile[];
  /** every graded touch of the match by grade, in the order of `GRADES` */
  timing: { total: number; parts: { grade: Grade; n: number }[] };
  /** the one line about what to practise, and the drill that trains it (null: there is none to offer) */
  next: { lead: string; text: string; drill: ModeId | null; button: string };
}

type TileId = 'attack' | 'pass' | 'serve' | 'block' | 'dig' | 'set';

/**
 * The tiles of each position, the most its own first. Four at most, and only what the position
 * does in a match: the outsides pass serve with the libero and the opposite and the middle do not
 * (`PASSERS`), so those two see their digs in the place of the pass. The setter's set takes the
 * place of the attack (a dump is said on the set's tile). The libero neither serves, attacks nor
 * blocks: two tiles.
 */
const TILES: Record<PositionId, readonly TileId[]> = {
  OH: ['attack', 'pass', 'serve', 'block'],
  OPP: ['attack', 'serve', 'block', 'dig'],
  MB: ['attack', 'serve', 'block', 'dig'],
  S: ['set', 'serve', 'block', 'dig'],
  L: ['pass', 'dig'],
};

/** metres a second to the HUD's km/h */
const KMH = 3.6;

/** "1 kill", "3 kills", "1 touch", "5 touches" */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const word = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);
const line = (...parts: (string | false)[]) => parts.filter(Boolean).join(' · ');
const fastest = (mps: number) => mps > 0 && `fastest ${Math.round(mps * KMH)} km/h`;
const none = (title: string): EndTile => ({ title, big: '', unit: 'none this match', small: '' });

/**
 * A pass's rating in words, 0 to 3 (`ratePass`): on the setter's spot, near enough for every
 * option, playable only (the setter leaves the net for it), and not playable (wide, or over).
 */
const PASS_WORDS = ['unplayable', 'out of system', 'good', 'on the setter'] as const;

const TILE: Record<TileId, (s: MatchStats) => EndTile> = {
  attack: ({ attack: a }) =>
    a.swings === 0
      ? none('Attack')
      : {
          title: 'Attack',
          big: String(a.kills),
          unit: `${word(a.kills, 'kill')} from ${count(a.swings, 'swing')}`,
          small: line(count(a.errors, 'error'), `${a.blocked} blocked`, fastest(a.fastest)),
        },
  pass: ({ pass: { ratings } }) => {
    if (!ratings.length) return none('Pass');
    const of = (rating: number) => ratings.filter((r) => r === rating).length;
    return {
      title: 'Pass',
      big: (ratings.reduce((sum, r) => sum + r, 0) / ratings.length).toFixed(1),
      unit: `of 3, over ${count(ratings.length, 'pass', 'passes')}`,
      small: line(...[3, 2, 1, 0].map((r) => `${of(r)} ${PASS_WORDS[r]}`)),
    };
  },
  serve: ({ serve: s }) =>
    s.serves === 0
      ? none('Serve')
      : {
          title: 'Serve',
          big: String(s.aces),
          unit: `${word(s.aces, 'ace')} from ${count(s.serves, 'serve')}`,
          small: line(count(s.errors, 'error'), fastest(s.fastest)),
        },
  block: ({ block: b }) =>
    b.touches === 0
      ? none('Block')
      : {
          title: 'Block',
          big: String(b.stuffs),
          unit: `${word(b.stuffs, 'stuff')} from ${count(b.touches, 'touch', 'touches')}`,
          small: line(`${b.touches - b.stuffs - b.lost} kept the ball in play`, `${b.lost} lost off your hands`),
        },
  dig: ({ dig: d }) =>
    d.digs === 0
      ? none('Dig')
      : {
          title: 'Dig',
          big: String(d.digs - d.lost),
          unit: `kept in play from ${count(d.digs, 'dig')}`,
          small: `${d.lost} not played on after you`,
        },
  set: ({ set: s, attack: a }) =>
    s.sets === 0
      ? none('Set')
      : {
          title: 'Set',
          big: String(s.green),
          unit: `GREEN from ${count(s.sets, 'set')}`,
          small: line(
            `${count(s.kills, 'kill')} off your sets`,
            count(s.lifts, 'lift'),
            // the setter has no attack tile: the dumps and the swings are said here
            a.swings > 0 && `${count(a.swings, 'attack')} of your own, ${count(a.kills, 'kill')}`,
          ),
        },
};

/** each timed skill as the line names it, and the drill that trains it */
const SKILL_COPY: Record<Skill, { doing: string; drill: ModeId }> = {
  attack: { doing: 'attacking', drill: 'spike' },
  pass: { doing: 'passing', drill: 'receive' },
  serve: { doing: 'serving', drill: 'serve' },
  set: { doing: 'setting', drill: 'setter' },
  block: { doing: 'blocking', drill: 'block' },
};
const OFF_WORDS = { Early: 'early', Late: 'late', Miss: 'a miss' } as const;

function nextOf(stats: MatchStats): EndView['next'] {
  const review = reviewOf(stats.timing);
  if (review.say === 'none')
    return { lead: '', text: 'Too few touches in any one skill to say what to work on next.', drill: null, button: '' };
  const { doing, drill } = SKILL_COPY[review.skill];
  if (review.say === 'best')
    return { lead: 'Went best:', text: `${doing}. ${review.clean} of ${review.n} were a Perfect or a Good.`, drill: null, button: '' };
  const how = stats.timing[review.skill][review.most];
  const which = how === review.off ? `${OFF_WORDS[review.most]} every time` : `${OFF_WORDS[review.most]} on ${how} of those`;
  return {
    lead: 'Work on next:',
    text: `${doing}. Your timing was off on ${review.off} of ${review.n}, ${which}.`,
    drill,
    button: `Practise ${doing}`,
  };
}

/** what the end screen says of a match that is over */
export function matchEndView(r: MatchReport): EndView {
  const won = r.winner === 1;
  const sets = r.sets.map((s) => ({ text: `${s.home} : ${s.away}`, won: s.home > s.away }));
  const one = r.bestOf === 1;
  const parts = GRADES.map((grade) => ({ grade, n: SKILLS.reduce((n, skill) => n + r.stats.timing[skill][grade], 0) }));
  return {
    label: `Match over · ${MATCH_LENGTHS[BEST_OF.indexOf(r.bestOf)]}`,
    title: won ? 'YOU WIN' : 'THEY WIN',
    won,
    score: one && sets.length ? sets[0].text : `${r.setsHome} : ${r.setsAway}`,
    sets: one ? [] : sets,
    position: POSITIONS[r.position].name,
    tiles: TILES[r.position].map((id) => TILE[id](r.stats)),
    timing: { total: parts.reduce((n, p) => n + p.n, 0), parts },
    next: nextOf(r.stats),
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/**
 * The right side of the end screen: the tiles, the timing bar and the line about what to
 * practise. `practise` is the drill's button when there is a drill to offer: whoever shows the
 * screen says what a press does.
 *
 * The bar's segments are told apart by a word and a count under it, not by colour alone.
 */
export function matchEndSide(v: EndView): { nodes: HTMLElement[]; practise: HTMLButtonElement | null } {
  const head = el('h2', 'eyebrow end-who', `Your match · ${v.position}`);
  const tiles = el('div', 'end-tiles');
  for (const t of v.tiles) {
    const tile = el('div', 'end-tile');
    const top = el('div', 'end-top');
    if (t.big) top.append(el('span', 'end-big', t.big));
    top.append(el('span', 'end-unit', t.unit));
    tile.append(el('div', 'eyebrow', t.title), top);
    if (t.small) tile.append(el('div', 'end-small', t.small));
    tiles.append(tile);
  }

  const timing = el('div', 'end-timing');
  timing.append(el('div', 'eyebrow', `Your timing · ${v.timing.total} ${v.timing.total === 1 ? 'touch' : 'touches'}`));
  const bar = el('div', 'end-bar');
  // the legend under it says the same in words: the bar itself is a picture of it
  bar.setAttribute('aria-hidden', 'true');
  const legend = el('ul', 'end-legend');
  for (const p of v.timing.parts) {
    const key = p.grade.toLowerCase();
    if (p.n > 0) {
      const seg = el('span', `end-seg t-${key}`);
      seg.style.flexGrow = String(p.n);
      bar.append(seg);
    }
    const item = el('li', '');
    item.append(el('i', `t-${key}`), `${p.grade} `, el('b', '', String(p.n)));
    legend.append(item);
  }
  timing.append(bar, legend);

  const next = el('div', 'end-next');
  const say = el('p', '');
  if (v.next.lead) say.append(el('b', '', v.next.lead), ' ');
  say.append(v.next.text);
  next.append(say);
  let practise: HTMLButtonElement | null = null;
  if (v.next.drill) {
    practise = el('button', 'ghost-btn', v.next.button);
    practise.type = 'button';
    next.append(practise);
  }
  return { nodes: [head, tiles, timing, next], practise };
}
