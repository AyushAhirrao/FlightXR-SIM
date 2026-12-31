// Clouds to fly around and through. Cumulus grow from one height, as on a real day, with a higher broken layer above.
// They come in patches: some of the way is clear, some is not. Each cloud is a heap of soft puffs that face the pilot,
// all drawn in one call.
import * as THREE from 'three';
import { LOW_MEMORY } from './assets';
import { type Cover, sky } from './mood';

const CELL = 5200,
  REACH = LOW_MEMORY ? 2 : 3,
  MAX = LOW_MEMORY ? 420 : 1100,
  PUFFS = LOW_MEMORY ? 15 : 24;

interface Cloud {
  x: number;
  y: number;
  z: number;
  r: number;
  h: number;
  /** x, y, z, size, turn, picture */
  puffs: number[][];
}

const hash = (i: number, j: number, k: number) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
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
  let k = 0;
  const r = () => hash(i, j, seed + 31 + k++ * 7);
  if (r() > chance) return null;
  const high = r() < 0.3,
    R = (high ? 900 : 480) + r() * (high ? 1300 : 820),
    H = high ? 150 + r() * 120 : R * (0.4 + r() * 0.45),
    c: Cloud = {
      x: (i + 0.2 + r() * 0.6) * CELL,
      z: (j + 0.2 + r() * 0.6) * CELL,
      // 3,600 to 4,900 ft; the higher layer about 10,500 ft
      y: high ? 3150 + r() * 350 : 1100 + hash(1, 1, seed) * 300 + r() * 110,
      r: R,
      h: H,
      puffs: [],
    };
  const n = Math.round(PUFFS * (0.6 + r() * 0.5));
  for (let q = 0; q < n; q++) {
    const a = r() * Math.PI * 2,
      d = Math.sqrt(r()) * 0.82,
      up = r() * (1 - d * d) * 0.95, // flat below, domed above
      s = R * (0.42 + 0.34 * r()) * (1 - 0.3 * d);
    c.puffs.push([
      Math.cos(a) * d * R,
      up * H + (high ? 0 : s * 0.24),
      Math.sin(a) * d * R * 0.8,
      s,
      r() * 6.28,
      Math.floor(r() * 4),
    ]);
  }
  return c;
}

/** Four soft puffs in one picture: r = light and dark inside, a = thickness. */
function puffTexture() {
  const n = 512,
    half = n / 2,
    d = new Uint8Array(n * n * 4),
    g = new Float32Array(64 * 64);
  for (let i = 0; i < g.length; i++) g[i] = hash(i, 3, 9);
  const noise = (x: number, y: number) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      u = smooth(x - i),
      v = smooth(y - j),
      at = (a: number, b: number) => g[(b & 63) * 64 + (a & 63)];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
  const fbm = (x: number, y: number) => {
    let s = 0,
      a = 0.5;
    for (let o = 0; o < 5; o++) {
      s += noise(x, y) * a;
      x = x * 2.03 + 11;
      y = y * 2.03 + 5;
      a *= 0.5;
    }
    return s;
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const tile = (x < half ? 0 : 1) + (y < half ? 0 : 2),
        u = ((x % half) + 0.5) / half - 0.5,
        v = ((y % half) + 0.5) / half - 0.5,
        q = fbm(u * 7 + tile * 17, v * 7 + tile * 9),
        r = Math.hypot(u, v) * 2,
        a =
          THREE.MathUtils.smoothstep(1 - r + (q - 0.5) * 1.15, 0.12, 0.72) * THREE.MathUtils.smoothstep(1 - r, 0, 0.12),
        k = (y * n + x) * 4;
      d[k] =
        d[k + 1] =
        d[k + 2] =
          255 * THREE.MathUtils.clamp(0.5 + (fbm(u * 9 + 40, v * 9 + tile * 21) - 0.48) * 2, 0, 1);
      d[k + 3] = 255 * a;
    }
  const t = new THREE.DataTexture(d, n, n);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function buildClouds(scene: THREE.Scene) {
  const geo = new THREE.InstancedBufferGeometry(),
    quad = new THREE.PlaneGeometry(2, 2),
    at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4),
    how = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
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
    uniforms: {
      map: { value: puffTexture() },
      horizon: sky.horizon,
      lit: sky.lit,
      shade: sky.shade,
      sun: sky.sun,
      sunCol: sky.sunCol,
      night: sky.night,
      far: { value: CELL * (REACH + 0.1) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 at, how; varying vec2 vUv, vQ; varying vec3 vUp, vSide, vIn; varying float vD, vH; uniform vec3 sun;
      void main() {
        vec3 c = (modelMatrix * vec4(at.xyz, 1.0)).xyz, f = c - cameraPosition;
        vD = length(f); f /= vD;
        // facing the pilot but upright: a tilting head must not turn the clouds
        vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.001))), u = cross(r, f);
        float s = sin(how.x), k = cos(how.x);
        vQ = position.xy; vSide = r; vUp = u; vIn = f; vH = how.z;
        vec2 q = vec2(k * position.x - s * position.y, s * position.x + k * position.y);
        vUv = (q / 1.4143 * 0.5 + 0.5) * 0.5 + vec2(mod(how.y, 2.0), floor(how.y / 2.0)) * 0.5;
        gl_Position = projectionMatrix * viewMatrix * vec4(c + (r * position.x + u * position.y) * at.w * 1.3, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform vec3 horizon, lit, shade, sun, sunCol; uniform float far, night;
      varying vec2 vUv, vQ; varying vec3 vUp, vSide, vIn; varying float vD, vH;
      void main() {
        vec4 t = texture2D(map, vUv);
        float a = t.a * 0.86 * smoothstep(120.0, 520.0, vD) * (1.0 - smoothstep(far * 0.72, far, vD));
        if (a < 0.004) discard;
        // each puff is lit like a ball, more on top of the heap than at its flat base
        vec3 n = normalize(vSide * vQ.x + vUp * vQ.y - vIn * 0.75);
        float l = clamp(0.36 + 0.42 * dot(n, sun) + 0.34 * vH + (t.r - 0.5) * 0.42, 0.0, 1.0);
        vec3 c = mix(shade, lit, l);
        // light shining through thin edges when the sun is behind
        c += sunCol * (1.0 - night) * 0.7 * pow(max(dot(vIn, sun), 0.0), 9.0) * (1.0 - t.a);
        c = mix(horizon, c, exp(-pow(vD * 0.000052, 2.0)));
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'clouds';
  mesh.frustumCulled = false;
  mesh.renderOrder = -5; // after the ground, before windows and lights
  scene.add(mesh);
  let cover: Cover = 'random',
    seed = 1,
    ci = 1e9,
    cj = 1e9,
    list: Cloud[] = [],
    tick = 0;
  const order: [number, Cloud, number[]][] = [];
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
            if (c) list.push(c);
          }
        tick = 0;
      }
      let deep = 0;
      for (const c of list) {
        const d = Math.hypot((p.x - c.x) / c.r, (p.z - c.z) / (c.r * 0.85), (p.y - c.y - c.h * 0.4) / (c.h * 0.75));
        deep = Math.max(deep, 1 - THREE.MathUtils.smoothstep(d, 0.55, 1));
      }
      if (tick++ % 24 === 0) {
        // farthest first; near the aircraft in the scene, so small numbers go to the graphics card
        order.length = 0;
        for (const c of list)
          for (const q of c.puffs)
            order.push([(c.x + q[0] - p.x) ** 2 + (c.y + q[1] - p.y) ** 2 + (c.z + q[2] - p.z) ** 2, c, q]);
        order.sort((a, b) => b[0] - a[0]);
        const skip = Math.max(0, order.length - MAX);
        mesh.position.set(ci * CELL, 0, cj * CELL);
        for (let k = skip; k < order.length; k++) {
          const [, c, q] = order[k];
          at.setXYZW(k - skip, c.x + q[0] - mesh.position.x, c.y + q[1], c.z + q[2] - mesh.position.z, q[3]);
          how.setXYZW(k - skip, q[4], q[5], Math.min(1, q[1] / c.h), 0);
        }
        geo.instanceCount = order.length - skip;
        at.needsUpdate = how.needsUpdate = true;
        mesh.visible = geo.instanceCount > 0;
      }
      return deep;
    },
  };
}
