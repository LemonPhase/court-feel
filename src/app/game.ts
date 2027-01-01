import * as THREE from 'three';
import {
  ARENA,
  CHARACTER,
  COURT,
  FX,
  DEFAULT_SETTINGS,
  FPS_LIMITS,
  type FpsLimitId,
  GRAPHICS_LEVEL_LABELS,
  MINI_RALLY,
  PLAYER,
  SERVE,
  SIM,
  TIMING,
  TUTORIAL,
  type GraphicsLevel,
  type GraphicsPicks,
  type PositionId,
  type Picture,
  type ServeKind,
  type Settings,
  type VenueId,
} from '../config';
import { Emitter } from '../core/events';
import type { GameEvents } from '../game/gameEvents';
import { Input } from '../core/input';
import { angleLerp, clamp01, damp, lerp, Rng } from '../core/mathx';
import { CameraRig, SteadyEye, type FollowTarget } from '../camera/cameraRig';
import { BODY_LIGHT } from '../character/bodyMaterial';
import { Arena } from '../world/arena';
import { setVenue, VENUE, VENUE_ID } from '../world/venue';
import { REFLECT_LAYER } from '../world/floorReflection';
import { Post } from '../fx/post';
import { Athlete, handSign } from '../game/athlete';
import { bodyStats } from '../game/body';
import { copyIntent, idleIntent, readIntent, readKeys, takeKey, type Intent } from '../game/intent';
import type { Seat } from '../game/seat';
import type { UserController } from '../game/userController';
import { DebugOverlay, type DebugInfo } from '../ui/debug';
import { PerfMonitor } from '../ui/perfMonitor';
import { BallEntity, type TouchKind } from '../game/ballEntity';
import { pastTheNet } from '../game/netLimits';
import { BallView } from '../world/ballView';
import { Simulation } from '../game/simulation';
import type { Snapshot } from '../game/snapshot';
import { snapshotGame } from './gameSnapshot';
import { DebugGizmos } from '../fx/debugGizmos';
import { SceneMarkers } from '../fx/drillMarkers';
import type { BallEnv } from '../physics/ball';
import { AthleteView } from '../character/athleteView';
import { castHitStyle, yourHitStyle } from '../character/hitCast';
import { refereeDeck, Referees } from '../character/referees';
import { makeKit } from '../character/kits';
import type { Kit } from '../character/rig';
import { wheelPlays } from '../game/playbook';
import { aimTargetFromLook, ContactSystem, tossGroove, type ContactEvent, type IdealInfo, type SetPreview } from '../game/contact';
import { SetGuide } from '../fx/setGuide';
import { SetRing } from '../fx/setRing';
import { SetSpot } from '../fx/setSpot';
import { SetBar } from '../ui/setBar';
import { PlayWheel } from '../ui/playWheel';
import type { RouteView } from '../game/routes';
import { RewindBar } from '../ui/rewindBar';
import { SetRadar } from '../ui/setRadar';
import { Judge } from '../game/judge';
import { Hud } from '../ui/hud';
import type { AiHost, Brain } from '../game/brains';
import { kbd } from '../core/kbd';
import { type Mode, type ModeId } from '../game/modes/mode';
import { createMode } from '../game/modes/registry';
import { floorsToPaintAhead, makeRingTexture, paintFloor } from '../world/textures';
import type { UserActions } from '../game/userActions';
import { lessonStore } from './lessonStore';
import { HELD_KEYS, heldKeys, heldMask, onAPhone, type HeldKey } from './heldKeys';
import { Pace } from './pace';
import { handBack, Rewind, type TapeHands, type Watch } from './rewind';
import { FramePacer } from './framePacer';
import { FrameStats } from './frameStats';
import { GpuTimer } from './gpuTimer';
import { pictureOf, pixelRatioFor, presetOf } from '../core/graphics';
import { BlockBot, isBotQuality, MatchBot, ServeBot, SpikeBot, TouchBot, type BotQuality } from './bot';
import { BallPath } from '../fx/ballPath';
import { Effects } from '../fx/effects';
import { outsideChannel } from '../fx/replay';
import { tapeMarks } from '../fx/tapeMarks';
import { reached, Tutorial, type Lesson, type TutorialBegin } from '../game/tutorial';
import type { Chase } from '../game/wideChase';

/** consecutive frames that throw before the game stops and shows the crash screen */
const MAX_FAILED_FRAMES = 10;

/**
 * Owns the renderer, the fixed-timestep simulation, the current drill and
 * the render loop.
 */
export class Game implements AiHost {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  /** what the drill has put on the court for the player to read (a ring, the zone to hit, the block's shadow): the drill says what, this draws it */
  readonly markers = new SceneMarkers(this.scene);
  readonly rig: CameraRig;
  arena: Arena;
  readonly post: Post;
  readonly input: Input;
  /** this machine's player: their athlete, their controller, the actions they hold. A second player would be a second seat */
  readonly seat: Seat;
  get user(): UserController {
    return this.seat.controller;
  }
  /** a listener that throws is reported, the others still run and the step carries on */
  readonly events = new Emitter<GameEvents>((err, type) => this.reportError(err, `'${String(type)}' event handler`, false));
  readonly debug: DebugOverlay;
  private readonly monitor: PerfMonitor;
  private readonly gpu: GpuTimer;
  readonly hud: Hud;
  /** the simulation: the athletes, the ball, the clock, the brains and the step. Everything else here draws it or drives it */
  readonly sim: Simulation;
  /** the ball as it is drawn */
  readonly ballView: BallView;
  readonly gizmos: DebugGizmos;
  readonly views = new Map<Athlete, AthleteView>();
  /**
   * You have two bodies from the first time you play in first person: first person's (`eyes`), and the one the others see
   * (`outsideChannel`). Both are drawn on, the camera's on screen and this one off it
   */
  private offScreen: AthleteView | null = null;
  /** the one on screen is first person's */
  private eyes = false;
  get actions(): UserActions {
    return this.seat.actions;
  }
  readonly fx: Effects;
  private currentMode: Mode | null = null;
  modeId: ModeId = 'spike';
  position: PositionId = 'OH';
  /** autopilot driving the user's inputs (tests / attract mode) */
  bot: { step(dt: number): void; steer(intent: Intent): void } | null = null;

  private lastRenderSimT = 0;
  private accum = 0;
  /** how fast the play runs: the slow-mo assists, the lesson's clock and the hit-stop (src/app/pace.ts) */
  readonly pace = new Pace();
  get timeScale(): number {
    return this.pace.timeScale;
  }
  set timeScale(v: number) {
    this.pace.timeScale = v;
  }
  /** the game speed from the slow-mo assists right now (the set bot times its frames by it) */
  get slowmo(): number {
    return this.pace.slowmo;
  }
  /** the set coming down onto the user's hands (refreshed each frame), for the set slow-mo and the timing ring */
  private setPrev: SetPreview | null = null;
  /** the set coming to you, before you are under it: the bar shows early when the ball is yours to set */
  private setComing: SetPreview | null = null;

  /**
   * Your set loading in your hands, for the load tone: 0 at the catch, 1 at the top of the bar
   * (above 1 held past it). Null when no set is loading, the game is paused or in a menu or a
   * replay, or the set cues are off (Settings: Set ring and bar).
   */
  setLoading(): number | null {
    const bar = this.setPrev?.bar;
    if (!bar || this.paused || this.inMenu || this.fx.replaying || this.rewind.active || !this.settings.setRing) return null;
    return (this.simTime - bar.start) / (bar.target - bar.start);
  }
  private setRing!: SetRing;
  private setBar!: SetBar;
  private setGuide!: SetGuide;
  private setRadar!: SetRadar;
  private wheel!: PlayWheel;
  /** the route panel is open (a hitter's C; the app draws it, `routeView`) */
  routesOpen = false;

  /** the play wheel is open: a drill holds its next ball, and the game runs slow */
  get wheelOpen(): boolean {
    return this.wheel.open;
  }

  /** a finger on the open play wheel (or holding PLAY) is at (x, y): the wheel points at the play under it (-1: none) */
  pointWheel(x: number, y: number): number {
    return this.wheel.open ? this.wheel.pointAt(x, y) : -1;
  }

  /** a play is lit on the open wheel: a HIT press calls it */
  get wheelPicked(): boolean {
    return this.wheel.open && this.wheel.sel >= 0;
  }

  /** is (x, y) on the open play wheel? */
  wheelAt(x: number, y: number): boolean {
    return this.wheel.contains(x, y);
  }

  /** the finger pointing at the wheel was cancelled: point at nothing */
  unpointWheel(): void {
    this.wheel.unpoint();
  }

  /** the touch controls are on: the wheel's centre tells a finger how to call a play */
  get wheelTouch(): boolean {
    return this.wheel.touch;
  }
  set wheelTouch(on: boolean) {
    this.wheel.touch = on;
  }
  private setSpot!: SetSpot;
  private spotP = { x: 0, y: 0, z: 0 };
  /** seconds the play holds still after a clean hit: the effects ask for it, the pace spends it */
  get hitStop(): number {
    return this.pace.hitStop;
  }
  set hitStop(v: number) {
    this.pace.hitStop = v;
  }
  paused = false;
  /** counting back into play from the pause menu (PauseFlow): the camera turns, the drill does not */
  lookWhilePaused = false;
  private last = 0;
  private readonly stats = new FrameStats();
  /** the frame rate limit they were measured at */
  private limited: FpsLimitId | null = null;
  private stepMs = 0;
  private stepsThisFrame = 0;
  private frameMs = 0;
  /** test hook: when set, the RAF loop does not advance the simulation */
  manual = false;
  /** called once per render frame after the HUD (the touch overlay draws itself here) */
  onFrame: (() => void) | null = null;
  /** the lesson's three balls are done (`clean`: the last one was a Perfect or a Good): offer what to do next */
  /** where the lessons remember how far a visitor has got */
  readonly lessonStore = lessonStore();
  onTutorialDone: ((clean: boolean, lesson: Lesson) => void) | null = null;
  /** N at the end of a match, with the game stopped under its end screen: play another */
  onPlayAgain: (() => void) | null = null;
  /** Skip tutorial: 'menu' from the welcome, 'drill' once a rep is underway */
  onTutorialSkipped: ((where: 'menu' | 'drill') => void) | null = null;
  tutorial!: Tutorial;
  /** test hook: stop the RAF loop from rendering (screenshots render on demand) */
  holdRender = false;
  /** in the menu: attract camera, no user control */
  inMenu = true;
  /** test hook: the user's athlete is driven by the team AI */
  autoUser = false;
  /** the serve the player has picked (keys 1-3 in the Serve drill): their next toss is that serve's toss */
  get serveKind(): ServeKind {
    return this.seat.serveKind;
  }
  set serveKind(kind: ServeKind) {
    this.seat.serveKind = kind;
  }
  /**
   * Errors caught by the game: a frame or an event handler that threw. `fatal` means the
   * game has stopped (frames kept throwing). Without a handler they go to the console.
   */
  onError: ((err: unknown, where: string, fatal: boolean) => void) | null = null;
  /** the render loop has stopped after repeated errors */
  stopped = false;
  /** consecutive frames that threw */
  private failedFrames = 0;
  /** the rewind slider (#62, X): the tape, its track on the screen and the ball's flight over the court */
  private readonly rewind = new Rewind();
  private readonly rewindBar: RewindBar;
  private readonly ballPath: BallPath;
  /** the X that opened the slider is still down: held, it runs the tape back */
  private rewindHeld = false;
  /** a finger on the track asked for this moment */
  private rewindSeek: number | null = null;
  /** what you were holding at the moment on the tape (`heldMask`; the replay fills it in) */
  private tapeHeld = 0;
  private aimReticle: THREE.Mesh;
  /** the venue setting as last applied (a change to it ends a link's override) */
  private venueSetting: VenueId;
  private idealCache: IdealInfo = { t: 0, d: 0, ball: new THREE.Vector3(), point: new THREE.Vector3() };
  private idealValid = false;
  /** last timing info for the debug overlay */
  private lastPress: { at: number; ideal: number } | null = null;

  constructor(
    private container: HTMLElement,
    public settings: Settings,
    /** a venue asked for by the link: it wins over the saved one until the player picks a venue in Settings */
    private venueOverride: VenueId | null = null,
    /** keeps the settings after a change. The app decides where (the browser's storage): the game does not know */
    private persist: (s: Settings) => void = () => {},
  ) {
    // first: the venue, the settings and the display below all read the simulation's ball and net
    this.sim = new Simulation({
      aimAssist: () => this.settings.aimAssist,
      setAssist: () => this.settings.setAimAssist,
      setByFeel: () => !this.settings.setRing,
      aimTargetFor: (a, out) => this.aimTargetFor(a, out),
      touched: (ev) => this.showTouch(ev),
      contact: (ev) => this.events.emit('contact', ev),
      aiContact: (athlete, kind, speed) => this.events.emit('aiContact', { athlete, kind, speed }),
      ballEvent: (e) => this.events.emit('ballEvent', e),
      floatBreak: (strength) => this.events.emit('floatBreak', { strength }),
      outcome: (o) => this.events.emit('outcome', o),
      setLevel: () => this.settings.setLevel,
    });
    this.venueSetting = settings.venue;
    setVenue(venueOverride ?? settings.venue);
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    // three r187 removed PCFSoftShadowMap: the soft edge comes from the key light's shadow radius
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;
    this.gpu = new GpuTimer(this.renderer.getContext() as WebGL2RenderingContext);
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.tabIndex = 0;

    this.scene.background = new THREE.Color(0x0b0d14);
    this.scene.fog = new THREE.Fog(0x0b0d14, 38, 90);
    this.rig = new CameraRig(container.clientWidth / container.clientHeight);
    this.arena = new Arena(this.renderer, this.scene);
    this.rig.blockers = this.arena.cameraBlockers;
    this.post = new Post(this.renderer, this.scene, this.rig.camera);
    this.applyVenue();
    this.post.preRender = () => this.arena.reflection.render(this.rig.camera);
    this.setGraphics(settings.graphics);
    // the net's top shakes when the ball hits it
    this.events.on('ballEvent', (e) => this.arena.ballHit(e));
    this.events.on('changeEnds', ({ ends }) => this.changeEnds(ends));
    this.events.on('serveWhistle', ({ side }) => this.referees?.serveWhistle(side));
    this.events.on('call', (call) => this.referees?.call(call));
    this.input = new Input(this.renderer.domElement);
    this.debug = new DebugOverlay(container);
    this.monitor = new PerfMonitor(container);
    this.hud = new Hud(container);
    this.hud.camera = this.rig.camera;
    this.ballView = new BallView(this.scene, this.ball);
    this.ballView.mesh.layers.enable(REFLECT_LAYER);
    this.setRing = new SetRing(this.scene);
    this.setSpot = new SetSpot(this.scene);
    this.setBar = new SetBar(this.hud.root);
    this.setGuide = new SetGuide(this.scene, this.hud.root);
    this.setRadar = new SetRadar(this.hud.root);
    // a tapped slice (touch) presses that play's number, through Input like every control
    this.wheel = new PlayWheel(this.hud.root, (i) => {
      this.input.down('Digit' + (i + 1));
      this.input.up('Digit' + (i + 1));
    });
    this.rewindBar = new RewindBar(container);
    this.ballPath = new BallPath(this.scene);
    this.ball.hide();
    this.gizmos = new DebugGizmos(this.scene);

    this.aimReticle = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.9),
      new THREE.MeshBasicMaterial({
        map: makeRingTexture(0.22),
        color: new THREE.Color(0.95, 0.35, 0.25),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.aimReticle.rotation.x = -Math.PI / 2;
    this.aimReticle.renderOrder = 4;
    this.scene.add(this.aimReticle);

    this.seat = this.sim.addSeat(new Athlete('OH', 1, { body: settings.bodies.OH, hand: settings.hand }), {
      inputTime: () => this.inputTime(),
      tutorial: {
        ownsButtons: () => this.tutorial.ownsButtons(),
        quiet: () => this.tutorial.quiet(),
        drive: (me) => this.tutorial.drive(me),
      },
      keyPressed: (code) => this.keyPressed(code),
      notePress: (err, contactT) => this.notePress(err, contactT),
      autoJumpSet: () => this.settings.autoJumpSet,
      autoRun: () => this.autoRun,
      approachAssist: () => this.settings.approachAssist,
      placed: (yaw, snapped) => this.userPlaced(yaw, snapped),
    });
    this.me.place(-3.2, 4.5, 0);
    this.addAthlete(this.me);
    this.fx = new Effects(this, container);
    // a flashback: you look where you looked then (the body faces the look), with the settings as they are now
    this.events.on('flashback', () => {
      this.user.putBack();
      this.applySettings();
      this.rig.yaw = this.user.intent.yaw;
      this.rig.pitch = this.user.intent.pitch;
      // the bodies are in the pose they had, and take it on from there on the first frame
      this.fx.replay.poseAt(this.simTime, this.ballView.mesh);
      this.lastRenderSimT = this.simTime - 2 / SIM.hz;
      this.pace.comeBack();
    });
    // a replay can be watched behind you or through your eyes: where your eye was, where you looked and your duck under the net go on the record
    const cam = this.fx.replayCam;
    this.fx.replay.addChannel({
      size: 6,
      write: (o, i) => {
        o[i] = this.eye.x;
        o[i + 1] = this.eye.y;
        o[i + 2] = this.eye.z;
        o[i + 3] = this.rig.yaw;
        o[i + 4] = this.rig.pitch;
        o[i + 5] = this.me.duck;
      },
      read: (d, a, b, u) => {
        cam.eye.set(lerp(d[a], d[b], u), lerp(d[a + 1], d[b + 1], u), lerp(d[a + 2], d[b + 2], u));
        // (the autopilots write a wrapped yaw: across ±π a plain lerp would turn the long way round)
        cam.yaw = angleLerp(d[a + 3], d[b + 3], u);
        cam.pitch = lerp(d[a + 4], d[b + 4], u);
        cam.duck = lerp(d[a + 5], d[b + 5], u);
      },
    });
    // ...what you were holding (the rewind slider says so before you come back to it)
    this.fx.replay.addChannel({
      size: 1,
      write: (o, i) => (o[i] = heldMask(this.user.intent, this.settings.autoSprint)),
      read: (d, a) => (this.tapeHeld = d[a]),
    });
    // ...your body as the others see it, for a replay that looks at you
    const mine = () => this.views.get(this.me);
    this.fx.replay.addChannel(
      outsideChannel(
        () => (this.eyes ? this.offScreen : null) ?? mine(),
        mine,
        () => this.fx.fromOutside,
      ),
    );
    // ...with the ball in your hands before a serve, which first person doesn't draw
    const { mesh } = this.ballView;
    this.fx.replay.addChannel({
      size: 4,
      write: (o, i) => {
        const h = this.eyes && this.offScreen && this.holds(this.me, this.offScreen);
        o.set(h ? [h.x, h.y, h.z, 1] : [0, 0, 0, 0], i);
      },
      read: (d, a, b, u) => {
        if (!d[a + 3] || !this.fx.fromOutside) return;
        const to = d[b + 3] ? b : a;
        mesh.position.set(lerp(d[a], d[to], u), lerp(d[a + 1], d[to + 1], u), lerp(d[a + 2], d[to + 2], u));
        mesh.visible = true;
      },
    });
    // ...and the antennae and the net's top, which the ball moves (through `this.arena`: a new venue builds a new one)
    this.fx.replay.addChannel({
      size: this.arena.shapeSize,
      write: (o, i) => this.arena.writeShape(o, i),
      read: (d, a, b, u) => this.arena.readShape(d, a, b, u),
    });
    // ...and the two referees
    this.fx.replay.addChannel({
      size: Referees.size,
      write: (o, i) => this.referees?.write(o, i),
      read: (d, a, b, u) => this.referees?.read(d, a, b, u),
    });
    // the venue was applied above, before there was a ball or any sound: a saved or linked venue starts with its own
    this.applyVenueToBallAndSound();

    this.applySettings();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.tutorial = new Tutorial(this);
  }

  // ------------------------------------------------------------ the simulation's own, as the game's
  // Drills, effects, the menus and the test hooks read these from the game, as they did when the
  // game held them itself.
  get athletes(): Athlete[] {
    return this.sim.athletes;
  }
  set athletes(list: Athlete[]) {
    this.sim.athletes = list;
  }
  get me(): Athlete {
    return this.sim.me;
  }
  set me(a: Athlete) {
    this.sim.me = a;
  }
  get ball(): BallEntity {
    return this.sim.ball;
  }
  get env(): BallEnv {
    return this.sim.env;
  }
  get rng(): Rng {
    return this.sim.rng;
  }
  get brains(): Map<Athlete, Brain> {
    return this.sim.brains;
  }
  get contact(): ContactSystem {
    return this.sim.contact;
  }
  get judge(): Judge {
    return this.sim.judge;
  }
  get simTime(): number {
    return this.sim.simTime;
  }
  set simTime(t: number) {
    this.sim.simTime = t;
  }
  /** rally modes: is the ball in play (AI teams read this) */
  get ballLive(): boolean {
    return this.sim.ballLive;
  }
  set ballLive(live: boolean) {
    this.sim.ballLive = live;
  }
  /** a ball one team may chase into the other free zone (`Simulation.chase`) */
  get chase(): Chase | null {
    return this.sim.chase;
  }
  /** the side along x the referee's stand is on (`Simulation.refSide`: a match sets it as it changes ends) */
  get refSide(): 1 | -1 {
    return this.sim.refSide;
  }
  set refSide(side: 1 | -1) {
    this.sim.refSide = side;
  }
  /** the drill being played: the simulation steps it */
  get mode(): Mode | null {
    return this.currentMode;
  }
  set mode(m: Mode | null) {
    this.currentMode = m;
    this.sim.drill = m;
  }

  // ------------------------------------------------------------ athletes
  addAthlete(a: Athlete, seed = this.athletes.length + 1, kitKind: 'team' | 'coach' = 'team'): AthleteView {
    this.athletes.push(a);
    let kit: Kit = makeKit(a.team, a.role === 'L', seed);
    if (kitKind === 'coach') kit = { ...kit, jersey: 0x4a4f5c, jerseyTrim: 0x9aa0ad, shorts: 0x2a2d35, socks: 0x2a2d35, pads: 0x2a2d35 };
    const v = new AthleteView(a, kit, this.picture);
    this.castHit(a, v);
    this.views.set(a, v);
    v.rig.mesh.layers.enable(REFLECT_LAYER);
    this.scene.add(v.root);
    // spawned mid-drill (the spike drill's block): the replay records it too, from now on
    this.fx?.replay.addView(v);
    a.onLand = (ath, impact) => this.events.emit('land', { athlete: ath, impact });
    a.onTakeoff = (ath) => this.events.emit('takeoff', { athlete: ath });
    this.hearSteps(v);
    return v;
  }

  /** the two referees of a drill that has them (`Mode.refereed`), made the first time one does; drawn only, never on the simulation's court */
  private referees: Referees | null = null;
  private callReferees(on: boolean): void {
    if (on && !this.referees) {
      this.referees = new Referees(this.picture);
      for (const v of this.referees.views) v.rig.mesh.layers.enable(REFLECT_LAYER);
      this.scene.add(this.referees.group);
    }
    if (this.referees) this.referees.group.visible = on;
    if (on) this.referees?.start(1);
  }

  /**
   * Its footsteps are heard while it is the body on screen. (Said by the body itself, not handed from one of your two to
   * the other: a flashback puts a body's fields back, and your steps went silent, or were heard twice.)
   */
  private hearSteps(v: AthleteView): void {
    v.onFootstep = (athlete, speed) => {
      if (this.views.get(athlete) === v) this.events.emit('step', { athlete, speed });
    };
  }

  private disposeView(v: AthleteView): void {
    this.scene.remove(v.root);
    v.rig.dispose();
    if (v !== this.views.get(this.me)) return;
    this.offScreen?.rig.dispose();
    this.offScreen = null;
    this.eyes = false;
  }

  /** the camera went into your eyes, or out of them: your two bodies change places, each in the middle of what it was doing */
  private swapBodies(mine: AthleteView): void {
    const next = this.offScreen ?? new AthleteView(this.me, mine.kit, this.picture, mine.rig);
    if (!this.offScreen) this.hearSteps(next);
    next.rig.mesh.layers.enable(REFLECT_LAYER);
    next.hit.technique = mine.hit.technique;
    this.scene.remove(mine.root);
    this.scene.add(next.root);
    this.views.set(this.me, next);
    this.fx.replay.swapView(mine, next);
    this.offScreen = mine;
    this.eyes = !this.eyes;
  }

  /**
   * Which game this is, for how everyone else hits in it (hitCast.ts): the looks only, so not off the simulation's dice.
   * Dealt by whoever starts a game for a person (main.ts), never here: the same play is drawn the same (scripts/trace.mjs).
   */
  gameLooks = 0;

  /** how this athlete hits: yours as you picked it, anyone else's dealt out for this game */
  private castHit(a: Athlete, v: AthleteView): void {
    const { hand, hitStyles } = this.settings;
    if (a === this.me) {
      v.hit.technique = yourHitStyle(a.role, hand, hitStyles);
      if (this.offScreen) this.offScreen.hit.technique = v.hit.technique;
    } else
      v.hit.technique = castHitStyle(
        a.role,
        this.athletes.filter((x) => x !== this.me && x !== a && x.role === a.role).length,
        this.gameLooks,
      );
  }

  removeAthlete(a: Athlete): void {
    const v = this.views.get(a);
    if (v) this.disposeView(v);
    this.views.delete(a);
    this.brains.delete(a);
    this.athletes = this.athletes.filter((x) => x !== a);
  }

  /**
   * The game as it is now, to be put back later (`DrillHost.snapshot`): the simulation and the
   * drill's `state`, and the bodies and the eye as drawn (`snapshotGame`). This game, the scene's
   * objects and the page are held as they are.
   */
  snapshot(state: readonly object[], keep: readonly object[], last?: Snapshot | null): Snapshot {
    const off = this.offScreen ? [this.offScreen] : [];
    const refs = this.referees ? [this.referees] : [];
    return snapshotGame([this.sim, ...state, ...this.views.values(), ...off, ...refs, this.steadyEye], [this, ...keep], last);
  }

  setBrain(a: Athlete, b: Brain): void {
    this.sim.setBrain(a, b);
  }

  clearBrains(): void {
    this.sim.clearBrains();
  }

  /** set the user's body + camera facing (teleport) */
  placeUser(x: number, z: number, yaw: number): void {
    this.seat.place(x, z, yaw);
  }

  /** the user's athlete jogs back to a drill spot between reps (no teleport, no black cut): the seat walks them (`Seat.walkTo`) */
  returnUser(x: number, z: number, yaw: number, maxT?: number): void {
    this.seat.walkTo(x, z, yaw, maxT);
  }

  /** a drill should hold its next feed while this is true */
  get userReturning(): boolean {
    return this.seat.walking;
  }

  /** the player's toss sets off the run-up under it (a trial: `?run=mine` keeps it theirs; so does a serve lesson, which teaches it) */
  get autoRun(): boolean {
    return !this.tutorial.serving && !/[?&]run=mine/.test(location.search);
  }

  /** the player's approach assist, for the lesson's lines */
  get approachAssist(): number {
    return this.settings.approachAssist;
  }

  /** the player's athlete is off the court (a match's libero replacement): the seat takes nothing from their hands */
  benchUser(off: boolean): void {
    this.seat.off = off;
  }

  /**
   * The seat put the user's athlete on a spot: the camera turns with them and starts from there.
   * A walk back that ran out of time (`snapped`) dips the screen softly, it does not cut to black.
   */
  private userPlaced(yaw: number, snapped: boolean): void {
    if (snapped) this.hud.dip();
    this.rig.yaw = yaw;
    this.rig.snap();
    this.steadyEye.reset();
  }

  /** change the user's position stats (height, jump, etc; your custom body for that position from the settings) */
  setUserPosition(pos: PositionId): void {
    this.position = pos;
    const old = this.me;
    const a = new Athlete(pos, 1, { body: this.settings.bodies[pos], hand: this.settings.hand });
    this.removeAthlete(old);
    // the seat's athlete: it is the player's from here on
    this.me = a;
    this.addAthlete(a, 1);
  }

  /** the user's model has to be rebuilt for a new height (done once per frame at most, while a slider drags) */
  private userViewDirty = false;

  /** apply your custom body and hitting hand (settings) to the user's athlete, live, also mid-drill */
  applyUserBody(): void {
    const me = this.me;
    me.hand = handSign(this.settings.hand);
    this.rig.shoulderSide = me.hand;
    const view = this.views.get(me);
    if (view) this.castHit(me, view);
    const st = bodyStats(me.role, this.settings.bodies[me.role]);
    if (st.height === me.stats.height && st.jump === me.stats.jump && st.power === me.stats.power) return;
    const h = me.height;
    me.setBody(this.settings.bodies[me.role]);
    if (me.height !== h) this.userViewDirty = true;
  }

  /** a new height: a new model with the same kit (the view keeps its slot, so the replay keeps its athlete order) */
  private rebuildUserView(): void {
    this.userViewDirty = false;
    const a = this.me;
    const old = this.views.get(a);
    if (!old) return;
    this.disposeView(old);
    const v = new AthleteView(a, old.kit, this.picture);
    this.castHit(a, v);
    this.hearSteps(v);
    v.rig.mesh.layers.enable(REFLECT_LAYER);
    this.views.set(a, v);
    this.scene.add(v.root);
    this.steadyEye.reset();
    // the replay buffer recorded the old model: start it afresh
    this.fx.onModeStart();
  }

  // ------------------------------------------------------------ modes
  /** `at`: your place in the rotation, for the Spike Drill (none: the position's own) */
  startMode(id: ModeId, pos: PositionId, at?: number | null): void {
    if (this.rewind.active) this.leaveRewind();
    this.mode?.teardown();
    this.bot = null;
    this.ballLive = false;
    this.serveKind = 'float';
    this.contact.serving = null;
    this.me.isUser = true;
    this.input.releaseAll();
    this.judge.disarm();
    this.ball.hide();
    this.ball.lastTouch = null;
    if (pos !== this.position || this.me.role !== pos) this.setUserPosition(pos);
    this.modeId = id;
    const mode = createMode(id, this, pos, at);
    this.mode = mode;
    this.callReferees(mode.refereed);
    this.hud.setStreak(0);
    this.hud.setSpeed(null);
    this.hud.topCall(null);
    mode.setup();
    this.fx.onModeStart();
    this.inMenu = false;
    this.rig.setMode(this.settings.firstPerson ? 'fp' : 'tp');
    this.hud.setCam(this.settings.firstPerson);
  }

  /**
   * Guided first session: Spike Drill, Outside, block off. Camera stays whatever
   * the player picked (FP and TP both stay available). `replay` starts at the welcome.
   * A serve lesson (`lesson`: the serve) runs on the Serve Drill, as an Outside Hitter.
   */
  beginTutorial(opts: TutorialBegin = {}): void {
    this.hud.setVisible(true);
    this.paused = false;
    this.tutorial.begin(opts);
    this.startMode(this.tutorial.lesson === 'spike' ? 'spike' : 'serve', 'OH');
    this.tutorial.present();
  }

  /** Skip: don't stay frozen for a frame after the lesson ends */
  snapTutor(): void {
    this.pace.tutor = 1;
  }

  stopMode(): void {
    // quitting to the menu part-way through the lesson leaves it (it is offered again from where it stopped)
    this.tutorial.leave();
    if (this.rewind.active) this.leaveRewind();
    this.mode?.teardown();
    this.mode = null;
    this.callReferees(false);
    this.judge.disarm();
    this.ball.hide();
  }

  // ------------------------------------------------------------ venue
  /** what the venue sets outside the arena itself: the athletes' light, the grade, and whether the sky is open */
  private applyVenue(): void {
    BODY_LIGHT.rim.value = CHARACTER.rim * VENUE.body.rim;
    BODY_LIGHT.side.value = CHARACTER.sideFill * VENUE.body.side;
    this.post.setGrade(VENUE.grade);
    // the one thing a venue changes about play (docs/adr/0009): outdoors nothing stops the ball overhead
    this.env.ceiling = VENUE.openSky ? null : COURT.ceiling;
  }

  /** the rest of what a venue sets, on things the constructor builds after the arena: the predictor's reach and the crowd's sound */
  private applyVenueToBallAndSound(): void {
    // with no roof a ball can stay up longer than any ball can indoors: look as far ahead as it can fly
    this.ball.predictor.setHorizon(VENUE.openSky ? SIM.predictHorizonOpenSky : SIM.predictHorizon);
    this.fx.audio.setCrowdShare(VENUE.crowdSound);
  }

  /**
   * The arena of the venue before, out of the scene but not yet freed: it is freed once the new one has been
   * drawn (`render`), so that three.js keeps the shader programs both venues use instead of compiling them again
   */
  private retiredArena: Arena | null = null;

  /** after a frame is drawn: the venue before is no longer needed */
  private freeRetiredArena(): void {
    this.retiredArena?.dispose();
    this.retiredArena = null;
  }

  /**
   * A match: the teams have changed ends. The hall is turned round the court (`Arena.setEnds`), and
   * with it the one camera that stands in the hall: the whole-point replay's, on the long side.
   * The screen dips over the turn, as it does when a player is put on a spot.
   */
  private changeEnds(ends: 1 | -1): void {
    if (ends === this.ends) return;
    this.ends = ends;
    this.arena.setEnds(ends);
    this.fx.ends = ends;
    this.hud.dip();
  }
  private ends: 1 | -1 = 1;

  /** rebuild what stands round the court (the court, the net and everyone on it stay where they are) */
  private changeVenue(id: VenueId): void {
    const netTop = this.arena.netTop;
    // two changes before a frame was drawn: the first one's arena was never seen
    this.retiredArena?.dispose();
    this.retiredArena = this.arena;
    this.scene.remove(this.arena.group);
    setVenue(id);
    this.arena = new Arena(this.renderer, this.scene);
    this.arena.setEnds(this.ends);
    this.arena.setNetHeight(netTop);
    this.arena.standAt(refereeDeck(netTop));
    this.applyVenue();
    this.applyVenueToBallAndSound();
    this.ball.worldChanged();
    // the mirror's size and what the graphics picks leave out belong to the arena that was thrown away
    this.applyPicture();
  }

  /**
   * The start screen's venue list is open: paint the floors the other venues need while the player reads it,
   * one at a time when the browser is idle, so the pick does not wait on them (`floorsToPaintAhead`). Each set
   * stays in memory, about 8 MB, whether or not that venue is picked. A machine busy drawing the menu is never
   * idle: each floor is painted at the latest `ARENA.paintAheadWaitS` after the one before. Where the browser
   * has no idle callback (Safari), each simply waits that long.
   */
  paintFloorsAhead(): void {
    floorsToPaintAhead(VENUE_ID).forEach((p, i) => {
      const latestMs = (i + 1) * ARENA.paintAheadWaitS * 1000;
      if ('requestIdleCallback' in window) requestIdleCallback(() => paintFloor(p), { timeout: latestMs });
      else setTimeout(() => paintFloor(p), latestMs);
    });
  }

  /** the venue the court is standing in */
  get venue(): VenueId {
    return VENUE_ID;
  }

  /**
   * The player picked a venue in Settings: that pick is saved and it ends a link's `venue=`, even when it
   * is the venue that was already saved (otherwise the saved one could not be chosen back from a link).
   */
  pickVenue(id: VenueId): void {
    this.settings.venue = id;
    this.venueSetting = id;
    this.venueOverride = null;
  }

  // ------------------------------------------------------------ settings
  applySettings(): void {
    const s = this.settings;
    this.rig.shakeScale = s.shake;
    if (s.venue !== this.venueSetting) {
      this.venueSetting = s.venue;
      this.venueOverride = null;
    }
    const venue = this.venueOverride ?? s.venue;
    if (venue !== VENUE_ID) this.changeVenue(venue);
    this.arena.setNetHeight(s.womenNet ? COURT.netHeightWomen : COURT.netHeightMen);
    this.rig.netTop = this.arena.netTop;
    this.env.netTop = this.arena.netTop;
    this.arena.standAt(refereeDeck(this.arena.netTop));
    this.ball.worldChanged();
    this.ball.showMarker = s.landingMarker;
    this.rig.blockers = this.arena.cameraBlockers;
    if (!this.inMenu) this.rig.setMode(s.firstPerson ? 'fp' : 'tp');
    this.hud.showHints = s.keyHints;
    this.setGraphics(s.graphics);
    if (s.fpsLimit !== this.limited) this.stats.clear();
    this.limited = s.fpsLimit;
    this.fx?.audio.setVolume(s.volume);
    this.applyUserBody();
    this.persist(s);
  }

  toggleCamera(): void {
    this.settings.firstPerson = !this.settings.firstPerson;
    this.rig.setMode(this.settings.firstPerson ? 'fp' : 'tp');
    this.persist(this.settings);
    this.hud.setCam(this.settings.firstPerson);
    this.events.emit('toggleCam', { fp: this.settings.firstPerson });
  }

  resize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    // the level's pixel ratio, held under QUALITY.maxPixels for this size of view
    const ratio = pixelRatioFor(this.picture, window.devicePixelRatio, w, h);
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    const picture = this.renderer.domElement;
    this.post.setSize(picture.width, picture.height);
    this.arena.reflection.setSize(picture.width, picture.height);
    this.rig.resize(w / h);
  }

  // ------------------------------------------------------------ contacts
  aimTargetFor(a: Athlete, out: THREE.Vector3): THREE.Vector3 {
    if (a.isUser) {
      // the lesson's together rep: the coach aims it too (deep, down the hitter's line). Aiming comes later.
      if (this.tutorial.ownsButtons())
        return out.set(a.pos.x, 0, -a.side * (this.tutorial.serving ? TUTORIAL.serveAimDepth : TUTORIAL.aimDepth));
      const swing = a.action?.kind === 'swing' ? a.action : null;
      const from = swing ? swing.contactPoint : a.pos;
      // (a serve tapped is still a serve)
      const soft = swing?.tip && this.contact.serving !== a ? swing.shot : undefined;
      const look = this.sim.seatOf(a)?.intent ?? this.user.intent;
      return aimTargetFromLook(from.x, from.z, look.yaw, look.pitch, look.firstPerson, a.side, out, soft);
    }
    return out.copy(a.aiAim);
  }

  /**
   * The player's touch, in words: its grade and its speed. The simulation tells of a touch here
   * first (`SimulationHooks.touched`), before it arms the judge and tells the drill, so the grade
   * goes up ahead of anything the drill says about the same touch. A click after your touch, with
   * the ball still on its way from you, is no touch: the grade you earned stays up.
   */
  private showTouch(ev: ContactEvent): void {
    if (ev.grade === 'Miss' && !ev.fault && this.ball.justPlayedBy(ev.athlete, this.simTime)) return;
    if (ev.athlete.isUser) {
      if (ev.grade) {
        const kmh = ev.speed * 3.6;
        const pw =
          ev.power !== undefined && !ev.tip ? ` · ${ev.power >= 0.999 ? 'full power' : `power ${Math.round(ev.power * 100)}%`}` : '';
        // a set shows its release timing and what shrank the window; a perfectly timed one is a green
        const set = ev.kind === 'set';
        let sub =
          ev.grade === 'Miss' || set
            ? ev.note
            : `${kmh.toFixed(0)} km/h${pw}${ev.note ? ' · ' + ev.note : ''}${ev.where ? ' · ' + ev.where : ''}${ev.shot === 'roll' ? ' · roll shot' : ev.tip ? ' · tip' : ''}`;
        if (this.tutorial.active) sub = this.tutorial.gradeSub(ev.grade, sub);
        this.hud.showGrade(ev.grade, sub, set && ev.perfect, ev.kind === 'pass' || ev.kind === 'dig');
      }
      if (ev.speed > 0) this.hud.setSpeed(ev.speed * 3.6);
    }
  }

  /** AI touches (sets, digs, blocks) for audio/FX */
  onAiContact(a: Athlete, kind: TouchKind, speed: number): void {
    this.sim.onAiContact(a, kind, speed);
  }

  crowd(amount: number, cheer = true): void {
    this.arena.excite(amount);
    this.events.emit('crowd', { amount, cheer });
  }

  // ------------------------------------------------------------ loop
  start(): void {
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.stopped) return;
      requestAnimationFrame(loop);
      // the player's limit on the frame rate: this refresh of the screen keeps the last frame
      if (!this.pacer.due(now, FPS_LIMITS[this.settings.fpsLimit])) return;
      try {
        this.frame(now);
        this.failedFrames = 0;
      } catch (err) {
        // a one-off error is reported and play goes on; a run of failing frames means the
        // game is stuck in a broken state: stop and say so instead of freezing silently
        this.failedFrames++;
        const fatal = this.failedFrames >= MAX_FAILED_FRAMES;
        if (fatal) this.stopped = true;
        this.reportError(err, 'frame', fatal);
      }
    };
    requestAnimationFrame(loop);
  }

  private reportError(err: unknown, where: string, fatal: boolean): void {
    if (this.onError) this.onError(err, where, fatal);
    else console.error(`[court-feel] error in ${where}`, err);
  }

  /**
   * test hook: render one frame right now. During a replay it only draws, like `tick` does:
   * the live `render()` would re-pose every athlete and the ball from the live simulation
   * under the cinematic camera instead of showing the frame the replay posed
   */
  renderNow(dt = 1 / 60): void {
    if (this.fx.replaying) return this.draw();
    if (this.rewind.active && this.rewindFrame(0, true)) return;
    this.render(dt);
  }

  /** test hook: simulate and animate frame by frame (no drawing) */
  play(sec: number): void {
    const dt = 1 / 60;
    for (let t = 0; t < sec - 1e-9; t += dt) this.tick(dt, false);
  }

  /** test hook: run `sec` seconds without animation */
  simulate(sec: number): void {
    const dt = 1 / 60;
    for (let t = 0; t < sec - 1e-9; t += dt) {
      this.frameInput(dt);
      this.advance(dt);
    }
  }

  // ------------------------------------------------------------ graphics
  /** the graphics level the player's picks are, or custom */
  get quality(): GraphicsLevel | 'custom' {
    return presetOf(this.settings.graphics);
  }
  private readonly pacer = new FramePacer();
  /** what is drawn: the player's choice in every section */
  private picture: Picture = pictureOf(DEFAULT_SETTINGS.graphics);
  /** the Graphics setting it was made from (as JSON; empty before the first) */
  private picked = '';

  /** draw the picture as everything stands */
  private draw(): void {
    // new graphics picks reach one body a frame: a finer or coarser one is sculpted the first time
    for (const v of [...this.views.values(), ...(this.referees?.views ?? [])]) if (v.rig.setDetail(this.picture)) break;
    this.renderer.info.reset();
    const timed = this.settings.perfMonitor === 'detailed';
    if (timed) this.gpu.begin();
    this.post.render();
    if (timed) this.gpu.end();
    this.freeRetiredArena();
  }

  private setGraphics(picks: GraphicsPicks): void {
    const picked = JSON.stringify(picks);
    if (picked === this.picked) return;
    this.picked = picked;
    this.picture = pictureOf(picks);
    this.applyPicture();
  }

  /** draw as the player picked, from the next frame on */
  private applyPicture(): void {
    const q = this.picture;
    this.stats.clear();
    this.gpu.clear();
    this.post.glow = q.bloom;
    this.arena.setDetail(q);
    const sm = this.arena.keyLight.shadow;
    const size = q.shadowMap;
    if (sm.mapSize.x !== size) {
      sm.mapSize.set(size, size);
      sm.map?.dispose();
      sm.map = null;
    }
    this.resize();
  }

  /** one render frame */
  frame(now: number): void {
    if (this.holdRender) {
      this.last = now;
      return;
    }
    const t0 = performance.now();
    const gap = now - this.last;
    const realDt = Math.min(gap / 1000, SIM.maxFrameDt);
    this.last = now;
    if (realDt <= 0) return;
    if (this.manual) this.renderNow(realDt);
    else this.tick(realDt, true);
    this.frameMs = performance.now() - t0;
    this.stats.add(gap, this.frameMs);
    this.showPerf();
  }

  /** the performance monitor (the player's pick: PERF_MONITOR) */
  private showPerf(): void {
    const mode = this.settings.perfMonitor;
    this.monitor.show(mode);
    if (mode === 'off') return;
    this.monitor.update({
      ...this.stats.now,
      gpuMs: this.gpu.ms,
      dueMs: this.pacer.gap(FPS_LIMITS[this.settings.fpsLimit]),
    });
  }

  private tick(dt: number, draw: boolean): void {
    if (this.fx.replaying) {
      // a replay: the simulation is frozen. R changes the view, V goes to your eyes, S turns
      // slow-mo off and on, any other key skips (an R held as it started is not a tap when it lets go)
      this.rHeld = -1;
      this.input.takeMouse();
      if (!this.inMenu && this.input.consumePress('KeyR')) this.fx.cycleView();
      else if (!this.inMenu && this.input.consumePress('KeyV')) this.fx.toggleEyes();
      else if (!this.inMenu && this.input.consumePress('KeyS')) this.fx.toggleSlow();
      else if (this.input.consumeAny() && !this.inMenu) {
        this.fx.endReplay();
        return;
      }
      this.fx.replayStep(dt);
      this.renderReplay(dt, draw);
      return;
    }
    if (this.rewind.active && this.rewindFrame(dt, draw)) return;
    this.frameInput(dt);
    if (this.rewind.active && this.rewindFrame(dt, draw)) return;
    if (this.fx.replaying) {
      // R started a replay this frame: no live step underneath it
      this.fx.replayStep(dt);
      this.renderReplay(dt, draw);
      return;
    }
    this.advance(dt);
    this.mode?.frame(dt);
    this.render(dt, draw);
  }

  /** replay recording runs while the ball is live and for a second after (sim time) */
  private recordUntil = 0;
  /** how long R has been held (real s; -1: it is not) */
  private rHeld = -1;

  /** can the last attempt be replayed right now (R)? */
  replayAvailable(): boolean {
    return this.fx.replayAvailable();
  }

  // ------------------------------------------------------------ the rewind slider (#62)
  /** the slider is open: the play stands still and the keys run the tape */
  get rewinding(): boolean {
    return this.rewind.active;
  }

  /** the slider has the moment and waits for your hands: the buttons are the game's again */
  get rewindReady(): boolean {
    return this.rewind.phase === 'ready';
  }

  /** a finger came down at (x, y) on the open slider: a button on it is pressed (true), the track goes there */
  touchRewind(x: number, y: number): boolean {
    const b = this.rewindBar.buttonAt(x, y);
    if (b) {
      const key = { slow: 'KeyS', real: 'KeyW', fast: 'KeyF', prev: 'KeyQ', next: 'KeyE', close: 'KeyX', play: 'Space' }[b];
      this.input.down(key);
      this.input.up(key);
      return true;
    }
    this.rewindSeek = this.rewindBar.timeAt(x, y);
    return false;
  }

  /** X: the play stops, with the last `MINI_RALLY.flashback.tape` s on the tape */
  private openRewind(): void {
    const mode = this.mode;
    const replay = this.fx.replay;
    if (!mode?.rewinds?.() || !mode.tapeMoments) return;
    const now = replay.newestT;
    const oldest = replay.oldestT;
    const moments = mode.tapeMoments().filter((t) => t >= oldest && t < now - MINI_RALLY.flashback.every / 2);
    if (!this.rewind.open(now, moments, tapeMarks(replay.events, moments[0], now))) return;
    const path = replay.ballPath(moments[0], now);
    this.rewindBar.open(moments[0], now, this.rewind.marks, path, this.env.netTop);
    this.ballPath.show(path);
    this.rewindHeld = true;
    this.rewindSeek = null;
    this.routesOpen = false;
    this.input.clearEdges();
    document.body.classList.add('rewinding');
    this.markers.show(false);
    this.aimReticle.visible = false;
    this.fx.audio.tape(false);
  }

  private leaveRewind(): void {
    this.rewind.shut();
    this.rewindBar.close();
    this.ballPath.hide();
    this.post.grey = 0;
    document.body.classList.remove('rewinding');
    this.markers.show(true);
    // you look where you looked when it stopped (going back to another moment sets its own)
    this.rig.yaw = this.user.intent.yaw;
    this.rig.pitch = this.user.intent.pitch;
    this.ballView.mesh.visible = this.ball.visible && this.ball.active;
  }

  /** a frame with the slider open, in place of the play; false when the play takes this frame */
  private rewindFrame(dt: number, draw: boolean): boolean {
    const { input, rewind } = this;
    // (paused: the slider goes, and the rally is where it was when you come back)
    if (this.paused || this.inMenu) {
      this.leaveRewind();
      return false;
    }
    const was = rewind.cursor;
    const did = rewind.step(dt, this.tapeHands());
    this.rewindSounds(was);
    if (did) {
      this.leaveRewind();
      handBack(did, rewind.cursor, {
        pace: this.pace,
        clearEdges: () => input.clearEdges(),
        putBack: () => this.user.putBack(),
        playFrom: (t) => this.playFrom(t),
      });
      return false;
    }
    // (while it waits for your hands, a press on an action is for the play: it is kept)
    if (rewind.phase === 'scrub') input.clearEdges();

    this.hideCues();
    this.mode?.replayFrame();
    const follow = this.fx.tapeStep(rewind.cursor);
    this.ballView.still();
    const gone = rewind.now - rewind.cursor;
    this.post.grey = lerp(this.post.grey, rewind.phase === 'ready' ? 0 : FX.rewind.grey, damp(FX.rewind.glide, dt));
    this.ballPath.update(rewind.cursor, this.renderer.getPixelRatio());
    const keys = heldKeys(this.tapeHeld);
    const holds = this.hud.keyLabels ? onAPhone(keys) : keys.map((k) => ({ label: null, keys: [k] }));
    this.rewindBar.update({
      cursor: rewind.cursor,
      watching: rewind.watching,
      ready: rewind.phase === 'ready' && gone > 0,
      readied: rewind.readied,
      holds: holds.map((h) => ({ label: h.label ?? this.heldLabel(h.keys[0]), down: h.keys.every((k) => this.holding(k)) })),
    });
    this.drawStill(dt, dt, follow, draw);
    return true;
  }

  private tapeHands(): TapeHands {
    const { input } = this;
    const [dx] = input.takeMouse();
    if (!input.isDown('KeyX')) this.rewindHeld = false;
    const tape = (this.rewind.now - this.rewind.from) / this.rewindBar.width;
    const seek = this.rewindSeek;
    this.rewindSeek = null;
    const any = (...keys: string[]) => keys.some((k) => input.isDown(k));
    const scrub = this.rewind.phase === 'scrub';
    const pressed = (k: string, w: Watch) => (scrub && input.consumePress(k) ? w : null);
    return {
      back: scrub && (this.rewindHeld || any('KeyA', 'ArrowLeft')),
      forward: scrub && any('KeyD', 'ArrowRight'),
      drag: scrub && input.isDown('Mouse0') ? dx * tape : 0,
      grip: input.isDown('Mouse0'),
      seek: scrub ? seek : null,
      prev: scrub && input.consumePress('KeyQ'),
      next: scrub && input.consumePress('KeyE'),
      watch: pressed('KeyW', 'real') ?? pressed('KeyS', 'slow') ?? pressed('KeyF', 'fast'),
      play: scrub && input.consumePress('Space'),
      close: input.consumePress('KeyX'),
    };
  }

  /** a ball on the hands as it passes a touch, and run by hand the ratchet of the tape, a tick for every moment kept */
  private rewindSounds(was: number): void {
    const { cursor, marks } = this.rewind;
    if (cursor === was) return;
    const [a, b] = was < cursor ? [was, cursor] : [cursor, was];
    const { every } = MINI_RALLY.flashback;
    if (marks.some((m) => m.t > a && m.t <= b)) this.fx.audio.tapeTick(true);
    else if (!this.rewind.watching && Math.floor(a / every) !== Math.floor(b / every)) this.fx.audio.tapeTick(false);
  }

  /**
   * The game goes back to `t`, the moment on the screen, and plays on from it in this very frame. It
   * goes back between two steps: no step is played on the moment you left, so nothing from it (a
   * ball landing, the whistle, the crowd, a point) is heard after you are back.
   */
  private playFrom(t: number): void {
    const { input } = this;
    // a button you held then goes on as it was; one pressed for this moment while it waited is a press
    for (const k of heldKeys(this.tapeHeld)) input.consumePress(k);
    for (const k of HELD_KEYS) if (!input.isDown(k)) input.consumePress(k);
    this.fx.audio.tape(true);
    this.mode!.rewindTo!(t);
    this.hitStop = 0;
  }

  private holding(k: HeldKey): boolean {
    const { input } = this;
    const arrow = { KeyW: 'ArrowUp', KeyA: 'ArrowLeft', KeyS: 'ArrowDown', KeyD: 'ArrowRight', ShiftLeft: 'ShiftRight' }[k as string];
    if (input.isDown(k) || (!!arrow && input.isDown(arrow))) return true;
    const { active, x, y, sprint } = input.stick;
    if (!active) return false;
    return { KeyW: y > 0, KeyS: y < 0, KeyD: x > 0, KeyA: x < 0, ShiftLeft: sprint }[k as string] ?? false;
  }

  /** the key's name, or the touch button's */
  private heldLabel(k: HeldKey): string {
    const key = { ShiftLeft: 'Shift', Mouse0: 'LMB', Mouse2: 'RMB' }[k as string] ?? k.replace('Key', '');
    return this.hud.keyLabels?.[key] ?? key;
  }

  private hideCues(): void {
    this.setRing.hide();
    this.setBar.hide();
    this.setGuide.hide();
    this.setRadar.hide();
    this.wheel.hide();
    this.setSpot.hide();
  }

  private renderReplay(dt: number, draw: boolean): void {
    this.hideCues();
    this.mode?.replayFrame();
    this.hud.update(dt);
    this.drawStill(dt, dt * this.fx.replay.speed, this.fx.replayFollow(), draw);
  }

  /** draw a recorded moment (a replay, the rewind slider) instead of the live play */
  private drawStill(dt: number, fxDt: number, follow: FollowTarget | null, draw: boolean): void {
    this.arena.netPress(this.ballView.mesh.visible ? this.ballView.mesh.position : null);
    this.rig.update(dt, follow);
    this.fadeBodies();
    this.fx.update(fxDt);
    this.arena.update(dt);
    this.hud.setCrosshair(false);
    // the touch controls too: in a replay REPLAY is CAM, and a held button lets go
    this.onFrame?.();
    if (draw) this.draw();
  }

  /**
   * The play wheel (C, while the mode lets you call a play): hold C and move the mouse to a
   * play, let go to call it; or press C, then the play's number (a tap on touch) or click.
   * C again closes it. Returns whether the wheel has the mouse this frame.
   * A hitter calling their own route has no wheel: C opens and closes the route panel.
   */
  private playWheelFrame(dx: number, dy: number): boolean {
    const w = this.wheel;
    const calls = this.mode?.playCalls?.() ?? null;
    const pressed = this.input.consumePress('KeyC');
    const released = this.input.consumeRelease('KeyC');
    if (!calls) {
      w.hide();
      if (pressed && this.routeView()) this.routesOpen = !this.routesOpen;
      return false;
    }
    if (!w.open) {
      if (!pressed) return false;
      w.show(calls.combo(wheelPlays()));
    } else if (pressed) {
      w.hide();
      return false;
    }
    w.setAside(this.ballLive);
    w.move(dx, dy);
    let pick = -1;
    const plays = wheelPlays();
    for (let i = 0; i < plays.length; i++) if (this.input.consumePress('Digit' + (i + 1))) pick = i;
    if (pick < 0 && w.sel >= 0 && (released || this.input.consumePress('Mouse0'))) pick = w.sel;
    if (pick < 0) return true;
    if (calls.setCombo(plays[pick])) this.hud.message(`Play · ${plays[pick].name}`, 1.4);
    w.hide();
    return false;
  }

  /** your routes as a hitter, for the route strip and panel (null: you are not calling your own route) */
  routeView(): RouteView | null {
    return this.mode && !this.inMenu ? (this.mode.routes?.() ?? null) : null;
  }

  /** frame-level input: look, toggles, immediate action starts (same frame as the input) */
  private frameInput(dt: number): void {
    if (this.input.consumePress('F3')) {
      this.debug.toggle();
      this.gizmos.setVisible(this.debug.visible);
    }
    if (this.paused || this.inMenu) {
      // an R pressed before the pause or the menu is not let go as a tap on the way back
      this.rHeld = -1;
    }
    if (this.paused) {
      const [dx, dy] = this.input.takeMouse();
      // the count back in is time to find the ball: the view turns, nothing else moves
      if (this.lookWhilePaused) this.rig.look(dx, dy, this.settings.sensitivity, this.settings.invertY);
      // a match that is over: N plays another from its end screen, as it does on the court
      if (this.mode?.finished?.() && this.input.consumePress('KeyN')) this.onPlayAgain?.();
      return;
    }
    if (this.inMenu) {
      // attract mode: only the bot plays
      this.input.takeMouse();
      if (this.bot && this.mode) {
        this.bot.step(dt);
        this.user.intent = this.hands();
        this.seat.frame(dt);
      } else readKeys(this.input, this.user.intent);
      return;
    }
    this.bot?.step(dt);
    const [dx, dy] = this.input.takeMouse();
    // the play wheel takes the mouse while it is open
    if (!this.playWheelFrame(dx, dy)) this.rig.look(dx, dy, this.settings.sensitivity, this.settings.invertY);
    if (this.input.consumePress('KeyV')) this.toggleCamera();
    if (this.input.consumePress('KeyX')) {
      this.openRewind();
      if (this.rewind.active) return;
    }
    // from here on the frame is played from the intent: whoever's hands it came from
    this.user.intent = this.hands();
    if (this.keyPressed('KeyN')) this.mode?.restartRep();
    // R: a tap replays your last attempt, held (`FX.replayHold`) the whole point where there is one (Mini Rally)
    if (this.input.consumePress('KeyR')) this.rHeld = 0;
    if (this.rHeld >= 0) {
      if (!this.input.isDown('KeyR')) {
        this.rHeld = -1;
        this.fx.startReplay();
      } else if ((this.rHeld += dt) >= FX.replayHold) {
        this.rHeld = -1;
        if (!this.fx.startPointReplay()) this.fx.startReplay();
      }
    }
    // the seat plays it: the controller, the last steps onto a set, the lesson's line, the walk back
    this.seat.frame(dt);
  }

  /**
   * Whose hands play the user's athlete, when they are not this machine's keys and camera: a
   * recording being played back, or (one day) a player on another machine. Null: read `Input`.
   */
  handsFrom: (() => Intent) | null = null;
  /** when set, every frame's intent is added to it: the whole of what the player did, in order */
  handsLog: Intent[] | null = null;
  private readonly handsNow = idleIntent();

  /** this frame's intent for the user's athlete */
  private hands(): Intent {
    if (this.handsFrom) return this.handsFrom();
    const intent = readIntent(this.input, this.rig, this.handsNow, this.settings.autoSprint);
    // an autopilot presses the buttons and turns the camera like a person, and says where its feet go outright
    this.bot?.steer(intent);
    this.handsLog?.push(copyIntent(intent));
    return intent;
  }

  /** a command key was pressed (`COMMAND_KEYS`). True once for each press: it is taken from the intent, and from `Input` where it came from */
  keyPressed(code: string): boolean {
    if (!takeKey(this.user.intent, code)) return false;
    this.input.consumePress(code);
    return true;
  }

  enableBot(q: string): void {
    const quality: BotQuality = isBotQuality(q) ? q : 'perfect';
    const role = this.me.role;
    const sixes = this.modeId === 'rally' || this.modeId === 'match';
    if (sixes) {
      // six a side: the autopilot of your position; in a match it serves too when your turn comes
      const rally =
        role === 'L'
          ? new TouchBot(this, 'pass', quality)
          : role === 'S'
            ? new TouchBot(this, 'set', quality)
            : new SpikeBot(this, quality);
      this.bot = this.modeId === 'match' ? new MatchBot(this, rally, quality) : rally;
      return;
    }
    this.bot =
      this.modeId === 'block'
        ? new BlockBot(this, quality)
        : this.modeId === 'receive'
          ? new TouchBot(this, 'pass', quality)
          : this.modeId === 'setter'
            ? new TouchBot(this, 'set', quality)
            : this.modeId === 'serve'
              ? new ServeBot(this, quality)
              : new SpikeBot(this, quality);
  }

  /** start-screen background: the bot runs the spike drill under an orbiting camera */
  startAttract(): void {
    this.startMode('spike', 'OH');
    this.inMenu = true;
    this.bot = new SpikeBot(this, 'good');
    this.rig.setMode('menu');
    this.hud.setVisible(false);
  }

  /** advance simulation by real seconds (respects hit-stop, slow-mo and timescale) */
  advance(realDt: number): void {
    if (this.paused) return;
    const step = 1 / SIM.hz;
    // slow-mo assist while lining up a contact: a spike's, so not in a jump set (it has its own)
    // unless you swing at the ball
    const swinging = this.me.airIntent !== 'set' || this.me.action?.kind === 'windup';
    const dip = (this.settings.slowmoAssist || this.tutorial.wantsContactDip()) && this.me.state === 'air' && swinging && this.idealValid;
    // your set (Settings: Set slow-mo): time slows for the catch, and more while the ball loads in
    // your hands, the same on every level; only when you are under the ball or have pressed
    const sp = this.inMenu ? null : this.contact.setPreview(this.me);
    this.setPrev = sp && (sp.pressed || sp.absorbing || sp.centreD < this.contact.setReach(this.me) + 0.4) ? sp : null;
    this.setComing = sp;
    // a moment the lesson's ball waits at is never simulated past: `stopAt`
    const stopAt = this.tutorial.stopAt();
    const simDt = this.pace.simSeconds(realDt, {
      // choosing a play: the game waits for you (it runs, slowly), unless the drill says not to
      wheelOpen: this.wheel.open && (this.mode?.wheelSlows?.() ?? true),
      swing: dip ? { until: this.idealCache.t - this.simTime, inReach: this.idealCache.d < this.contact.reach(this.me) + 0.4 } : null,
      set:
        this.setPrev && this.settings.setSlowmo ? { until: this.setPrev.tIdeal - this.simTime, absorbing: this.setPrev.absorbing } : null,
      lesson: { scale: this.tutorial.timeScale(), snap: this.tutorial.snapScale() },
    });
    this.accum += simDt;
    const ts = performance.now();
    let n = 0;
    while (this.accum >= step) {
      if (reached(this.simTime, stopAt)) {
        this.accum = 0;
        break;
      }
      this.fixedStep(step);
      this.accum -= step;
      n++;
      if (this.fx.replaying) {
        this.accum = 0;
        break;
      }
      if (n > 24) {
        this.accum = 0;
        break;
      }
    }
    this.stepsThisFrame = n;
    if (n) this.stepMs = (performance.now() - ts) / n;
    if (this.tutorial.active && !this.fx.replaying) this.tutorial.frame(realDt);
  }

  /** when the ball the user is jumping at is best met (sim time), or -1 with nothing to reach */
  idealT(): number {
    return this.idealValid ? this.idealCache.t : -1;
  }

  /**
   * The sim time of the frame on screen (between the last two steps): what a press or release
   * you make now is timed against. In heavy slow-mo a step spans several frames, so the step
   * time alone would round your release to the step.
   */
  inputTime(): number {
    return this.simTime - 1 / SIM.hz + this.accum;
  }

  fixedStep(dt: number): void {
    this.sim.step(dt);
    this.fx.trackAttempt();
    this.fx.checkReplay();
    this.fx.cueReplay();
    // timing window cache for HUD / slow-mo / debug
    const info =
      this.me.state === 'air' || this.me.state === 'load' ? this.contact.ideal(this.me, this.simTime, 0.9, this.idealCache) : null;
    this.idealValid = !!info;
  }

  // ------------------------------------------------------------ render
  private ballDebug(): string {
    const b = this.ball.state;
    const sp = this.ball.speed();
    const w = Math.hypot(b.w.x, b.w.y, b.w.z);
    return `ball ${this.ball.active ? '' : '(idle) '}p ${b.p.x.toFixed(2)},${b.p.y.toFixed(2)},${b.p.z.toFixed(2)} v ${b.v.x.toFixed(1)},${b.v.y.toFixed(1)},${b.v.z.toFixed(1)} |v| ${sp.toFixed(1)} m/s (${(sp * 3.6).toFixed(0)} km/h) spin ${(w / (2 * Math.PI)).toFixed(1)} rps`;
  }

  /** stabilised first-person eye: in the head, which leans, crouches and jumps with the body, without its sway */
  private readonly steadyEye = new SteadyEye();
  private readonly eye = this.steadyEye.at;
  private updateEye(dt: number): void {
    const v = this.views.get(this.me);
    if (!v) return;
    const me = this.me;
    this.steadyEye.update(v.eyePos, me.rpos, me.ryaw, me.height, me.state === 'air', dt, me.duck > 0);
  }

  private follow: FollowTarget = { root: new THREE.Vector3(), eye: new THREE.Vector3(), sprint: 0, height: 1.95, side: 1 };
  private _aim = new THREE.Vector3();

  /** the ball in a server's hands (null: in nobody's, or the simulation's is in play) */
  private inHands(): { x: number; y: number; z: number } | null {
    for (const [a, v] of this.views) {
      const h = this.holds(a, v);
      if (h) return h;
    }
    return null;
  }

  /** ...in this one's */
  private holds(a: Athlete, v: AthleteView): { x: number; y: number; z: number } | null {
    return !this.ball.active || this.ball.state.rest || a.action?.kind === 'toss' ? v.heldBall : null;
  }

  render(realDt: number, draw = true): void {
    if (this.userViewDirty) this.rebuildUserView();
    const alpha = this.accum / (1 / SIM.hz);
    for (const a of this.athletes) a.interpolate(alpha);
    this.ball.interpolate(alpha, this.hitStop > 0);
    this.ballView.sync();
    // the net's mesh goes with a ball that is in it
    this.arena.netPress(this.ball.active ? this.ball.rpos : null);
    this.arena.antennae(this.ball.state);
    const step = 1 / SIM.hz;
    const tr = this.simTime - step * (1 - alpha);
    const animDt = Math.max(0, tr - this.lastRenderSimT);
    this.lastRenderSimT = tr;
    const ownEyes = this.rig.mode === 'fp' && !this.inMenu;
    const mine = this.views.get(this.me);
    if (mine && ownEyes !== this.eyes) this.swapBodies(mine);
    const drawn = [...this.views];
    if (this.offScreen) drawn.push([this.me, this.offScreen]);
    for (const [a, v] of drawn) {
      a.ballPos = this.ball.active ? this.ball.rpos : null;
      a.ballVel = this.ball.active ? this.ball.state.v : null;
      v.passZone = this.contact.platformPoint(a, v.passZone ?? new THREE.Vector3());
      v.passHelp = this.contact.passHelp(a);
      v.flight = this.ball.active ? this.ball.ensurePrediction(this.env) : null;
      v.setZone = this.contact.handsPoint(a, v.setZone ?? new THREE.Vector3());
      // (the eyes between points, yours too: `TeamAI.gazeAt`)
      if (a.gaze) a.lookAt.set(a.gaze.x, a.gaze.y, a.gaze.z);
      else if (this.ball.active) a.lookAt.copy(this.ball.rpos);
      a.alert = this.ball.active && !this.ball.state.rest ? 1 : 0;
      v.setFirstPerson(a === this.me && (v === this.offScreen) !== ownEyes);
      v.netTop = this.env.netTop;
      v.update(animDt, tr);
    }
    if (this.referees?.group.visible)
      this.referees.update(animDt, tr, {
        ball: this.ball.active ? this.ball.rpos : null,
        live: this.ballLive,
        people: this.athletes.map((a) => a.rpos),
        ends: this.ends,
        netTop: this.env.netTop,
      });
    this.ballView.held = this.inHands();
    this.ballView.update(realDt, this.simTime, this.env);
    this.fx.update(animDt);
    this.rig.ballPos = this.ball.active ? this.ball.rpos : null;
    if (this.ball.active && this.debug.visible) this.gizmos.updatePath(this.ball.ensurePrediction(this.env), this.simTime);
    const me = this.me;
    const f = this.follow;
    f.root.copy(me.rpos);
    this.updateEye(realDt);
    f.eye.copy(this.eye);
    f.sprint = me.sprint;
    f.height = me.height;
    f.side = me.side;
    f.freeOfNet = pastTheNet(me.rpos.x, me.rpos.z, me.side, me.duck);
    this.rig.frozen = this.hitStop > 0;
    // a phone has its own field of view (the touch controls can come on mid-game, at the first touch)
    this.rig.baseFov = this.input.touch ? this.settings.touchFov : this.settings.fov;
    this.rig.update(realDt, this.inMenu ? null : f);
    const cues = this.settings.setRing && this.ball.active && this.ball.visible && !this.inMenu;
    this.setRing.update(this.setPrev, this.ball.rpos, tr, this.rig.camera, cues);
    const last = this.contact.lastSetResult;
    const yours = !this.inMenu && !!this.mode?.userSetsNext?.();
    const barFor = this.setPrev ?? (yours ? this.setComing : null);
    const fp = this.settings.firstPerson;
    this.setBar.update(barFor, last?.athlete === me ? last : null, this.ball.rpos, this.rig.camera, tr, realDt, cues, fp);
    // who the set goes to is not timing: it has its own switch (Settings: Set arc and hitter marker)
    this.setGuide.update(barFor, this.rig.camera, realDt, this.settings.setArc && this.ball.active && this.ball.visible && !this.inMenu);
    // where to stand for your set, instead of where the ball would land
    const spot = yours && !this.setPrev?.absorbing ? this.contact.setSpot(me, this.spotP) : null;
    // (a second ring: your body is going up for this one, or already has)
    const jumping = !!spot && (me.state === 'air' || me.state === 'load' || !!this.contact.setCatch(me)?.jump);
    this.setSpot.update(spot, me.rpos, realDt, jumping);
    // looking up at the ball in first person the floor is out of view: the same spot on a dial
    this.setRadar.update(fp && !this.inMenu ? spot : null, me.rpos, this.rig.yaw);
    // the ball's landing ring, unless one of those rings says where to stand instead; the lesson
    // shows where your feet go, so the ring beside it would be a second ring to read
    this.ball.showMarker = this.settings.landingMarker && !spot && !this.setPrev?.absorbing && !this.tutorial.teaching;
    this.fadeBodies();
    this.arena.update(realDt);
    // the buffer holds live play (plus a short tail for the ball settling) only: a dead ball
    // does not push the last highlight out of it. A ball in the air always counts (the toss
    // and wind-up of a serve come before the rally goes live). Recorded once the eye and the
    // net's shape are this frame's, so the channels are not a frame behind the bodies
    if (!this.fx.ballDead() || this.ball.active) this.recordUntil = this.fx.replay.playedTo = tr + 1.0;
    // (the rewind slider goes back over the walk to the next serve as well)
    if (tr <= this.recordUntil || this.mode?.rewinds?.()) this.fx.replay.record(tr, this.ballView.mesh, this.ballView.mesh.visible);
    this.updateAimReticle(realDt);
    this.hud.update(realDt);
    if (!this.routeView()) this.routesOpen = false;
    this.onFrame?.();
    if (this.mode && !this.inMenu) {
      const tutoring = this.tutorial.active;
      const base = tutoring ? this.tutorial.hint() : this.mode.hint();
      const replay = !tutoring && this.fx.replayAvailable() ? ` · ${kbd('R')} replay last attempt` : '';
      const point = !tutoring && this.fx.pointAvailable() ? ` · hold ${kbd('R')} whole point` : '';
      this.hud.setHint(base + replay + point, tutoring);
    }
    this.hud.setCrosshair(!this.inMenu, me.state === 'air');
    this.hud.setLoad(
      me.state === 'load' && !this.inMenu ? clamp01((me.loadT - PLAYER.loadMin * 0.5) / (PLAYER.loadMax - PLAYER.loadMin * 0.5)) : null,
    );
    // spike wind-up: power ring, a tick at full charge, a swish on release
    const wind = me.action?.kind === 'windup' ? me.action : null;
    const charge = wind ? ContactSystem.chargeFor(this.simTime - wind.t0) : -1;
    // (the same ring shows how high a toss being held will go, with a mark at the serve's own height)
    this.hud.setCharge(this.inMenu ? null : wind ? charge : this.actions.tossHold(), wind ? null : tossGroove() / SERVE.hold.full);
    // the spike's timing collar (Settings: Spike timing collar): a swing's, so not in a jump set unless you wind up
    const collarErr =
      this.idealValid && me.state === 'air' && (me.airIntent !== 'set' || !!wind) && !this.inMenu
        ? this.simTime + ContactSystem.swingLead(wind ? charge : 0) - this.idealCache.t
        : null;
    this.hud.setTiming(collarErr !== null && (this.tutorial.active || this.settings.spikeCollar) ? collarErr : null);
    if (charge >= 1 && this.lastCharge < 1) this.fx?.audio.chargeFull();
    if (!wind && me.action?.kind === 'swing' && me.action !== this.swished) {
      this.swished = me.action;
      if (!me.action.tip) this.fx?.audio.swish(me.action.charge);
    }
    this.lastCharge = charge;
    if (!draw) return;
    this.draw();
    if (this.debug.visible) this.debug.update(this.debugInfo());
  }

  /** fade our own body when the TP camera is very close, and anyone standing in the camera's way */
  private fadeBodies(): void {
    const camPos = this.rig.camera.position;
    for (const [a, v] of this.views) {
      const at = v.root.position;
      if (a === this.me) {
        v.setOpacity(this.rig.mode === 'tp' ? clamp01((this.rig.tpCamToPivot - 0.5) / 0.6) * 0.75 + 0.25 : 1);
        continue;
      }
      if (this.rig.mode !== 'tp' && this.rig.mode !== 'fp') {
        v.setOpacity(1);
        continue;
      }
      // distance from the camera to the athlete's body axis
      const dx = camPos.x - at.x;
      const dz = camPos.z - at.z;
      const inBody = camPos.y > at.y - 0.1 && camPos.y < at.y + a.height + 0.15;
      const d = Math.hypot(dx, dz);
      v.setOpacity(inBody ? clamp01((d - 0.35) / 0.5) * 0.8 + 0.2 : 1);
    }
  }

  private updateAimReticle(dt: number): void {
    const me = this.me;
    const mat = this.aimReticle.material as THREE.MeshBasicMaterial;
    // (a serve is aimed from the toss to the hit: the run-up under a jump serve's toss is longer than the toss's own pose)
    const show =
      !this.inMenu &&
      (me.state === 'air' ||
        me.state === 'load' ||
        me.action?.kind === 'toss' ||
        me.action?.kind === 'windup' ||
        this.contact.serving === me);
    mat.opacity = lerp(mat.opacity, show ? 0.75 : 0, damp(12, dt));
    this.aimReticle.visible = mat.opacity > 0.02;
    if (this.aimReticle.visible) {
      this.aimTargetFor(me, this._aim);
      this.aimReticle.position.set(this._aim.x, 0.013, this._aim.z);
    }
  }

  private lastCharge = -1;
  private swished: unknown = null;

  notePress(at: number, ideal: number): void {
    this.lastPress = { at, ideal };
  }

  private debugInfo(): DebugInfo {
    const me = this.me;
    let window: DebugInfo['window'] = null;
    if (this.idealValid) {
      const w = me.action?.kind === 'windup' ? me.action : null;
      const ideal = this.idealCache.t - this.simTime - ContactSystem.swingLead(w ? ContactSystem.chargeFor(this.simTime - w.t0) : 1);
      window = {
        now: 0,
        ideal,
        perfect: TIMING.spikePerfect,
        good: TIMING.spikeGood,
        ok: TIMING.spikeOk,
        label: `release in ${(ideal * 1000).toFixed(0)} ms · miss dist ${this.idealCache.d.toFixed(2)} m`,
      };
      this.gizmos.contact.visible = true;
      this.gizmos.contact.position.copy(this.idealCache.point);
      this.gizmos.reach.visible = true;
      this.gizmos.reach.position.copy(this.idealCache.point);
      this.gizmos.reach.scale.setScalar(this.contact.reach(me));
    } else {
      this.gizmos.contact.visible = false;
      this.gizmos.reach.visible = false;
    }
    const act = me.lastAction ?? me.action;
    if (act && act.kind === 'swing') {
      this.gizmos.lastHit.visible = true;
      this.gizmos.lastHit.position.copy(act.contactPoint);
    }
    const lp = this.lastPress ? ` last release err ${(this.lastPress.at * 1000).toFixed(0)} ms` : '';
    return {
      fps: this.stats.now.fps,
      frameMs: this.frameMs,
      stepMs: this.stepMs,
      steps: this.stepsThisFrame,
      lines: [
        `me ${me.role} ${me.state} pos ${me.pos.x.toFixed(2)},${me.pos.y.toFixed(2)},${me.pos.z.toFixed(2)} spd ${me.speed.toFixed(2)} jump ${me.jumpH.toFixed(2)}`,
        `graphics ${this.quality === 'custom' ? 'Custom' : GRAPHICS_LEVEL_LABELS[this.quality]} x${this.renderer.getPixelRatio().toFixed(2)} · cam ${this.rig.mode} yaw ${this.rig.yaw.toFixed(2)} pitch ${this.rig.pitch.toFixed(2)} timescale ${(this.timeScale * this.slowmo).toFixed(2)}`,
        `draws ${this.renderer.info.render.calls} tris ${this.renderer.info.render.triangles} mem geo ${this.renderer.info.memory.geometries} tex ${this.renderer.info.memory.textures}`,
        this.ballDebug(),
        `action ${me.action ? me.action.kind : '-'} grade ${act?.grade ?? '-'} err ${act ? (act.err * 1000).toFixed(0) : '-'} ms${lp}`,
        ...(this.mode?.debugLines?.() ?? []),
      ],
      window,
    };
  }
}
