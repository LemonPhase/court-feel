import * as THREE from 'three';
import type { ApproachGuideState } from '../game/modes/markers';
import { FX } from '../config';
import { damp } from '../core/mathx';
import { ringFade, ringSize } from '../game/runCue';
import { makeBlobTexture, makeChevronTexture } from '../world/textures';

const OFF = new THREE.Color(0xffffff);
const ON = new THREE.Color(0x3ddc84);
const GOLD = new THREE.Color(0xffd23f);

/**
 * The court and its lines are pulled towards the camera with a polygon offset, so a flat marker
 * on the floor has to be pulled further or the court draws over it (the landing marker and the
 * block shadow do the same).
 */
function floorMaterial(color: THREE.Color | number, map: THREE.Texture | null): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map,
    color,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
}

/** points round a timing ring's edge */
const RING_SEGMENTS = 96;

/**
 * Sets a flat ring's inner and outer edge (m), so its line stays the same width at any size (a
 * scaled ring texture would thicken as it grows). `geo` is a `RingGeometry` of one band: its first
 * row of points is the inner edge, the second the outer.
 */
function setRing(geo: THREE.RingGeometry, inner: number, outer: number): void {
  const p = geo.attributes.position as THREE.BufferAttribute;
  const n = RING_SEGMENTS + 1;
  for (let i = 0; i < p.count; i++) {
    const r = i < n ? inner : outer;
    const a = ((i % n) / RING_SEGMENTS) * Math.PI * 2;
    p.setXY(i, Math.cos(a) * r, Math.sin(a) * r);
  }
  p.needsUpdate = true;
}

/**
 * Where your feet go on an approach: the spot you hit from, a soft pad that fills green once you
 * are on it. In the first-run lesson there is also the run: a row of arrows flowing from your start, and
 * the line to jump from. You plant on the line and the jump carries you forward onto the spot
 * (a spike approach is a broad jump), so the line is a good stride short of it. In third person
 * the timing rings close in on your feet too: white as you must start the run, gold as you must
 * press jump (first person has them round the crosshair, as the floor at your feet is off screen).
 *
 * Clean and thin (MatusGib, 2026-12-08): the timing rings are thin lines of one width at any size,
 * the spot a filled pad and not another ring, the arrows small; each over a faint dark edge so it
 * reads on the bright wood and on the blue.
 */
export class ApproachGuide {
  readonly group = new THREE.Group();
  /** the spot: a soft pad over a faint dark shadow */
  private back: THREE.Mesh;
  private pad: THREE.Mesh;
  private arrows: THREE.Mesh[] = [];
  private lineBack: THREE.Mesh;
  private line: THREE.Mesh;
  /** the timing rings round your feet: start the run, press jump (each with a dark rim under it) */
  private rings: { back: THREE.Mesh; ring: THREE.Mesh; colour: THREE.Color }[] = [];
  /** the circle the rings close onto (a ring is at its moment when it meets it), and its fill at that moment */
  private target: THREE.Mesh;
  private targetBack: THREE.Mesh;
  private targetFill: THREE.Mesh;
  private lineFade = 0;
  private fade = 0;
  private arrowFade = 0;
  private t = 0;

  constructor() {
    const r = FX.floorSpot.radius;
    const padTex = makeBlobTexture(0, 0.8);
    const flat = (geo: THREE.BufferGeometry, mat: THREE.MeshBasicMaterial, order: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = order;
      m.visible = false;
      this.group.add(m);
      return m;
    };
    this.back = flat(new THREE.PlaneGeometry(r * 2.5, r * 2.5), floorMaterial(0x05070c, padTex), 3);
    this.pad = flat(new THREE.PlaneGeometry(r * 2, r * 2), floorMaterial(OFF, padTex), 4);
    const l = FX.floorSpot.line;
    this.lineBack = flat(new THREE.PlaneGeometry(l.width + 0.05, l.depth + 0.05), floorMaterial(0x05070c, null), 3);
    this.line = flat(new THREE.PlaneGeometry(l.width, l.depth), floorMaterial(OFF, null), 4);
    const chevron = makeChevronTexture();
    const a = FX.floorSpot.arrowSize;
    for (let i = 0; i < FX.floorSpot.arrows; i++) this.arrows.push(flat(new THREE.PlaneGeometry(a, a), floorMaterial(OFF, chevron), 4));
    // (its points move as it closes, so it is never culled for being outside where it began)
    const ring = (order: number, colour: THREE.Color | number) => {
      const m = flat(new THREE.RingGeometry(0.5, 1, RING_SEGMENTS, 1), floorMaterial(colour, null), order);
      m.frustumCulled = false;
      return m;
    };
    for (const colour of [OFF, GOLD]) this.rings.push({ back: ring(5, 0x05070c), ring: ring(6, colour), colour });
    const R = FX.runRings.floor;
    this.targetFill = flat(new THREE.CircleGeometry(R.to, RING_SEGMENTS), floorMaterial(ON, null), 4);
    this.targetBack = ring(5, 0x05070c);
    this.target = ring(6, OFF);
    const w = R.line / 2;
    setRing(this.target.geometry as THREE.RingGeometry, R.to - w, R.to + w);
    setRing(this.targetBack.geometry as THREE.RingGeometry, R.to - w - R.rim, R.to + w + R.rim);
  }

  /** the timing rings: each closes on the circle round your feet, lights green as it meets it, and fades */
  private updateRings(s: ApproachGuideState): void {
    const R = FX.runRings.floor;
    const shown = [s.untilRun, s.untilJump].filter((u): u is number => u !== null);
    const fadeT = shown.length ? Math.max(...shown.map(ringFade)) : 0;
    const met = shown.filter((u) => u <= 0);
    this.target.visible = this.targetBack.visible = shown.length > 0;
    // (filled faintly while the rings close, so it reads as the spot they close onto, not a third ring)
    this.targetFill.visible = shown.length > 0;
    for (const m of [this.target, this.targetBack, this.targetFill])
      m.position.set(s.feet.x, m === this.target ? 0.016 : m === this.targetBack ? 0.015 : 0.014, s.feet.z);
    (this.target.material as THREE.MeshBasicMaterial).color.copy(met.length ? ON : OFF);
    (this.target.material as THREE.MeshBasicMaterial).opacity = 0.6 * fadeT;
    (this.targetBack.material as THREE.MeshBasicMaterial).opacity = 0.3 * fadeT;
    const fill = this.targetFill.material as THREE.MeshBasicMaterial;
    fill.color.copy(met.length ? ON : OFF);
    fill.opacity = met.length ? 0.45 * Math.max(...met.map(ringFade)) : 0.18 * fadeT;
    [s.untilRun, s.untilJump].forEach((until, i) => {
      const r = this.rings[i];
      const show = until !== null;
      r.ring.visible = r.back.visible = show;
      if (until === null) return;
      const size = ringSize(until, R.from, R.to);
      const fade = ringFade(until);
      const w = R.line / 2;
      setRing(r.ring.geometry as THREE.RingGeometry, size - w, size + w);
      setRing(r.back.geometry as THREE.RingGeometry, size - w - R.rim, size + w + R.rim);
      r.ring.position.set(s.feet.x, 0.016, s.feet.z);
      r.back.position.set(s.feet.x, 0.015, s.feet.z);
      const mat = r.ring.material as THREE.MeshBasicMaterial;
      mat.color.copy(until <= 0 ? ON : r.colour);
      mat.opacity = 0.95 * fade;
      (r.back.material as THREE.MeshBasicMaterial).opacity = 0.35 * fade;
    });
  }

  /** once per render frame; `dt` in real seconds */
  update(s: ApproachGuideState, dt: number): void {
    this.t += dt;
    this.updateRings(s);
    this.fade += ((s.spot ? 1 : 0) - this.fade) * damp(10, dt);
    this.arrowFade += ((s.spot && s.from ? 1 : 0) - this.arrowFade) * damp(8, dt);
    const show = this.fade > 0.02;
    for (const m of [this.back, this.pad]) m.visible = show;
    const spot = s.spot;
    if (spot) {
      this.back.position.set(spot.x, 0.011, spot.z);
      this.pad.position.set(spot.x, 0.012, spot.z);
    }
    const on = spot ? Math.hypot(s.feet.x - spot.x, s.feet.z - spot.z) <= FX.floorSpot.on : false;
    const padMat = this.pad.material as THREE.MeshBasicMaterial;
    padMat.color.copy(on ? ON : OFF);
    padMat.opacity = (on ? 0.75 : 0.45 + 0.25 * s.pulse) * this.fade;
    (this.back.material as THREE.MeshBasicMaterial).opacity = 0.3 * this.fade;
    const grow = 1 + s.pulse * 0.3;
    this.pad.scale.setScalar(grow);
    this.back.scale.setScalar(grow);

    // the line to jump from, square across the run: green while your feet are on it
    this.lineFade += ((spot && s.from && s.plant ? 1 : 0) - this.lineFade) * damp(8, dt);
    const showLine = this.lineFade > 0.02 && !!spot && !!s.from && !!s.plant;
    this.line.visible = this.lineBack.visible = showLine;
    if (showLine && spot && s.from && s.plant) {
      const heading = Math.atan2(-(spot.x - s.from.x), -(spot.z - s.from.z));
      const onLine = Math.hypot(s.feet.x - s.plant.x, s.feet.z - s.plant.z) <= FX.floorSpot.line.on;
      for (const m of [this.line, this.lineBack]) {
        m.position.set(s.plant.x, m === this.line ? 0.013 : 0.011, s.plant.z);
        m.rotation.z = heading;
      }
      const mat = this.line.material as THREE.MeshBasicMaterial;
      mat.color.copy(onLine ? ON : OFF);
      mat.opacity = this.lineFade * (onLine ? 1 : 0.85);
      (this.lineBack.material as THREE.MeshBasicMaterial).opacity = 0.35 * this.lineFade;
    }

    // the arrows: evenly spaced along the run, a wave of light running along them
    const showArrows = this.arrowFade > 0.02 && !!spot && !!s.from;
    for (const m of this.arrows) m.visible = showArrows;
    if (!showArrows || !spot || !s.from) return;
    const dx = spot.x - s.from.x;
    const dz = spot.z - s.from.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.8) {
      for (const m of this.arrows) m.visible = false;
      return;
    }
    const ux = dx / len;
    const uz = dz / len;
    const heading = Math.atan2(-ux, -uz);
    const first = 0.4;
    const last = len - FX.floorSpot.radius - 0.3;
    const n = this.arrows.length;
    // how far along the path the feet are: arrows already behind them go out
    const along = (s.feet.x - s.from.x) * ux + (s.feet.z - s.from.z) * uz;
    for (let i = 0; i < n; i++) {
      const m = this.arrows[i];
      const d = first + ((last - first) * i) / Math.max(1, n - 1);
      m.position.set(s.from.x + ux * d, 0.012, s.from.z + uz * d);
      m.rotation.z = heading;
      const wave = 0.5 + 0.5 * Math.sin(this.t * (s.urge ? 9 : 5) - i * 1.1);
      const ahead = d > along + 0.25 ? 1 : 0;
      (m.material as THREE.MeshBasicMaterial).opacity = this.arrowFade * ahead * (s.urge ? 0.55 + 0.45 * wave : 0.35 + 0.3 * wave);
    }
  }
}
