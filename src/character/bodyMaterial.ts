import * as THREE from 'three';
import { CHARACTER, type Surface } from '../config';
import { MUSCLES } from './muscles';
import { flatMaterial, NEAR_FADE_GLSL } from '../fx/flatMaterial';

/**
 * The athlete's surface: a standard PBR material with these additions.
 *  - roughness per vertex (skin, cloth, shoes and hair differ),
 *  - a decal atlas laid over the vertex colours (face, jersey number),
 *  - the muscles under the skin, which stand out as they work (`flex`, muscles.ts),
 *  - a soft rim from above, which lifts the figure off the dark stands,
 *  - fill light from the sides of the hall on upright surfaces (faces),
 *  - for your own body in first person, a dissolve right at the lens (`nearFade`): the lens clips an
 *    arm that sweeps past it, and a clean cut would show the inside of the sleeve. Only right at it:
 *    where the body dissolves, you see through it.
 * A lower graphics level takes the sheen off it, or lights it at its corners (`Surface`); the rest stays.
 */
export interface BodyMaterial extends THREE.Material {
  /** distance from the lens (m) where the surface starts to show, and where it is whole; (0, 0) = no dissolve */
  nearFade: THREE.Vector2;
  /** how far each muscle stands out (muscles.ts): its own for each body */
  flex: Float32Array;
}

/** the rim and the side fill are one pair of values for every athlete: the venue sets them (roof light, a low sun, night) */
export const BODY_LIGHT = { rim: { value: CHARACTER.rim }, side: { value: CHARACTER.sideFill } };

export function makeBodyMaterial(
  atlas: THREE.Texture | null,
  surface: Surface = 'full',
  flex: Float32Array = new Float32Array(2 * MUSCLES.length),
): BodyMaterial {
  const nearFade = new THREE.Vector2(0, 0);
  if (surface === 'flat') {
    const flat = flatMaterial({ vertexColors: true, map: atlas }, { ...BODY_LIGHT, nearFade: { value: nearFade } });
    return Object.assign(flat, { nearFade, flex });
  }
  const mat = Object.assign(
    surface === 'plain'
      ? new THREE.MeshLambertMaterial({ vertexColors: true, map: atlas })
      : new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 1,
          metalness: 0,
          envMapIntensity: CHARACTER.envIntensity,
          map: atlas,
        }),
    { nearFade, flex },
  );
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = BODY_LIGHT.rim;
    shader.uniforms.uSide = BODY_LIGHT.side;
    shader.uniforms.uNearFade = { value: nearFade };
    shader.uniforms.uFlex = { value: flex };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute float aRough;\nattribute vec2 aFlex;\nuniform float uFlex[${flex.length}];\nvarying float vRough;`,
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRough = aRough;\ntransformed += normal * aFlex.y * uFlex[ int( aFlex.x + 0.5 ) ];',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vRough;\nuniform float uRim;\nuniform float uSide;\nuniform vec2 uNearFade;',
      )
      // the atlas is premultiplied: lay it over the vertex colour
      .replace('#include <map_fragment>', NEAR_FADE_GLSL)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        #ifdef USE_MAP
          vec4 decal = texture2D( map, vMapUv );
          diffuseColor.rgb = diffuseColor.rgb * ( 1.0 - decal.a ) + decal.rgb;
        #endif`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vRough;')
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          vec3 rimV = normalize( vViewPosition );
          float rimF = pow( 1.0 - saturate( dot( normal, rimV ) ), 3.0 );
          float upness = inverseTransformDirection( normal, viewMatrix ).y;
          float rimUp = 0.35 + 0.65 * saturate( upness * 0.5 + 0.5 );
          totalEmissiveRadiance += diffuseColor.rgb * ( rimF * rimUp * uRim + ( 1.0 - abs( upness ) ) * uSide );
        }`,
      );
  };
  // one program for every athlete (three keeps one apart for each kind of material)
  mat.customProgramCacheKey = () => 'court-feel-body';
  return mat;
}
