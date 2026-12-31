// Text that stays readable in a headset. A display covers only a few hundred pixels there, so its picture is always
// shrunk: mipmaps stop the shimmer, and four samples per pixel at a sharper level keep thin strokes solid.
import * as THREE from 'three';

/** Brightness of everything that glows in the cockpit: displays, dials, legends. Turned down at night. */
export const glow = { screens: { value: 1 }, dials: { value: 1 } };

export function crispTexture<T extends THREE.Texture>(t: T, aniso = 8) {
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = aniso;
  return t;
}

const FOUR = /* glsl */ `
#ifdef USE_MAP
  vec2 qx = dFdx(vMapUv), qy = dFdy(vMapUv);
  vec4 sampledDiffuseColor = 0.25 * (
    texture2D(map, vMapUv + qx * 0.125 + qy * 0.375, -1.0) + texture2D(map, vMapUv - qx * 0.125 - qy * 0.375, -1.0) +
    texture2D(map, vMapUv + qx * 0.375 - qy * 0.125, -1.0) + texture2D(map, vMapUv - qx * 0.375 + qy * 0.125, -1.0));
  diffuseColor *= sampledDiffuseColor;
#endif`,
  ONE = /* glsl */ `
#ifdef USE_MAP
  diffuseColor *= texture2D(map, vMapUv, -0.25);
#endif`;

/** `kind`: a glowing display, or print on a painted panel. */
export function crisp<T extends THREE.Material>(m: T, kind: 'screen' | 'print') {
  const old = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    old.call(m, s, r);
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', kind === 'screen' ? FOUR : ONE);
    if (kind === 'screen') {
      s.uniforms.uGlow = glow.screens;
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uGlow;')
        .replace('#include <opaque_fragment>', 'outgoingLight *= uGlow;\n#include <opaque_fragment>');
    }
  };
  m.customProgramCacheKey = () => `crisp-${kind}`;
  return m;
}
