import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FX } from '../config';

/** a full-screen triangle's place and its uv */
export const SCREEN_VERTEX = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

/**
 * GLSL: guards what reads the HDR picture. One NaN or Inf pixel (an overflowing half float, a degenerate
 * vertex on some GPUs) would be blurred across the bloom mips and tone-map to black, flashing the whole screen.
 */
export const CLEAN_GLSL = /* glsl */ `vec3 clean( vec3 c ) { return any( isnan( c ) ) || any( isinf( c ) ) ? vec3( 0.0 ) : clamp( c, 0.0, 32.0 ); }`;

const ACROSS = new THREE.Vector2(1, 0);
const DOWN = new THREE.Vector2(0, 1);

/** what three's bloom pass is made of (r187), which its types leave out */
interface Parts {
  nMips: number;
  renderTargetBright: THREE.WebGLRenderTarget;
  renderTargetsHorizontal: THREE.WebGLRenderTarget[];
  renderTargetsVertical: THREE.WebGLRenderTarget[];
  separableBlurMaterials: THREE.ShaderMaterial[];
  compositeMaterial: THREE.ShaderMaterial;
}

/**
 * three's bloom without its last step, which adds the glow back over the whole picture in a pass of its own:
 * `Post`'s one last pass reads the glow instead. The blurs and their sizes are three's, so it looks the same.
 */
export class Bloom {
  private readonly pass = new UnrealBloomPass(new THREE.Vector2(1, 1), FX.bloomStrength, FX.bloomRadius, FX.bloomThreshold);
  private readonly quad = new FullScreenQuad();
  private readonly bright = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, uThreshold: { value: FX.bloomThreshold } },
    vertexShader: SCREEN_VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uThreshold;
      varying vec2 vUv;
      ${CLEAN_GLSL}
      void main() {
        vec3 c = clean( texture2D( tDiffuse, vUv ).rgb );
        float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
        gl_FragColor = vec4( c * smoothstep( uThreshold, uThreshold + 0.01, l ), 1.0 );
      }`,
  });

  /** `w`, `h`: the picture's size in pixels (the glow is worked out at half of it and less) */
  setSize(w: number, h: number): void {
    this.pass.setSize(w, h);
  }

  /** the glow round what is brighter than white in `picture` */
  render(renderer: THREE.WebGLRenderer, picture: THREE.Texture): THREE.Texture {
    const p = this.pass as unknown as Parts;
    const draw = (mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) => {
      mat.depthTest = false;
      mat.depthWrite = false;
      this.quad.material = mat;
      renderer.setRenderTarget(to);
      this.quad.render(renderer);
    };
    this.bright.uniforms.tDiffuse.value = picture;
    draw(this.bright, p.renderTargetBright);
    let from = p.renderTargetBright;
    for (let i = 0; i < p.nMips; i++) {
      const blur = p.separableBlurMaterials[i];
      blur.uniforms.colorTexture.value = from.texture;
      blur.uniforms.direction.value = ACROSS;
      draw(blur, p.renderTargetsHorizontal[i]);
      blur.uniforms.colorTexture.value = p.renderTargetsHorizontal[i].texture;
      blur.uniforms.direction.value = DOWN;
      draw(blur, p.renderTargetsVertical[i]);
      from = p.renderTargetsVertical[i];
    }
    const sum = p.compositeMaterial;
    sum.uniforms.bloomStrength.value = this.pass.strength;
    sum.uniforms.bloomRadius.value = this.pass.radius;
    sum.uniforms.bloomTintColors.value = this.pass.bloomTintColors;
    draw(sum, p.renderTargetsHorizontal[0]);
    return p.renderTargetsHorizontal[0].texture;
  }
}
