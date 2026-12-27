import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { ARENA } from '../config';
import { Bloom, CLEAN_GLSL, SCREEN_VERTEX } from './bloom';

/** the glow of a picture without one */
function makeBlack(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

/**
 * HDR pipeline: the scene is drawn linear and HDR into one buffer, the only one with several samples a
 * pixel (only the scene has edges to smooth). Bloom only picks up pixels above the threshold (effects are
 * authored with intensities > 1, the arena is kept below). Then one pass straight to the screen does the
 * rest: the glow, the tone mapping (ACES), sRGB and the grade. A pass for each of those (three's
 * `EffectComposer`) reads and writes the whole picture again every time, which is where a GPU that shares
 * its memory with the processor spends its frame.
 */
export class Post {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,
    resolveDepthBuffer: false,
  });
  private readonly bloom = new Bloom();
  private readonly noGlow = makeBlack();
  /** bloom is drawn (off: only the tone mapping and the grade are left) */
  glow = true;
  private readonly last = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: this.target.texture },
      tGlow: { value: null as THREE.Texture | null },
      uVignette: { value: ARENA.grade.vignette },
      uContrast: { value: ARENA.grade.contrast },
      uSaturation: { value: ARENA.grade.saturation },
    },
    vertexShader: SCREEN_VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform sampler2D tGlow;
      uniform float uVignette;
      uniform float uContrast;
      uniform float uSaturation;
      varying vec2 vUv;
      ${CLEAN_GLSL}
      void main() {
        vec3 hdr = clean( texture2D( tScene, vUv ).rgb ) + texture2D( tGlow, vUv ).rgb;
        vec3 rgb = linearToOutputTexel( vec4( toneMapping( hdr ), 1.0 ) ).rgb;
        // the last touch, on display values: the corners fall off a little (the eye goes to the court), and
        // contrast (an S-curve about mid grey) and colour get a slight lift
        rgb = mix( vec3( dot( rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), rgb, uSaturation );
        rgb = mix( rgb, rgb * rgb * ( 3.0 - 2.0 * rgb ), uContrast );
        vec2 d = vUv - 0.5;
        rgb *= 1.0 - uVignette * smoothstep( 0.25, 0.95, dot( d, d ) * 2.0 );
        gl_FragColor = vec4( rgb, 1.0 );
      }`,
    depthTest: false,
    depthWrite: false,
  });
  private readonly quad = new FullScreenQuad(this.last);
  /** 0..1: how far the colours are gone from the picture (the rewind slider: a picture that is not live) */
  grey = 0;
  private saturation: number = ARENA.grade.saturation;
  /** drawn before the main view each frame (the floor's mirror image) */
  preRender: (() => void) | null = null;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {}

  /** change MSAA on what the scene is drawn into (it is re-created on next use) */
  setSamples(n: number): void {
    if (this.target.samples === n) return;
    this.target.samples = n;
    this.target.dispose();
  }

  /** the venue's grade: darker corners, contrast, saturation */
  setGrade(g: { vignette: number; contrast: number; saturation: number }): void {
    this.last.uniforms.uVignette.value = g.vignette;
    this.last.uniforms.uContrast.value = g.contrast;
    this.saturation = g.saturation;
  }

  /** `w`, `h`: the size of the picture in pixels */
  setSize(w: number, h: number): void {
    this.target.setSize(w, h);
    this.bloom.setSize(w, h);
  }

  render(): void {
    const r = this.renderer;
    this.preRender?.();
    r.setRenderTarget(this.target);
    r.render(this.scene, this.camera);
    const u = this.last.uniforms;
    u.uSaturation.value = this.saturation * (1 - this.grey);
    // (the passes cover every pixel they draw to: there is nothing to clear)
    const auto = r.autoClear;
    r.autoClear = false;
    u.tGlow.value = this.glow ? this.bloom.render(r, this.target.texture) : this.noGlow;
    r.setRenderTarget(null);
    this.quad.render(r);
    r.autoClear = auto;
  }
}
