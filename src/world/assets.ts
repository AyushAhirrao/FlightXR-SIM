import * as THREE from 'three';

const BASE = import.meta.env?.BASE_URL ?? './';
export const url = (p: string) => BASE + p;

/** Standalone headsets get half-resolution ground textures to stay inside GPU memory. */
export const LOW_MEMORY = typeof navigator !== 'undefined' && /OculusBrowser|Quest|Android/i.test(navigator.userAgent);

/** Size of everything under public/, filled in by vite.config.ts. */
declare const __ASSET_BYTES__: number;
const TOTAL = typeof __ASSET_BYTES__ === 'undefined' ? 1 : __ASSET_BYTES__;
let got = 0;
let listener: (loaded: number, total: number) => void = () => {};
export const onProgress = (fn: (loaded: number, total: number) => void) => (listener = fn);

/** Download with byte-level progress. */
export async function buffer(path: string): Promise<ArrayBuffer> {
  const r = await fetch(url(path));
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  const reader = r.body.getReader(),
    parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    got += value.length;
    listener(Math.min(got, TOTAL), TOTAL);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out.buffer;
}
export const json = async <T>(path: string): Promise<T> => JSON.parse(new TextDecoder().decode(await buffer(path)));

export interface TexOptions {
  srgb?: boolean;
  repeat?: boolean;
  maxSize?: number;
  aniso?: number;
}
/** Load an image off the main thread. Textures are not flipped: v = 0 is the top row. */
export async function texture(path: string, o: TexOptions = {}): Promise<THREE.Texture> {
  const { srgb = true, repeat = false, maxSize = 0, aniso = 8 } = o;
  const blob = new Blob([await buffer(path)]);
  const opt: ImageBitmapOptions = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
  let bmp = await createImageBitmap(blob, opt);
  if (maxSize && Math.max(bmp.width, bmp.height) > maxSize) {
    const k = maxSize / Math.max(bmp.width, bmp.height);
    const small = await createImageBitmap(bmp, {
      ...opt,
      resizeWidth: Math.round(bmp.width * k),
      resizeHeight: Math.round(bmp.height * k),
      resizeQuality: 'high',
    });
    bmp.close();
    bmp = small;
  }
  const t = new THREE.Texture(bmp);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}
