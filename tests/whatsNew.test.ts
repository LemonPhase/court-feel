import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { compareVersions, NOTES_BEGIN_AFTER, RELEASES, releasesToShow, releasesUpTo, type Release } from '../src/ui/whatsNew';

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

describe("What's new: the notes as written", () => {
  it('are newest first, one entry per version, each an x.y.z', () => {
    for (const r of RELEASES) expect(r.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (let i = 1; i < RELEASES.length; i++) expect(compareVersions(RELEASES[i - 1].version, RELEASES[i].version)).toBeGreaterThan(0);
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
    if (compareVersions(pkg.version, NOTES_BEGIN_AFTER) <= 0) return;
    expect(RELEASES.map((r) => r.version)).toContain(pkg.version);
  });
});
