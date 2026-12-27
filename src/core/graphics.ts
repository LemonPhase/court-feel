import {
  GRAPHICS_LEVEL_IDS,
  GRAPHICS_PRESETS,
  GRAPHICS_SECTION_IDS,
  GRAPHICS_SECTIONS,
  QUALITY,
  type GraphicsLevel,
  type GraphicsPicks,
  type Picture,
} from '../config';

/** what a choice in every section draws */
export function pictureOf(picks: GraphicsPicks): Picture {
  const { resolution, venue, floor, players, effects } = GRAPHICS_SECTIONS;
  return {
    ...resolution.options[picks.resolution].draws,
    ...venue.options[picks.venue].draws,
    ...floor.options[picks.floor].draws,
    ...players.options[picks.players].draws,
    ...effects.options[picks.effects].draws,
  };
}

/** the graphics level these picks are, or custom when they are none of them */
export function presetOf(picks: GraphicsPicks): GraphicsLevel | 'custom' {
  return GRAPHICS_LEVEL_IDS.find((id) => GRAPHICS_SECTION_IDS.every((s) => GRAPHICS_PRESETS[id][s] === picks[s])) ?? 'custom';
}

/**
 * The pixel ratio to draw a `w` x `h` CSS-pixel view at: the picture's, never more than the
 * screen's own `dpr`, and never a drawing buffer over `QUALITY.maxPixels`.
 */
export function pixelRatioFor(q: Picture, dpr: number, w: number, h: number): number {
  const ratio = Math.min(dpr || 1, q.pixelRatio);
  const area = Math.max(1, w * h);
  return Math.min(ratio, Math.sqrt(QUALITY.maxPixels / area));
}
