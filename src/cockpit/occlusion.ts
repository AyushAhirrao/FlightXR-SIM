// Soft shadows in corners, gaps and under knobs. How much of its surroundings each point of a cockpit can see is worked out
// once by tools/bake_ao.mjs and stored as one byte per vertex; the shader only multiplies. If a cockpit has changed since,
// the numbers do not fit any more and are left out.
import * as THREE from 'three';
import { buffer } from '../world/assets';
import type { CraftId } from '../sim/route';

/** Solid parts of a cockpit in a fixed order. */
export function solids(root: THREE.Object3D) {
  const out: THREE.Mesh[] = [];
  const walk = (o: THREE.Object3D) => {
    // tablet, copilot, hands and messages come and go: they are not part of the cockpit
    if (o.userData.guest) return;
    const m = o as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean },
      t = m.material as THREE.MeshStandardMaterial;
    if (
      m.isMesh &&
      !m.isInstancedMesh &&
      !m.isSkinnedMesh &&
      t?.isMeshStandardMaterial &&
      !t.transparent &&
      m.geometry.attributes.position
    )
      out.push(m);
    o.children.forEach(walk);
  };
  walk(root);
  return out;
}

let patched = false;
/** Must run before the first cockpit is drawn. Missing data reads as zero: nothing is darkened. */
export function occlusionShader() {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk as Record<string, string>,
    open = '#if defined( STANDARD ) && ! defined( LEAN_MATT ) && ! defined( LEAN_GROUND )\n';
  C.uv_pars_vertex += `\n${open}attribute float occ; varying float vOcc;\n#endif\n`;
  C.uv_vertex += `\n${open}vOcc = occ;\n#endif\n`;
  C.uv_pars_fragment += `\n${open}varying float vOcc;\n#endif\n`;
  C.aomap_fragment += `\n${open}
    reflectedLight.indirectDiffuse *= 1.0 - vOcc;
    reflectedLight.indirectSpecular *= 1.0 - vOcc * 0.9;
    reflectedLight.directDiffuse *= 1.0 - vOcc * 0.25;
  #endif\n`;
}

export async function occlude(kind: CraftId, root: THREE.Object3D) {
  const list = solids(root);
  try {
    const d = new Uint8Array(await buffer(`ao/${kind}.bin`, false)),
      n = new DataView(d.buffer).getUint32(0, true),
      total = list.reduce((s, m) => s + m.geometry.attributes.position.count, 0);
    if (n !== total || d.length !== total + 4)
      return console.warn(`stored shadows do not fit the ${kind} cockpit`, n, total);
    let at = 4;
    for (const m of list) {
      const c = m.geometry.attributes.position.count;
      const o = d.subarray(at, at + c);
      // dials lie deep in their rings, but have to stay readable
      if ((m.material as THREE.MeshStandardMaterial).emissiveMap) o.forEach((v, i) => (o[i] = v * 0.3));
      m.geometry.setAttribute('occ', new THREE.BufferAttribute(o, 1, true));
      at += c;
    }
  } catch (e) {
    console.warn('stored shadows', kind, e);
  }
}
