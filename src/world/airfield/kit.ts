// The vehicles: detailed models that share one file, one set of textures and one material, so that everything on wheels at an
// airport is drawn in one go. Each is there three times, fine to coarse. Made by tools/bake_vehicles.mjs.
import * as THREE from 'three';
import { buffer, compressed, json, LOW_MEMORY, made } from '../assets';
import { mirrors } from '../probe';
import { worn } from '../surface';

export type Model =
  | `sedan${1 | 2 | 3 | 4}`
  | `suv${1 | 2 | 3 | 4}`
  | 'hatch'
  | 'wagon'
  | 'minivan'
  | 'pickup'
  | 'taxi'
  | 'van'
  | 'box'
  | 'bus'
  | 'coach'
  | 'tug'
  | 'tractor'
  | 'fuel'
  | 'belt'
  | 'cart'
  | 'stairs'
  | 'gpu'
  | 'food'
  | 'loader'
  | 'fire'
  | 'shuttle';
interface Entry {
  n: number;
  scale: number;
  size: [number, number, number];
  p: number;
  q: number;
  u: number;
  lod: [number, number][];
}
/** Detail changes at these distances, m. */
const STEPS = LOW_MEMORY ? [22, 130] : [55, 300];

interface Kit {
  index: Record<Model, Entry>;
  /** all models in one piece; every crowd draws from it */
  all: THREE.BatchedMesh;
  ids: Map<Model, [number, number, number]>;
  geometry(m: Model): THREE.BufferGeometry;
}
let kit: Kit | null = null,
  asked: Promise<void> | null = null,
  mat: THREE.MeshStandardMaterial;

/** Fetch the vehicles once. Without them an airport is merely emptier. */
export function loadKit(env: THREE.Texture | null): Promise<void> {
  return (asked ??= fetchKit(env).catch((e) => {
    console.warn('vehicles', e);
    asked = null;
  }));
}
async function fetchKit(env: THREE.Texture | null) {
  const [index, packed, map, rough, normal] = await Promise.all([
    json<Record<Model, Entry>>('vehicles/kit.json'),
    buffer('vehicles/kit.bin'),
    compressed('vehicles/kit_d.ktx2'),
    compressed('vehicles/kit_r.ktx2'),
    LOW_MEMORY ? null : compressed('vehicles/kit_n.ktx2'),
  ]);
  const raw = await new Response(
    new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate')),
  ).arrayBuffer();
  // they stay when the region changes
  for (const t of [map, rough, normal]) made.bag?.delete(t);
  rough.colorSpace = THREE.NoColorSpace;
  if (normal) normal.colorSpace = THREE.NoColorSpace;
  mat = worn(
    mirrors(
      new THREE.MeshPhysicalMaterial({
        map,
        roughnessMap: rough,
        metalnessMap: rough,
        normalMap: normal,
        envMap: env,
        roughness: 0.85,
        metalness: 1,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
      }),
      1,
    ),
    { dirt: 0.5, top: 0.2, low: 0.9, flood: 1 },
  );
  finish(mat);
  const names = Object.keys(index) as Model[],
    parts = (m: Model) => {
      const e = index[m],
        p = new Int16Array(raw, e.p, e.n * 4),
        at = new Float32Array(e.n * 3);
      for (let i = 0; i < e.n; i++) for (let k = 0; k < 3; k++) at[i * 3 + k] = (p[i * 4 + k] / 32767) * e.scale;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(at, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(raw, e.q, e.n * 4), 4, true));
      g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(raw, e.u, e.n * 2), 2, true));
      return g;
    },
    lod = (m: Model, k: number) => {
      const [o, n] = index[m].lod[k];
      return new THREE.BufferAttribute(new Uint16Array(raw, o, n), 1);
    };
  let nv = 0,
    ni = 0;
  for (const m of names) {
    nv += index[m].n * 3;
    ni += index[m].lod.reduce((a, l) => a + l[1], 0);
  }
  // each level takes along only the corners it uses
  const ids: Kit['ids'] = new Map(),
    all = new THREE.BatchedMesh(1, nv, ni, mat);
  for (const m of names) {
    const g = parts(m);
    ids.set(m, [0, 1, 2].map((k) => all.addGeometry(trim(g, lod(m, k)))) as [number, number, number]);
  }
  all.optimize();
  kit = {
    index,
    all,
    ids,
    geometry(m) {
      const g = parts(m);
      g.setIndex(lod(m, 0));
      return g;
    },
  };
}
function trim(g: THREE.BufferGeometry, index: THREE.BufferAttribute) {
  const to = new Map<number, number>(),
    ix = Uint16Array.from(index.array, (k) => {
      if (!to.has(k)) to.set(k, to.size);
      return to.get(k);
    }),
    out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) {
    const T = a.array.constructor as new (n: number) => Float32Array,
      b = new T(to.size * a.itemSize);
    for (const [from, at] of to)
      b.set(a.array.subarray(from * a.itemSize, (from + 1) * a.itemSize) as Float32Array, at * a.itemSize);
    out.setAttribute(name, new THREE.BufferAttribute(b, a.itemSize, a.normalized));
  }
  out.setIndex(new THREE.BufferAttribute(ix, 1));
  return out;
}
/** Lacquer over the paint but not over rubber, and a colour for the paint alone. */
function finish(m: THREE.MeshStandardMaterial) {
  const before = m.onBeforeCompile,
    key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nfloat lacquer = 1.0;')
      .replace(
        '#include <color_fragment>',
        `{
          float l = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
          // glass, rubber and grilles are dark in the picture: they keep their colour
          diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, smoothstep(0.07, 0.24, l) * texture2D(roughnessMap, vRoughnessMapUv).r);
          #endif
          lacquer = smoothstep(0.35, 0.8, vWornP.y);
        }`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        material.clearcoat *= lacquer * smoothstep(0.85, 0.5, roughnessFactor);
        material.clearcoatF0 = vec3(0.06);`,
      );
  };
  m.customProgramCacheKey = () => key + '-finish';
}

export const kitReady = () => !!kit;
export const sizeOf = (m: Model) => kit.index[m].size;
/** One vehicle by itself. */
export const single = (m: Model) => new THREE.Mesh(kit.geometry(m), mat);

/** Any number of vehicles of all kinds, drawn in one go. */
export class Crowd {
  readonly mesh: THREE.BatchedMesh;
  private kinds: Model[] = [];
  private level: number[] = [];
  constructor(most: number) {
    const m = (this.mesh = new THREE.BatchedMesh(Math.max(1, most), 3, 3, mat));
    // all crowds share the models in memory; three.js has no public way to say so
    const [a, b] = [m, kit.all] as unknown as Record<string, unknown>[];
    m.geometry.dispose();
    for (const k of [
      'geometry',
      '_geometryInfo',
      '_geometryInitialized',
      '_geometryCount',
      '_maxVertexCount',
      '_maxIndexCount',
      '_nextVertexStart',
      '_nextIndexStart',
    ])
      a[k] = b[k];
    m.frustumCulled = false;
    m.sortObjects = false;
  }
  add(model: Model, colour?: THREE.Color): number {
    const i = this.mesh.addInstance(kit.ids.get(model)[2]);
    this.mesh.setColorAt(i, colour ?? WHITE);
    this.kinds[i] = model;
    this.level[i] = 2;
    return i;
  }
  place(i: number, m: THREE.Matrix4) {
    this.mesh.setMatrixAt(i, m);
  }
  /** Detail for a distance; out of sight beyond `far`. */
  seen(i: number, d: number, far = Infinity) {
    this.mesh.setVisibleAt(i, d < far);
    const l = d < STEPS[0] ? 0 : d < STEPS[1] ? 1 : 2;
    if (l === this.level[i]) return;
    this.level[i] = l;
    this.mesh.setGeometryIdAt(i, kit.ids.get(this.kinds[i])[l]);
  }
}
const WHITE = new THREE.Color(1, 1, 1);
