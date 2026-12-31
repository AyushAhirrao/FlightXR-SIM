// Terrain beyond the detailed 16 km square: 5 km tiles, 64 m elevation grid. Each tile draws with fewer triangles the
// further away it is, and 5 m aerial photos are streamed in around the aircraft and dropped again behind it.
import * as THREE from 'three';
import { compressed, LOW_MEMORY, sceneryDir } from './assets';
import type { Level, TileUniforms } from './terrain';
import { terrainMaterial } from './terrain';

export interface TileIndex {
  n: number;
  size: number;
  grid: number;
  tiles: [number, number][];
  /** centre of the square, m; the main square is centred on the origin */
  x?: number;
  z?: number;
}

/** Heights are stored as zigzag row differences in 0.25 m steps: all high bytes, then all low bytes, deflated. */
export async function decodeHeights(z: ArrayBuffer, n: number) {
  const raw = new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate')));
  const d = new Uint8Array(await raw.arrayBuffer()),
    h = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const k = j * n + i,
        q = (d[k] << 8) | d[k + n * n];
      v += (q >>> 1) ^ -(q & 1);
      h[k] = v / 4;
    }
  }
  return h;
}

const STEPS = [1, 2, 4, 8];
/** distances at which a tile drops to the next coarser grid */
const LOD = LOW_MEMORY ? [2500, 7000, 15000] : [4500, 11000, 22000];
const RADIUS = LOW_MEMORY ? 5500 : 8000;
const MAX_TILES = LOW_MEMORY ? 14 : 28;
const PARALLEL = 2;
/** tiles built per step at most */
const MAKE = 3;

interface Tile {
  i: number;
  j: number;
  x: number;
  z: number;
  /** built when the aircraft comes near, freed again far behind it */
  mesh: THREE.Mesh | null;
  lods: THREE.BufferAttribute[];
  photo: boolean;
  slot: Slot | null;
  dist: number;
  /** grid in use, 0 = finest */
  level: number;
}
interface Slot {
  mat: THREE.MeshStandardMaterial;
  u: TileUniforms;
  tile: Tile | null;
  loading: boolean;
}

/** Corner number of a tile to x, y, z and normal, relative to the tile. */
type Corner = (t: Tile, k: number) => [number, number, number, number, number, number];

/** 4 x 4 distant tiles drawn as one mesh. */
interface Block {
  mesh: THREE.Mesh;
  tiles: Tile[];
}
const SIDE = 4;

export class OuterTerrain {
  private tiles: Tile[] = [];
  private corner: Corner;
  private corners = 0;
  private scene: THREE.Object3D;
  private blocks: Block[] = [];
  private slots: Slot[] = [];
  private base: THREE.MeshStandardMaterial;
  private busy = 0;
  private failed = new Set<Tile>();
  /** folder of its region, whatever region comes later */
  private home = sceneryDir();
  /** the region has been left */
  dead = false;
  private frame = 0;
  private seen = new THREE.Vector3(1e9, 0, 0);
  /** the first picture builds everything it needs at once, behind the loading screen */
  private first = true;
  private last = performance.now();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private index: TileIndex,
    map: THREE.Texture,
    water: THREE.Texture,
    /** half size of the square covered by the detailed terrain */
    private hole: number,
    private dir = 'tiles/',
  ) {
    const span = index.n * index.size;
    this.cx = index.x ?? 0;
    this.cz = index.z ?? 0;
    const sea = { map: water, span, x: this.cx, z: this.cz };
    this.base = terrainMaterial(map, sea, 0, undefined, span);
    for (let k = 0; k < MAX_TILES; k++) {
      const u: TileUniforms = {
        uTile: { value: map },
        uRect: { value: new THREE.Vector3(0, 0, index.size) },
        uFade: { value: 0 },
      };
      this.slots.push({
        mat: terrainMaterial(map, sea, 1, new THREE.Vector2(0.0004, 0.0004), span, u),
        u,
        tile: null,
        loading: false,
      });
    }
  }
  private cx: number;
  private cz: number;
  /** Reflections for materials made after the scene handed them out. */
  lit(env: THREE.Texture | null) {
    this.base.envMap = env;
  }
  /** Builds the tiles; with `rest`, a few rows at a time so the picture keeps moving. */
  async create(scene: THREE.Object3D, level: Level, rest?: () => Promise<void>) {
    await this.build(scene, level, rest);
    this.join(scene);
    return this;
  }

  private async build(scene: THREE.Object3D, l: Level, rest?: () => Promise<void>) {
    const { n, size, tiles } = this.index,
      q = (l.n - 1) / n, // cells per tile side
      s = l.size / (l.n - 1),
      w = q + 1,
      has = new Set(tiles.map(([i, j]) => `${i}_${j}`)),
      shared = new Map<string, THREE.BufferAttribute[]>();
    const H = (i: number, j: number) =>
      l.h[Math.min(l.n - 1, Math.max(0, j)) * l.n + Math.min(l.n - 1, Math.max(0, i))];
    // edge vertices in order, for the skirt that hides cracks between different grid spacings
    const rim: number[] = [];
    for (let i = 0; i < q; i++) rim.push(i);
    for (let j = 0; j < q; j++) rim.push(j * w + q);
    for (let i = q; i > 0; i--) rim.push(q * w + i);
    for (let j = q; j > 0; j--) rim.push(j * w);

    this.scene = scene;
    this.corners = w * w + rim.length;
    this.corner = (t, k) => {
      const drop = k >= w * w ? 90 : 0,
        v = drop ? rim[k - w * w] : k,
        i = v % w,
        j = Math.floor(v / w),
        a = t.i * q + i,
        b = t.j * q + j,
        nx = H(a - 1, b) - H(a + 1, b),
        nz = H(a, b - 1) - H(a, b + 1),
        f = 1 / Math.hypot(nx, 2 * s, nz);
      return [i * s, H(a, b) - drop, j * s, nx * f, 2 * s * f, nz * f];
    };
    for (let tj = 0; tj < n; tj++) {
      if (rest) await rest();
      for (let ti = 0; ti < n; ti++) {
        const x0 = ti * size - l.size / 2 + this.cx,
          z0 = tj * size - l.size / 2 + this.cz,
          i0 = ti * q,
          j0 = tj * q;
        const covered = (i: number, j: number, step: number) =>
          Math.abs(x0 + (i + step / 2) * s) < this.hole && Math.abs(z0 + (j + step / 2) * s) < this.hole;
        const touches = x0 < this.hole && x0 + size > -this.hole && z0 < this.hole && z0 + size > -this.hole;
        let flat = true;
        for (let j = 0; j < w && flat; j++)
          for (let i = 0; i < w; i++)
            if (H(i0 + i, j0 + j) !== 0) {
              flat = false;
              break;
            }
        const make = () =>
          STEPS.map((st) => {
            const I: number[] = [];
            for (let j = 0; j < q; j += st)
              for (let i = 0; i < q; i += st) {
                if (touches && covered(i, j, st)) continue;
                const a = j * w + i,
                  b = a + st,
                  c = a + st * w,
                  d = c + st;
                I.push(a, c, b, b, c, d);
              }
            for (let k = 0; k < rim.length; k += st) {
              const m = (k + st) % rim.length,
                a = rim[k],
                b = rim[m];
              if (touches) {
                const i = Math.min(a % w, b % w, q - 1),
                  j = Math.min(Math.floor(a / w), Math.floor(b / w), q - 1);
                if (covered(i, j, 1)) continue;
              }
              I.push(a, b, w * w + k, b, w * w + m, w * w + k);
            }
            return new THREE.BufferAttribute(new Uint16Array(I), 1);
          });
        let lods: THREE.BufferAttribute[];
        if (touches) lods = make();
        else {
          if (!shared.has('full')) shared.set('full', make());
          lods = shared.get('full');
        }
        if (lods.every((x) => x.count === 0)) continue;
        // open sea is flat: the coarsest grid is exact
        const sea = flat && !touches;
        this.tiles.push({
          i: ti,
          j: tj,
          x: x0,
          z: z0,
          mesh: null,
          lods: sea ? [lods[3], lods[3], lods[3], lods[3]] : lods,
          photo: has.has(`${ti}_${tj}`),
          slot: null,
          dist: 1e9,
          level: 3,
        });
      }
    }
  }

  /** Coarsest grid of neighbouring tiles joined together: most of the view is far away, and this saves draw calls. */
  private join(scene: THREE.Object3D) {
    const groups = new Map<string, Tile[]>();
    for (const t of this.tiles) {
      const k = `${Math.floor(t.i / SIDE)}_${Math.floor(t.j / SIDE)}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    }
    for (const tiles of groups.values()) {
      const [a] = tiles,
        P: number[] = [],
        N: number[] = [],
        I: number[] = [];
      for (const t of tiles) {
        const ids = t.lods[3].array,
          map = new Map<number, number>();
        for (const i of ids) {
          let k = map.get(i);
          if (k === undefined) {
            map.set(i, (k = P.length / 3));
            const c = this.corner(t, i);
            P.push(c[0] + t.x - a.x, c[1], c[2] + t.z - a.z);
            N.push(c[3], c[4], c[5]);
          }
          I.push(k);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setIndex(I);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.base);
      mesh.position.set(a.x, 0, a.z);
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      this.blocks.push({ mesh, tiles });
    }
  }

  private raise(t: Tile) {
    const n = this.corners,
      P = new Float32Array(n * 3),
      N = new Int8Array(n * 4);
    for (let k = 0; k < n; k++) {
      const c = this.corner(t, k);
      P.set(c.slice(0, 3), k * 3);
      N[k * 4] = c[3] * 127;
      N[k * 4 + 1] = c[4] * 127;
      N[k * 4 + 2] = c[5] * 127;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true));
    g.setIndex(t.lods[t.level]);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, t.slot && !t.slot.loading ? t.slot.mat : this.base);
    // vertices are relative to the tile's corner: 100 km from the origin a 32-bit number is too coarse
    mesh.position.set(t.x, 0, t.z);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    if (this.scene.parent) {
      this.scene.parent.updateWorldMatrix(true, false);
      mesh.matrixWorld.multiplyMatrices(this.scene.matrixWorld, mesh.matrix);
    }
    t.mesh = mesh;
  }
  private lower(t: Tile) {
    t.mesh.removeFromParent();
    // the triangle lists are shared
    t.mesh.geometry.setIndex(null);
    t.mesh.geometry.dispose();
    t.mesh = null;
  }

  private distance(t: Tile, x: number, z: number) {
    const s = this.index.size;
    return Math.hypot(Math.max(t.x - x, 0, x - t.x - s), Math.max(t.z - z, 0, z - t.z - s));
  }

  update(pos: THREE.Vector3, vel: THREE.Vector3) {
    if (this.dead) return;
    const now = performance.now(),
      dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    for (const s of this.slots)
      if (s.tile && !s.loading && s.u.uFade.value < 1) s.u.uFade.value = Math.min(1, s.u.uFade.value + dt * 1.4);
    // moved to another place at once: build what is seen there before showing it
    if (this.seen.distanceToSquared(pos) > 1e8) this.first = true;
    else if (this.frame % 6) return void this.frame++;
    this.frame++;
    this.seen.copy(pos);

    // look ahead: a fast jet needs the tile it will reach in a few seconds
    const ax = pos.x + vel.x * 5,
      az = pos.z + vel.z * 5;
    let any = false;
    for (const t of this.tiles) {
      const d = Math.hypot(this.distance(t, pos.x, pos.z), pos.y * 0.7),
        k = d < LOD[0] ? 0 : d < LOD[1] ? 1 : d < LOD[2] ? 2 : 3;
      if (t.mesh && t.mesh.geometry.index !== t.lods[k]) t.mesh.geometry.setIndex(t.lods[k]);
      t.level = k;
      t.dist = Math.min(this.distance(t, pos.x, pos.z), this.distance(t, ax, az) + 1);
      any ||= t.dist < RADIUS;
    }
    let made = 0;
    for (const b of this.blocks) {
      const far = b.tiles.every((t) => t.level === 3 && !t.slot);
      if (far) {
        if (!b.mesh.visible) {
          b.mesh.visible = true;
          for (const t of b.tiles) if (t.mesh) this.lower(t);
        }
        continue;
      }
      // a few tiles per picture; the coarse ground stays until all of them are there
      for (const t of b.tiles)
        if (!t.mesh && (made < MAKE || this.first)) {
          this.raise(t);
          t.mesh.visible = !b.mesh.visible;
          made++;
        }
      if (b.mesh.visible && b.tiles.every((t) => t.mesh)) {
        b.mesh.visible = false;
        for (const t of b.tiles) t.mesh.visible = true;
      }
    }
    this.first = false;
    if (!any && this.slots.every((q) => !q.tile)) return;
    for (const s of this.slots) if (s.tile && !s.loading && s.tile.dist > RADIUS * 1.35) this.drop(s);
    while (this.busy < PARALLEL) {
      const next = this.tiles
        .filter((t) => t.photo && !t.slot && !this.failed.has(t) && t.dist < RADIUS)
        .sort((a, b) => a.dist - b.dist)[0];
      if (!next) break;
      let slot = this.slots.find((s) => !s.tile);
      if (!slot) {
        // full: replace the farthest one, if the new tile is clearly closer
        const worst = this.slots.filter((s) => !s.loading).sort((a, b) => b.tile.dist - a.tile.dist)[0];
        if (!worst || worst.tile.dist < next.dist + 500) break;
        this.drop(worst);
        slot = worst;
      }
      void this.load(next, slot);
    }
  }

  private drop(s: Slot) {
    if (s.tile.mesh) s.tile.mesh.material = this.base;
    s.tile.slot = null;
    s.tile = null;
    s.u.uTile.value.dispose();
  }

  private async load(t: Tile, s: Slot) {
    this.busy++;
    s.loading = true;
    s.tile = t;
    t.slot = s;
    try {
      const tex = await compressed(`${this.home}${this.dir}${t.i}_${t.j}.ktx2`, { aniso: 8, count: false });
      if (this.dead) {
        tex.dispose();
        return;
      }
      this.renderer.initTexture(tex);
      s.u.uTile.value = tex;
      s.u.uRect.value.set(t.x, t.z, this.index.size);
      s.u.uFade.value = 0;
      // the scene hands out reflections at start-up, before these materials are on any mesh
      s.mat.envMap = this.base.envMap;
      if (t.mesh) t.mesh.material = s.mat;
    } catch (e) {
      // offline or missing: the base map stays
      console.warn('terrain tile', t.i, t.j, (e as Error).message);
      this.failed.add(t);
      s.tile = null;
      t.slot = null;
    }
    s.loading = false;
    this.busy--;
  }

  get stats() {
    return { loaded: this.slots.filter((s) => s.tile && !s.loading).length, busy: this.busy, tiles: this.tiles.length };
  }
}
