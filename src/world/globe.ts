// The rest of the earth. Beyond the detailed regions, squares of satellite ground are streamed in around the aircraft: sharp ones
// nearby, coarse ones towards the horizon, where the haze takes over. Only so many exist at a time, whatever the distance flown,
// so the world has no end and the load stays the same.
//
// Pictures: Sentinel-2 cloudless 2016 by EOX (CC BY 4.0). Heights: Terrain Tiles on AWS (open data).
import * as THREE from 'three';
import { frame, geoOf } from '../sim/places';
import { LOW_MEMORY } from './assets';
import type { Answer, Ask } from './globe.worker';
import { surface } from './lean';
import { sky } from './mood';
import { shared } from './terrain';

/** Zoom levels and how far each of them reaches, m. */
const RINGS: [zoom: number, reach: number][] = LOW_MEMORY
  ? [
      [13, 5500],
      [12, 14000],
      [11, 32000],
      [10, 62000],
      [9, 100000],
    ]
  : [
      [13, 9000],
      [12, 22000],
      [11, 45000],
      [10, 75000],
      [9, 110000],
    ];
const CELLS = LOW_MEMORY ? 24 : 32,
  /** squares put into the scene per picture, and asked for at a time */
  PER_FRAME = 1,
  AT_ONCE = LOW_MEMORY ? 4 : 6,
  /** kept although not needed any more, in case the aircraft turns back */
  SPARE = LOW_MEMORY ? 16 : 40;

interface Square {
  key: string;
  z: number;
  x: number;
  y: number;
  state: 'asked' | 'ready' | 'failed';
  mesh?: THREE.Mesh;
  h?: Float32Array;
  /** centre in the region's frame, m, and half the diagonal */
  cx: number;
  cz: number;
  half: number;
  used: number;
  retry: number;
}
const D2R = Math.PI / 180;

export class Globe {
  readonly group = new THREE.Group();
  private worker: Worker | null = null;
  private all = new Map<string, Square>();
  private byId = new Map<number, Square>();
  private queue: Answer[] = [];
  private asked = 0;
  private id = 0;
  private tick = 0;
  private index: THREE.BufferAttribute;
  /** squares of the region that have ground of their own: x0, z0, x1, z1 */
  private holes = { value: [new THREE.Vector4(), new THREE.Vector4()] };
  private green = { value: 0 };
  private env: THREE.Texture | null = null;
  private region = '';
  private at = new THREE.Vector3(1e9, 0, 0);
  /** anything of it in view */
  active = false;

  constructor(scene: THREE.Object3D) {
    this.group.name = 'globe';
    scene.add(this.group);
    // triangle list shared by all squares, curtain included
    const n = CELLS,
      w = n + 1,
      I: number[] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = j * w + i;
        I.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    const edge: number[] = [];
    for (let i = 0; i < n; i++) edge.push(i);
    for (let i = 0; i < n; i++) edge.push(i * w + n);
    for (let i = 0; i < n; i++) edge.push(n * w + n - i);
    for (let i = 0; i < n; i++) edge.push((n - i) * w);
    edge.forEach((a, k) => {
      const m = (k + 1) % edge.length,
        b = edge[m];
      I.push(a, b, w * w + k, b, w * w + m, w * w + k);
    });
    this.index = new THREE.BufferAttribute(new Uint16Array(I), 1);
  }

  /** Start again for the present region. `holes`: squares with better ground, as centre and half size. */
  use(holes: { x: number; z: number; half: number }[], env: THREE.Texture | null) {
    this.env = env;
    this.green.value = frame.region === 'ksba' ? 0.62 : 0;
    this.holes.value.forEach((v, i) => {
      const q = holes[i];
      if (q) v.set(q.x - q.half, q.z - q.half, q.x + q.half, q.z + q.half);
      else v.set(1e9, 1e9, 1e9, 1e9);
    });
    if (this.region !== frame.region) {
      this.region = frame.region;
      for (const s of this.all.values()) this.free(s);
      this.all.clear();
      this.byId.clear();
      this.queue = [];
      this.asked = 0;
    }
    this.at.set(1e9, 0, 0);
  }
  private free(s: Square) {
    if (!s.mesh) return;
    s.mesh.removeFromParent();
    const m = s.mesh.material as THREE.MeshStandardMaterial;
    m.map?.dispose();
    m.dispose();
    s.mesh.geometry.setIndex(null);
    s.mesh.geometry.dispose();
    s.mesh = undefined;
  }

  /** Web map coordinates of a place, 0..1. */
  private place(x: number, z: number): [number, number] {
    const g = geoOf(frame.region),
      c = Math.cos(g.hdg),
      s = Math.sin(g.hdg),
      e = x * c - z * s,
      n = -x * s - z * c,
      lat = Math.max(-85, Math.min(85, g.lat + n / g.mlat)) * D2R,
      lon = g.lon + e / g.mlon;
    return [((((lon + 180) / 360) % 1) + 1) % 1, (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2];
  }
  private centre(z: number, x: number, y: number): [number, number, number] {
    const g = geoOf(frame.region),
      size = 2 ** z,
      lat = (v: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * v) / size))) / D2R,
      lon = ((x + 0.5) / size) * 360 - 180,
      e = (lon - g.lon) * g.mlon,
      n = (lat(y + 0.5) - g.lat) * g.mlat,
      half = ((360 / size) * g.mlon) / 2;
    return [e * Math.cos(g.hdg) - n * Math.sin(g.hdg), -(e * Math.sin(g.hdg) + n * Math.cos(g.hdg)), half * 1.42];
  }
  /** Entirely inside one of the better squares. */
  private covered(cx: number, cz: number, r: number) {
    return this.holes.value.some((h) => cx - r > h.x && cx + r < h.z && cz - r > h.y && cz + r < h.w);
  }

  /** What should be there around a place: fine near it, coarse far away, no square twice. */
  private wanted(px: number, pz: number, up: number): Set<string> {
    const out = new Set<string>(),
      far = RINGS[RINGS.length - 1][1],
      [u, v] = this.place(px, pz),
      z0 = RINGS[RINGS.length - 1][0],
      n0 = 2 ** z0,
      g = geoOf(frame.region),
      tile = (360 / n0) * g.mlon,
      r = Math.ceil(far / tile) + 1,
      visit = (z: number, x: number, y: number) => {
        const [cx, cz, h] = this.centre(z, x, y),
          d = Math.max(0, Math.hypot(cx - px, cz - pz) - h);
        if (d > far || this.covered(cx, cz, h * 0.71)) return;
        // high up the same detail is further away
        const ring = RINGS.find(([q]) => q === z + 1);
        if (ring && Math.hypot(d, up * 2.2) < ring[1]) {
          for (const [a, b] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ])
            visit(z + 1, x * 2 + a, y * 2 + b);
        } else out.add(`${z}/${x}/${y}`);
      };
    const x0 = Math.floor(u * n0),
      y0 = Math.floor(v * n0);
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) if (y0 + j >= 0 && y0 + j < n0) visit(z0, (x0 + i + n0) % n0, y0 + j);
    return out;
  }

  update(pos: THREE.Vector3, agl: number) {
    if (!this.region) return;
    this.tick++;
    this.settle();
    // working out what is needed is cheap, but there is no hurry either
    if (this.tick % 15 && this.at.distanceToSquared(pos) < 4e6) return;
    this.at.copy(pos);
    const want = this.wanted(pos.x, pos.z, agl);
    this.active = want.size > 0;
    if (!want.size && !this.all.size) return;
    const now = this.tick,
      list: Square[] = [];
    for (const key of want) {
      let s = this.all.get(key);
      if (!s) {
        const [z, x, y] = key.split('/').map(Number),
          [cx, cz, half] = this.centre(z, x, y);
        s = { key, z, x, y, state: 'failed', cx, cz, half, used: now, retry: 0 };
        this.all.set(key, s);
      }
      s.used = now;
      if (s.state === 'failed' && now > s.retry) list.push(s);
    }
    // nearest and coarsest first: there is always some ground before there is good ground
    list.sort(
      (a, b) => Math.hypot(a.cx - pos.x, a.cz - pos.z) * (a.z - 7) - Math.hypot(b.cx - pos.x, b.cz - pos.z) * (b.z - 7),
    );
    for (const s of list) {
      if (this.asked >= AT_ONCE) break;
      this.ask(s);
    }
    this.show(want);
    // forget what has not been needed for longest
    const idle = [...this.all.values()]
      .filter((s) => s.used < now && s.state !== 'asked')
      .sort((a, b) => b.used - a.used);
    for (const s of idle.slice(SPARE)) {
      this.free(s);
      this.all.delete(s.key);
    }
  }
  /** A square is hidden while anything it overlaps, finer or coarser, still has to stand in for what is missing. */
  private show(want: Set<string>) {
    const on = new Set<string>();
    const ready = (k: string) => !!this.all.get(k)?.mesh;
    const cover = (z: number, x: number, y: number): boolean => {
      // complete when the square itself or all four of its children can be shown
      if (ready(`${z}/${x}/${y}`)) return true;
      return false;
    };
    for (const k of want) {
      if (ready(k)) {
        on.add(k);
        continue;
      }
      // not there yet: a coarser one, or the finer ones from before
      let [z, x, y] = k.split('/').map(Number),
        got = false;
      const kids = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ].map(([a, b]) => `${z + 1}/${x * 2 + a}/${y * 2 + b}`);
      if (kids.every(ready)) {
        kids.forEach((q) => on.add(q));
        continue;
      }
      while (z > RINGS[RINGS.length - 1][0] && !got) {
        z--;
        x >>= 1;
        y >>= 1;
        got = cover(z, x, y);
      }
      if (got) on.add(`${z}/${x}/${y}`);
    }
    // where a coarse one stands in, its finer parts stay away
    const parents = [...on].filter((k) => !want.has(k));
    for (const s of this.all.values()) {
      if (!s.mesh) continue;
      let v = on.has(s.key);
      if (v)
        for (const p of parents) {
          const [z, x, y] = p.split('/').map(Number);
          if (s.z > z && s.x >> (s.z - z) === x && s.y >> (s.z - z) === y) v = false;
        }
      if (v) s.used = this.tick;
      s.mesh.visible = v;
    }
  }

  private ask(s: Square) {
    this.worker ??= this.start();
    if (!this.worker) return;
    const g = geoOf(frame.region);
    s.state = 'asked';
    this.asked++;
    this.byId.set(++this.id, s);
    this.worker.postMessage({
      id: this.id,
      z: s.z,
      x: s.x,
      y: s.y,
      lat: g.lat,
      lon: g.lon,
      mlat: g.mlat,
      mlon: g.mlon,
      hdg: g.hdg,
      n: CELLS,
    } satisfies Ask);
  }
  private start() {
    try {
      const w = new Worker(new URL('./globe.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<Answer>) => this.queue.push(e.data);
      w.onerror = (e) => console.warn('endless map', e.message);
      return w;
    } catch (e) {
      console.warn('endless map', e);
      return null;
    }
  }
  /** Put finished squares into the scene, one per picture. */
  private settle() {
    for (let k = 0; k < PER_FRAME && this.queue.length; k++) {
      const a = this.queue.shift(),
        s = this.byId.get(a.id);
      this.byId.delete(a.id);
      if (!s || this.all.get(s.key) !== s) {
        a.image?.close();
        continue;
      }
      this.asked--;
      if (!a.ok) {
        // no connection or no such square: try again later
        s.state = 'failed';
        s.retry = this.tick + 900;
        continue;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(a.normal, 4, true));
      g.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2));
      g.setIndex(this.index);
      g.computeBoundingSphere();
      const t = new THREE.Texture(a.image);
      t.colorSpace = THREE.SRGBColorSpace;
      t.flipY = false;
      t.anisotropy = 4;
      t.onUpdate = () => {
        a.image.close();
        t.onUpdate = null;
      };
      t.needsUpdate = true;
      const m = new THREE.Mesh(g, this.material(t));
      m.position.set(a.cx, -4, a.cz);
      m.updateMatrix();
      m.matrixAutoUpdate = false;
      m.visible = false;
      s.mesh = m;
      s.h = a.h;
      s.state = 'ready';
      this.group.add(m);
      this.at.x = 1e9; // decide again what is shown
    }
  }

  private material(map: THREE.Texture) {
    const m = new THREE.MeshStandardMaterial({ map, roughness: 1, envMap: this.env, envMapIntensity: 0.55 });
    m.customProgramCacheKey = () => 'globe';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uHoles: this.holes,
        uOrigin: shared.uOrigin,
        uNoise: shared.uNoise,
        uShade: shared.uShade,
        uRipple: shared.uRipple,
        uTime: shared.uTime,
        uNight: sky.night,
        uGreen: this.green,
      });
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vW; varying float vOut; uniform vec3 uOrigin; uniform vec4 uHoles[2];`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vW = (modelMatrix * vec4(position, 1.0)).xyz + uOrigin;
          // distance outside the detailed squares; inside them this ground dives under theirs
          vOut = 1e6;
          for (int i = 0; i < 2; i++) { vec4 h = uHoles[i]; vec2 q = max(h.xy - vW.xz, vW.xz - h.zw); vOut = min(vOut, max(q.x, q.y)); }
          float dive = 70.0 * smoothstep(0.0, -900.0, vOut); transformed.y -= dive;`,
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vW; varying float vOut; uniform vec3 uOrigin; uniform float uGreen; uniform sampler2D uNoise, uRipple; uniform vec3 uShade; uniform float uTime, uNight; float wet = 0.0;',
        )
        .replace(
          '#include <map_fragment>',
          `if (vOut < -900.0) discard;
          #include <map_fragment>
          {
            float d = distance(vW - uOrigin, cameraPosition), near = 1.0 - smoothstep(900.0, 7000.0, d);
            // sea: at height zero, or nearly so where the picture shows water
            wet = max(smoothstep(-3.3, -3.85, vW.y), smoothstep(2.0, -1.0, vW.y) * smoothstep(-0.004, 0.006, diffuseColor.b - diffuseColor.r));
            // satellite pictures have stronger colours than the aerial photos around the airports
            vec3 c = diffuseColor.rgb * vec3(0.94, 1.02, 1.16);
            float l = dot(c, vec3(0.3, 0.59, 0.11));
            c = mix(vec3(l) * vec3(1.03, 1.0, 0.93), c, 0.6) * 1.04;
            // the aerial photos next door were taken after the winter rain
            c = mix(c, vec3(l) * vec3(0.97, 1.05, 0.66), uGreen * (1.0 - smoothstep(0.0, 26000.0, vOut)));
            // grain where a picture square is stretched over many metres: fields, scrub, blocks of houses
            vec4 a = texture2D(uNoise, mod(vW.xz, 8192.0) / 128.0), b = texture2D(uNoise, mod(vW.zx, 16384.0) / 1024.0);
            c *= 1.0 + near * ((a.b - 0.5) * 0.55 + (a.a - 0.55) * 0.35 + (b.b - 0.5) * 0.3);
            if (uShade.x > 0.0) c *= 1.0 - uShade.x * smoothstep(0.47, 0.6, texture2D(uNoise, (vW.xz + uShade.yz) / 15000.0).b);
            diffuseColor.rgb = mix(c, vec3(0.006, 0.026, 0.040), wet);
          }`,
        )
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.3, wet);')
        .replace(
          '#include <normal_fragment_maps>',
          `if (wet > 0.01) {
            vec2 a = texture2D(uRipple, mod(vW.xz, 4096.0) * 0.0078125 + uTime * vec2(0.004, 0.006)).xy + texture2D(uRipple, mod(vW.zx, 8192.0) * 0.0009765625 + uTime * 0.0006).xy - 1.0;
            normal = normalize(mix(normal, (viewMatrix * vec4(normalize(vec3(a.x * 0.5, 1.0, a.y * 0.5)), 0.0)).xyz, wet));
          }`,
        );
    };
    return surface(m, 'ground');
  }

  /** Height of the streamed ground, or null where there is none yet. */
  height(x: number, z: number): number | null {
    const [u, v] = this.place(x, z);
    for (const [zoom] of RINGS) {
      const n = 2 ** zoom,
        s = this.all.get(`${zoom}/${Math.floor(u * n)}/${Math.floor(v * n)}`);
      if (!s?.h) continue;
      const fx = (u * n - s.x) * CELLS,
        fy = (v * n - s.y) * CELLS,
        i = Math.min(CELLS - 1, fx | 0),
        j = Math.min(CELLS - 1, fy | 0),
        a = fx - i,
        b = fy - j,
        k = j * (CELLS + 1) + i,
        h = s.h,
        p = h[k],
        q = h[k + 1],
        r = h[k + CELLS + 1],
        t = h[k + CELLS + 2];
      // the same two triangles as drawn
      return (a + b <= 1 ? p + (q - p) * a + (r - p) * b : t + (r - t) * (1 - a) + (q - t) * (1 - b)) - 4;
    }
    return null;
  }
  get stats() {
    const l = [...this.all.values()];
    return {
      ready: l.filter((s) => s.mesh).length,
      shown: l.filter((s) => s.mesh?.visible).length,
      asked: this.asked,
      queue: this.queue.length,
    };
  }
}
