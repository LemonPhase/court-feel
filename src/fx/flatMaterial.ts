import * as THREE from 'three';

/**
 * The cheapest surface that keeps the venue's light (`Surface`, 'flat'): every light is worked out at the
 * corners of the triangles, and a pixel only blends the result, looks its texture up and reads the shadow map once.
 */

/** GLSL: a body's screen-door dissolve towards the lens (no blending: the surface stays opaque where it shows) */
export const NEAR_FADE_GLSL = /* glsl */ `
  if ( uNearFade.y > 0.0 ) {
    float shown = smoothstep( uNearFade.x, uNearFade.y, length( vViewPosition ) );
    float noise = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    if ( shown <= noise ) discard;
  }`;

/** the light the venue's surroundings give a surface that faces up, sideways and down (each over pi) */
const ENV = { up: { value: new THREE.Color() }, side: { value: new THREE.Color() }, down: { value: new THREE.Color() } };

const VERTEX = /* glsl */ `
  #define LAMBERT
  varying vec3 vAmb;
  varying vec3 vKey;
  uniform vec3 uEnvUp;
  uniform vec3 uEnvSide;
  uniform vec3 uEnvDown;
  #ifdef FLAT_BODY
    uniform float uRim;
    uniform float uSide;
    varying vec3 vViewPosition;
  #endif
  #include <common>
  #include <uv_pars_vertex>
  #include <color_pars_vertex>
  #include <fog_pars_vertex>
  #include <skinning_pars_vertex>
  #include <shadowmap_pars_vertex>
  #include <lights_pars_begin>
  void main() {
    #include <uv_vertex>
    #include <color_vertex>
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    #include <worldpos_vertex>
    #include <shadowmap_vertex>
    #include <fog_vertex>
    vec3 n = normalize( transformedNormal );
    float up = transformNormalByInverseViewMatrix( n, viewMatrix ).y;
    vec3 light = ambientLightColor;
    #if NUM_HEMI_LIGHTS > 0
      for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) light += getHemisphereLightIrradiance( hemisphereLights[ i ], n );
    #endif
    // the light that casts the shadows comes first
    vKey = directionalLights[ 0 ].color * saturate( dot( n, directionalLights[ 0 ].direction ) ) * RECIPROCAL_PI;
    for ( int i = 1; i < NUM_DIR_LIGHTS; i ++ ) light += directionalLights[ i ].color * saturate( dot( n, directionalLights[ i ].direction ) );
    vAmb = light * RECIPROCAL_PI + mix( uEnvSide, up > 0.0 ? uEnvUp : uEnvDown, abs( up ) );
    #ifdef FLAT_BODY
      vViewPosition = - mvPosition.xyz;
      float rim = pow( 1.0 - saturate( dot( n, normalize( - mvPosition.xyz ) ) ), 3.0 );
      vAmb += rim * ( 0.675 + 0.325 * up ) * uRim + ( 1.0 - abs( up ) ) * uSide;
    #endif
  }`;

const FRAGMENT = /* glsl */ `
  uniform vec3 diffuse;
  uniform vec3 emissive;
  uniform float opacity;
  varying vec3 vAmb;
  varying vec3 vKey;
  #ifdef FLAT_BODY
    uniform vec2 uNearFade;
    varying vec3 vViewPosition;
  #endif
  #include <common>
  #include <color_pars_fragment>
  #include <uv_pars_fragment>
  #include <map_pars_fragment>
  #include <alphatest_pars_fragment>
  #include <emissivemap_pars_fragment>
  #include <fog_pars_fragment>
  #include <shadowmap_pars_fragment>
  void main() {
    #ifdef FLAT_BODY
      ${NEAR_FADE_GLSL}
    #endif
    vec4 diffuseColor = vec4( diffuse, opacity );
    #ifndef FLAT_BODY
      #include <map_fragment>
    #endif
    #include <color_fragment>
    #if defined( FLAT_BODY ) && defined( USE_MAP )
      vec4 decal = texture2D( map, vMapUv );
      diffuseColor.rgb = diffuseColor.rgb * ( 1.0 - decal.a ) + decal.rgb;
    #endif
    #include <alphatest_fragment>
    vec3 totalEmissiveRadiance = emissive;
    #include <emissivemap_fragment>
    float lit = 1.0;
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      vec3 at = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w;
      at.z += directionalLightShadows[ 0 ].shadowBias;
      if ( at.z <= 1.0 && all( greaterThanEqual( at.xy, vec2( 0.0 ) ) ) && all( lessThanEqual( at.xy, vec2( 1.0 ) ) ) )
        lit = mix( 1.0, texture( directionalShadowMap[ 0 ], at ), directionalLightShadows[ 0 ].shadowIntensity );
    #endif
    gl_FragColor = vec4( diffuseColor.rgb * ( vAmb + vKey * lit ) + totalEmissiveRadiance, diffuseColor.a );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

/** `body`: an athlete's own two lights, and where it dissolves towards the lens (none: anything else) */
export function flatMaterial(
  p: THREE.MeshLambertMaterialParameters,
  body?: { rim: THREE.IUniform; side: THREE.IUniform; nearFade: THREE.IUniform },
): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial(p);
  if (body) mat.defines = { FLAT_BODY: '' };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uEnvUp: ENV.up, uEnvSide: ENV.side, uEnvDown: ENV.down });
    if (body) Object.assign(s.uniforms, { uRim: body.rim, uSide: body.side, uNearFade: body.nearFade });
    s.vertexShader = VERTEX;
    s.fragmentShader = FRAGMENT;
  };
  mat.customProgramCacheKey = () => 'court-feel-flat';
  return mat;
}

/** read the light of the venue's surroundings once, off a white card turned up, down and to the four sides */
export function readSurroundings(r: THREE.WebGLRenderer, env: THREE.Texture, intensity: number): void {
  const scene = new THREE.Scene();
  scene.environment = env;
  scene.environmentIntensity = intensity;
  const card = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshLambertMaterial());
  scene.add(card);
  const cam = new THREE.PerspectiveCamera(20, 1, 0.1, 10);
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType });
  const px = new Float32Array(4);
  const was = r.getRenderTarget();
  const shadows = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false;
  const look = (x: number, y: number, z: number, into: THREE.Color, share: number) => {
    cam.position.set(x, y, z);
    cam.up.set(0, y ? 0 : 1, y ? 1 : 0);
    cam.lookAt(0, 0, 0);
    card.quaternion.copy(cam.quaternion);
    r.setRenderTarget(rt);
    r.clear();
    r.render(scene, cam);
    r.readRenderTargetPixels(rt, 0, 0, 1, 1, px);
    into.r += px[0] * share;
    into.g += px[1] * share;
    into.b += px[2] * share;
  };
  for (const c of [ENV.up, ENV.side, ENV.down]) c.value.setRGB(0, 0, 0);
  look(0, 2, 0, ENV.up.value, 1);
  look(0, -2, 0, ENV.down.value, 1);
  for (const [x, z] of [
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
  ])
    look(x, 0, z, ENV.side.value, 0.25);
  r.setRenderTarget(was);
  r.shadowMap.autoUpdate = shadows;
  rt.dispose();
  card.geometry.dispose();
  card.material.dispose();
}
