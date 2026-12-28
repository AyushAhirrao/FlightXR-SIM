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

function bake(m: THREE.Mesh, inv: THREE.Matrix4) {
  let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
  const keep = new THREE.BufferGeometry(),
    n = g.attributes.position.count;
  keep.setAttribute('position', new THREE.BufferAttribute(new Float32Array(g.attributes.position.array), 3));
  if (!g.attributes.normal) g.computeVertexNormals();
  keep.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(g.attributes.normal.array), 3));
  keep.setAttribute(
    'uv',
    new THREE.BufferAttribute(g.attributes.uv ? new Float32Array(g.attributes.uv.array) : new Float32Array(n * 2), 2),
  );
  if (g.attributes.color)
    keep.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.color.array), 3));
  g = keep.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
  return g;
}

/** Merge everything below `root` in place; `flatten` ignores the dyn flags (for parked copies). */
export function mergeStatic(root: THREE.Object3D, flatten = false) {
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
      if (list.length < 2 && !flatten) continue;
      const a = list[0],
        m = new THREE.Mesh(mergeGeometries(list.map((x) => bake(x, inv))), a.material);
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
