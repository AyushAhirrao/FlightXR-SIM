// The look of the finished picture: a little more contrast and colour, as a camera would record it. Part of the step from
// light to screen, so it costs a handful of additions per pixel. Displays that glow by themselves are left alone.
import * as THREE from 'three';

let done = false;
export function grade() {
  if (done) return;
  done = true;
  const C = THREE.ShaderChunk as Record<string, string>,
    from = 'vec3 NeutralToneMapping( vec3 color ) {';
  if (!C.tonemapping_pars_fragment.includes(from))
    throw new Error('three.js tone mapping changed: grading does not apply');
  C.tonemapping_pars_fragment = C.tonemapping_pars_fragment.replace(
    from,
    `vec3 NeutralToneMapping( vec3 color ) {
  // roughly as the eye sees it: S-curve on the square root of light
  {
  vec3 s = sqrt( clamp( color, 0.0, 1.0 ) );
  s = mix( s, s * s * ( 3.0 - 2.0 * s ), 0.34 );
  vec3 g = s * s + max( color - 1.0, 0.0 );
  float y = dot( g, vec3( 0.2126, 0.7152, 0.0722 ) );
  color = max( vec3( 0.0 ), mix( vec3( y ), g, 0.9 ) );
  // sunlight slightly warm, shade slightly cool, as on film
  color *= mix( vec3( 0.95, 0.99, 1.07 ), vec3( 1.03, 1.0, 0.955 ), smoothstep( 0.02, 0.55, y ) );
  }`,
  );
}
