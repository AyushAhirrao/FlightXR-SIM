// Lighting for headsets. three.js computes light with the full physical formulas in every pixel; two sharp eyes, 72 times a
// second, are too many pixels for that. These shorter formulas give nearly the same picture: Lambert, a one-line highlight,
// and reflections weighted by a polynomial instead of a table. Ground, trees and walls are matt and skip highlights.
import * as THREE from 'three';
import { LOW_MEMORY } from './assets';

const ask = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('lean');
/** On in headsets. `?lean=1` or `?lean=0` in the address overrides it, for comparing. */
export const LEAN = ask === null ? LOW_MEMORY : ask === '1';

/** Kinds of surface, as shader defines. */
export type Surface = 'matt' | 'ground' | 'cabin';
/** Say what a material is, so that nothing is computed that cannot be seen on it. */
export function surface<T extends THREE.Material>(m: T, kind: Surface): T {
  if (LEAN && (m as unknown as THREE.MeshStandardMaterial).isMeshStandardMaterial)
    m.defines = { ...m.defines, [`LEAN_${kind.toUpperCase()}`]: '' };
  return m;
}

const PHYSICAL = /* glsl */ `
#if defined( LEAN_MATT )
  #define LEAN_SHINY false
#elif defined( LEAN_GROUND )
  #define LEAN_SHINY ( wet > 0.02 )
#else
  #define LEAN_SHINY true
#endif
void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  float nl = saturate( dot( geometryNormal, directLight.direction ) );
  vec3 light = nl * directLight.color;
  reflectedLight.directDiffuse += light * RECIPROCAL_PI * material.diffuseContribution;
  if ( LEAN_SHINY ) {
    vec3 h = normalize( directLight.direction + geometryViewDir );
    float nh = saturate( dot( geometryNormal, h ) ), lh = saturate( dot( directLight.direction, h ) );
    float a = material.roughness * material.roughness, a2 = a * a, d = nh * nh * ( a2 - 1.0 ) + 1.00001;
    reflectedLight.directSpecular += light * RECIPROCAL_PI * material.specularColorBlended * min( 60.0, a2 / ( d * d * max( 0.1, lh * lh ) * ( material.roughness * 4.0 + 2.0 ) ) );
  }
  #ifdef USE_CLEARCOAT
  {
    vec3 h = normalize( directLight.direction + geometryViewDir );
    float n1 = saturate( dot( geometryClearcoatNormal, h ) ), a = material.clearcoatRoughness * material.clearcoatRoughness, a2 = a * a, d = n1 * n1 * ( a2 - 1.0 ) + 1.00001;
    clearcoatSpecularDirect += saturate( dot( geometryClearcoatNormal, directLight.direction ) ) * directLight.color * min( 40.0, 0.01 * a2 / ( d * d ) );
  }
  #endif
}
void RE_IndirectDiffuse_Physical( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * RECIPROCAL_PI * material.diffuseContribution * 0.96;
}
void RE_IndirectSpecular_Physical( const in vec3 radiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  if ( LEAN_SHINY ) {
    float nv = saturate( dot( geometryNormal, geometryViewDir ) );
    vec4 r = material.roughness * vec4( -1.0, -0.0275, -0.572, 0.022 ) + vec4( 1.0, 0.0425, 1.04, -0.04 );
    vec2 ab = vec2( -1.04, 1.04 ) * ( min( r.x * r.x, exp2( -9.28 * nv ) ) * r.x + r.y ) + r.zw;
    reflectedLight.indirectSpecular += radiance * ( material.specularColorBlended * ab.x + ab.y );
  }
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect += clearcoatRadiance * ( 0.085 + 0.915 * pow( 1.0 - saturate( dot( geometryClearcoatNormal, geometryViewDir ) ), 4.0 ) );
  #endif
}
#define RE_Direct RE_Direct_Physical
`;

let done = false;
/** Must run before any material is compiled. */
export function leanLighting() {
  if (!LEAN || done) return;
  done = true;
  const C = THREE.ShaderChunk as Record<string, string>,
    swap = (chunk: string, from: string | RegExp, to: string) => {
      const out = C[chunk].replace(from, () => to);
      if (out === C[chunk]) throw new Error(`three.js ${chunk} changed: headset lighting does not apply`);
      C[chunk] = out;
    };
  swap(
    'lights_physical_pars_fragment',
    /void RE_Direct_Physical[\s\S]*?#define RE_Direct\s+RE_Direct_Physical/,
    PHYSICAL,
  );
  // the table of the full formulas is not needed
  swap(
    'lights_fragment_begin',
    'material.dfg = textureLod( dfgLUT, vec2( material.roughness, dotNVms ), 0.0 ).rg;',
    '',
  );
  swap('lights_fragment_begin', /float EssMs[\s\S]*?\( 1\.0 \/ EssMs - 1\.0 \);/, '');
  swap(
    'lights_fragment_maps',
    'vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
    'vec3 iblRadiance = vec3( 0.0 ); if ( LEAN_SHINY ) iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
  );
  // landing lights do not shine into the cockpit
  C.lights_fragment_begin = C.lights_fragment_begin.replaceAll(
    '( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )',
    '( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct ) && ! defined( LEAN_CABIN )',
  );
}
