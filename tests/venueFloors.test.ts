import { describe, expect, it } from 'vitest';
import { VENUE_IDS, VENUES } from '../src/config';
import { floorPaint, floorsToPaintAhead } from '../src/world/textures';

// Building a venue paints its floor (the maple boards, or the grit of a painted court), and that painting is
// most of the time a first visit takes. While the start screen's venue list is open, the floors the other
// venues need are painted ahead, so picking one costs no more than going back to one. These hold which.

describe('the floors the venue list paints ahead', () => {
  it('each venue needs the floor its look says: boards indoors on wood, grit on a painted court, nothing on a laid one', () => {
    expect(floorPaint(VENUES.hall.floor)).toEqual({ kind: 'wood' });
    expect(floorPaint(VENUES.afterhours.floor)).toEqual({ kind: 'wood' });
    expect(floorPaint(VENUES.seaside.floor)).toEqual({ kind: 'grit', strength: VENUES.seaside.floor.grain });
    expect(floorPaint(VENUES.rooftop.floor)).toEqual({ kind: 'grit', strength: VENUES.rooftop.floor.grain });
    // the games arena's laid court is one even colour: nothing is painted for it
    expect(floorPaint(VENUES.games.floor)).toBeNull();
  });

  it('from the club hall: the two painted courts, and not the boards the hall already stands on', () => {
    expect(floorsToPaintAhead('hall')).toEqual([
      { kind: 'grit', strength: VENUES.seaside.floor.grain },
      { kind: 'grit', strength: VENUES.rooftop.floor.grain },
    ]);
  });

  it('from the seaside: the boards once (the hall and the gym share them) and the rooftop, not its own grit', () => {
    expect(floorsToPaintAhead('seaside')).toEqual([{ kind: 'wood' }, { kind: 'grit', strength: VENUES.rooftop.floor.grain }]);
  });

  it('from any venue, every floor another venue needs is on the list once, and its own never is', () => {
    for (const here of VENUE_IDS) {
      const ahead = floorsToPaintAhead(here);
      const keys = ahead.map((p) => JSON.stringify(p));
      expect(new Set(keys).size, here).toBe(keys.length);
      const own = floorPaint(VENUES[here].floor);
      if (own) expect(keys, here).not.toContain(JSON.stringify(own));
      for (const id of VENUE_IDS) {
        const need = floorPaint(VENUES[id].floor);
        if (need && JSON.stringify(need) !== JSON.stringify(own)) expect(keys, `${here} -> ${id}`).toContain(JSON.stringify(need));
      }
    }
  });
});
