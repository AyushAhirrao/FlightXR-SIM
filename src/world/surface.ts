// What makes things look used instead of freshly printed: rain streaks down the walls, dust on everything that faces the sky, road
// dirt from the ground up, gloss that is not the same everywhere, and less light close to the ground. One function for every
// material outside; one or two looks into a noise picture that is in memory anyway.
import * as THREE from 'three';
import { LEAN } from './lean';
import { sky } from './mood';
import { shared } from './terrain';

export interface Wear {
  /** rain streaks and blotches, 0..1 */
  dirt?: number;
  /** dust on faces towards the sky, 0..1 */
  top?: number;
  /** road dirt and lack of light near the ground, 0..1 */
  low?: number;
  /** height above the ground, as a shader expression; without it the height in the object's own space */
  high?: string;
  /** how much of it shows at a point, as a shader expression: 0 on glass */
  where?: string;
  /** light of floodlights on high masts at night, 0..1 */
  flood?: number;
  /** metres from one streak to the next */
  size?: number;
}
/** Wear for any standard material, on top of whatever its shader does already. It sticks to the object, also when that moves. */
export function worn<T extends THREE.MeshStandardMaterial>(m: T, w: Wear = {}): T {
  const { dirt = 0.5, top = 0.2, low = 0, high = 'vWornP.y', where = '1.0', size = 1.4, flood = 0 } = w,
    before = m.onBeforeCompile,
    key = m.customProgramCacheKey(),
    f = (x: number) => x.toFixed(3);
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.uniforms.uWorn = shared.uNoise;
    s.uniforms.uWornNight = sky.night;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWornP, vWornN;')
      .replace(
        '#include <project_vertex>',
        `vWornN = normal;
        // in metres, also on pieces that are stretched
        #ifdef USE_INSTANCING
          vWornP = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #else
          vWornP = position;
        #endif
        #ifdef USE_BATCHING
          // no two alike
          vWornP.z += 7.31 * mod(getIndirectIndex(gl_DrawID), 64.0);
        #endif
        #include <project_vertex>`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWornP, vWornN; uniform sampler2D uWorn; uniform float uWornNight; float wornLight = 1.0;',
      )
      .replace(
        '#include <normal_fragment_begin>',
        `{
          float up = normalize(vWornN).y, h = ${high}, on = ${where}, side = 1.0 - smoothstep(0.35, 0.8, abs(up));
          // the same all the way round a corner
          float along = vWornP.x + vWornP.z;
          vec4 a = texture2D(uWorn, vec2(along / ${f(size * 7)}, vWornP.y / ${f(size * 60)}));
          ${LEAN ? 'vec4 b = a.gbra;' : `vec4 b = texture2D(uWorn, vec2(vWornP.x - vWornP.z * 0.2 + vWornP.y * 0.35, vWornP.z + vWornP.y * 0.4) / ${f(size * 9)});`}
          float streak = side * smoothstep(0.48, 0.78, a.r) * ${f(dirt)}, blot = smoothstep(0.45, 0.85, b.g) * ${f(dirt)};
          float dust = smoothstep(0.55, 0.95, up) * ${f(top)} * (0.55 + 0.9 * b.r);
          float mud = smoothstep(0.95, 0.1, h + (b.r - 0.5) * 0.7) * ${f(low)};
          on = clamp(on, 0.0, 1.0);
          diffuseColor.rgb *= 1.0 - on * (0.26 * streak + 0.12 * blot);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.235, 0.215, 0.18), on * clamp(dust + 0.26 * mud, 0.0, 0.85));
          float rough = clamp(0.35 * streak + 0.25 * blot + dust + 0.55 * mud, 0.0, 1.0) * on;
          roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.82), rough);
          metalnessFactor *= 1.0 - 0.7 * rough;
          // a face that looks at the ground, and everything close to it, gets little light from the sky
          wornLight = 1.0 - ${f(Math.min(1, low))} * (0.55 * smoothstep(0.9, 0.0, h) * (0.6 - 0.4 * up)) - 0.22 * smoothstep(0.0, -0.9, up);
        }
        #include <normal_fragment_begin>`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        `${
          flood
            ? `{
          // the masts stand all around, most of the light comes from above
          vec3 n = normalize(vWornN);
          float l = 0.3 + 0.7 * max(0.0, n.y) + 0.34 * max(0.0, dot(n, vec3(0.64, 0.42, 0.64))) + 0.12 * max(0.0, dot(n, vec3(-0.8, 0.4, -0.44)));
          totalEmissiveRadiance += uWornNight * diffuseColor.rgb * vec3(0.46, 0.405, 0.32) * ${f(flood)} * l * wornLight * wornLight;
        }`
            : ''
        }
        #include <lights_fragment_begin>`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= wornLight; reflectedLight.indirectSpecular *= wornLight;`,
      );
  };
  m.customProgramCacheKey = () => `${key}|worn ${[dirt, top, low, high, where, size, flood].join()}`;
  return m;
}
