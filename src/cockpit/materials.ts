// Cabin materials: scanned CC0 textures (Poly Haven) plus a procedural fine grain for moulded plastic.
import * as THREE from 'three';
import { texture } from '../world/assets';

function grain(seed: number, size = 256) {
  const d = new Uint8Array(size * size * 4),
    h = new Float32Array(size * size);
  let a = seed;
  const rnd = () => (a = (a * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < h.length; i++) h[i] = rnd();
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  const sm = (x: number, y: number) => (at(x, y) * 2 + at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) / 6;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const n = new THREE.Vector3(
          (sm(x - 1, y) - sm(x + 1, y)) * 1.1,
          (sm(x, y - 1) - sm(x, y + 1)) * 1.1,
          1,
        ).normalize(),
        k = (y * size + x) * 4;
      d.set([n.x * 127 + 128, n.y * 127 + 128, n.z * 127 + 128, 255], k);
    }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Rounded-edge segments by part size: a 5 mm switch does not need the edge of a seat cushion. */
export const detail = (w: number, h: number, d: number) => {
  const m = Math.max(w, h, d);
  return m > 0.25 ? 3 : m > 0.05 ? 2 : 1;
};

/** World-size box projection for UVs, so textures keep their real scale on every part. */
export function boxUV(g: THREE.BufferGeometry, scale: number) {
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position,
    n = g.attributes.normal,
    uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)),
      ay = Math.abs(n.getY(i)),
      az = Math.abs(n.getZ(i));
    const [u, v] =
      ax > ay && ax > az ? [p.getZ(i), p.getY(i)] : ay > az ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)];
    uv.set([u * scale, v * scale], i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export async function loadMaterials() {
  const t = (n: string, srgb: boolean) => texture(`textures/${n}.webp`, { srgb, repeat: true });
  const [ld, ln, lr, cn, vd, vn, vr] = await Promise.all([
    t('leather_d', true),
    t('leather_n', false),
    t('leather_r', false),
    t('carpet_n', false),
    t('vinyl_d', true),
    t('vinyl_n', false),
    t('vinyl_r', false),
  ]);
  const g = grain(7);
  // env intensity is low inside: the roof hides most of the sky
  const std = (o: THREE.MeshStandardMaterialParameters) =>
    new THREE.MeshStandardMaterial({ envMapIntensity: 0.85, ...o });
  const plastic = (color: number, roughness = 0.6, n = 0.5) =>
    std({ color, roughness, normalMap: g, normalScale: new THREE.Vector2(n, n) });
  return {
    grain: g,
    vinylMap: vd,
    vinylNormal: vn,
    plastic,
    black: plastic(0x0d0d0e, 0.5),
    blackMatt: plastic(0x0b0b0c, 0.85, 0.9),
    gloss: std({ color: 0x0a0a0b, roughness: 0.22, envMapIntensity: 1 }),
    seat: std({ map: ld, normalMap: ln, roughnessMap: lr, color: 0x77726a }),
    seatDark: std({ map: ld, normalMap: ln, roughnessMap: lr, color: 0x35332f }),
    pad: std({ normalMap: vn, roughnessMap: vr, color: 0x1b1b1d, normalScale: new THREE.Vector2(1.4, 1.4) }),
    carpet: std({ normalMap: cn, color: 0x2c2d30, roughness: 1 }),
    chrome: std({ color: 0xd8dade, metalness: 1, roughness: 0.16, envMapIntensity: 1 }),
    steel: std({ color: 0x9b9ea3, metalness: 0.9, roughness: 0.36, envMapIntensity: 0.95 }),
    red: std({ color: 0xb20d0a, roughness: 0.32, envMapIntensity: 0.9 }),
    white: std({ color: 0xd9d7d0, roughness: 0.45 }),
    fabric: std({ color: 0x23252a, roughness: 0.95, normalMap: cn }),
  };
}
export type CabinMaterials = Awaited<ReturnType<typeof loadMaterials>>;
