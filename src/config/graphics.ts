// What the picture is made of, section by section, and the graphics levels that fill the sections in. Owner: the app.
//
// What each section controls:
//
// `GRAPHICS_SECTIONS`: The sections of the picture a player sets (Settings, Graphics, Advanced), and what
// each choice draws
//
// `GRAPHICS_PRESETS`: The graphics levels: the choice each makes in every section
//
// `QUALITY`: What every level shares: MSAA, and the most pixels any of them draws
//
// `FPS_LIMITS`: How many frames are drawn
//
// `FRAME_PACE`: How the frame rate limit finds the screen's own rate

/**
 * How a surface takes the light. `full`: every light, the sheen and the surroundings, at every pixel.
 * `plain`: the same light and colours at every pixel, no sheen. `flat`: the light is worked out at the
 * corners of the triangles and only blended in between, and the shadow has a plain edge.
 */
export type Surface = 'full' | 'plain' | 'flat';

/** everything about how the picture is drawn that a player can change: one choice in each section makes one */
export interface Picture {
  /** the most screen pixels per CSS pixel (never more than the screen has): a phone's screen has 3 */
  pixelRatio: number;
  /** the stands, the walls, the boards and what dresses the venue */
  venueSurface: Surface;
  /** the chairs under a full crowd, which hides nearly all of them (stands with empty rows always show theirs) */
  seats: boolean;
  /** what only dresses the venue: palms, parasols, flags, banners, screens, the scoreboard */
  props: boolean;
  /** `fans`: each one a figure that sways and jumps. `painted`: rows of them in one picture, which stand still */
  crowd: 'fans' | 'painted';
  floorSurface: Surface;
  /** the boards of a wooden floor and the grit of a painted one; without them each part of the floor is their one average colour */
  boards: boolean;
  /** the floor mirror's image, as a share of the picture's size (0: no floor mirror) */
  mirror: number;
  bodySurface: Surface;
  /** how finely a body is sculpted, as a share of its full rows and columns (1 is about 13,200 triangles) */
  bodyDetail: number;
  /** the key light's shadow map (texels a side) */
  shadowMap: number;
  /** the glow round what is brighter than white */
  bloom: boolean;
}

type Section<Id extends string, Key extends keyof Picture> = {
  label: string;
  /** cheapest first */
  options: Record<Id, { label: string; draws: Pick<Picture, Key> }>;
};

type Detail = 'veryLow' | 'low' | 'medium' | 'high';

/**
 * The sections of the picture. Each choice in a section draws something different, so a section has no
 * Very high where that would look the same as High.
 *
 * A lower choice draws the same things in a simpler way, at the same sharpness, and only the resolution
 * makes the picture softer (owner, 2026-12-27: "without like making the graphics just overall more
 * blurry"). Turned down: levels that drew fewer pixels (0.6 of a screen pixel at Very low), so the lines
 * and the ball went soft on the machines that needed the help.
 *
 * What the sections save, measured on a software renderer against High (the hall, 1152x720 @2x): the floor
 * 21% at Low and 31% at Very low, the venue 15 and 23%, the players 7 and 16%.
 */
export const GRAPHICS_SECTIONS: {
  resolution: Section<'1x' | '1.5x' | 'full', 'pixelRatio'>;
  venue: Section<Detail, 'venueSurface' | 'seats' | 'props' | 'crowd'>;
  floor: Section<Detail, 'floorSurface' | 'boards' | 'mirror'>;
  players: Section<Detail, 'bodySurface' | 'bodyDetail'>;
  effects: Section<'low' | 'high' | 'veryHigh', 'shadowMap' | 'bloom'>;
} = {
  resolution: {
    label: 'Resolution',
    options: {
      '1x': { label: '1x', draws: { pixelRatio: 1 } },
      '1.5x': { label: '1.5x', draws: { pixelRatio: 1.5 } },
      // the screen's own pixels, up to a phone's 3
      full: { label: 'Full', draws: { pixelRatio: 3 } },
    },
  },
  venue: {
    label: 'Venue',
    options: {
      veryLow: { label: 'Very low', draws: { venueSurface: 'flat', seats: false, props: false, crowd: 'painted' } },
      low: { label: 'Low', draws: { venueSurface: 'plain', seats: false, props: false, crowd: 'fans' } },
      medium: { label: 'Medium', draws: { venueSurface: 'plain', seats: false, props: true, crowd: 'fans' } },
      high: { label: 'High', draws: { venueSurface: 'full', seats: true, props: true, crowd: 'fans' } },
    },
  },
  floor: {
    label: 'Floor',
    options: {
      veryLow: { label: 'Very low', draws: { floorSurface: 'flat', boards: false, mirror: 0 } },
      low: { label: 'Low', draws: { floorSurface: 'plain', boards: true, mirror: 0 } },
      medium: { label: 'Medium', draws: { floorSurface: 'plain', boards: true, mirror: 0.35 } },
      high: { label: 'High', draws: { floorSurface: 'full', boards: true, mirror: 0.5 } },
    },
  },
  players: {
    label: 'Players',
    options: {
      veryLow: { label: 'Very low', draws: { bodySurface: 'flat', bodyDetail: 0.2 } },
      low: { label: 'Low', draws: { bodySurface: 'flat', bodyDetail: 0.35 } },
      medium: { label: 'Medium', draws: { bodySurface: 'plain', bodyDetail: 1 } },
      high: { label: 'High', draws: { bodySurface: 'full', bodyDetail: 1 } },
    },
  },
  effects: {
    label: 'Shadows and glow',
    options: {
      low: { label: 'Low', draws: { shadowMap: 1024, bloom: false } },
      high: { label: 'High', draws: { shadowMap: 2048, bloom: true } },
      veryHigh: { label: 'Very high', draws: { shadowMap: 4096, bloom: true } },
    },
  },
};

export type GraphicsSection = keyof typeof GRAPHICS_SECTIONS;

export const GRAPHICS_SECTION_IDS = Object.keys(GRAPHICS_SECTIONS) as GraphicsSection[];

/** the Graphics setting: the player's choice in every section */
export type GraphicsPicks = { [S in GraphicsSection]: keyof (typeof GRAPHICS_SECTIONS)[S]['options'] };

/** the graphics levels, cheapest first (Settings, Graphics) */
export const GRAPHICS_LEVEL_IDS = ['veryLow', 'low', 'medium', 'high', 'veryHigh'] as const;

export type GraphicsLevel = (typeof GRAPHICS_LEVEL_IDS)[number];

export const GRAPHICS_LEVEL_LABELS: Record<GraphicsLevel, string> = {
  veryLow: 'Very low',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  veryHigh: 'Very high',
};

/**
 * The graphics levels. A level is only a preset: picking one fills in every section, and picks that match
 * none are Custom. Nothing but the picks is stored, so the level and the sections cannot disagree.
 *
 * Turned down (owner, 2026-12-27: "the user should just manually select it like any other games"): Auto, which
 * watched the frame rate and moved between the levels by itself. The cost: a device too slow for the
 * default stays slow until its player picks a lower level.
 *
 * Every level but Very high draws 1.5 screen pixels per CSS pixel. An M2 Max draws High in 2.5 ms, Medium in
 * 2.25, Low in 1.5 and Very low in 1.4.
 */
export const GRAPHICS_PRESETS: Record<GraphicsLevel, GraphicsPicks> = {
  veryLow: { resolution: '1.5x', venue: 'veryLow', floor: 'veryLow', players: 'veryLow', effects: 'low' },
  low: { resolution: '1.5x', venue: 'low', floor: 'low', players: 'low', effects: 'low' },
  medium: { resolution: '1.5x', venue: 'medium', floor: 'medium', players: 'medium', effects: 'high' },
  high: { resolution: '1.5x', venue: 'high', floor: 'high', players: 'high', effects: 'high' },
  veryHigh: { resolution: 'full', venue: 'high', floor: 'high', players: 'high', effects: 'veryHigh' },
};

/** what every level shares */
export const QUALITY = {
  /**
   * MSAA samples on the HDR picture. Not a choice: without it the 5 cm court lines drop out at a distance
   * (at 844x390, Very low to Medium each lost some of the side, attack and centre lines), and a player has
   * to see the lines. It cost 0.6-1.3 ms a frame on those levels.
   */
  msaa: 4,
  /**
   * the most pixels drawn (a 4K frame): a desktop at 2x with a large window would otherwise ask Very high
   * for 5120x2880, about 470 MB of MSAA colour alone; a phone's 3x screen (2532x1170, 2796x1290) is well inside it
   */
  maxPixels: 3840 * 2160,
};

/** the frame rate limits (frames a second) */
export const FPS_LIMITS = { '30': 30, '60': 60, '120': 120, unlimited: Infinity } as const;

export type FpsLimitId = keyof typeof FPS_LIMITS;

export const FPS_LIMIT_IDS: readonly FpsLimitId[] = ['30', '60', '120', 'unlimited'];

/**
 * The frame rate limit draws every nth refresh of the screen, so frames stay evenly spaced (at 144 Hz a
 * limit of 60 draws every second one: 72). The screen's rate is read off the browser's own callbacks.
 */
export const FRAME_PACE = {
  /** how many gaps between callbacks tell the screen's rate: the middle one, as a late callback stretches one gap and shrinks the next */
  gaps: 121,
  /** a gap longer than this (ms) is a stall or a tab in the background, not a refresh */
  longestGapMs: 100,
  /** a screen this share of a refresh short of the limit still counts as reaching it: 59.94 Hz, and a rate measured a few percent off */
  give: 0.15,
  /** two readings this close (share) are the same screen, read again */
  same: 0.03,
};
