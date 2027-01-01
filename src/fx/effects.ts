import * as THREE from 'three';
import { AUDIO, BALL, FX, REFEREE, type Settings } from '../config';
import { clamp, clamp01, damp, lerp, smooth01, wrapAngle, yawFromDir } from '../core/mathx';
import type { Emitter } from '../core/events';
import type { Input } from '../core/input';
import type { CameraRig, FollowTarget } from '../camera/cameraRig';
import type { AthleteView } from '../character/athleteView';
import type { Athlete, Grade } from '../game/athlete';
import type { BallEntity, TouchKind } from '../game/ballEntity';
import type { ContactEvent, ContactSystem } from '../game/contact';
import type { GameEvents } from '../game/gameEvents';
import type { Mode, ModeId } from '../game/modes/mode';
import { AttemptTracker, type Attempt } from '../game/attempt';
import { pastTheNet } from '../game/netLimits';
import { AudioEngine } from '../audio/audio';
import type { Hud } from '../ui/hud';
import type { BallView } from '../world/ballView';
import { makeBlobTexture, makeCrackTexture, makeRingTexture } from '../world/textures';
import { SpritePool, StreakPool } from './particles';
import { Replay, type ReplayEvent } from './replay';
import { touchData, type Who } from './tapeMarks';
import { Trail } from './trail';

interface Ring {
  mesh: THREE.Mesh;
  t: number;
  dur: number;
  size: number;
  strength: number;
}

interface Decal {
  mesh: THREE.Mesh;
  t: number;
}

/** what a replay is watched through: the TV's camera, behind your player, your own eyes */
export type ReplayView = 'tv' | 'behind' | 'eyes';
const VIEWS: readonly ReplayView[] = ['tv', 'behind', 'eyes'];
const VIEW_NAME: Record<ReplayView, string> = { tv: 'TV', behind: 'BEHIND YOU', eyes: 'YOUR EYES' };

/**
 * What the effects read of the game, and the two things they may change: the hit-stop they ask for
 * and the camera they borrow for a replay. The app's `Game` is one; the effects do not import it.
 */
export interface EffectsHost {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly rig: CameraRig;
  readonly events: Pick<Emitter<GameEvents>, 'on'>;
  readonly input: Pick<Input, 'clearEdges'>;
  readonly hud: Pick<Hud, 'message'>;
  readonly settings: Settings;
  readonly simTime: number;
  readonly ball: BallEntity;
  readonly ballView: BallView;
  readonly me: Athlete;
  readonly views: ReadonlyMap<Athlete, AthleteView>;
  readonly contact: ContactSystem;
  readonly mode: Pick<Mode, 'ballDead' | 'userBall' | 'pointStart' | 'refereed'> | null;
  readonly modeId: ModeId;
  readonly inMenu: boolean;
  readonly paused: boolean;
  /** seconds the frame loop holds the play still after a clean hit: the effects ask, the loop spends it */
  hitStop: number;
  crowd(amount: number, cheer?: boolean): void;
  /** how loaded the user's set is, 0..1, or null when no set is charging */
  setLoading(): number | null;
}

/**
 * The juice: turns game events into sparks, trails, shockwaves, dust, crack
 * decals, hand flashes, hit-stop, camera shake, sound and the slow-motion
 * replay. Everything scales with timing quality so a Perfect feels earned.
 */
export class Effects {
  readonly audio = new AudioEngine();
  /** which way round the hall stands (a match's change of ends): the whole-point replay's camera is in the stands, so it changes sides with them */
  ends: 1 | -1 = 1;
  readonly sparks = new StreakPool(600);
  readonly dust: SpritePool;
  readonly glow: SpritePool;
  readonly trail = new Trail(30);
  readonly replay = new Replay(FX.replaySeconds);
  /** the user's attempts at the ball, good and bad; the last one is replayable with R while the ball is dead */
  readonly attempts = new AttemptTracker();
  /** when the ball first hit the floor since its last touch (before that touch: it is still up) */
  private downT = -1;
  /** the replay on screen is of a miss: the camera keeps the player in frame, not only the ball */
  private cineMiss = false;
  private rings: Ring[] = [];
  private decals: Decal[] = [];
  private decalNext = 0;
  private pendingImpact: { q: number; perfect: boolean; user: boolean; speed: number } | null = null;
  private replayAt = -1;
  private replayFrom = 0;
  private replayTo = 0;
  replaying = false;
  /** what is on record is looked at from outside your body: not through your eyes, nor back in first person (`tapeStep`) */
  get fromOutside(): boolean {
    return this.replaying ? this.replayView !== 'eyes' : !this.g.settings.firstPerson;
  }
  /** the camera the replay is watched through: R cycles it, V goes to your eyes and back */
  replayView: ReplayView = 'tv';
  private viewBeforeEyes: ReplayView = 'tv';
  /** the replay on screen is the whole point (R held), not the last attempt */
  private whole = false;
  /** the whole point's attacks, each cut to close up on the TV: when and where it was hit, and from when the camera is on it */
  private attacks: { t: number; from: number; at: THREE.Vector3 }[] = [];
  private cut: { t: number; from: number; at: THREE.Vector3 } | null = null;
  private tvLook = new THREE.Vector3();
  /** the TV's camera starts where it should (a fresh view) instead of gliding there */
  private tvSnap = true;
  private tvPos = new THREE.Vector3();
  /** where your eyes point in a replay now, and how fast they turn */
  private eyesYaw = 0;
  private eyesPitch = 0;
  private eyesVel = { yaw: 0, pitch: 0 };
  private eyesSnap = true;
  /** where the user's eye was, where they looked and how low they were ducking (`Athlete.duck`) at the moment replayed (a replay channel fills it in) */
  readonly replayCam = { eye: new THREE.Vector3(), yaw: 0, pitch: 0, duck: 0 };
  /** the live aim, kept while a replay borrows the camera's yaw and pitch */
  private liveAim = { yaw: 0, pitch: 0 };
  private follow: FollowTarget = { root: new THREE.Vector3(), eye: new THREE.Vector3(), sprint: 0, height: 1.95, side: 1 };
  private cineA = new THREE.Vector3();
  private cineB = new THREE.Vector3();
  private cineLookA = new THREE.Vector3();
  private letterbox: HTMLDivElement;
  private replayTag: HTMLDivElement;
  private viewTag: HTMLElement;
  private flashes: { m: THREE.Sprite; t: number; follow: THREE.Vector3 | null }[] = [];
  /** shock rings in the air around a Perfect spike's path */
  private airRings: Ring[] = [];
  /** ball squash on contact / floor slam */
  private sq = { amount: 0, t: 0, q: new THREE.Quaternion() };

  constructor(
    private g: EffectsHost,
    parent: HTMLElement,
  ) {
    const scene = g.scene;
    scene.add(this.sparks.mesh);
    this.dust = new SpritePool(220, makeBlobTexture(0, 0.35), false);
    this.dust.drag = 3.2;
    this.dust.gravity = 0.25;
    this.glow = new SpritePool(80, makeBlobTexture(0, 0.2), true);
    this.glow.drag = 6;
    this.glow.gravity = 0;
    scene.add(this.dust.points, this.glow.points, this.trail.mesh);
    // shockwave rings
    const ringTex = makeRingTexture(0.16);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: ringTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.renderOrder = 4;
      scene.add(m);
      this.rings.push({ mesh: m, t: 1, dur: 0.4, size: 3, strength: 0 });
    }
    const airTex = makeRingTexture(0.07);
    for (let i = 0; i < 2; i++) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: airTex,
          color: new THREE.Color(3.2, 2.6, 1.7),
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
          forceSinglePass: true,
          blending: THREE.AdditiveBlending,
        }),
      );
      m.visible = false;
      m.renderOrder = 7;
      scene.add(m);
      this.airRings.push({ mesh: m, t: 1, dur: 0.2, size: 1, strength: 0 });
    }
    // crack decals
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(1.5, 1.5),
        new THREE.MeshBasicMaterial({
          map: makeCrackTexture(11 + i * 7),
          transparent: true,
          opacity: 0,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -4,
        }),
      );
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.renderOrder = 3;
      scene.add(m);
      this.decals.push({ mesh: m, t: 1e9 });
    }
    // hand / contact flashes
    const flashMat = new THREE.SpriteMaterial({
      map: makeBlobTexture(0, 0.15),
      color: new THREE.Color(3, 3.2, 3.6),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(flashMat.clone());
      s.visible = false;
      s.renderOrder = 8;
      scene.add(s);
      this.flashes.push({ m: s, t: 1, follow: null });
    }
    this.letterbox = document.createElement('div');
    this.letterbox.className = 'letterbox';
    this.replayTag = document.createElement('div');
    this.replayTag.className = 'replay-tag';
    // (a phone has no keys: REPLAY changes the view, any other touch ends the replay)
    this.replayTag.innerHTML =
      '<span>●</span> REPLAY <b class="replay-view"></b>' +
      '<small class="only-kb">R view · V your eyes · S slow-mo on/off · any other key to skip</small><small class="only-tc">REPLAY: view · tap to skip</small>';
    this.viewTag = this.replayTag.querySelector('.replay-view')!;
    parent.append(this.letterbox, this.replayTag);

    this.replay.onEvent = (e) => this.playEvent(e, true);
    this.wire();
  }

  /** the referee's whistles still to come, a moment after a rally is called (on the page's clock) */
  private readonly whistles = new Set<ReturnType<typeof setTimeout>>();

  private wire(): void {
    const g = this.g;
    const ev = g.events;
    ev.on('contact', (e) => this.onContact(e));
    ev.on('aiContact', (e) => {
      this.noteTouch(e.kind, g.ball.pos, e.athlete, null);
      this.trail.intensity = 0;
      this.trail.fade();
      this.pendingImpact = null;
      if (e.kind === 'set') this.audio.set();
      if (e.kind === 'pass' || e.kind === 'dig') this.audio.pass(0.5);
    });
    ev.on('floatBreak', (e) => {
      // a float breaking is hard to see from behind the server: a ring pops round the ball where it turns
      const b = g.ball.pos;
      const v = g.ball.vel;
      const data = { x: b.x, y: b.y, z: b.z, vx: v.x, vy: v.y, vz: v.z, s: e.strength };
      this.playEvent({ t: g.simTime, kind: 'float', data }, false);
      this.replay.addEvent(g.simTime, 'float', data);
    });
    ev.on('ballEvent', (e) => {
      if (e.kind === 'floor') {
        this.noteBallDown(e.x, e.z);
        const imp = this.pendingImpact;
        if (imp && e.impact > 6) {
          this.pendingImpact = null;
          const data = { x: e.x, z: e.z, q: imp.q, perfect: imp.perfect ? 1 : 0, speed: imp.speed, user: imp.user ? 1 : 0 };
          this.playEvent({ t: g.simTime, kind: 'impact', data }, false);
          this.replay.addEvent(g.simTime, 'impact', data);
          const h = this.lastAttempt;
          if (imp.user && h && !h.impact && (h.kind === 'spike' || h.kind === 'serve')) {
            h.impact = new THREE.Vector3(e.x, 0, e.z);
            h.impactT = g.simTime;
          }
          if (imp.perfect && imp.user && g.settings.replays && FX.replayEnabled && !g.inMenu) {
            this.replayAt = g.simTime + 0.55;
            this.replayTo = g.simTime + FX.replayPost;
            this.replay.impact.set(e.x, 0, e.z);
            this.replay.impactT = g.simTime;
          }
        } else this.audio.floor(e.impact);
        if (e.impact > 4) this.puff(e.x, 0.05, e.z, 4, 0.18, 0.5);
      } else if (e.kind === 'net' || e.kind === 'tape') this.audio.net(e.impact);
      else if (e.kind === 'antenna') this.audio.antenna();
      else if (e.kind === 'board' || e.kind === 'post') this.audio.floor(e.impact * 0.6);
    });
    ev.on('land', ({ athlete, impact }) => {
      if (!this.near(athlete.pos)) return;
      this.audio.land(impact);
      if (impact > 3.4) {
        this.audio.squeak(0.4);
        this.puff(athlete.pos.x, 0.05, athlete.pos.z, 5, 0.22, 0.6);
      }
      if (athlete.isUser) g.rig.addTrauma(FX.shakeLand * clamp01(impact / 4.5));
    });
    ev.on('step', ({ athlete, speed }) => {
      const near = this.near(athlete.pos, 9);
      this.audio.step(speed, near);
      if (near && speed > 4.2 && Math.random() < 0.25) this.audio.squeak(0.3);
    });
    ev.on('takeoff', ({ athlete }) => {
      if (this.near(athlete.pos, 10)) this.audio.squeak(0.8);
    });
    // the referees' whistles: for the serve as it is authorised, and to end a rally, a reaction after the fault.
    // One each: the second referee has a whistle of their own, and once one has blown the other does not
    ev.on('serveWhistle', () => this.audio.whistle('serve'));
    ev.on('call', ({ whistle }) => {
      const id = setTimeout(() => {
        this.whistles.delete(id);
        this.audio.whistle(whistle);
      }, REFEREE.time.react * 1000);
      this.whistles.add(id);
    });
    ev.on('point', ({ won, home, away }) => this.replay.addEvent(g.simTime, 'point', { won: won ? 1 : 0, home, away }));
    ev.on('crowd', ({ amount, cheer }) => this.audio.crowd(amount, cheer));
    // a flashback: the replays forget what came after, and the ball's trail and its marks on the floor go
    ev.on('flashback', ({ t }) => {
      // (a call of the moment you left is not whistled once you are back)
      for (const id of this.whistles) clearTimeout(id);
      this.whistles.clear();
      if (this.replaying) this.endReplay();
      this.replay.rewind(t);
      this.replayAt = -1;
      this.pendingImpact = null;
      this.attempts.reset();
      this.downT = -1;
      this.trail.intensity = 0;
      this.trail.fade();
      // (a crack where the ball will land is a ball that has not landed yet: it goes, as for a replay)
      this.clearFloor();
    });
    ev.on('setterCall', ({ athlete, call }) => {
      // (a set is on, in system or semi-system: the short "go!", whatever the bubble names, as an
      // in-system 1! or FAST! has always shouted. Turned down: a voice for each set's name; the
      // bubble's colour, gold, says the pass was semi-system)
      const d = athlete.pos.distanceTo(g.rig.camera.position);
      this.audio.shout(call === 'in' || call === 'semi' ? 'go' : call === 'out' ? 'high' : 'help', clamp01(1.2 - d / 12));
    });
  }

  private near(p: THREE.Vector3, r = 12): boolean {
    return p.distanceTo(this.g.rig.camera.position) < r;
  }

  private onContact(e: ContactEvent): void {
    const g = this.g;
    const user = e.athlete.isUser;
    const p = e.point;
    // every go at the ball can be watched again: a clean contact, a poor one, a swing that found nothing
    if (user && !g.inMenu) this.attempts.contact(g.simTime, e.kind, e.grade, p, e.athlete.pos, g.ball.pos);
    if (e.grade !== 'Miss') this.noteTouch(e.kind, p, e.athlete, user ? e.grade : null);
    else if (user) this.replay.addEvent(g.simTime, 'miss', touchData(e.kind, 'you', null));
    // a new touch ends the previous ball's trail (attacks re-ignite their own) and
    // cancels the previous attack's floor-impact package (a blocked/dug Perfect spike
    // must not crack the floor wherever the ball later drops)
    if (e.kind === 'pass' || e.kind === 'dig' || e.kind === 'set' || e.kind === 'block') {
      this.trail.intensity = 0;
      this.trail.fade();
      this.pendingImpact = null;
    }
    switch (e.kind) {
      case 'spike':
      case 'serve': {
        if (e.grade === 'Miss') return;
        const q = e.quality;
        const vel = g.ball.vel;
        const data = {
          x: p.x,
          y: p.y,
          z: p.z,
          q,
          perfect: e.perfect ? 1 : 0,
          vx: vel.x,
          vy: vel.y,
          vz: vel.z,
          serve: e.kind === 'serve' ? 1 : 0,
        };
        this.playEvent({ t: g.simTime, kind: 'spike', data }, false);
        this.replay.addEvent(g.simTime, 'spike', data);
        this.pendingImpact = { q, perfect: e.perfect, user, speed: e.speed };
        if (user || this.near(p, 8)) {
          if (e.perfect && user) {
            // the harder it was hit, the longer the freeze and the bigger the punch
            const pw = AudioEngine.powerFromSpeed(e.speed);
            g.hitStop = (FX.hitStopPerfect + FX.hitStopPower * pw) * FX.intensity;
            // the frame that is held shows the ball on the hand, where it was touched
            g.ball.holdDrawn(p.x, p.y, p.z);
            g.rig.addTrauma(FX.shakePerfect * FX.intensity);
            g.rig.punchFov(-FX.fovPunch * (0.5 + 0.5 * pw) * (g.rig.mode === 'fp' ? FX.fpPunchScale : 1) * FX.intensity);
            g.rig.kick(-FX.kickContact * pw * FX.intensity, 0);
            this.audio.perfectChime();
            if (!this.replay.playing) {
              this.replay.contactT = g.simTime;
              this.replayFrom = g.simTime - FX.replayPre;
              this.replay.focus.copy(p);
            }
          } else if (user) g.rig.addTrauma(FX.shakeGood * q);
          else g.rig.addTrauma(0.12 * q);
        }
        break;
      }
      case 'tip':
        // (carried in a joust; where there are referees it is their call)
        if (e.fault && !g.mode?.refereed) this.audio.whistle();
        // (a roll shot is the palm and the fingers over the ball: duller than fingertips)
        this.audio.tip(e.shot === 'roll' ? AUDIO.softTouch.roll : 1);
        this.trail.ignite(0, 0.25, g.ball.rpos);
        break;
      case 'block': {
        // a joust: the ball squeezed out from between the hands, no slap
        if (e.shot === 'joust') {
          this.audio.tip(AUDIO.softTouch.joust);
          this.trail.ignite(0, 0.25, g.ball.rpos);
          if (user) g.rig.addTrauma(FX.shakeGood * e.quality);
          if (e.grade === 'Perfect' || e.grade === 'Good') g.crowd(user ? 1.0 : 0.5, true);
          break;
        }
        // (a tip hit down is no stuffed spike: a light slap, and no light on the palms, both of them on the ball you watch go down)
        const slam = !!e.athlete.action?.slam;
        const stuff = e.quality >= 0.7 && !slam;
        const v = slam ? undefined : g.views.get(e.athlete);
        // the spray where the ball met the hand; the ball itself (held for the hit-stop) at its centre
        const hand = e.touch ?? p;
        this.blockFx(hand, stuff, v, user && g.rig.mode === 'fp', false);
        // the replay plays it back on the replayed blocker's hands
        this.replay.addEvent(g.simTime, 'block', {
          x: hand.x,
          y: hand.y,
          z: hand.z,
          stuff: stuff ? 1 : 0,
          view: v ? this.replay.views.indexOf(v) : -1,
        });
        if (user || this.near(p, 6)) {
          g.rig.addTrauma(FX.shakeBlock * (stuff ? 1 : 0.5) * (user ? 1 : 0.4));
          if (user && stuff) {
            g.hitStop = FX.hitStopBlock;
            g.ball.holdDrawn(p.x, p.y, p.z);
          }
        }
        if (stuff || slam) g.crowd(user ? 1.0 : 0.5, true);
        break;
      }
      case 'pass':
      case 'dig': {
        const a = e.athlete;
        // how hard the ball hit the arms: heard, seen on the ball, and felt when they are yours
        const H = FX.passHit;
        // (a hand flat on the floor under it: a slap, however soft the ball)
        const hard = Math.max(e.pancake ? H.pancake : 0, clamp01(((e.incoming ?? H.soft) - H.soft) / (H.hard - H.soft)));
        this.audio.pass(lerp(H.sound[0], H.sound[1], hard));
        const out = new THREE.Vector3(g.ball.vel.x, g.ball.vel.y, g.ball.vel.z);
        if (out.lengthSq() > 1e-6) this.squash(out.normalize(), H.squash * hard * FX.intensity);
        if (user) {
          g.rig.kick(-H.nod * hard * FX.intensity, -H.drop * hard * FX.intensity);
          g.rig.addTrauma(H.shake * hard * FX.intensity);
        }
        const at = e.pancake ? p : a.pos;
        this.puff(at.x, 0.06, at.z, e.kind === 'dig' ? 9 : 5, e.kind === 'dig' ? 0.32 : 0.2, 0.75);
        this.glowAt(p, 0.14, new THREE.Color(0.7, 0.65, 0.55));
        if (e.kind === 'dig' || e.pancake) g.crowd(e.grade === 'Perfect' || e.grade === 'Good' ? 0.55 : 0.25, true);
        break;
      }
      case 'set':
        // held too long, in a drill with no referees: the whistle, at once (where there are, it is their call)
        if (e.fault === 'lift' && !g.mode?.refereed) this.audio.whistle();
        this.audio.set(1, user ? e.grade : null);
        if (e.perfect && user) this.glowAt(p, 0.14, new THREE.Color(1.0, 0.95, 0.7));
        break;
    }
  }

  /** every touch goes on the record: the whole point slows down for a hit (a spike, a serve) and cuts close for an attack */
  private noteTouch(kind: TouchKind, at: { x: number; y: number; z: number }, by: Athlete, grade: Grade | null): void {
    const attack = kind === 'spike' || kind === 'tip' || kind === 'serve';
    // the hits: a spike, a serve (a tip is a touch, not a hit)
    const hit = kind === 'spike' || kind === 'serve';
    // (whose it was and how it went: the rewind slider)
    const who: Who = by === this.g.me ? 'you' : by.side === this.g.me.side ? 'us' : 'them';
    const data = { x: at.x, y: at.y, z: at.z, hit: hit ? 1 : 0, attack: attack ? 1 : 0 };
    this.replay.addEvent(this.g.simTime, 'touch', { ...data, ...touchData(kind, who, grade) });
  }

  /** a block's sound, hand flashes and spray, live or from the replay (the shake and the crowd are live only) */
  private blockFx(at: THREE.Vector3, stuff: boolean, v: AthleteView | undefined, fpSelf: boolean, fromReplay: boolean): void {
    this.audio.block(stuff, this.soundRate(fromReplay));
    if (v) {
      // your own hands in first person are right at the lens: a small, cooler flash
      const size = fpSelf ? 0.12 : stuff ? 0.75 : 0.45;
      const col = fpSelf ? new THREE.Color(0.9, 1.2, 1.6) : new THREE.Color(2.2, 3.2, 4.2);
      this.flash(v.palmL, size, col);
      this.flash(v.palmR, size, col);
    }
    this.burst(at, stuff ? 26 : 10, new THREE.Color(2.5, 3.2, 4.5), 5, stuff ? (fpSelf ? 0.5 : 1) : 0.6);
    // the attack's trail ends on the hands; a stuff lights one of its own
    this.trail.intensity = 0;
    this.trail.fade();
    if (stuff) this.trail.ignite(0, 0.7, fromReplay ? at : this.g.ball.rpos);
  }

  /** a sound's playback rate: 1 live; in a replay it follows the replay's speed, pitched down only where the picture is slow */
  private soundRate(fromReplay: boolean): number {
    if (!fromReplay) return 1;
    return lerp(FX.replaySoundSlow, 1, clamp01((this.replay.speed - FX.replaySlow) / (1 - FX.replaySlow)));
  }

  /** visual events, live or from the replay */
  private playEvent(e: ReplayEvent, fromReplay: boolean): void {
    const d = e.data;
    const g = this.g;
    if (e.kind === 'spike') {
      const q = d.q;
      const perfect = d.perfect > 0.5;
      const at = new THREE.Vector3(d.x, d.y, d.z);
      const rate = this.soundRate(fromReplay);
      // the sound follows how hard the ball was actually hit (and how close it is)
      const speed = Math.hypot(d.vx, d.vy, d.vz);
      const near = fromReplay ? 1 : Math.max(0, Math.min(1, 1.35 - at.distanceTo(g.rig.camera.position) / 16));
      const pw = AudioEngine.powerFromSpeed(speed);
      this.audio.spike(pw, perfect, rate, near);
      const dir = new THREE.Vector3(d.vx, d.vy, d.vz);
      const col = perfect ? new THREE.Color(6, 3.8, 1.4) : q > 0.5 ? new THREE.Color(3.2, 3.0, 2.6) : new THREE.Color(1.6, 1.6, 1.6);
      const n = Math.round(FX.sparkCount * FX.intensity * (perfect ? 1 + 0.3 * pw : q > 0.5 ? 0.35 : 0.12));
      this.burst(at, n, col, perfect ? 11 + 3 * pw : 6, perfect ? 1.3 : 0.8, dir);
      this.glowAt(at, perfect ? 0.32 : 0.18, perfect ? new THREE.Color(2.4, 1.6, 0.7) : new THREE.Color(1.1, 1.1, 1.1));
      this.trail.ignite(perfect ? 1 : 0, perfect ? 1 : q > 0.5 ? 0.75 : 0.45, fromReplay ? at : g.ball.rpos);
      // the ball squashes on the hand: held through the hit-stop, then it wobbles back into shape
      this.squash(dir, FX.squashContact * pw * (perfect ? 1 : 0.5) * FX.intensity);
      if (perfect) {
        // a shock ring around the ball's new path, bursting out when the freeze ends. Sized and
        // dimmed by distance: in first person the contact is right in front of the lens
        const dist = at.distanceTo(g.rig.camera.position);
        const far = clamp01((dist - 1.0) / 2.5);
        this.airRing(at, dir, Math.min(0.95, dist * 0.6) * (0.6 + 0.4 * pw), lerp(0.3, 0.6, far) * (0.5 + 0.5 * pw));
      }
    } else if (e.kind === 'float') {
      const at = new THREE.Vector3(d.x, d.y, d.z);
      this.airRing(at, new THREE.Vector3(d.vx, d.vy, d.vz), FX.floatBreak.size * d.s, FX.floatBreak.strength * d.s * FX.intensity);
    } else if (e.kind === 'impact') {
      const q = d.q;
      const perfect = d.perfect > 0.5;
      const rate = this.soundRate(fromReplay);
      // how hard it comes down follows the attack's speed, continuously (a full-power spike = 1)
      const pw = AudioEngine.powerFromSpeed(d.speed);
      this.audio.floor(d.speed * (0.8 + q), pw, rate);
      this.shockwave(d.x, d.z, perfect ? 3.6 : 1.4 + q * 1.4, perfect ? 1 : 0.35 + q * 0.4, perfect);
      this.dustRing(d.x, d.z, perfect ? 34 : Math.round(10 + q * 14), perfect ? 1 : 0.6);
      if (perfect || d.speed > 26) this.crack(d.x, d.z, perfect ? 1.0 : 0.6);
      this.squash(_up, FX.squashImpact * pw * (perfect ? 1 : 0.6) * FX.intensity);
      if (perfect) {
        // a fast bright inner ring, a flash on the boards and wood chips kicked up
        this.shockwave(d.x, d.z, 1.5 + 0.5 * pw, 1, true, 0.2);
        this.glowAt(new THREE.Vector3(d.x, 0.15, d.z), 0.4 + 0.3 * pw, new THREE.Color(3.2, 2.3, 1.1), 0.2);
        this.burst(
          new THREE.Vector3(d.x, 0.06, d.z),
          Math.round(18 + 16 * pw),
          new THREE.Color(3.2, 2.2, 1.1),
          5,
          0.8,
          new THREE.Vector3(0, 7, 0),
        );
      }
      if (!fromReplay) {
        g.crowd(perfect ? 1.3 : 0.4 + q * 0.4, true);
        const dist = g.rig.camera.position.distanceTo(_v.set(d.x, 0, d.z));
        if (perfect && dist < 16) g.rig.addTrauma(0.35);
        if (perfect && d.user > 0.5) {
          // your own kill lands: the arena jolts and the moment holds for a beat
          g.rig.kick(0, -FX.kickImpact * pw * clamp01(1.5 - dist / 18) * FX.intensity);
          g.hitStop = Math.max(g.hitStop, FX.hitStopImpact * pw * FX.intensity);
          // ...with the ball on the floor
          g.ball.holdDrawn(d.x, BALL.radius, d.z);
        }
      }
    } else if (e.kind === 'block' && fromReplay) {
      // (live blocks run blockFx from onContact, with the live view)
      this.blockFx(new THREE.Vector3(d.x, d.y, d.z), d.stuff > 0.5, this.replay.views[d.view], false, true);
    }
  }

  // ------------------------------------------------------------ primitives
  burst(at: THREE.Vector3, n: number, col: THREE.Color, speed: number, size: number, dir?: THREE.Vector3): void {
    const dl = dir ? dir.length() : 0;
    for (let i = 0; i < n; i++) {
      // a cone along the ball's new direction plus a spherical spray
      let vx = Math.random() * 2 - 1;
      let vy = (Math.random() * 2 - 1) * 0.8 + 0.3;
      let vz = Math.random() * 2 - 1;
      const l = Math.hypot(vx, vy, vz) || 1;
      const s = speed * (0.35 + Math.random() * 0.9);
      vx = (vx / l) * s;
      vy = (vy / l) * s;
      vz = (vz / l) * s;
      if (dir && dl > 1 && i % 2 === 0) {
        vx += (dir.x / dl) * speed * 0.9;
        vy += (dir.y / dl) * speed * 0.9;
        vz += (dir.z / dl) * speed * 0.9;
      }
      const k = 0.6 + Math.random() * 0.6;
      this.sparks.emit(
        at.x,
        at.y,
        at.z,
        vx,
        vy,
        vz,
        0.25 + Math.random() * 0.45,
        size * (0.06 + Math.random() * 0.05),
        col.r * k,
        col.g * k,
        col.b * k,
      );
    }
  }

  private glowAt(at: THREE.Vector3, size: number, col: THREE.Color, life = 0.16): void {
    this.glow.emit(at.x, at.y, at.z, 0, 0, 0, life, size, 0.8, col.r, col.g, col.b);
  }

  /** a shock ring in the air, square to the ball's new direction, expanding fast */
  private airRing(at: THREE.Vector3, dir: THREE.Vector3, size: number, strength: number): void {
    if (dir.lengthSq() < 1e-6) return;
    const r = this.airRings.find((q) => q.t >= 1) ?? this.airRings[0];
    r.t = 0;
    r.dur = 0.2;
    r.size = size;
    r.strength = strength;
    r.mesh.position.copy(at);
    r.mesh.lookAt(_v.copy(at).add(dir));
    r.mesh.scale.setScalar(0.05);
    r.mesh.visible = true;
  }

  /** squash the ball along `dir` by `amount` (fraction); it holds while time is frozen, then wobbles back */
  private squash(dir: THREE.Vector3, amount: number): void {
    if (amount <= 0.01 || dir.lengthSq() < 1e-6) return;
    this.sq.amount = amount;
    this.sq.t = 0;
    this.sq.q.setFromUnitVectors(_z, _v.copy(dir).normalize());
  }

  private applySquash(dt: number): void {
    const sq = this.sq;
    const mesh = this.g.ballView.mesh;
    if (sq.amount <= 0) return;
    sq.t += dt;
    // a damped wobble: compressed, overshoots long, settles (~0.2 s)
    const a = sq.amount * Math.exp(-sq.t / 0.05) * Math.cos(sq.t * 2 * Math.PI * 13);
    if (sq.t > 0.25) {
      sq.amount = 0;
      mesh.matrixAutoUpdate = true;
      return;
    }
    // M = T * Rd * S * Rd^-1 * Rspin: scale along the squash axis, the spin rotation inside it
    const side = 1 / Math.sqrt(Math.max(0.3, 1 - a)); // keep the volume roughly constant
    _m1.makeRotationFromQuaternion(mesh.quaternion);
    _m2.makeRotationFromQuaternion(sq.q).transpose();
    _m1.premultiply(_m2);
    _m1.premultiply(_m2.makeScale(side, side, 1 - a));
    _m1.premultiply(_m2.makeRotationFromQuaternion(sq.q));
    _m1.setPosition(mesh.position);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(_m1);
    mesh.matrixWorldNeedsUpdate = true;
  }

  private puff(x: number, y: number, z: number, n: number, size: number, alpha: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 0.4 + Math.random() * 0.9;
      const shade = 0.62 + Math.random() * 0.12;
      this.dust.emit(
        x + Math.cos(a) * 0.1,
        y,
        z + Math.sin(a) * 0.1,
        Math.cos(a) * s,
        0.25 + Math.random() * 0.45,
        Math.sin(a) * s,
        0.6 + Math.random() * 0.5,
        size * (0.7 + Math.random() * 0.6),
        1.6,
        shade * alpha,
        shade * 0.92 * alpha,
        shade * 0.82 * alpha,
      );
    }
  }

  private dustRing(x: number, z: number, n: number, strength: number): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
      const s = (3 + Math.random() * 3) * strength;
      const shade = 0.6 + Math.random() * 0.15;
      this.dust.emit(
        x,
        0.05,
        z,
        Math.cos(a) * s,
        0.4 + Math.random() * 0.8 * strength,
        Math.sin(a) * s,
        0.7 + Math.random() * 0.6,
        0.25 + Math.random() * 0.25,
        2.2,
        shade,
        shade * 0.9,
        shade * 0.78,
      );
    }
  }

  private shockwave(x: number, z: number, size: number, strength: number, perfect: boolean, dur = perfect ? 0.45 : 0.32): void {
    const r = this.rings.find((q) => q.t >= 1) ?? this.rings[0];
    r.t = 0;
    r.dur = dur;
    r.size = size;
    r.strength = strength;
    r.mesh.position.set(x, 0.02, z);
    const mat = r.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setRGB(perfect ? 2.6 : 1.1, perfect ? 1.6 : 1.1, perfect ? 0.7 : 1.2);
    r.mesh.visible = true;
  }

  private crack(x: number, z: number, scale: number): void {
    const d = this.decals[this.decalNext];
    this.decalNext = (this.decalNext + 1) % this.decals.length;
    d.t = 0;
    d.mesh.position.set(x, 0.007, z);
    d.mesh.rotation.z = Math.random() * Math.PI * 2;
    d.mesh.scale.setScalar(scale * (0.9 + Math.random() * 0.3));
    d.mesh.visible = true;
  }

  private flash(at: THREE.Vector3, size: number, col: THREE.Color): void {
    const f = this.flashes.find((q) => q.t >= 1) ?? this.flashes[0];
    f.t = 0;
    f.follow = at;
    f.m.position.copy(at);
    f.m.scale.setScalar(size);
    (f.m.material as THREE.SpriteMaterial).color.copy(col);
    f.m.visible = true;
  }

  // ------------------------------------------------------------ per frame
  private tension = 0;
  /** a joust was on in the last frame */
  private jousting = false;

  update(dt: number): void {
    const g = this.g;
    // the crowd murmur rises while the ball is in the air near the action
    const live = g.ball.active && !g.ball.state.rest && g.ball.pos.y > 1.5;
    this.tension += ((live ? 1 : 0) - this.tension) * Math.min(1, dt * 1.5);
    this.audio.setCrowdTension(this.tension);
    // your set loading in your hands: the tone rises with the bar
    this.audio.setLoad(g.setLoading());
    // a joust: the slap of the hands meeting on the ball
    const joust = g.contact.joust !== null;
    if (joust && !this.jousting) this.audio.tip(AUDIO.softTouch.meet);
    this.jousting = joust;
    this.sparks.update(dt);
    this.dust.update(dt);
    this.glow.update(dt);
    const cam = g.rig.camera;
    const h = g.renderer.domElement.clientHeight || 720;
    this.dust.setScale(h, cam.fov);
    this.glow.setScale(h, cam.fov);
    const ballPos = this.replaying ? g.ballView.mesh.position : g.ball.rpos;
    this.trail.update(dt, ballPos, this.replaying ? 20 : g.ball.speed(), cam);
    if (!g.ball.active && !this.replaying) this.trail.fade();
    for (const r of this.rings) {
      if (r.t >= 1) continue;
      r.t += dt / r.dur;
      const e = smooth01(Math.min(1, r.t));
      const s = lerp(0.2, r.size, 1 - Math.pow(1 - e, 3));
      r.mesh.scale.set(s, s, 1);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - e) * r.strength;
      if (r.t >= 1) r.mesh.visible = false;
    }
    for (const d of this.decals) {
      if (!d.mesh.visible) continue;
      d.t += dt;
      const life = FX.crackLife;
      (d.mesh.material as THREE.MeshBasicMaterial).opacity = d.t < 0.06 ? d.t / 0.06 : 1 - smooth01((d.t - life * 0.6) / (life * 0.4));
      if (d.t > life) d.mesh.visible = false;
    }
    for (const r of this.airRings) {
      if (r.t >= 1) continue;
      r.t += dt / r.dur;
      const e = Math.min(1, r.t);
      r.mesh.scale.setScalar(lerp(0.05, r.size, 1 - Math.pow(1 - e, 3)));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.pow(1 - e, 1.4) * r.strength;
      if (r.t >= 1) r.mesh.visible = false;
    }
    this.applySquash(dt);
    for (const f of this.flashes) {
      if (f.t >= 1) continue;
      f.t += dt / 0.22;
      if (f.follow) f.m.position.copy(f.follow);
      (f.m.material as THREE.SpriteMaterial).opacity = 1 - f.t;
      if (f.t >= 1) f.m.visible = false;
    }
  }

  // ------------------------------------------------------------ replay
  /** called every fixed step: start a pending replay when its time comes */
  checkReplay(): boolean {
    const g = this.g;
    if (this.replayAt > 0 && g.simTime >= this.replayAt && !this.replay.playing) {
      this.replayAt = -1;
      // the automatic replay shows this highlight: no "R to replay" cue needed (R still works)
      if (this.lastAttempt) this.lastAttempt.cued = true;
      this.cineMiss = false;
      return this.begin(true);
    }
    return false;
  }

  /** the ball is dead: no live play is lost by watching, so recording pauses and R is offered */
  ballDead(): boolean {
    const g = this.g;
    if (g.mode) return g.mode.ballDead();
    return !g.ball.active || g.ball.state.rest;
  }

  /** the user's last attempt at the ball (a contact of any grade, a miss, a ball left to drop) */
  get lastAttempt(): Attempt | null {
    return this.attempts.last;
  }

  /**
   * The ball is in the air and in play: not down since its last touch, and not called dead in the air
   * (an antenna, the roof, out wide: `BallEntity.dead`). A platform held at a dead ball is no rep.
   */
  private ballUp(): boolean {
    const b = this.g.ball;
    return b.inPlay && !b.state.rest && this.downT < b.lastLaunchT;
  }

  /** called every fixed step: follow the user's action, so one that never meets the ball is on record too */
  trackAttempt(): void {
    const g = this.g;
    if (g.inMenu) return;
    const me = g.me;
    const act = me.action;
    if (act?.kind === 'pass') g.contact.platformPoint(me, _v);
    else if (act?.kind === 'set') g.contact.handsPoint(me, _v);
    else me.idealContact(_v);
    const b = g.ball;
    // their own ball just played is not one to go for again (a second tap after the pass is not a rep)
    const up = this.ballUp() && !this.ownTouch() && !this.justPlayed();
    this.attempts.step(g.simTime, act, { up, flight: b.lastLaunchT, mine: up && (g.mode ? g.mode.userBall() : true) }, b.pos, _v, me.pos);
  }

  /** the user was the last to play the ball. A toss is their own feed: the serve is still to come */
  private ownTouch(): boolean {
    const lt = this.g.ball.lastTouch;
    return lt?.athlete === this.g.me && lt.kind !== 'feed';
  }

  /** the user has only just played the ball (it may have come off the block since): a click now is a habit, not a rep */
  private justPlayed(): boolean {
    return this.g.simTime - this.g.me.lastTouchT < FX.attemptOwnGap;
  }

  /** a floor contact: the first one since the last touch may be a ball the user let drop */
  private noteBallDown(x: number, z: number): void {
    const g = this.g;
    const b = g.ball;
    if (this.downT >= b.lastLaunchT) return;
    this.downT = g.simTime;
    this.replay.addEvent(g.simTime, 'down', { x, z });
    if (g.inMenu) return;
    const lt = b.lastTouch;
    this.attempts.ballDown(g.simTime, x, z, g.me.pos, {
      side: g.me.side,
      // (a toss backdates its touch: the launch time is when this flight began)
      touchT: b.lastLaunchT,
      ownTouch: this.ownTouch(),
      ownSide: lt?.side === g.me.side,
      userBall: g.mode ? g.mode.userBall() : true,
    });
  }

  /** can R replay the last attempt right now? */
  replayAvailable(): boolean {
    const g = this.g;
    const h = this.lastAttempt;
    if (!h || this.replaying || this.replayAt > 0 || g.inMenu || g.paused) return false;
    if (!this.ballDead()) return false;
    // the moment itself must still be in the buffer
    return h.t > this.replay.oldestT + 0.1 && this.replay.newestT > h.t + 0.3;
  }

  /**
   * R: replay the last attempt. A contact: the touch, then the ball down to the floor if it got
   * there. A miss: from further back (the plant, the jump, the ball coming in) to the ball going down.
   */
  startReplay(): boolean {
    if (!this.replayAvailable()) return false;
    const h = this.lastAttempt!;
    const r = this.replay;
    r.contactT = h.t;
    r.focus.copy(h.focus);
    this.cineMiss = !h.contact;
    if (!h.contact) {
      this.replayFrom = h.t - FX.replayMissPre;
      this.replayTo = r.impactT = h.t + FX.replayMissPost;
      // the camera stands beside the player; the ball comes to them (or does not)
      if (h.body) r.focus.copy(h.body);
      const ok = this.begin(false, h.ball ?? undefined);
      // overlays drawn from the replayed contact (the block shadow) use the point reached for
      r.contact.copy(h.focus);
      return ok;
    }
    this.replayFrom = h.t - FX.replayPre;
    if (h.impact) {
      r.impact.copy(h.impact);
      r.impactT = h.impactT;
      this.replayTo = h.impactT + FX.replayPost;
    } else {
      r.impactT = h.t + 1.6;
      this.replayTo = h.t + 1.6;
    }
    return this.begin(h.impact !== null);
  }

  private begin(hasImpact: boolean, ballAt?: THREE.Vector3): boolean {
    if (!this.replay.start(this.replayFrom, this.replayTo)) return false;
    this.replay.contact.copy(this.replay.focus);
    this.whole = false;
    this.enter();
    this.setupCine(hasImpact, ballAt);
    return true;
  }

  /** can a held R replay the whole point right now? (Mini Rally, between points, its serve still in the buffer) */
  pointAvailable(): boolean {
    const g = this.g;
    const t = g.mode?.pointStart() ?? null;
    if (t === null || this.replaying || this.replayAt > 0 || g.inMenu || g.paused || !this.ballDead()) return false;
    return t >= this.replay.oldestT && this.replay.newestT > t + 1;
  }

  /**
   * R held: the whole point, from the serve's toss to the ball down, at real speed that slows down
   * for the hits (`FX.replayPoint`); the TV goes close for each attack.
   */
  startPointReplay(): boolean {
    if (!this.pointAvailable()) return false;
    const r = this.replay;
    const from = this.g.mode!.pointStart()! - FX.replayPoint.pre;
    const to = Math.min(r.newestT, r.playedTo);
    const marks: number[] = [];
    this.attacks = [];
    for (const e of r.events) {
      if (e.t < from || e.t > to) continue;
      if (e.kind === 'touch' && e.data.hit > 0.5) marks.push(e.t);
      if (e.kind !== 'touch' || e.data.attack < 0.5) continue;
      // the first is the serve: the camera is on the server from the first frame, not panning over from the other side
      const on = this.attacks.length ? e.t - FX.replayTv.attackPre : -Infinity;
      this.attacks.push({ t: e.t, from: on, at: new THREE.Vector3(e.data.x, e.data.y, e.data.z) });
    }
    if (!r.start(from, to, marks)) return false;
    this.whole = true;
    this.enter();
    return true;
  }

  /** a replay is on: only keys pressed from now on count, the live floor marks go, it opens on the TV */
  private enter(): void {
    const rig = this.g.rig;
    // "any key skips": only keys pressed from now on count. Movement keys are read as held and
    // their press edges are never consumed, so a stale W or Shift must not end it at once
    this.g.input.clearEdges();
    this.replaying = true;
    this.liveAim.yaw = rig.yaw;
    this.liveAim.pitch = rig.pitch;
    this.viewBeforeEyes = 'tv';
    this.setView('tv');
    this.clearFloor();
    this.trail.intensity = 0;
    this.trail.fade();
    document.body.classList.add('replaying');
  }

  /** the live ball's marks on the floor go as a replay starts: the replayed ball leaves its own where it lands */
  private clearFloor(): void {
    for (const d of this.decals) d.mesh.visible = false;
    for (const r of this.rings) {
      r.t = 1;
      r.mesh.visible = false;
    }
  }

  /** R in a replay: the next view (TV, behind you, your eyes) */
  cycleView(): void {
    this.setView(VIEWS[(VIEWS.indexOf(this.replayView) + 1) % VIEWS.length]);
  }

  /** V in a replay: to your eyes, and back to the view you came from */
  toggleEyes(): void {
    this.setView(this.replayView === 'eyes' ? this.viewBeforeEyes : 'eyes');
  }

  private setView(v: ReplayView): void {
    if (!this.replaying) return;
    if (v === 'eyes' && this.replayView !== 'eyes') {
      this.viewBeforeEyes = this.replayView;
      this.eyesSnap = true;
    }
    this.replayView = v;
    const rig = this.g.rig;
    // (a camera mode of its own starts where it should, not eased in from the last view)
    if (v === 'behind') rig.setMode('tp');
    else if (v === 'eyes') rig.setMode('fp');
    else {
      rig.mode = 'cine';
      this.cut = null;
      this.tvSnap = true;
    }
    this.showTag();
  }

  /** the view's name, and whether slow-mo is off */
  private showTag(): void {
    this.viewTag.textContent = VIEW_NAME[this.replayView] + (this.replay.realSpeed ? ' · REAL SPEED' : '');
  }

  /** S in a replay: slow-mo off (every replay at real speed) or back on; it stays as set for the next replay */
  toggleSlow(): void {
    if (!this.replaying) return;
    this.replay.realSpeed = !this.replay.realSpeed;
    this.showTag();
  }

  /**
   * Where your eyes point in the replay: from your eye, following the ball (where you looked while it
   * is out of play) the way a player's head turns (`FX.replayEyes`), never snapping.
   */
  private eyesAim(dt: number): void {
    const g = this.g;
    const c = this.replayCam;
    let yaw = c.yaw;
    let pitch = c.pitch;
    const ball = g.ballView.mesh;
    if (ball.visible) {
      const dx = ball.position.x - c.eye.x;
      const dy = ball.position.y - c.eye.y;
      const dz = ball.position.z - c.eye.z;
      yaw = yawFromDir(dx, dz);
      pitch = Math.atan2(dy, Math.hypot(dx, dz));
    }
    // the target as the nearest turn from where the eyes point (yaw wraps)
    yaw = this.eyesYaw + wrapAngle(yaw - this.eyesYaw);
    const v = this.eyesVel;
    if (this.eyesSnap || dt <= 0) {
      this.eyesYaw = yaw;
      this.eyesPitch = pitch;
      v.yaw = v.pitch = 0;
    } else {
      // a head on a neck: it speeds up and slows down into the turn (critically damped), never
      // faster than a neck turns, so a hard spike gets a moment ahead of it
      const H = FX.replayEyes;
      v.yaw += (H.rate * H.rate * (yaw - this.eyesYaw) - 2 * H.rate * v.yaw) * dt;
      v.pitch += (H.rate * H.rate * (pitch - this.eyesPitch) - 2 * H.rate * v.pitch) * dt;
      const s = Math.hypot(v.yaw, v.pitch);
      if (s > H.maxTurn) {
        v.yaw *= H.maxTurn / s;
        v.pitch *= H.maxTurn / s;
      }
      this.eyesYaw += v.yaw * dt;
      this.eyesPitch += v.pitch * dt;
    }
    this.eyesSnap = false;
  }

  /** the close angle on a hit at C: beside the hitter on the `sx` side, a step behind the net, `dist` m away */
  private besideHitter(C: THREE.Vector3, sx: number, dist: number): void {
    const sz = Math.sign(C.z) || 1;
    this.cineA.set(clamp(C.x + sx * dist, -FX.replayMissMaxX, FX.replayMissMaxX), 1.75, C.z + sz * 1.6);
    // frame the hitter's body and the contact point together
    this.cineLookA.set(C.x, C.y - 1.0, C.z);
  }

  /** `ballAt` (a miss): where the ball was, so the camera stands on the player's other side with both in front of it */
  private setupCine(hasImpact: boolean, ballAt?: THREE.Vector3): void {
    const r = this.replay;
    const C = r.focus.clone();
    const I = r.impact.clone();
    // broadcast angle: beside the hitter towards the middle of the court, a step behind the net
    let sx = Math.abs(C.x) < 0.5 ? 1 : -Math.sign(C.x);
    const sz = Math.sign(C.z) || 1;
    let dist = FX.replayClose.dist;
    if (this.cineMiss) {
      dist = FX.replayMissDist;
      if (ballAt) {
        const dx = ballAt.x - C.x;
        if (Math.abs(dx) > FX.replayMissSide) sx = -Math.sign(dx);
        // further back the further the ball was from them, inside the hall
        dist += Math.hypot(dx, ballAt.z - C.z) * FX.replayMissSpan;
      }
    }
    this.besideHitter(C, sx, dist);
    if (hasImpact) {
      // then a low view from between the net and the impact, looking at the floor where it lands
      const ix = Math.abs(I.x) < 0.5 ? -sx : -Math.sign(I.x);
      const iz = Math.sign(I.z) || -sz;
      this.cineB.set(I.x + ix * 3.0, 1.15, I.z - iz * 2.4);
    } else this.cineB.copy(this.cineA); // no floor impact (a dig, a set, a block): one angle, track the ball
  }

  /**
   * once per highlight, when the ball goes dead: tell the user it can be watched again. A miss
   * gets the hint line only: a toast naming the miss would nag.
   */
  cueReplay(): void {
    const h = this.lastAttempt;
    if (!h || h.cued || !h.highlight || !this.replayAvailable()) return;
    h.cued = true;
    this.g.hud.message('Nice · R to replay', 2.4);
  }

  /** run during a replay instead of the simulation; false when it ended */
  replayStep(dt: number): boolean {
    const g = this.g;
    const live = this.replay.advance(dt, g.ballView.mesh);
    const rig = g.rig;
    // through your eyes your own head is out of the way, as it is live in first person
    const mine = g.views.get(g.me);
    if (mine) {
      mine.setFirstPerson(this.replayView === 'eyes');
      mine.applyHeadHidden();
    }
    if (this.replayView === 'tv') {
      rig.mode = 'cine';
      if (this.whole) this.tvPoint(dt);
      else this.tvAttempt();
    } else {
      // behind you: the camera you had, aimed where you aimed; your eyes: on the ball
      const c = this.replayCam;
      if (this.replayView === 'eyes') this.eyesAim(dt);
      rig.yaw = this.replayView === 'eyes' ? this.eyesYaw : c.yaw;
      rig.pitch = this.replayView === 'eyes' ? this.eyesPitch : c.pitch;
      rig.clampPitch();
      rig.ballPos = g.ballView.mesh.visible ? g.ballView.mesh.position : null;
    }
    if (!live) this.endReplay();
    return live;
  }

  /** what the camera follows in a replay seen behind you or through your eyes (null: the TV's camera needs none) */
  replayFollow(): FollowTarget | null {
    if (!this.replaying || this.replayView === 'tv') return null;
    return this.recorded();
  }

  /**
   * The rewind slider (#62): the scene as it was at `t`, through the camera you play in, looking where
   * you looked: it is the picture you come back to. What the camera follows.
   */
  tapeStep(t: number): FollowTarget {
    const g = this.g;
    this.replay.poseAt(t, g.ballView.mesh);
    const mine = g.views.get(g.me);
    mine?.setFirstPerson(g.settings.firstPerson);
    mine?.applyHeadHidden();
    this.trail.intensity = 0;
    g.rig.yaw = this.replayCam.yaw;
    g.rig.pitch = this.replayCam.pitch;
    g.rig.ballPos = g.ballView.mesh.visible ? g.ballView.mesh.position : null;
    return this.recorded();
  }

  /** where you were and where your eyes were, at the moment on the record */
  private recorded(): FollowTarget {
    const g = this.g;
    const f = this.follow;
    const root = g.views.get(g.me)?.root.position;
    if (root) f.root.copy(root);
    f.eye.copy(this.replayCam.eye);
    f.height = g.me.height;
    f.side = g.me.side;
    f.freeOfNet = !!root && pastTheNet(root.x, root.z, g.me.side, this.replayCam.duck);
    return f;
  }

  /** the last attempt on the TV: beside the hitter, then down to where the ball lands (a miss: on the player) */
  private tvAttempt(): void {
    const g = this.g;
    const r = this.replay;
    const rig = g.rig;
    const u = smooth01((r.cursor - r.contactT + 0.05) / Math.max(0.2, r.impactT - r.contactT + 0.1));
    rig.cinePos.lerpVectors(this.cineA, this.cineB, u);
    const body = this.cineMiss ? g.views.get(g.me)?.root.position : undefined;
    if (body) {
      // a miss: stay on the player, leaning towards the ball as far as keeps them in the frame
      const chest = _v.set(body.x, body.y + g.me.height * FX.replayMissChest, body.z);
      const lean = rig.cineTarget.copy(r.focus).sub(chest).multiplyScalar(FX.replayMissLeadShare).clampLength(0, FX.replayMissLead);
      // a high ball must not lift the view off their feet (the plant is half of what they came to see)
      lean.y = Math.min(lean.y, FX.replayMissLeadUp);
      lean.add(chest);
    } else {
      // look at the hitter's contact, then track the ball down to the floor
      rig.cineTarget.copy(this.cineLookA).lerp(r.focus, smooth01(u * 1.6));
    }
    // (a miss holds the opening field of view: there is no impact to widen for)
    rig.cineFov = lerp(FX.replayClose.fov, 56, body ? 0 : u);
  }

  /** the whole point on the TV: the broadcast camera in the stands, cut close for each attack */
  private tvPoint(dt: number): void {
    const rig = this.g.rig;
    const r = this.replay;
    const ball = this.g.ballView.mesh.position;
    const T = FX.replayTv;
    const a = this.attacks.find((k) => r.cursor >= k.from && r.cursor <= k.t + T.attackPost) ?? null;
    if (a) {
      if (a !== this.cut) this.besideHitter(a.at, Math.abs(a.at.x) < 0.5 ? 1 : -Math.sign(a.at.x), FX.replayClose.dist);
      _v.copy(this.cineA);
      // the hitter's body and the contact, then the ball off the hand
      _look.copy(this.cineLookA).lerp(ball, smooth01((r.cursor - a.t) / T.attackPost));
      rig.cineFov = FX.replayClose.fov;
    } else {
      // the broadcast camera pans along the court with the ball
      _v.set(T.x * this.ends, T.y, ball.z * T.follow);
      _look.copy(ball);
      rig.cineFov = T.fov;
    }
    // it glides from one spot to the next and its aim eases after the ball: a cut jumped it across the hall
    this.tvPos.lerp(_v, this.tvSnap ? 1 : damp(T.glide, dt));
    this.tvLook.lerp(_look, this.tvSnap ? 1 : damp(T.ease, dt));
    rig.cinePos.copy(this.tvPos);
    rig.cineTarget.copy(this.tvLook);
    this.cut = a;
    this.tvSnap = false;
  }

  endReplay(): void {
    const g = this.g;
    this.replay.stop();
    this.replaying = false;
    this.whole = false;
    document.body.classList.remove('replaying');
    // the replay borrowed the camera's aim for the views behind you and through your eyes
    g.rig.yaw = this.liveAim.yaw;
    g.rig.pitch = this.liveAim.pitch;
    g.rig.setMode(g.settings.firstPerson ? 'fp' : 'tp');
    g.ballView.mesh.visible = g.ball.active;
  }
  onModeStart(): void {
    this.replay.setViews([...this.g.views.values()]);
    this.replayAt = -1;
    this.pendingImpact = null;
    this.attempts.reset();
    this.downT = -1;
    if (this.replaying) this.endReplay();
  }
}

const _v = new THREE.Vector3();
const _look = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _z = new THREE.Vector3(0, 0, 1);
const _m1 = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
