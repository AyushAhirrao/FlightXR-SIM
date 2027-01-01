// Sun shadows in three layers: a tight map for the cabin, a wide one for the aircraft's shadow on the ground, and one for
// everything that stands around it at an airport. The first two are attached to the aircraft, so a map that is not redrawn this
// frame still moves with it exactly; the third is fixed to the ground and drawn again only when the aircraft has moved on.
import * as THREE from 'three';
import { LOW_MEMORY } from './assets';
import { sky } from './mood';

const C = THREE.ShaderChunk as Record<string, string>;
function patch(chunk: string, from: string | RegExp, to: string) {
  const out = C[chunk].replace(from, to);
  if (out === C[chunk]) throw new Error(`three.js ${chunk} changed: shadow patch does not apply`);
  C[chunk] = out;
}

let patched = false;
function patchShaders() {
  if (patched) return;
  patched = true;
  // Light 0 is the sun. Light 1 only carries the wide shadow map, so it is never shaded.
  patch(
    'lights_fragment_begin',
    /for \( int i = 0; i < NUM_DIR_LIGHTS; i \+\+ \) \{[\s\S]*?\n\t\}\n/,
    `for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		#if UNROLLED_LOOP_INDEX == 0
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
		directLight.color *= ( directLight.visible && receiveShadow ) ? sunShadow() : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		#endif
	}
`,
  );
  // Fixed 3 x 3 tent instead of the default per-pixel random pattern, which looks grainy and crawls in a headset.
  C.shadowmap_pars_fragment += /* glsl */ `
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && NUM_DIR_LIGHT_SHADOWS > 1
  float tent( sampler2DShadow map, vec2 size, vec3 c ) {
    vec2 t = 0.75 / size;
    return 0.25 * ( texture( map, c + vec3( -t.x, -t.y, 0.0 ) ) + texture( map, c + vec3( t.x, -t.y, 0.0 ) )
                  + texture( map, c + vec3( -t.x, t.y, 0.0 ) ) + texture( map, c + vec3( t.x, t.y, 0.0 ) ) );
  }
  float sunShadow() {
    vec3 a = vDirectionalShadowCoord[ 0 ].xyz, b = vDirectionalShadowCoord[ 1 ].xyz;
    vec3 ea = abs( a - 0.5 ), eb = abs( b - 0.5 );
    if ( max( ea.x, max( ea.y, ea.z ) ) < 0.49 )
      return tent( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, a + vec3( 0.0, 0.0, directionalLightShadows[ 0 ].shadowBias ) );
    float s = 1.0;
    if ( max( eb.x, max( eb.y, eb.z ) ) < 0.49 )
      s = tent( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, b + vec3( 0.0, 0.0, directionalLightShadows[ 1 ].shadowBias ) );
    #if NUM_DIR_LIGHT_SHADOWS > 2
    vec3 f = vDirectionalShadowCoord[ 2 ].xyz, ef = abs( f - 0.5 );
    if ( ef.z < 0.495 && dot( ef.xy, ef.xy ) < 0.23 )
      // sunlit concrete and walls throw some light back into the shade
      s = min( s, 0.13 + 0.87 * tent( directionalShadowMap[ 2 ], directionalLightShadows[ 2 ].shadowMapSize, f + vec3( 0.0, 0.0, directionalLightShadows[ 2 ].shadowBias ) ) );
    #endif
    return s;
  }
#endif
`;
}

/** Object layers read by the shadow cameras. Only tagged meshes cast, so small cockpit parts cost nothing here. */
export const CAST_CABIN = 1,
  CAST_GROUND = 2,
  /** buildings, bridges, parked aircraft, vehicles */
  CAST_FIELD = 3;
/** The square of ground with real shadows: centre x, z, half size, and 1 while it is in use. Painted shadows fade out in it. */
export const fieldShade = { value: new THREE.Vector4(0, 0, 1, 0) },
  /** towards the sun on the map, and how high it stands (sine): the square is seen from there */
  fieldSun = { value: new THREE.Vector3(1, 0, 1) };
/** Let something standing at an airport throw and catch real shadows. */
export function standing<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => {
    if (!(c as THREE.Mesh).isMesh) return;
    c.castShadow = c.receiveShadow = true;
    c.layers.enable(CAST_FIELD);
  });
  return o;
}
/** For painted shadows: not where there are real ones. */
export function painted<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (s) => {
    s.uniforms.uField = fieldShade;
    s.uniforms.uFieldSun = fieldSun;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFieldP;').replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      { vec4 w = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
      w = instanceMatrix * w;
      #endif
      vFieldP = (modelMatrix * w).xz; }`,
    );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vFieldP; uniform vec4 uField; uniform vec3 uFieldSun;',
      )
      .replace(
        '#include <alphamap_fragment>',
        '#include <alphamap_fragment>\n{ vec2 q = vFieldP - uField.xy; float r = length(vec2(dot(q, uFieldSun.xy) * uFieldSun.z, dot(q, vec2(-uFieldSun.y, uFieldSun.x)))); diffuseColor.a *= mix(1.0, smoothstep(uField.z * 0.93, uField.z, r), uField.w); }',
      );
  };
  m.customProgramCacheKey = () => 'painted-shadow';
  return m;
}

interface Layer {
  light: THREE.DirectionalLight;
  centre: THREE.Vector3;
  back: number;
  every: number;
  drawn: THREE.Matrix4;
  body: THREE.Matrix4;
  fresh: boolean;
}

export function buildSun(scene: THREE.Scene, dir: THREE.Vector3) {
  patchShaders();
  const layer = (
    intensity: number,
    half: number,
    size: number,
    back: number,
    far: number,
    centre: [number, number, number],
    every: number,
  ): Layer => {
    const light = new THREE.DirectionalLight(0xfff1dc, intensity);
    light.castShadow = true;
    light.shadow.mapSize.setScalar(size);
    Object.assign(light.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far });
    light.shadow.autoUpdate = false;
    scene.add(light, light.target);
    return {
      light,
      centre: new THREE.Vector3(...centre),
      back,
      every,
      drawn: new THREE.Matrix4(),
      body: new THREE.Matrix4(),
      fresh: false,
    };
  };
  const cabin = layer(3.4, 1.15, LOW_MEMORY ? 1024 : 2048, 5, 8, [0, 0.05, -0.2], LOW_MEMORY ? 2 : 1),
    ground = layer(0, 7.2, LOW_MEMORY ? 1024 : 2048, 32, 440, [0, 0, 1.4], LOW_MEMORY ? 4 : 1);
  // everything around the aircraft, 200 m square
  const HALF = 100,
    GRID = 40,
    field = layer(0, HALF, LOW_MEMORY ? 1024 : 4096, 160, 420, [0, 0, 0], 1);
  field.light.shadow.camera.layers.set(CAST_FIELD);
  field.light.shadow.bias = LOW_MEMORY ? -0.0004 : -0.0001;
  field.light.shadow.normalBias = LOW_MEMORY ? 0.25 : 0.08;
  const spot = new THREE.Vector3(1e9, 0, 0);
  const was = new THREE.Vector3(1e9, 0, 0);
  let stale = true;
  cabin.light.shadow.camera.layers.set(CAST_CABIN);
  ground.light.shadow.camera.layers.set(CAST_GROUND);
  cabin.light.shadow.bias = -0.0005;
  cabin.light.shadow.normalBias = 0.004;
  ground.light.shadow.bias = -0.00008;
  ground.light.shadow.normalBias = 0.02;
  const here = new THREE.Matrix4(),
    shifted = new THREE.Vector3(),
    now = new THREE.Matrix4(),
    one = new THREE.Vector3(1, 1, 1);
  let frame = 0;
  const resize = (l: Layer, half: number, centre: THREE.Vector3) => {
    Object.assign(l.light.shadow.camera, { left: -half, right: half, top: half, bottom: -half });
    l.light.shadow.camera.updateProjectionMatrix();
    l.centre.copy(centre);
  };
  /** Fit both maps to an aircraft: where its cabin is, and how large it is. */
  const fit = (cabinCentre: THREE.Vector3, size: number, centre: THREE.Vector3, half = 1.15) => {
    resize(cabin, half, cabinCentre);
    resize(ground, size, centre);
    frame = 0;
  };
  /** `high`: far above the ground, where the aircraft's shadow on it cannot be seen. */
  /** `origin`: how far the scene is shifted; shadow matrices work in shifted coordinates, lights in the scene's own. */
  const update = (pos: THREE.Vector3, q: THREE.Quaternion, high: boolean, origin: THREE.Vector3) => {
    here.compose(pos, q, one);
    now.compose(shifted.copy(pos).sub(origin), q, one);
    for (const l of [cabin, ground]) {
      const s = l.light.shadow;
      if (l.fresh) {
        l.drawn.copy(s.matrix);
        l.fresh = false;
      }
      if (frame > 0 && l === ground && high) {
        s.matrix.copy(now).invert().premultiply(l.body).premultiply(l.drawn);
        continue;
      }
      if (frame === 0 || frame % l.every === (l === cabin ? 0 : 1 % l.every)) {
        l.light.target.position.copy(l.centre).applyMatrix4(here);
        l.light.position.copy(l.light.target.position).addScaledVector(dir, l.back);
        l.body.copy(now);
        l.fresh = s.needsUpdate = true;
      } else s.matrix.copy(now).invert().premultiply(l.body).premultiply(l.drawn);
    }
    frame++;
    // fixed to the ground: drawn again when the aircraft has moved a grid square, or something there has changed
    const gx = Math.round(pos.x / GRID) * GRID,
      gz = Math.round(pos.z / GRID) * GRID,
      fs = field.light.shadow;
    // at night the floodlights leave only soft ones
    fieldShade.value.w = high ? 0 : 1 - sky.night.value;
    if (high) {
      if (spot.x < 1e8) spot.x = 1e9;
      return;
    }
    if (!was.equals(origin)) {
      was.copy(origin);
      stale = true;
    }
    if (stale || Math.abs(gx - spot.x) + Math.abs(gz - spot.z) > 0.5) {
      stale = false;
      spot.set(gx, pos.y, gz);
      field.light.target.position.copy(spot);
      field.light.position.copy(spot).addScaledVector(dir, field.back);
      fs.needsUpdate = true;
    }
    fieldShade.value.x = spot.x - origin.x;
    fieldShade.value.y = spot.z - origin.z;
    fieldShade.value.z = HALF * 0.96;
    const l = Math.hypot(dir.x, dir.z) || 1;
    fieldSun.value.set(dir.x / l, dir.z / l, Math.max(0.12, dir.y));
  };
  /** Something standing around has changed. */
  const again = () => (stale = true);
  let full = 3.4;
  const light = (c: [number, number, number], power: number) => {
    cabin.light.color.setRGB(...c);
    cabin.light.intensity = full = power;
    frame = 0;
    stale = true;
  };
  /** A cloud in front of the sun: 1 none, 0 dark. */
  const dim = (k: number) => {
    cabin.light.intensity = full * k;
  };
  return { fit, update, light, dim, again };
}
