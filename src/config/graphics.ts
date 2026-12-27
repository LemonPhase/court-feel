// What the picture is made of at each graphics level, and how Auto picks one. Owner: the app.
//
// What each section controls:
//
// `QUALITY`: The graphics levels (`levels`: how each part of the picture is drawn) and Auto's quality
// governor: its steps, where it starts and how far it climbs, the most pixels any level draws, how
// busy or slow a machine has to be, and for how long, before the picture gets cheaper, how much room
// it needs before it gets richer (in a calm moment only), and how it finds a frame rate a cheaper
// picture cannot raise
//
// `DETAIL_SECTIONS`: The parts of the picture a player can set on their own, and what each is made of
//
// `RESOLUTIONS`, `FPS_LIMITS`: The choices for how sharp the picture is and how many frames are drawn
//
// `FRAME_PACE`: How the frame rate limit finds the screen's own rate

/** the graphics levels, cheapest first (Settings, Graphics) */
export const GRAPHICS_LEVEL_IDS = ['veryLow', 'low', 'medium', 'high', 'veryHigh'] as const;

export type GraphicsLevel = (typeof GRAPHICS_LEVEL_IDS)[number];

/** the Graphics setting: a level of its own, or auto (the quality governor picks one) */
export type GraphicsSetting = 'auto' | GraphicsLevel;

export const GRAPHICS_SETTINGS: readonly GraphicsSetting[] = ['auto', ...GRAPHICS_LEVEL_IDS];

/**
 * How a surface takes the light. `full`: every light, the sheen and the surroundings, at every pixel.
 * `plain`: the same light and colours at every pixel, no sheen. `flat`: the light is worked out at the
 * corners of the triangles and only blended in between, and the shadow has a plain edge.
 */
export type Surface = 'full' | 'plain' | 'flat';

/** what one graphics level draws */
export interface QualityLevel {
  label: string;
  /** the most screen pixels per CSS pixel (never more than the screen has): a phone's screen has 3 */
  pixelRatio: number;
  /**
   * MSAA samples on the HDR picture (0: none). Every level keeps 4: without it the 5 cm court lines
   * drop out at a distance (at 844x390, Very low to Medium each lost some of the side, attack and
   * centre lines), and a player has to see the lines. It cost 0.6-1.3 ms a frame on those levels.
   */
  msaa: number;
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

/** how sharp the picture is, as screen pixels per CSS pixel (`full`: the screen's own, up to a phone's 3) */
export const RESOLUTIONS = {
  '1x': { label: '1x', pixelRatio: 1 },
  '1.5x': { label: '1.5x', pixelRatio: 1.5 },
  full: { label: 'Full', pixelRatio: 3 },
} as const;

export type ResolutionId = keyof typeof RESOLUTIONS;

export const RESOLUTION_IDS = Object.keys(RESOLUTIONS) as ResolutionId[];

/** the parts of the picture with a level of their own */
export type DetailSection = 'venue' | 'floor' | 'players' | 'effects';

/** what the player set on its own: the resolution, or a part's level. What is absent goes with the Graphics setting */
export type DetailPicks = { resolution?: ResolutionId } & Partial<Record<DetailSection, GraphicsLevel>>;

/**
 * The parts of the picture a player can set on their own (Settings, Graphics, Advanced): what each takes
 * from its level's row, and the levels it offers (Very high draws the same venue, floor and players as High).
 */
export const DETAIL_SECTIONS: Record<DetailSection, { label: string; keys: (keyof QualityLevel)[]; levels: readonly GraphicsLevel[] }> = {
  venue: { label: 'Venue', keys: ['venueSurface', 'seats', 'props', 'crowd'], levels: ['veryLow', 'low', 'medium', 'high'] },
  floor: { label: 'Floor', keys: ['floorSurface', 'boards', 'mirror'], levels: ['veryLow', 'low', 'medium', 'high'] },
  players: { label: 'Players', keys: ['bodySurface', 'bodyDetail'], levels: ['veryLow', 'low', 'medium', 'high'] },
  effects: { label: 'Shadows and glow', keys: ['shadowMap', 'bloom'], levels: ['low', 'high', 'veryHigh'] },
};

export const DETAIL_SECTION_IDS = Object.keys(DETAIL_SECTIONS) as DetailSection[];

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

/**
 * Graphics. Each level is a row; the Graphics setting picks one, or Auto lets the quality governor
 * (src/app/quality.ts) pick: the picture gets cheaper when the machine cannot keep up, so the play
 * never slows, and richer again when it can. None of it touches the play.
 *
 * A lower level draws the same things in a simpler way, at the same sharpness (owner, 2026-12-27:
 * "without like making the graphics just overall more blurry"). Turned down: the levels as they were,
 * which drew fewer pixels (0.6 of a screen pixel at Very low), so the lines and the ball went soft on
 * the machines that needed the help. Only Auto's last step, under Very low, draws fewer.
 *
 * Auto keeps the graphics card between `room` and `busy` of the time a frame has at the frame rate asked
 * for (the owner's 70 to 90%), so a strong machine has the richest picture without running flat out. Its
 * share of a frame is measured (src/app/loadMeter.ts) over windows of `window` s. Over `busy`, or under
 * `slowFps`, for `slowWindows` windows in a row steps down a level, in a calm moment (a menu, the pause,
 * a replay, a dead ball), because a new level's surfaces are made ready in the frame they are first
 * drawn. A picture that is slow in play, not only busy, waits for one no longer than `slowInPlay`
 * windows. Under `room` and at `fastFps` or more for `upWindows` windows (40 s) it steps up, only in a
 * calm moment. Between `room` and `busy` a window counts for only `roomless` of one: a card with little to
 * do slows its clock to save power, and then looks busier than it is, so now and then the richer picture is
 * tried all the same. After a step up it waits `probeCooldown` s, and its first window must hold the frame rate
 * it had (`minGain` of it, counted up to `fastFps`, so a 120 Hz phone at 80 fps keeps the sharper
 * picture) and not be over `busy`, or it steps back at once. A step up that fails, or is slow again
 * within `upFail` windows, doubles the wait before the next try, up to `upMaxWindows` (320 s), so a
 * machine on the edge between two levels does not flicker. That is the cost of trying: on a device that
 * runs High but not Very high, about 3 s of slow frames every 5 minutes, in a calm moment.
 *
 * `slowFps` and `fastFps` are for 60 frames a second, and go down with a lower limit or a slower screen.
 * Asked for more than 60, a busy card costs detail only down to `fastFloor`: past that the frame rate
 * gives way instead (a slow laptop set to Unlimited would otherwise play at Very low for frames nobody
 * needs).
 *
 * A step down that gains under `minGain` of the frame rate did not help (the screen is capped, say a
 * phone's low power mode at 30 fps, or the processor is the limit): the picture goes back up, and that
 * frame rate is the cap. Under a cap only `capBand` under it is slow, a window that holds it (half of
 * `capBand` under it) counts as fast, so a capped device still climbs back after a slow moment, and
 * `capBand` over it in play clears it (not in a menu, which can run faster than play where the processor
 * is the limit).
 *
 * Auto starts at `autoTop` on every device (a phone too: it is the level phones had before there was
 * a setting) and climbs as far as `autoCeiling`. Past `autoTop` only with no cap: a capped phone is
 * saving power or shedding heat, and Very high draws a phone's own pixels, about 2.5 times High's
 * work (measured on a laptop, 30.5 ms against 12.4 ms a frame at 844x390 @3x). Turned down: never
 * climbing past `autoTop` (the PR's first version); a phone that runs its own pixels at 60 fps then
 * never showed them, and the calm-moment rule removes the cost to the play that kept it out. A lost
 * graphics context while Auto is above `autoTop` keeps Auto at `autoTop` on that browser from then
 * on (the context loss is the browser running out of graphics memory).
 *
 * No level draws a buffer over `maxPixels` (a 4K frame, 3840x2160): a desktop at 2x with a large
 * window would otherwise ask Very high for 5120x2880, about 470 MB of MSAA colour alone; a phone's
 * 3x screen (2532x1170, 2796x1290) is well inside it. No step for `startCooldown` s after the game
 * starts (loading costs frames), nor `changeCooldown` s after a step down (the change itself costs
 * frames). Tuned on a laptop with integrated graphics.
 *
 * What the parts save, measured on a software renderer against High (the hall, 1152x720 @2x): the floor
 * 21% at Low and 31% at Very low, the venue 15 and 23%, the players 7 and 16%. An M2 Max draws High in
 * 2.5 ms, Medium in 2.25, Low in 1.5 and Very low in 1.4.
 */
export const QUALITY: {
  levels: Record<GraphicsLevel, QualityLevel>;
  autoSteps: readonly { level: GraphicsLevel; resolution?: ResolutionId }[];
  autoTop: GraphicsLevel;
  autoCeiling: GraphicsLevel;
  maxPixels: number;
  window: number;
  busy: number;
  room: number;
  roomless: number;
  fastFloor: GraphicsLevel;
  slowFps: number;
  slowWindows: number;
  slowInPlay: number;
  fastFps: number;
  upWindows: number;
  upMaxWindows: number;
  upFail: number;
  minGain: number;
  capBand: number;
  startCooldown: number;
  changeCooldown: number;
  probeCooldown: number;
} = {
  levels: {
    veryLow: {
      label: 'Very low',
      pixelRatio: 1.5,
      msaa: 4,
      venueSurface: 'flat',
      seats: false,
      props: false,
      crowd: 'painted',
      floorSurface: 'flat',
      boards: false,
      mirror: 0,
      bodySurface: 'flat',
      bodyDetail: 0.2,
      shadowMap: 1024,
      bloom: false,
    },
    low: {
      label: 'Low',
      pixelRatio: 1.5,
      msaa: 4,
      venueSurface: 'plain',
      seats: false,
      props: false,
      crowd: 'fans',
      floorSurface: 'plain',
      boards: true,
      mirror: 0,
      bodySurface: 'flat',
      bodyDetail: 0.35,
      shadowMap: 1024,
      bloom: false,
    },
    medium: {
      label: 'Medium',
      pixelRatio: 1.5,
      msaa: 4,
      venueSurface: 'plain',
      seats: false,
      props: true,
      crowd: 'fans',
      floorSurface: 'plain',
      boards: true,
      mirror: 0.35,
      bodySurface: 'plain',
      bodyDetail: 1,
      shadowMap: 2048,
      bloom: true,
    },
    high: {
      label: 'High',
      pixelRatio: 1.5,
      msaa: 4,
      venueSurface: 'full',
      seats: true,
      props: true,
      crowd: 'fans',
      floorSurface: 'full',
      boards: true,
      mirror: 0.5,
      bodySurface: 'full',
      bodyDetail: 1,
      shadowMap: 2048,
      bloom: true,
    },
    veryHigh: {
      label: 'Very high',
      pixelRatio: 3,
      msaa: 4,
      venueSurface: 'full',
      seats: true,
      props: true,
      crowd: 'fans',
      floorSurface: 'full',
      boards: true,
      mirror: 0.5,
      bodySurface: 'full',
      bodyDetail: 1,
      shadowMap: 4096,
      bloom: true,
    },
  },
  autoSteps: [
    { level: 'veryLow', resolution: '1x' },
    { level: 'veryLow' },
    { level: 'low' },
    { level: 'medium' },
    { level: 'high' },
    { level: 'veryHigh' },
  ],
  autoTop: 'high',
  autoCeiling: 'veryHigh',
  maxPixels: 3840 * 2160,
  window: 2,
  busy: 0.9,
  room: 0.7,
  roomless: 1 / 3,
  fastFloor: 'medium',
  slowFps: 50,
  slowWindows: 2,
  slowInPlay: 5,
  fastFps: 57,
  upWindows: 20,
  upMaxWindows: 160,
  upFail: 5,
  minGain: 0.1,
  capBand: 0.15,
  startCooldown: 3,
  changeCooldown: 4,
  probeCooldown: 1,
};

/**
 * How the share of a frame the graphics card needs is read (src/app/loadMeter.ts). Chrome and Edge report
 * the card's own time. Elsewhere (Firefox, Safari, most phones) the game waits for the card to finish and
 * times that, which holds the page up while it waits: only in a calm moment, never in a replay (it would judder),
 * and once there are enough readings only now and then.
 */
export const LOAD_METER = {
  /** one frame in this many is timed: a reading costs a little itself */
  every: 4,
  /** ...and where the page has to wait for the card, one in this many once there are enough readings: about one a second */
  seldom: 60,
  /** the last readings kept, and the fewest that say anything */
  keep: 32,
  least: 8,
  /** the card's answers waited for at once: one that falls behind is not asked for more */
  waiting: 8,
};
