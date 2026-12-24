import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { compareVersions, RELEASES, releasesToShow, releasesUpTo, whatsNewDue, type NewsState, type Release } from '../src/ui/whatsNew';

const note = (version: string): Release => ({ version, title: `v${version}`, highlights: [{ title: 'x', why: 'y' }] });
/** newest first, as RELEASES is written */
const NOTES = [note('0.5.0'), note('0.4.0'), note('0.3.0')];
const versions = (list: Release[]) => list.map((r) => r.version);

describe("What's new: who sees which notes", () => {
  it('a first visit sees nothing: the lesson comes first, and nothing is new to them', () => {
    expect(releasesToShow(null, '0.4.0', false, NOTES)).toEqual([]);
  });

  it('a player from before the notes began sees only the newest notes up to their build', () => {
    expect(versions(releasesToShow(null, '0.4.0', true, NOTES))).toEqual(['0.4.0']);
  });

  it('a player who skipped versions sees every release since their last visit, newest first', () => {
    expect(versions(releasesToShow('0.2.0', '0.5.0', true, NOTES))).toEqual(['0.5.0', '0.4.0', '0.3.0']);
    expect(versions(releasesToShow('0.3.0', '0.5.0', true, NOTES))).toEqual(['0.5.0', '0.4.0']);
  });

  it('notes being written for a version not yet released never show', () => {
    expect(versions(releasesToShow('0.3.0', '0.4.0', true, NOTES))).toEqual(['0.4.0']);
    expect(releasesToShow(null, '0.2.0', true, NOTES)).toEqual([]);
  });

  it('a player who has seen this version, or went back to an older build, sees nothing', () => {
    expect(releasesToShow('0.4.0', '0.4.0', true, NOTES)).toEqual([]);
    expect(releasesToShow('0.5.0', '0.4.0', true, NOTES)).toEqual([]);
  });

  it('opened again by hand, it shows every release up to the build', () => {
    expect(versions(releasesUpTo('0.4.0', NOTES))).toEqual(['0.4.0', '0.3.0']);
  });

  it('versions compare by number, not as text', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.2.1', '0.3.0')).toBeLessThan(0);
  });
});

/** the start screen asks: what shows, and what was written down (`writes`: false when storage refuses it) */
function due(s: Partial<NewsState>, writes = true) {
  const stored: string[] = [];
  const shown = whatsNewDue(
    { lastSeen: null, build: '0.4.0', played: true, lesson: null, ...s },
    (v) => {
      if (writes) stored.push(v);
      return writes;
    },
    NOTES,
  );
  return { shown: versions(shown), stored };
}

describe("What's new: when the start screen shows it, and what it writes down", () => {
  it('a first visit shows nothing and writes the build down, so the next update shows', () => {
    expect(due({ played: false, lesson: 'new' })).toEqual({ shown: [], stored: ['0.4.0'] });
  });

  it('a returning player sees the new notes, and the build is written down so they show once', () => {
    expect(due({ lastSeen: '0.3.0' })).toEqual({ shown: ['0.4.0'], stored: ['0.4.0'] });
    expect(due({ lastSeen: '0.4.0' })).toEqual({ shown: [], stored: [] });
  });

  it('a player from before the notes who only ever took the lesson has been here: they see the newest notes', () => {
    // the lesson done or skipped, PLAY never pressed (or only drills opened by a link)
    expect(due({ played: false, lesson: null })).toEqual({ shown: ['0.4.0'], stored: ['0.4.0'] });
    // part way through the lesson: they wait for its welcome, and the notes are still to come
    expect(due({ played: false, lesson: 'resume' })).toEqual({ shown: [], stored: [] });
  });

  it('an older build never lowers the version written down', () => {
    expect(due({ lastSeen: '0.5.0' })).toEqual({ shown: [], stored: [] });
  });

  it('a stored value that is not an x.y.z is read as none: it is written over, and the notes still come', () => {
    for (const lastSeen of ['garbage', '', '0.3.0-rc.1', '0.3']) {
      expect(due({ lastSeen }), lastSeen).toEqual({ shown: ['0.4.0'], stored: ['0.4.0'] });
      expect(due({ lastSeen, played: false, lesson: 'new' }), lastSeen).toEqual({ shown: [], stored: ['0.4.0'] });
    }
  });

  it('storage that can be read but not written shows nothing, so the notes never come back on every visit', () => {
    expect(due({ lastSeen: '0.3.0' }, false)).toEqual({ shown: [], stored: [] });
    expect(due({ lastSeen: null }, false)).toEqual({ shown: [], stored: [] });
  });

  it("while the lesson's welcome is up, a player who has been here before waits, and nothing is written", () => {
    expect(due({ lastSeen: '0.3.0', lesson: 'resume' })).toEqual({ shown: [], stored: [] });
    expect(due({ played: true, lesson: 'new' })).toEqual({ shown: [], stored: [] });
  });
});

describe("What's new: the notes as written", () => {
  it('are newest first, one entry per version, each an x.y.z', () => {
    for (const r of RELEASES) expect(r.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (let i = 1; i < RELEASES.length; i++) expect(compareVersions(RELEASES[i - 1].version, RELEASES[i].version)).toBeGreaterThan(0);
  });

  it('go back to the first version, so the whole history opens from the Beta note', () => {
    expect(versions(releasesUpTo('0.3.0'))).toEqual(['0.3.0', '0.2.0', '0.1.0']);
  });

  it('lead with one to three highlights, each saying why it changed', () => {
    for (const r of RELEASES) {
      expect(r.title.length, r.version).toBeGreaterThan(0);
      expect(r.highlights.length, r.version).toBeGreaterThanOrEqual(1);
      expect(r.highlights.length, r.version).toBeLessThanOrEqual(3);
      for (const h of r.highlights) expect(h.why.length, `${r.version}: ${h.title}`).toBeGreaterThan(0);
    }
  });

  it("a released version has its notes: bump package.json's version, write its entry in src/ui/whatsNew.ts", () => {
    expect(RELEASES.map((r) => r.version)).toContain(pkg.version);
  });
});
