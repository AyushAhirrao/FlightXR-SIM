// Draw-call reduction for standalone headsets: static meshes sharing a material are merged into the nearest moving
// ancestor. Nodes with userData.dyn = true keep their own transform.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const plain = (o: THREE.Object3D): o is THREE.Mesh => {
  const m = o as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean };
  return m.isMesh && !m.isInstancedMesh && !m.isSkinnedMesh && !Array.isArray(m.material);
};

/** Parts under 5 cm cast no shadow: nobody misses the shadow of a screw, and it is drawn twice a frame. */
export function casts(m: THREE.Mesh) {
  m.geometry.computeBoundingSphere();
  return m.geometry.boundingSphere.radius * Math.max(m.scale.x, m.scale.y, m.scale.z) > 0.026;
}

/** Cut long triangles in halves until no edge is longer than `max`, so that stored shading has enough points to live on. */
function split(g: THREE.BufferGeometry, max: number) {
  const names = Object.keys(g.attributes),
    size = names.map((n) => g.attributes[n].itemSize),
    out: number[][] = names.map(() => []),
    P = names.indexOf('position');
  type Vert = number[][];
  const at = (i: number): Vert =>
      names.map((n, k) => Array.from({ length: size[k] }, (_, c) => g.attributes[n].getComponent(i, c))),
    mid = (a: Vert, b: Vert): Vert => a.map((v, k) => v.map((x, c) => (x + b[k][c]) / 2)),
    len = (a: Vert, b: Vert) => Math.hypot(a[P][0] - b[P][0], a[P][1] - b[P][1], a[P][2] - b[P][2]);
  const cut = (a: Vert, b: Vert, c: Vert, depth: number) => {
    const e = [len(a, b), len(b, c), len(c, a)],
      l = Math.max(...e);
    if (l <= max || depth > 9) {
      for (const v of [a, b, c]) v.forEach((x, k) => out[k].push(...x));
      return;
    }
    if (l === e[0]) {
      const m = mid(a, b);
      cut(a, m, c, depth + 1);
      cut(m, b, c, depth + 1);
    } else if (l === e[1]) {
      const m = mid(b, c);
      cut(a, b, m, depth + 1);
      cut(a, m, c, depth + 1);
    } else {
      const m = mid(c, a);
      cut(a, b, m, depth + 1);
      cut(m, b, c, depth + 1);
    }
  };
  for (let i = 0; i < g.attributes.position.count; i += 3) cut(at(i), at(i + 1), at(i + 2), 0);
  const r = new THREE.BufferGeometry();
  names.forEach((n, k) => r.setAttribute(n, new THREE.BufferAttribute(new Float32Array(out[k]), size[k])));
  return r;
}

/** One part in the axes of what it is merged into. Corners stay shared between triangles: they are computed only once. */
function bake(m: THREE.Mesh, inv: THREE.Matrix4, fine = 0) {
  const g = m.geometry,
    keep = new THREE.BufferGeometry(),
    n = g.attributes.position.count,
    // plain arrays: some parts store small numbers
    take = (name: string, size: number) => {
      const from = g.attributes[name],
        out = new Float32Array(n * size);
      if (from) for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) out[i * size + c] = from.getComponent(i, c);
      return new THREE.BufferAttribute(out, size);
    };
  if (!g.attributes.normal) g.computeVertexNormals();
  keep.setAttribute('position', take('position', 3));
  keep.setAttribute('normal', take('normal', 3));
  keep.setAttribute('uv', take('uv', 2));
  if (g.attributes.color) keep.setAttribute('color', take('color', 3));
  keep.setIndex(g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i));
  keep.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
  if (!fine) return keep;
  // only parts with long edges are cut
  const p = keep.attributes.position,
    ix = keep.index;
  let long = 0;
  for (let i = 0; i < ix.count; i++) {
    const u = ix.getX(i),
      v = ix.getX(i % 3 === 2 ? i - 2 : i + 1);
    long = Math.max(long, Math.hypot(p.getX(u) - p.getX(v), p.getY(u) - p.getY(v), p.getZ(u) - p.getZ(v)));
  }
  if (long <= fine) return keep;
  const r = split(keep.toNonIndexed(), fine);
  return joined(r);
}
/** Give equal corners one number. */
function joined(g: THREE.BufferGeometry) {
  const names = Object.keys(g.attributes),
    n = g.attributes.position.count,
    known = new Map<string, number>(),
    index: number[] = [],
    pick: number[] = [];
  for (let i = 0; i < n; i++) {
    let k = '';
    for (const a of names) {
      const q = g.attributes[a];
      for (let c = 0; c < q.itemSize; c++) k += Math.round(q.getComponent(i, c) * 5000) + ',';
    }
    let v = known.get(k);
    if (v === undefined) {
      known.set(k, (v = pick.length));
      pick.push(i);
    }
    index.push(v);
  }
  const r = new THREE.BufferGeometry();
  for (const a of names) {
    const q = g.attributes[a],
      out = new Float32Array(pick.length * q.itemSize);
    pick.forEach((i, j) => {
      for (let c = 0; c < q.itemSize; c++) out[j * q.itemSize + c] = q.getComponent(i, c);
    });
    r.setAttribute(a, new THREE.BufferAttribute(out, q.itemSize));
  }
  r.setIndex(index);
  return r;
}

/**
 * Merge everything below `root` in place; `flatten` ignores the dyn flags (for parked copies); `fine`: longest triangle
 * edge of solid parts, m.
 */
export function mergeStatic(root: THREE.Object3D, flatten = false, fine = 0) {
  root.updateMatrixWorld(true);
  const visit = (anchor: THREE.Object3D) => {
    const inv = anchor.matrixWorld.clone().invert(),
      groups = new Map<string, THREE.Mesh[]>(),
      nested: THREE.Object3D[] = [];
    const walk = (o: THREE.Object3D) => {
      for (const c of o.children) {
        if (c.userData.dyn && !flatten) {
          nested.push(c);
          continue;
        }
        if (plain(c) && c.visible) {
          const mat = c.material as THREE.Material,
            k = [mat.uuid, c.castShadow, c.receiveShadow, c.renderOrder, !!c.geometry.attributes.color].join();
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(c);
        }
        walk(c);
      }
    };
    walk(anchor);
    for (const list of groups.values()) {
      const cut = fine && !(list[0].material as THREE.Material).transparent ? fine : 0;
      if (list.length < 2 && !flatten && !cut) continue;
      const a = list[0],
        m = new THREE.Mesh(mergeGeometries(list.map((x) => bake(x, inv, cut))), a.material);
      m.castShadow = a.castShadow;
      m.receiveShadow = a.receiveShadow;
      m.renderOrder = a.renderOrder;
      m.name = list.map((x) => x.name).find(Boolean) ?? '';
      for (const x of list) {
        // keep the node if it still carries children
        if (x.children.length) {
          x.geometry = new THREE.BufferGeometry();
          x.visible = true;
          x.layers.disableAll();
        } else x.removeFromParent();
      }
      anchor.add(m);
    }
    nested.forEach(visit);
  };
  visit(root);
}

/** One-off flattened copy for scenery use: a handful of meshes, no moving parts. */
export function staticCopy(src: THREE.Object3D) {
  const c = src.clone(true),
    drop: THREE.Object3D[] = [];
  c.position.set(0, 0, 0);
  c.quaternion.identity();
  c.traverse((o) => {
    if ((o as THREE.Sprite).isSprite || (o as THREE.Light).isLight) drop.push(o);
  });
  drop.forEach((o) => o.removeFromParent());
  mergeStatic(c, true);
  return c;
}
