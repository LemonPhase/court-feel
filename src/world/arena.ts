import * as THREE from 'three';
import { ARENA, BALL, COURT } from '../config';
import { lerp } from '../core/mathx';
import { antennaShape, makeRodPoints, type BallState } from '../physics/ball';
import { FloorReflection, REFLECT_LAYER } from './floorReflection';
import { mergeGeometries } from './geo';
import { netPress } from './netPress';
import { NetShake, type ShakeHit } from './netShake';
import { VENUE } from './venue';
import { makeSkyDome, makeSkyTexture, makeStars } from './sky';
import { buildVenue } from './venues';
import {
  floorPaint,
  makeAntennaTexture,
  makeBoardTexture,
  makeNetTexture,
  makePaintTextures,
  makeWoodTextures,
  PAINT_TILE,
} from './textures';

/**
 * Static arena: floor, court, net system, stands, crowd and lighting.
 * Everything here is visual; collision shapes live in physics/ball.ts and use
 * the same COURT constants.
 */
/**
 * GLSL: how far the net's top is pushed along z at x (m), read between the samples the arena fills
 * in from post to post each frame (`uNetTop`, from `NetShake.top`)
 */
const NET_TOP_GLSL = /* glsl */ `uniform float uNetTop[ ${ARENA.netTop.samples} ];
float netTopAt( float x ) {
  float f = clamp( ( x + ${COURT.postX.toFixed(4)} ) / ${(2 * COURT.postX).toFixed(4)}, 0.0, 1.0 ) * ${(ARENA.netTop.samples - 1).toFixed(1)};
  int i = int( floor( f ) );
  return mix( uNetTop[ i ], uNetTop[ min( i + 1, ${ARENA.netTop.samples - 1} ) ], fract( f ) );
}`;

/**
 * One PMREM generator for the page: each new one compiles its own blur shaders again, five programs on
 * every change of venue. Never disposed: it holds a few shaders and one render target it reuses.
 */
const PMREM = new WeakMap<THREE.WebGLRenderer, THREE.PMREMGenerator>();

export class Arena {
  readonly group = new THREE.Group();
  netTop: number = COURT.netHeightMen;
  private netGroup = new THREE.Group();
  private crowdMat: THREE.ShaderMaterial | null = null;
  private excitement = 0;
  private time = 0;
  keyLight!: THREE.DirectionalLight;
  envMap: THREE.Texture | null = null;
  /** the baked reflection `envMap` is the texture of (freed with the arena) */
  private envTarget: THREE.WebGLRenderTarget | null = null;
  readonly reflection: FloorReflection;
  /** where the ball last let go of the mesh: x, y (in the mesh's own frame), how far it had pushed it (m, signed along z), when */
  private netHits = { value: Array.from({ length: ARENA.net.hits }, () => new THREE.Vector4()) };
  private netTime = { value: 0 };
  /** the ball in the mesh right now: x, y (in the mesh's own frame) and how far it pushes the mesh (m, signed along z) */
  private netBall = { value: new THREE.Vector3() };
  private pressed = false;
  private press = { x: 0, y: 0, push: 0 };
  private netHitNext = 0;
  /** the net's top after the ball hits it and as the antennae move its sides (`ARENA.netTop`) */
  private shake = new NetShake();
  /** how far the net's top is pushed along z at each of `ARENA.netTop.samples` points from post to post */
  private netTopZ = { value: new Array<number>(ARENA.netTop.samples).fill(0) };
  /** each antenna (-x, +x) as the physics has it: how far each of its points from the net's top to the tip is moved */
  private antPts = [-1, 1].map(() => ({ value: Array.from({ length: BALL.antenna.samples + 1 }, () => new THREE.Vector3()) }));
  private antShape = makeRodPoints();
  /** a replay is posing the antennae and the net's top: the live shake waits until the live scene is back */
  private held = false;
  /** the floor and what is painted on it: not part of its own mirror image */
  private unmirrored: THREE.Object3D[] = [];
  private skyTex: THREE.Texture | null = null;
  /** objects the TP camera must not pass through (net + posts) */
  readonly cameraBlockers: THREE.Box3[] = [];
  /** which way round the hall stands (`setEnds`) */
  private ends: 1 | -1 = 1;
  /** the sky and the stars: drawn about the lens, whatever the group does */
  private skyParts: (THREE.Mesh | THREE.Points)[] = [];
  private refStand: THREE.Group | null = null;

  /**
   * A match's change of ends (docs/adr/0018). In the simulation each team keeps its half, so the
   * hall is turned half a turn round the court's centre instead: `ends` 1 is how it is built, -1
   * turned. To a player on the court that is the other end of the hall, exactly.
   *
   * Everything that stands in the hall is in `group` and turns with it: the stands and the crowd,
   * the boards, the lights and their shadows. Three things need more:
   * - the net, the posts and the antennae are the same from both ends, and their shaders read the
   *   court's own coordinates (`netPress`, the net's top, the antennae): `netGroup` is turned back,
   *   so it does not move, and only the referee's stand in it changes sides;
   * - the sky and the stars are drawn about the lens and take no turn from the group: their
   *   geometry is turned;
   * - the light the surfaces mirror (`scene.environment`) is the scene's: it is turned there.
   */
  setEnds(ends: 1 | -1): void {
    if (ends === this.ends) return;
    this.ends = ends;
    const turn = ends === 1 ? 0 : Math.PI;
    this.group.rotation.y = turn;
    this.netGroup.rotation.y = -turn;
    if (this.refStand) {
      this.refStand.position.x = Math.abs(this.refStand.position.x) * ends;
      this.refStand.rotation.y = turn;
    }
    for (const o of this.skyParts) o.geometry.rotateY(Math.PI);
    this.scene.environmentRotation.y = turn;
  }

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
  ) {
    this.reflection = new FloorReflection(renderer, scene, VENUE.floor.mirror);
    // the venue sets the exposure, the haze and, outdoors, the sky
    renderer.toneMappingExposure = VENUE.exposure;
    scene.fog = new THREE.Fog(VENUE.fog.color, VENUE.fog.near, VENUE.fog.far);
    if (VENUE.sky) {
      this.skyTex = makeSkyTexture(VENUE.sky);
      this.skyParts = [makeSkyDome(this.skyTex)];
      if (VENUE.sky.stars > 0) this.skyParts.push(makeStars(VENUE.sky, renderer));
      this.group.add(...this.skyParts);
    }
    this.buildFloor();
    this.buildLines();
    this.buildNet();
    this.buildBoards();
    this.buildStands();
    this.buildLights();
    this.scene.add(this.group);
    this.buildEnvironment();
    // everything standing in the hall shows in the floor (the floor itself is taken back out below)
    this.group.traverse((o) => {
      if (!o.userData.noMirror) o.layers.enable(REFLECT_LAYER);
    });
    for (const o of this.unmirrored) o.layers.disable(REFLECT_LAYER);
  }

  // ---------------------------------------------------------------- floor
  private buildFloor(): void {
    const fullX = COURT.arenaHalfX * 2;
    const fullZ = COURT.arenaHalfZ * 2;
    const F = VENUE.floor;
    // boards indoors; outdoors the grit and the coats of a painted court (the patches' UVs run in 4 m tiles)
    const need = floorPaint(F);
    const gritty = need?.kind === 'grit';
    const wood = need?.kind === 'wood' ? makeWoodTextures(4) : null;
    const grit = need?.kind === 'grit' ? makePaintTextures(need.strength) : null;
    const perTile = gritty ? 4 / PAINT_TILE : 1;
    const mkMat = (color: number, roughness: number, painted = false) => {
      // each patch has its own copies, so each can be tiled to its own size
      const own = (t: THREE.Texture) => {
        const c = t.clone();
        c.needsUpdate = true;
        return c;
      };
      let maps: THREE.Texture[] = [];
      let mat: THREE.MeshStandardMaterial;
      if (wood) {
        maps = [own(painted ? wood.gray : wood.map), own(wood.rough)];
        mat = new THREE.MeshStandardMaterial({ color, map: maps[0], roughnessMap: maps[1], roughness, metalness: 0, envMapIntensity: 1 });
      } else if (grit) {
        maps = [own(grit.map), own(grit.rough), own(grit.bump)];
        mat = new THREE.MeshStandardMaterial({
          color,
          map: maps[0],
          roughnessMap: maps[1],
          bumpMap: maps[2],
          bumpScale: ARENA.paintGrit,
          roughness,
          metalness: 0,
          envMapIntensity: 1,
        });
      } else {
        // a laid indoor court has no boards and no grit: one even colour, one roughness, and nothing painted for it
        mat = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, envMapIntensity: 1 });
      }
      this.reflection.apply(mat);
      return { mat, maps };
    };
    // natural wood everywhere
    const base = mkMat(F.base, F.rough[0]);
    for (const t of base.maps) t.repeat.set((fullX / 4) * perTile, (fullZ / 4) * perTile);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(fullX, fullZ), base.mat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'floor';
    this.group.add(floor);
    this.unmirrored.push(floor);

    // free zone paint (deep blue, still glossy so reflections read)
    const fzX = COURT.halfWidth + COURT.freeZoneSide;
    const fzZ = COURT.halfLength + COURT.freeZoneEnd;
    const free = mkMat(F.free, F.rough[1], F.free !== F.base);
    const court = mkMat(F.court, F.rough[2]);
    const paint = (mat: THREE.MeshStandardMaterial, x0: number, x1: number, z0: number, z1: number, y: number, tex: THREE.Texture[]) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
      // world-aligned UVs so planks line up with the base floor
      const uv = g.attributes.uv as THREE.BufferAttribute;
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        const wx = pos.getX(i) + (x0 + x1) / 2;
        const wz = -pos.getY(i) + (z0 + z1) / 2;
        uv.setXY(i, (wx + COURT.arenaHalfX) / 4, (COURT.arenaHalfZ - wz) / 4);
      }
      for (const t of tex) t.repeat.set(perTile, perTile);
      const m = new THREE.Mesh(g, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
      m.receiveShadow = true;
      this.group.add(m);
      this.unmirrored.push(m);
    };
    free.mat.polygonOffset = true;
    free.mat.polygonOffsetFactor = -1;
    free.mat.polygonOffsetUnits = -1;
    court.mat.polygonOffset = true;
    court.mat.polygonOffsetFactor = -2;
    court.mat.polygonOffsetUnits = -2;
    const hw = COURT.halfWidth;
    const hl = COURT.halfLength;
    // frame of four rectangles around the court
    paint(free.mat, -fzX, fzX, -fzZ, -hl, 0.001, free.maps);
    paint(free.mat, -fzX, fzX, hl, fzZ, 0.001, free.maps);
    paint(free.mat, -fzX, -hw, -hl, hl, 0.001, free.maps);
    paint(free.mat, hw, fzX, -hl, hl, 0.001, free.maps);
    // court interior
    paint(court.mat, -hw, hw, -hl, hl, 0.002, court.maps);
  }

  private buildLines(): void {
    const geos: THREE.BufferGeometry[] = [];
    const W = COURT.lineWidth;
    const hw = COURT.halfWidth;
    const hl = COURT.halfLength;
    const rect = (cx: number, cz: number, sx: number, sz: number) => {
      const g = new THREE.PlaneGeometry(sx, sz);
      g.rotateX(-Math.PI / 2);
      g.translate(cx, 0.004, cz);
      geos.push(g);
    };
    // lines are inside the court dimensions
    rect(0, -hl + W / 2, COURT.width, W); // end lines
    rect(0, hl - W / 2, COURT.width, W);
    rect(-hw + W / 2, 0, W, COURT.length); // side lines
    rect(hw - W / 2, 0, W, COURT.length);
    rect(0, 0, COURT.width, W); // centre line
    rect(0, -COURT.attackLine, COURT.width, W); // attack lines
    rect(0, COURT.attackLine, COURT.width, W);
    // dashed extension of the attack lines into the free zone (FIVB)
    for (const s of [-1, 1]) {
      for (const side of [-1, 1]) {
        for (let k = 0; k < 5; k++) {
          const x = side * (hw + 0.2 + k * 0.35 + 0.075);
          rect(x, s * COURT.attackLine, 0.15, W);
        }
      }
    }
    // service zone ticks behind end lines
    for (const s of [-1, 1]) {
      for (const side of [-1, 1]) rect(side * (hw - W / 2), s * (hl + 0.2), W, 0.15);
    }
    const merged = mergeGeometries(geos);
    const mat = new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.5, metalness: 0 });
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -3;
    mat.polygonOffsetUnits = -3;
    const lines = new THREE.Mesh(merged, mat);
    lines.receiveShadow = true;
    this.group.add(lines);
    this.unmirrored.push(lines);
  }

  // ---------------------------------------------------------------- net system
  private buildNet(): void {
    this.netGroup.clear();
    const top = this.netTop;
    const nd = COURT.netDepth;
    const len = COURT.netHalfLength * 2;
    // mesh
    const netTex = makeNetTexture();
    netTex.repeat.set(len, nd);
    const netMat = new THREE.MeshStandardMaterial({
      map: netTex,
      transparent: true,
      alphaTest: 0.05,
      side: THREE.DoubleSide,
      roughness: 0.9,
      depthWrite: false,
    });
    // the mesh gives with the ball: it is pushed as far as the ball has sunk into it, and once the
    // ball lets go it swings back and settles (the bottom tape stays put; the top shakes with
    // `NetShake`)
    netMat.onBeforeCompile = (shader) => {
      shader.uniforms.uNetHits = this.netHits;
      shader.uniforms.uNetTime = this.netTime;
      shader.uniforms.uNetBall = this.netBall;
      shader.uniforms.uNetTop = this.netTopZ;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec4 uNetHits[ ' +
            ARENA.net.hits +
            ' ];\nuniform float uNetTime;\nuniform vec3 uNetBall;\n' +
            NET_TOP_GLSL,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          {
            // held along the top and bottom tapes and at the side bands
            float held = sin( 3.14159 * uv.y ) * smoothstep( 0.0, 0.06, uv.x ) * smoothstep( 1.0, 0.94, uv.x );
            // under the ball the mesh goes all the way with it, except right at the tapes
            vec2 db = transformed.xy - uNetBall.xy;
            transformed.z += uNetBall.z * exp( - dot( db, db ) / ${(ARENA.net.spread ** 2).toFixed(4)} ) * min( 1.0, held * ${ARENA.net.pin.toFixed(1)} );
            for ( int i = 0; i < ${ARENA.net.hits}; i ++ ) {
              vec4 hit = uNetHits[ i ];
              float age = uNetTime - hit.w;
              if ( hit.z == 0.0 || age < 0.0 || age > ${ARENA.net.life.toFixed(2)} ) continue;
              vec2 d = transformed.xy - hit.xy;
              float near = exp( - dot( d, d ) / ${(ARENA.net.spread ** 2).toFixed(4)} );
              transformed.z += hit.z * near * held * exp( - age * ${ARENA.net.damping.toFixed(2)} ) * cos( age * ${ARENA.net.swing.toFixed(2)} );
            }
            // the mesh hangs from the top: it goes with the top's shake, less further down
            transformed.z += netTopAt( position.x ) * uv.y * uv.y;
          }`,
        );
    };
    const net = new THREE.Mesh(new THREE.PlaneGeometry(len, nd, 120, 12), netMat);
    net.position.set(0, top - nd / 2, 0);
    this.netGroup.add(net);
    // white top band (7cm) and bottom band (5cm)
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.6 });
    const topBandMat = this.shakesWithTop(new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.6 }));
    const topBand = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.012, ARENA.netTop.samples - 1), topBandMat);
    topBand.position.set(0, top - 0.035, 0);
    topBand.castShadow = true;
    this.netGroup.add(topBand);
    const botBand = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.01), bandMat);
    botBand.position.set(0, top - nd + 0.025, 0);
    this.netGroup.add(botBand);
    // side bands above the sidelines
    for (const s of [-1, 1]) {
      const sb = new THREE.Mesh(new THREE.BoxGeometry(0.05, nd, 0.014), bandMat);
      sb.position.set(s * (COURT.halfWidth + 0.025), top - nd / 2, 0);
      this.netGroup.add(sb);
    }
    // cable to posts
    const cableMat = this.shakesWithTop(new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.4, metalness: 0.6 }));
    // laid along x in the geometry itself, so the shake reads x from it
    const cableGeo = new THREE.CylinderGeometry(0.006, 0.006, COURT.postX * 2, 6, ARENA.netTop.samples - 1).rotateZ(Math.PI / 2);
    const cable = new THREE.Mesh(cableGeo, cableMat);
    cable.position.set(0, top, 0);
    this.netGroup.add(cable);
    // antennae: 1.8m red/white fibreglass rods
    const antTex = makeAntennaTexture();
    const antLen = nd + COURT.antennaAboveNet;
    antTex.wrapT = THREE.RepeatWrapping;
    antTex.repeat.set(1, antLen / 0.8);
    for (const s of [-1, 1]) {
      // each rod is drawn as the physics bends it: its strapped part with the net's side, its free
      // part through the physics' points (`BALL.antenna`)
      const antMat = new THREE.MeshStandardMaterial({ map: antTex, roughness: 0.35 });
      const n = BALL.antenna.samples;
      antMat.onBeforeCompile = (shader) => {
        shader.uniforms.uAnt = this.antPts[s > 0 ? 1 : 0];
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uAnt[ ' + (n + 1) + ' ];')
          .replace(
            '#include <begin_vertex>',
            /* glsl */ `#include <begin_vertex>
            {
              float h = position.y + ${(antLen / 2 - nd).toFixed(4)};
              float f = clamp( h / ${COURT.antennaAboveNet.toFixed(4)}, 0.0, 1.0 ) * ${n.toFixed(1)};
              int i = min( int( floor( f ) ), ${n - 1} );
              transformed += h <= 0.0 ? uAnt[ 0 ] : mix( uAnt[ i ], uAnt[ i + 1 ], f - float( i ) );
            }`,
          );
      };
      // drawn as thick as the physics' rod, so what looks like a touch is one
      const ant = new THREE.Mesh(
        new THREE.CylinderGeometry(COURT.antennaRadius, COURT.antennaRadius, antLen, 8, ARENA.antenna.segments),
        antMat,
      );
      ant.position.set(s * COURT.antennaX, top - nd + antLen / 2, 0);
      ant.castShadow = true;
      this.netGroup.add(ant);
    }
    // posts with padding
    const postMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.3, metalness: 0.8 });
    const padMat = new THREE.MeshStandardMaterial({ color: 0x1b3f8f, roughness: 0.75 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(COURT.postRadius, COURT.postRadius, 2.6, 16), postMat);
      post.position.set(s * COURT.postX, 1.3, 0);
      post.castShadow = true;
      this.netGroup.add(post);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(COURT.padRadius, COURT.padRadius, 1.9, 20), padMat);
      pad.position.set(s * COURT.postX, 0.95, 0);
      pad.castShadow = true;
      this.netGroup.add(pad);
    }
    // referee stand on +x side: a frame of tubes, a platform with a padded front, steps up the back
    const ref = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: 0xc8ccd4, roughness: 0.3, metalness: 0.85 });
    const padMatRef = new THREE.MeshStandardMaterial({ color: 0x1b3f8f, roughness: 0.75 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.8 });
    const tubeBetween = (a: THREE.Vector3, b: THREE.Vector3, r = 0.022) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8), frameMat);
      m.position.copy(a).lerp(b, 0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      m.castShadow = true;
      ref.add(m);
    };
    const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const deckY = 1.25;
    for (const dz of [-0.3, 0.3]) {
      // legs splay out towards the floor; the front pair carries on up to the hand rail
      tubeBetween(P(-0.27, 0, dz * 1.25), P(-0.2, deckY + 0.95, dz));
      tubeBetween(P(0.5, 0, dz * 1.25), P(0.28, deckY, dz));
      tubeBetween(P(-0.24, 0.45, dz * 1.12), P(0.4, 0.45, dz * 1.12), 0.016);
      // steps up the back
      for (let k = 1; k <= 3; k++) tubeBetween(P(0.5 - k * 0.055, k * 0.31, -0.36), P(0.5 - k * 0.055, k * 0.31, 0.36), 0.016);
    }
    tubeBetween(P(-0.2, deckY + 0.95, -0.3), P(-0.2, deckY + 0.95, 0.3));
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.72), deckMat);
    deck.position.set(0.04, deckY, 0);
    deck.castShadow = true;
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.0, 0.74), padMatRef);
    pad.position.set(-0.3, deckY + 0.42, 0);
    pad.castShadow = true;
    ref.add(deck, pad);
    ref.position.set((COURT.postX + COURT.refStand.at) * this.ends, 0, 0);
    ref.rotation.y = this.ends === 1 ? 0 : Math.PI;
    this.refStand = ref;
    this.netGroup.add(ref);
    this.group.add(this.netGroup);
    this.netGroup.traverse((o) => o.layers.enable(REFLECT_LAYER));

    // camera blockers: net slab and posts
    this.cameraBlockers.length = 0;
    this.cameraBlockers.push(
      new THREE.Box3(new THREE.Vector3(-COURT.postX - 0.2, top - nd - 0.05, -0.12), new THREE.Vector3(COURT.postX + 0.2, top + 0.12, 0.12)),
    );
    for (const s of [-1, 1]) {
      this.cameraBlockers.push(
        new THREE.Box3(new THREE.Vector3(s * COURT.postX - 0.3, 0, -0.3), new THREE.Vector3(s * COURT.postX + 0.3, 2.7, 0.3)),
      );
    }
  }

  setNetHeight(h: number): void {
    if (Math.abs(h - this.netTop) < 1e-4) return;
    this.netTop = h;
    this.netGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined;
      if (mat) {
        mat.map?.dispose();
        mat.dispose();
      }
    });
    this.buildNet();
  }

  // ---------------------------------------------------------------- surroundings
  private buildBoards(): void {
    if (!VENUE.boards) return;
    const tex = makeBoardTexture(VENUE.boards);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: VENUE.boardGlow,
      roughness: 0.4,
    });
    const fzX = COURT.halfWidth + COURT.freeZoneSide + 0.6;
    const fzZ = COURT.halfLength + COURT.freeZoneEnd + 0.6;
    const h = 0.9;
    const mk = (len: number, x: number, z: number, rotY: number) => {
      const t = tex.clone();
      t.needsUpdate = true;
      t.repeat.set(len / 8, 1);
      const m = mat.clone();
      m.map = t;
      m.emissiveMap = t;
      const b = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.25), m);
      b.position.set(x, h / 2, z);
      b.rotation.y = rotY;
      this.group.add(b);
    };
    mk(fzX * 2, 0, -fzZ, 0);
    mk(fzX * 2, 0, fzZ, Math.PI);
    mk(fzZ * 2, -fzX, 0, Math.PI / 2);
    mk(fzZ * 2, fzX, 0, -Math.PI / 2);
  }

  private buildStands(): void {
    this.crowdMat = buildVenue(this.group, VENUE);
  }

  private buildLights(): void {
    const L = VENUE.light;
    const hemi = new THREE.HemisphereLight(L.hemiSky, L.hemiGround, L.hemi);
    this.group.add(hemi);
    // key light nearly overhead: the arena look, a readable shadow under each player and no
    // hotspot on the floor. Faces get their light in the athletes' own shader (CHARACTER.sideFill):
    // two low lights from behind the baselines lit them too, and put a glare patch on the varnish
    // in front of the camera
    const key = new THREE.DirectionalLight(L.keyColor, L.key);
    key.position.set(...L.keyPos);
    key.target.position.set(0, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -11;
    sc.right = 11;
    sc.top = 14.5;
    sc.bottom = -14.5;
    sc.near = 5;
    // a low sun stands further off along the floor than the roof lights do
    sc.far = Math.max(40, Math.hypot(...L.keyPos) + 24);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    key.shadow.radius = L.shadowSoft;
    this.group.add(key, key.target);
    this.keyLight = key;
    // two soft fills from the long sides (no shadows)
    const f1 = new THREE.DirectionalLight(L.fillColor, L.fill);
    f1.position.set(-10, 18, -5);
    const f2 = new THREE.DirectionalLight(0xfff0dd, L.fill * 0.85);
    f2.position.set(10, 18, 7);
    this.group.add(f1, f2);
  }

  /** Bake a simple room into a PMREM env map for floor and ball reflections. */
  private buildEnvironment(): void {
    if (this.skyTex) return this.buildSkyEnvironment(this.skyTex);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x10131c);
    const box = new THREE.Mesh(new THREE.BoxGeometry(60, 18, 60), new THREE.MeshBasicMaterial({ color: 0x1a1f2c, side: THREE.BackSide }));
    box.position.y = 8;
    envScene.add(box);
    const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(5.0, 5.0, 4.7) });
    for (let i = -3; i <= 3; i++) {
      for (const sx of [-6, -2, 2, 6]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.6), panel);
        p.rotation.x = Math.PI / 2;
        p.position.set(sx, 15, i * 5);
        envScene.add(p);
      }
    }
    // stands (colourful crowd) on all four sides
    const standMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.32, 0.36) });
    for (const sx of [-1, 1]) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(6, 5, 40), standMat);
      s.position.set(sx * 17, 3, 0);
      envScene.add(s);
      const e = new THREE.Mesh(new THREE.BoxGeometry(30, 5, 6), standMat);
      e.position.set(0, 3, sx * 22);
      envScene.add(e);
    }
    // ring of upper lights / balcony glow: gives the floor visible sheen
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.0, 2.7) });
    for (const sx of [-1, 1]) {
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 44), ringMat);
      a.position.set(sx * 19.5, 9, 0);
      envScene.add(a);
      const b = new THREE.Mesh(new THREE.BoxGeometry(38, 0.5, 0.4), ringMat);
      b.position.set(0, 9, sx * 25);
      envScene.add(b);
    }
    // LED boards around the free zone
    const boardMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.4, 1.0) });
    for (const sx of [-1, 1]) {
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.9, 32), boardMat);
      a.position.set(sx * 9.1, 0.45, 0);
      envScene.add(a);
      const b = new THREE.Mesh(new THREE.BoxGeometry(18, 0.9, 0.2), boardMat);
      b.position.set(0, 0.45, sx * 16.1);
      envScene.add(b);
    }
    this.bakeEnvironment(envScene);
  }

  /** Outdoors the reflections come from the sky itself, the ground under it and the lit court */
  private buildSkyEnvironment(sky: THREE.Texture): void {
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide })));
    const groundMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(VENUE.sky!.ground) });
    const g = new THREE.Mesh(new THREE.CircleGeometry(88, 24), groundMat);
    g.rotation.x = -Math.PI / 2;
    g.position.y = -0.5;
    envScene.add(g);
    this.bakeEnvironment(envScene);
  }

  /** bake the stand-in scene into the reflection everything is lit by, then free the stand-in: it was drawn once */
  private bakeEnvironment(envScene: THREE.Scene): void {
    let pmrem = PMREM.get(this.renderer);
    if (!pmrem) PMREM.set(this.renderer, (pmrem = new THREE.PMREMGenerator(this.renderer)));
    const rt = pmrem.fromScene(envScene, 0.035, 0.1, 100);
    this.envTarget = rt;
    this.envMap = rt.texture;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = VENUE.light.env;
    envScene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      // its materials hold no textures of their own (the sky's is the dome's, and is freed with it)
      for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) mat.dispose();
    });
  }

  /**
   * Take the arena out of the scene and free what it holds on the GPU (the venue is being changed).
   * The game frees the old arena only after the new one has been drawn once (`Game.changeVenue`), so the
   * new one's materials find the shader programs the two venues share still compiled.
   */
  dispose(): void {
    this.scene.remove(this.group);
    const seen = new Set<THREE.Material>();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
        if (seen.has(mat)) continue;
        seen.add(mat);
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        // a shader's textures are in its uniforms (the crowd's atlas)
        const uniforms = (mat as THREE.ShaderMaterial).uniforms as Record<string, THREE.IUniform> | undefined;
        if (uniforms) for (const u of Object.values(uniforms)) if (u.value instanceof THREE.Texture) u.value.dispose();
        mat.dispose();
      }
      // the chairs and the festoon bulbs: three frees an instanced mesh's own buffers only when asked
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      const light = o as THREE.DirectionalLight;
      if (light.isDirectionalLight) light.shadow.map?.dispose();
    });
    this.skyTex?.dispose();
    this.envTarget?.dispose();
    this.envTarget = null;
    // the next venue's arena may already light the scene
    if (this.scene.environment === this.envMap) this.scene.environment = null;
    this.envMap = null;
    this.reflection.dispose();
  }

  /**
   * Where the ball is drawn this frame (null without one): the mesh goes with a ball that is in it,
   * and swings back from where the ball left it. Looks only: what the ball does in the net is the
   * physics' business (`BALL.netGive`).
   */
  netPress(ball: { x: number; y: number; z: number } | null): void {
    const at = ball ? netPress(ball, this.netTop, this.press) : null;
    if (at) {
      this.netBall.value.set(at.x, at.y, at.push);
      this.pressed = true;
      return;
    }
    if (!this.pressed) return;
    // the ball has let go: the mesh swings back from there
    this.pressed = false;
    const b = this.netBall.value;
    this.netHits.value[this.netHitNext].set(b.x, b.y, b.z, this.netTime.value);
    this.netHitNext = (this.netHitNext + 1) % ARENA.net.hits;
    b.z = 0;
  }

  /** a ball event: one into the net's top shakes it (`ARENA.netTop`) */
  ballHit(e: ShakeHit): void {
    this.shake.hit(e);
  }

  /** how many numbers `writeShape` keeps a frame */
  get shapeSize(): number {
    return this.antPts.length * this.antPts[0].value.length * 3 + this.netTopZ.value.length;
  }

  /** the antennae and the net's top as they are drawn now, into `out` from `o` (a replay records them) */
  writeShape(out: Float32Array, o: number): void {
    for (const ant of this.antPts) {
      for (const p of ant.value) {
        out[o++] = p.x;
        out[o++] = p.y;
        out[o++] = p.z;
      }
    }
    for (const z of this.netTopZ.value) out[o++] = z;
  }

  /** a replay poses them `u` of the way from the frame at `a` to the frame at `b` */
  readShape(d: Float32Array, a: number, b: number, u: number): void {
    this.held = true;
    for (const ant of this.antPts) {
      for (const p of ant.value) {
        p.set(lerp(d[a], d[b], u), lerp(d[a + 1], d[b + 1], u), lerp(d[a + 2], d[b + 2], u));
        a += 3;
        b += 3;
      }
    }
    const top = this.netTopZ.value;
    for (let i = 0; i < top.length; i++) top[i] = lerp(d[a + i], d[b + i], u);
  }

  /** the antennae and the net's sides as the ball's physics has them now (`BALL.antenna`) */
  antennae(ball: BallState): void {
    this.held = false;
    const seg = COURT.antennaAboveNet / BALL.antenna.samples;
    for (const [k, sx] of [-1, 1].entries()) {
      antennaShape(ball, sx, this.netTop, this.antShape);
      const pts = this.antPts[k].value;
      const a = this.antShape;
      for (let i = 0; i < pts.length; i++) pts[i].set(a.x[i] - sx * COURT.antennaX, a.y[i] - this.netTop - seg * i, a.z[i]);
      this.shake.sides[k] = a.z[0];
    }
  }

  /** this material's vertices go with the net top's shake along z */
  private shakesWithTop<M extends THREE.Material>(mat: M): M {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNetTop = this.netTopZ;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + NET_TOP_GLSL)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += netTopAt( position.x );');
    };
    return mat;
  }

  excite(amount: number): void {
    this.excitement = Math.min(1.5, this.excitement + amount);
  }

  update(dt: number): void {
    this.time += dt;
    this.netTime.value = this.time;
    if (!this.held && (this.shake.moving || this.netTopZ.value.some((z) => z !== 0))) {
      this.shake.step(dt);
      const n = ARENA.netTop.samples;
      for (let i = 0; i < n; i++) this.netTopZ.value[i] = this.shake.top(COURT.postX * ((2 * i) / (n - 1) - 1));
    }
    this.excitement *= Math.exp(-dt * 1.3);
    if (this.crowdMat) {
      this.crowdMat.uniforms.uTime.value = this.time;
      this.crowdMat.uniforms.uExcite.value = Math.min(1, this.excitement);
    }
  }
}
