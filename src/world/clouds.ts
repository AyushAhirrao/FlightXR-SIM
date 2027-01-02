// Clouds to fly around and through. Cumulus grow from one height, as on a real day, with a higher broken layer above.
// They come in patches: some of the way is clear, some is not. All of them, near and far, come from the same few volumes of vapour
// (tools/bake_clouds.mjs). From afar a cloud is a picture of its volume, taken from the side it is seen from and lit from where the
// sun is; close by it turns into soft puffs at the places where that volume is dense. Two draw calls in all.
import * as THREE from 'three';
import { LOW_MEMORY, made, texture } from './assets';
import shapes from './clouds.json';
import { type Cover, sky, SUN_DIR } from './mood';
import { heightAt } from './terrain';

const { sides: SIDES, ups: UPS, cols: COLS, rows: ROWS, half: HALF, aspect: ASPECT } = shapes,
  /** x, y, z, size, picture, light from +x, -x, above, +z, -z; lengths in cloud radii */
  KINDS = shapes.kinds as { tall: number; puffs: number[][] }[];
/** in cloud radii: nearer than the first there are only puffs, beyond the second only the picture */
const NEAR = 1.7,
  FAR = 2.9,
  CARDS = 260;
const CELL = 3600,
  REACH = 9,
  MAX = LOW_MEMORY ? 420 : 900;
/** pictures a headset draws at most when it is short of time, see xr/quality.ts */
export const cloudLimit = { puffs: MAX, most: MAX };

interface Cloud {
  x: number;
  y: number;
  z: number;
  /** radius and height, m */
  r: number;
  h: number;
  /** which of the volumes, and how it is turned */
  pic: number;
  yaw: number;
}

const hash = (i: number, j: number, k: number) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Even random numbers, always the same for one seed. */
const dice = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Slow variation over tens of kilometres: where the patches are. */
function patch(x: number, z: number, seed: number) {
  const i = Math.floor(x),
    j = Math.floor(z),
    u = smooth(x - i),
    v = smooth(z - j),
    n = (a: number, b: number) => hash(a, b, seed);
  return (n(i, j) * (1 - u) + n(i + 1, j) * u) * (1 - v) + (n(i, j + 1) * (1 - u) + n(i + 1, j + 1) * u) * v;
}

/** The cloud of one cell, or none. The same place and seed always give the same cloud. */
export function cloudAt(i: number, j: number, cover: Cover, seed: number): Cloud | null {
  if (cover === 'clear') return null;
  const p = patch(i / 5 + 0.37, j / 5 + 0.61, seed + 5),
    chance = cover === 'few' ? 0.24 : cover === 'many' ? 0.72 : THREE.MathUtils.clamp((p - 0.36) * 2.3, 0, 0.85);
  const r = dice(Math.floor(hash(i, j, seed + 31) * 4294967296));
  if (r() > chance) return null;
  const high = r() < 0.16,
    q = r(),
    // where there are many, some grow tall
    pic = high ? 3 : q < 0.42 ? 0 : q < 0.42 + 0.24 + 0.2 * (1 - chance) ? 1 : 2,
    R = [420, 620, 860, 1300][pic] * (0.72 + 0.62 * r());
  return {
    x: (i + 0.15 + r() * 0.7) * CELL,
    z: (j + 0.15 + r() * 0.7) * CELL,
    // 3,600 to 4,900 ft; the higher layer about 10,500 ft
    y: high ? 3150 + r() * 350 : 1100 + hash(1, 1, seed) * 300 + r() * 90,
    r: R,
    h: KINDS[pic].tall * R,
    pic,
    yaw: r() * Math.PI * 2,
  };
}
/** Where the puffs of a cloud are: x, y, z and size, m. */
export function puffsOf(c: Cloud): [number, number, number, number][] {
  const u = Math.cos(c.yaw),
    v = Math.sin(c.yaw);
  return KINDS[c.pic].puffs.map(([x, y, z, s]) => [
    c.x + (x * u - z * v) * c.r,
    c.y + y * c.r,
    c.z + (x * v + z * u) * c.r,
    s * c.r,
  ]);
}

/** The sun on a cloud, from pictures of it lit from above (r), from the right (g) and from the left (b). */
const LIGHT = /* glsl */ `
  uniform vec3 horizon, lit, shade, sun, sunCol; uniform float night, murk;
  vec3 cloudColour(vec3 t, float a, vec3 r, vec3 u, vec3 f, float d, float top, float direct) {
    vec3 l = t * t; float sr = dot(sun, r), su = max(dot(sun, u), 0.0), si = dot(sun, f);
    float s = l.g * max(sr, 0.0) * max(sr, 0.0) + l.b * max(-sr, 0.0) * max(-sr, 0.0) + l.r * su * su;
    if (si < 0.0) s += si * si * (0.3 + 0.7 * max(l.r, 0.5 * (l.g + l.b)));
    else s += si * si * (0.1 + 0.3 * l.r + 0.5 * (1.0 - a));
    vec3 c = mix(shade * (0.62 + 0.55 * l.r * top), lit * 1.1, min(1.0, 0.95 * pow(clamp(s * direct, 0.0, 1.0), 1.35)));
    // light shining through thin edges when the sun is behind
    c += sunCol * (1.0 - night) * (1.0 - murk) * 0.6 * pow(max(si, 0.0), 9.0) * (1.0 - a);
    c = mix(horizon, c, exp(-pow(d * 0.000044, 2.0)));
    return mix(c, vec3(dot(horizon, vec3(0.3, 0.5, 0.2))) * (0.86 + 0.16 * dot(c, vec3(0.4))), murk * 0.88);
  }`;
const light = () => ({
  horizon: sky.horizon,
  lit: sky.lit,
  shade: sky.shade,
  sun: sky.sun,
  sunCol: sky.sunCol,
  night: sky.night,
  murk: sky.murk,
});
/** Pictures that hold light, not colours, and outlive the region. */
function data(load: Promise<THREE.Texture>, to: { value: THREE.Texture }) {
  load.then(
    (t) => {
      made.bag?.delete(t);
      t.colorSpace = THREE.NoColorSpace;
      to.value = t;
    },
    (e) => console.warn('clouds', e),
  );
}

/** Clouds beyond a few kilometres: pictures that face the pilot. */
function buildCards(scene: THREE.Scene) {
  const geo = new THREE.InstancedBufferGeometry(),
    quad = new THREE.PlaneGeometry(2, 2),
    at = new THREE.InstancedBufferAttribute(new Float32Array(CARDS * 4), 4),
    how = new THREE.InstancedBufferAttribute(new Float32Array(CARDS * 2), 2),
    map = { value: null as THREE.Texture };
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('at', at);
  geo.setAttribute('how', how);
  at.usage = how.usage = THREE.DynamicDrawUsage;
  geo.instanceCount = 0;
  const f = (x: number) => x.toFixed(4);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { map, ...light(), far: { value: CELL * (REACH + 0.1) } },
      vertexShader: /* glsl */ `
        attribute vec4 at; attribute vec2 how; varying vec2 vQ; flat varying vec3 vR, vU, vF; flat varying vec4 vFrames; flat varying vec2 vMix; varying float vD; flat varying float vShow;
        uniform float far;
        void main() {
          vec3 c = (modelMatrix * vec4(at.xyz, 1.0)).xyz, f = c - cameraPosition; vD = length(f); f /= vD;
          vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.001))), u = cross(r, f);
          // the two sides and the two heights between which it is seen
          float side = fract((atan(-f.z, -f.x) - how.y) / 6.2831853) * ${f(SIDES)}, s0 = floor(side), s1 = mod(s0 + 1.0, ${f(SIDES)}), up = -f.y;
          float h = up < ${f(UPS[1])} ? smoothstep(${f(UPS[0])}, ${f(UPS[1])}, up) : 1.0 + smoothstep(${f(UPS[1])}, ${f(UPS[2])}, up), h0 = min(floor(h), 1.0);
          float first = how.x * ${f(SIDES * 3)} + h0 * ${f(SIDES)};
          vFrames = vec4(first + s0, first + s1, first + s0 + ${f(SIDES)}, first + s1 + ${f(SIDES)});
          vMix = vec2(smoothstep(0.2, 0.8, side - s0), h - h0);
          vQ = position.xy; vR = r; vU = u; vF = f;
          float near = vD / at.w;
          vShow = smoothstep(${f(NEAR)}, ${f((NEAR + FAR) / 2)}, near) * (1.0 - smoothstep(far * 0.7, far * 0.98, vD)) * (1.0 - 0.75 * max(0.0, ${'murk'}));
          gl_Position = projectionMatrix * viewMatrix * vec4(c + (r * position.x + u * position.y * ${f(ASPECT)}) * at.w * ${f(HALF)}, 1.0);
        }`.replace('uniform float far;', 'uniform float far, murk;'),
      fragmentShader: /* glsl */ `
        uniform sampler2D map; varying vec2 vQ; flat varying vec3 vR, vU, vF; flat varying vec4 vFrames; flat varying vec2 vMix; varying float vD; flat varying float vShow;
        ${LIGHT}
        vec4 frame(float i, vec2 q, float w, vec2 dx, vec2 dy) {
          i = floor(i + 0.5); vec4 t = textureGrad(map, (vec2(mod(i, ${f(COLS)}), floor(i / ${f(COLS)})) + q) / vec2(${f(COLS)}, ${f(ROWS)}), dx, dy); t.a *= w; t.rgb *= t.a; return t;
        }
        void main() {
          vec2 q = clamp(vQ * 0.5 + 0.5, 0.004, 0.996), n = vec2(${f(COLS)}, ${f(ROWS)}), dx = dFdx(vQ) * 0.5 / n, dy = dFdy(vQ) * 0.5 / n;
          vec4 t = frame(vFrames.x, q, (1.0 - vMix.x) * (1.0 - vMix.y), dx, dy) + frame(vFrames.y, q, vMix.x * (1.0 - vMix.y), dx, dy)
                 + frame(vFrames.z, q, (1.0 - vMix.x) * vMix.y, dx, dy) + frame(vFrames.w, q, vMix.x * vMix.y, dx, dy);
          float a = t.a * vShow; if (a < 0.004) discard;
          gl_FragColor = vec4(cloudColour(t.rgb / t.a, t.a, vR, vU, vF, vD, 1.0, 1.0), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.name = 'clouds';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3.1; // over the lights and the paint on the ground, behind the puffs
  mesh.visible = false;
  scene.add(mesh);
  data(texture('textures/clouds.webp', { srgb: false, aniso: 1 }), map);
  return {
    mesh,
    /** `list`: farthest first; positions are relative to x, z */
    put(list: { d: number; c: Cloud }[], x: number, z: number) {
      let n = 0;
      mesh.position.set(x, 0, z);
      for (const { d, c } of list) {
        if (n >= CARDS || d < NEAR * c.r) continue;
        at.setXYZW(n, c.x - x, c.y + c.h * 0.5, c.z - z, c.r);
        how.setXY(n, c.pic, c.yaw);
        n++;
      }
      geo.instanceCount = n;
      at.needsUpdate = how.needsUpdate = true;
      mesh.visible = n > 0 && !!map.value;
    },
  };
}

export function buildClouds(scene: THREE.Scene) {
  const cards = buildCards(scene);
  const geo = new THREE.InstancedBufferGeometry(),
    quad = new THREE.PlaneGeometry(2, 2),
    at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4),
    how = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4),
    map = { value: null as THREE.Texture };
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('at', at);
  geo.setAttribute('how', how);
  at.usage = how.usage = THREE.DynamicDrawUsage;
  geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { map, ...light() },
    vertexShader: /* glsl */ `
      attribute vec4 at, how; varying vec2 vUv; flat varying vec3 vR, vU, vF; flat varying vec3 vHow; flat varying float vTurn; varying float vD;
      void main() {
        vec3 c = (modelMatrix * vec4(at.xyz, 1.0)).xyz, f = c - cameraPosition;
        vD = length(f); f /= vD;
        // facing the pilot but upright: a tilting head must not turn the clouds
        vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.001))), u = cross(r, f);
        float tile = mod(how.x, 4.0); vTurn = how.x > 3.5 ? -1.0 : 1.0; // some are mirrored
        vR = r; vU = u; vF = f; vHow = how.yzw;
        vUv = (vec2(mod(tile, 2.0), floor(tile / 2.0)) + 0.5 + position.xy * vec2(vTurn, 1.0) * 0.498) * 0.5;
        gl_Position = projectionMatrix * viewMatrix * vec4(c + (r * position.x + u * position.y) * at.w * 1.32, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; varying vec2 vUv; flat varying vec3 vR, vU, vF; flat varying vec3 vHow; flat varying float vTurn; varying float vD;
      ${LIGHT}
      void main() {
        vec4 t = texture2D(map, vUv);
        float a = t.a * 0.92 * smoothstep(70.0, 380.0, vD) * vHow.z * (1.0 - 0.75 * murk);
        if (a < 0.004) discard;
        vec3 l = vTurn > 0.0 ? t.rgb : t.rbg;
        // what the rest of the cloud leaves of the light at this place
        gl_FragColor = vec4(cloudColour(l, t.a, vR, vU, vF, vD, vHow.x, vHow.y), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  data(texture('textures/puffs.webp', { srgb: false, aniso: 1 }), map);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'clouds';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3.2; // over everything on the ground, before our own windows
  scene.add(mesh);
  let cover: Cover = 'random',
    seed = 1,
    ci = 1e9,
    cj = 1e9,
    list: Cloud[] = [],
    tick = 0;
  const order: { far: number; c: Cloud; q: number[]; x: number; y: number; z: number; show: number; i: number }[] = [];
  return {
    mesh,
    set(c: Cover, s = Math.floor(Math.random() * 1e6)) {
      cover = c;
      seed = s;
      ci = 1e9;
      tick = 0;
    },
    get count() {
      return list.length;
    },
    get list() {
      return list;
    },
    /** Returns how deep inside a cloud the aircraft is, 0..1. */
    update(p: THREE.Vector3) {
      const i = Math.floor(p.x / CELL),
        j = Math.floor(p.z / CELL);
      if (i !== ci || j !== cj) {
        ci = i;
        cj = j;
        list = [];
        for (let a = -REACH; a <= REACH; a++)
          for (let b = -REACH; b <= REACH; b++) {
            const c = cloudAt(i + a, j + b, cover, seed);
            if (!c) continue;
            // above the ground, also where the country itself is high
            c.y = Math.max(c.y, heightAt(c.x, c.z) + 650);
            list.push(c);
          }
        tick = 0;
      }
      let deep = 0;
      for (const c of list) {
        const d = Math.hypot(
          (p.x - c.x) / (c.r * 0.85),
          (p.z - c.z) / (c.r * 0.8),
          (p.y - c.y - c.h * 0.4) / (c.h * 0.75),
        );
        deep = Math.max(deep, 1 - THREE.MathUtils.smoothstep(d, 0.55, 1));
      }
      // often, so that only a few change places at a time
      if (tick++ % 3 === 0) {
        // farthest first; near the aircraft in the scene, so small numbers go to the graphics card
        order.length = 0;
        const far = list
          .map((c) => ({ c, d: Math.hypot(c.x - p.x, c.y + c.h / 2 - p.y, c.z - p.z) }))
          .sort((a, b) => b.d - a.d);
        cards.put(far, ci * CELL, cj * CELL);
        for (const { c, d } of far) {
          if (d > FAR * c.r) continue;
          const u = Math.cos(c.yaw),
            v = Math.sin(c.yaw),
            show = 1 - THREE.MathUtils.smoothstep(d / c.r, (NEAR + FAR) / 2, FAR);
          KINDS[c.pic].puffs.forEach((q, i) => {
            const x = c.x + (q[0] * u - q[2] * v) * c.r,
              y = c.y + q[1] * c.r,
              z = c.z + (q[0] * v + q[2] * u) * c.r;
            order.push({ far: (x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2, c, q, x, y, z, show, i });
          });
        }
        order.sort((a, b) => b.far - a.far);
        const skip = Math.max(0, order.length - cloudLimit.puffs);
        mesh.position.set(ci * CELL, 0, cj * CELL);
        for (let k = skip; k < order.length; k++) {
          const { c, q, x, y, z, show, i } = order[k],
            // the sun as this cloud is turned
            sx = SUN_DIR.x * Math.cos(c.yaw) + SUN_DIR.z * Math.sin(c.yaw),
            sz = SUN_DIR.z * Math.cos(c.yaw) - SUN_DIR.x * Math.sin(c.yaw),
            direct = sx * sx * q[sx > 0 ? 5 : 6] + SUN_DIR.y ** 2 * q[7] + sz * sz * q[sz > 0 ? 8 : 9];
          at.setXYZW(k - skip, x - mesh.position.x, y, z - mesh.position.z, q[3] * c.r);
          how.setXYZW(k - skip, q[4] + (i % 3 ? 0 : 4), 0.35 + 0.65 * q[7], 0.15 + 0.95 * direct, show);
        }
        geo.instanceCount = order.length - skip;
        at.needsUpdate = how.needsUpdate = true;
        mesh.visible = geo.instanceCount > 0 && !!map.value;
      }
      return deep;
    },
  };
}
