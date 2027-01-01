// Clouds to fly around and through. Cumulus grow from one height, as on a real day, with a higher broken layer above.
// They come in patches: some of the way is clear, some is not. From afar each one is a photograph of a real cloud; close
// by it turns into a heap of soft puffs one can fly through. Two draw calls in all.
import * as THREE from 'three';
import { LOW_MEMORY, texture } from './assets';
import { type Cover, sky, SUN_DIR } from './mood';
import { heightAt } from './terrain';

/** Height for width of the photographs in clouds.webp, from tools/bake_clouds.py. */
const ASPECT = [0.517, 0.613, 0.366, 0.551, 0.601, 0.573],
  /** between these distances the photograph turns into puffs, m */
  NEAR = 1500,
  FAR = 2900,
  CARDS = 100;
const CELL = 5200,
  REACH = 3,
  MAX = LOW_MEMORY ? 1500 : 2800,
  PUFFS = LOW_MEMORY ? 28 : 56;

interface Cloud {
  x: number;
  y: number;
  z: number;
  r: number;
  h: number;
  /** photograph that stands for it from afar */
  pic: number;
  /** x, y, z, size, turn, picture */
  puffs: number[][];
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
  const high = r() < 0.3,
    R = (high ? 900 : 480) + r() * (high ? 1300 : 820),
    pic = Math.floor(r() * 6),
    H = high ? 150 + r() * 120 : 2 * R * ASPECT[pic] * (0.62 + r() * 0.12),
    c: Cloud = {
      x: (i + 0.2 + r() * 0.6) * CELL,
      z: (j + 0.2 + r() * 0.6) * CELL,
      // 3,600 to 4,900 ft; the higher layer about 10,500 ft
      y: high ? 3150 + r() * 350 : 1100 + hash(1, 1, seed) * 300 + r() * 110,
      r: R,
      h: H,
      pic,
      puffs: [],
    };
  // a few towers of different height, each a heap of puffs that get smaller towards the top and the rim
  const lobes = Array.from({ length: high ? 7 : 3 + Math.floor(r() * 4) }, (_, q) => {
    const a = r() * Math.PI * 2,
      d = q ? 0.25 + 0.5 * r() : 0;
    return {
      x: Math.cos(a) * d * R,
      z: Math.sin(a) * d * R * 0.8,
      r: R * (q ? 0.28 + 0.24 * r() : 0.5),
      h: q ? 0.35 + 0.5 * r() : 1,
    };
  });
  const n = Math.round(PUFFS * (0.7 + r() * 0.5));
  for (let q = 0; q < n; q++) {
    const o = lobes[Math.floor(Math.pow(r(), 1.3) * lobes.length)],
      a = r() * Math.PI * 2,
      d = Math.sqrt(r()) * 0.95,
      up = Math.pow(r(), 0.8) * Math.sqrt(1 - d * d * 0.92) * o.h,
      s = o.r * (0.34 + 0.3 * r()) * (1.12 - 0.42 * up);
    c.puffs.push([
      o.x + Math.cos(a) * d * o.r,
      up * H + s * (high ? 0.1 : 0.4),
      o.z + Math.sin(a) * d * o.r,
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
  const r = dice(9);
  for (let i = 0; i < g.length; i++) g[i] = r();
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
      // turned between the layers, or the grid of the noise shows
      [x, y] = [x * 1.62 + y * 1.18 + 11, y * 1.62 - x * 1.18 + 5];
      a *= 0.52;
    }
    return s;
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const tile = (x < half ? 0 : 1) + (y < half ? 0 : 2),
        u = ((x % half) + 0.5) / half - 0.5,
        v = ((y % half) + 0.5) / half - 0.5,
        q = fbm(u * 7 + tile * 17, v * 7 + tile * 9),
        w = Math.hypot(u, v) * 2,
        a = THREE.MathUtils.smoothstep(1 - w + (q - 0.5) * 2.1, 0.2, 1.0) * THREE.MathUtils.smoothstep(1 - w, 0, 0.3),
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

/** Clouds beyond a few kilometres: upright photographs that face the pilot. */
function buildCards(scene: THREE.Scene) {
  const geo = new THREE.InstancedBufferGeometry(),
    quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0),
    at = new THREE.InstancedBufferAttribute(new Float32Array(CARDS * 4), 4),
    how = new THREE.InstancedBufferAttribute(new Float32Array(CARDS * 4), 4),
    map = { value: null as THREE.Texture };
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('at', at);
  geo.setAttribute('how', how);
  at.usage = how.usage = THREE.DynamicDrawUsage;
  geo.instanceCount = 0;
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        map,
        horizon: sky.horizon,
        lit: sky.lit,
        shade: sky.shade,
        sun: sky.sun,
        sunCol: sky.sunCol,
        photo: sky.photo,
        night: sky.night,
        murk: sky.murk,
        far: { value: CELL * (REACH + 0.1) },
      },
      vertexShader: /* glsl */ `
        attribute vec4 at, how; varying vec2 vUv; varying vec3 vIn; varying float vD, vS;
        uniform vec3 sun;
        void main() {
          vec3 c = (modelMatrix * vec4(at.xyz, 1.0)).xyz, f = c - cameraPosition; vD = length(f); vIn = f / vD;
          vec3 r = normalize(cross(vIn, vec3(0.0, 1.0, 0.001))), u = normalize(mix(vec3(0.0, 1.0, 0.0), cross(r, vIn), 0.55));
          vec2 q = vec2(position.x * how.y, position.y); // some are mirrored
          vUv = vec2((position.x + 0.5 + mod(how.x, 2.0)) * 0.5, (3.0 - floor(how.x / 2.0) - 1.0 + position.y) / 3.0);
          vUv.y = 1.0 - vUv.y; // first row on top
          vS = dot(r, sun) * q.x * 2.0 + sun.y * (position.y - 0.35);
          gl_Position = projectionMatrix * viewMatrix * vec4(c + r * q.x * at.w + u * position.y * at.w * how.z, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform vec3 horizon, lit, shade, sun, sunCol; uniform float far, night, photo, murk;
        varying vec2 vUv; varying vec3 vIn; varying float vD, vS;
        void main() {
          vec4 t = texture2D(map, vUv);
          float a = t.a * smoothstep(${NEAR.toFixed(1)}, ${FAR.toFixed(1)}, vD) * (1.0 - smoothstep(far * 0.72, far, vD)) * (1.0 - 0.75 * murk);
          if (a < 0.004) discard;
          float l = clamp(dot(t.rgb, vec3(0.4, 0.4, 0.2)) * 1.55 - 0.12, 0.0, 1.0);
          vec3 day = t.rgb * (0.98 + 0.22 * vS), other = mix(shade, lit, clamp(l * 0.75 + 0.3 * vS, 0.0, 1.0));
          vec3 c = mix(other, day, photo);
          c += sunCol * (1.0 - night) * (1.0 - murk) * (0.25 + 0.45 * (1.0 - photo)) * pow(max(dot(vIn, sun), 0.0), 9.0) * (1.0 - t.a);
          c = mix(horizon, c, exp(-pow(vD * 0.000052, 2.0)));
          c = mix(c, vec3(dot(horizon, vec3(0.3, 0.5, 0.2))) * (0.86 + 0.16 * dot(c, vec3(0.4))), murk * 0.88);
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.name = 'clouds';
  mesh.frustumCulled = false;
  mesh.renderOrder = -5.5; // behind the puffs
  mesh.visible = false;
  scene.add(mesh);
  texture('textures/clouds.webp', { aniso: 2 }).then(
    (t) => {
      // the pictures are read from the top
      map.value = t;
    },
    (e) => console.warn('clouds', e),
  );
  return {
    mesh,
    /** `list`: farthest first; positions are relative to x, z */
    put(list: { d: number; c: Cloud }[], x: number, z: number) {
      let n = 0;
      mesh.position.set(x, 0, z);
      for (const { d, c } of list) {
        if (n >= CARDS || d < NEAR * 0.8) continue;
        const w = c.r * 2.5;
        at.setXYZW(n, c.x - x, c.y - 0.06 * w, c.z - z, w);
        how.setXYZW(n, c.pic, (c.x * 0.37) % 2 > 1 ? -1 : 1, ASPECT[c.pic], 0);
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
    how = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('at', at);
  geo.setAttribute('how', how);
  const near = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
  geo.setAttribute('at2', near);
  at.usage = how.usage = near.usage = THREE.DynamicDrawUsage;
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
      murk: sky.murk,
      far: { value: CELL * (REACH + 0.1) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 at, how; attribute float at2; varying float vNear; varying vec2 vUv, vQ; varying vec3 vUp, vSide, vIn; varying float vD, vH, vS; uniform vec3 sun;
      void main() {
        vec3 c = (modelMatrix * vec4(at.xyz, 1.0)).xyz, f = c - cameraPosition;
        vD = length(f); f /= vD;
        // facing the pilot but upright: a tilting head must not turn the clouds
        vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.001))), u = cross(r, f);
        float s = sin(how.x), k = cos(how.x);
        vQ = position.xy; vSide = r; vUp = u; vIn = f; vH = how.z; vS = how.w; vNear = at2;
        vec2 q = vec2(k * position.x - s * position.y, s * position.x + k * position.y);
        vUv = (q * 0.5 + 0.5) * 0.5 + vec2(mod(how.y, 2.0), floor(how.y / 2.0)) * 0.5;
        gl_Position = projectionMatrix * viewMatrix * vec4(c + (r * position.x + u * position.y) * at.w * 1.75, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform vec3 horizon, lit, shade, sun, sunCol; uniform float far, night, murk;
      varying float vNear; varying vec2 vUv, vQ; varying vec3 vUp, vSide, vIn; varying float vD, vH, vS;
      void main() {
        if (dot(vQ, vQ) > 0.98) discard; // the corners belong to the next picture
        vec4 t = texture2D(map, vUv);
        float a = t.a * 0.8 * smoothstep(120.0, 520.0, vD) * vNear;
        if (a < 0.004) discard;
        // each puff is lit like a ball, more on top of the heap than at its flat base
        vec3 n = normalize(vSide * vQ.x + vUp * vQ.y - vIn * 0.6);
        float l = clamp(0.24 + 0.22 * dot(n, sun) + 0.3 * vS + 0.26 * vH + (t.r - 0.5) * 0.5 + 0.12 * vQ.y, 0.0, 1.0);
        vec3 c = mix(shade, lit, l);
        // light shining through thin edges when the sun is behind
        c += sunCol * (1.0 - night) * (1.0 - murk) * 0.7 * pow(max(dot(vIn, sun), 0.0), 9.0) * (1.0 - t.a);
        c = mix(horizon, c, exp(-pow(vD * 0.000052, 2.0)));
          c = mix(c, vec3(dot(horizon, vec3(0.3, 0.5, 0.2))) * (0.86 + 0.16 * dot(c, vec3(0.4))), murk * 0.88);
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
            if (!c) continue;
            // above the ground, also where the country itself is high
            c.y = Math.max(c.y, heightAt(c.x, c.z) + 650);
            list.push(c);
          }
        tick = 0;
      }
      let deep = 0;
      for (const c of list) {
        const d = Math.hypot((p.x - c.x) / c.r, (p.z - c.z) / (c.r * 0.85), (p.y - c.y - c.h * 0.4) / (c.h * 0.75));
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
        for (const { c, d } of far)
          if (d < FAR * 1.15)
            for (const q of c.puffs)
              order.push([(c.x + q[0] - p.x) ** 2 + (c.y + q[1] - p.y) ** 2 + (c.z + q[2] - p.z) ** 2, c, q]);
        order.sort((a, b) => b[0] - a[0]);
        const skip = Math.max(0, order.length - MAX);
        mesh.position.set(ci * CELL, 0, cj * CELL);
        for (let k = skip; k < order.length; k++) {
          const [, c, q] = order[k];
          // which side of the whole cloud this is on, seen from the sun
          const l = Math.hypot(q[0] / c.r, (q[1] - c.h * 0.4) / c.h, q[2] / c.r) || 1,
            side = ((q[0] / c.r) * SUN_DIR.x + ((q[1] - c.h * 0.4) / c.h) * SUN_DIR.y + (q[2] / c.r) * SUN_DIR.z) / l;
          near.setX(
            k - skip,
            1 -
              THREE.MathUtils.smoothstep(
                Math.hypot(c.x - p.x, c.y + c.h / 2 - p.y, c.z - p.z),
                NEAR * 1.25,
                FAR * 1.12,
              ),
          );
          at.setXYZW(k - skip, c.x + q[0] - mesh.position.x, c.y + q[1], c.z + q[2] - mesh.position.z, q[3]);
          how.setXYZW(k - skip, q[4], q[5], Math.min(1, q[1] / c.h), side);
        }
        geo.instanceCount = order.length - skip;
        at.needsUpdate = how.needsUpdate = near.needsUpdate = true;
        mesh.visible = geo.instanceCount > 0;
      }
      return deep;
    },
  };
}
