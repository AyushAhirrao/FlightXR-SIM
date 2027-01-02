import * as THREE from 'three';
import { frame } from '../sim/places';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

const BASE = import.meta.env?.BASE_URL ?? './';
export const url = (p: string) => BASE + p;

/** Standalone headsets get half-resolution ground textures to stay inside GPU memory. */
export const LOW_MEMORY = typeof navigator !== 'undefined' && /OculusBrowser|Quest|Android/i.test(navigator.userAgent);

/** Sharpness of slanted textures; every step costs a headset several samples per pixel. The ground is seen at a slant all the time. */
const limited = (a: number) => (LOW_MEMORY ? Math.min(a, a >= 16 ? 8 : 4) : a);

/** Size of everything under public/, filled in by vite.config.ts. */
declare const __ASSET_BYTES__: Record<string, number>;
const SIZES: Record<string, number> = typeof __ASSET_BYTES__ === 'undefined' ? { shared: 1 } : __ASSET_BYTES__;
/** Folder of the region being flown in. */
export const sceneryDir = () => `scenery/${frame.region}/`;
const total = () => SIZES.shared + (SIZES[frame.region] ?? 0);
let got = 0;
let listener: (loaded: number, total: number) => void = () => {};
export const onProgress = (fn: (loaded: number, total: number) => void) => (listener = fn);

/** Start counting again, for the loading screen of another region. */
export function restartProgress(fn: typeof listener) {
  got = 0;
  listener = fn;
}
/** Textures made while this is set belong to one region and are freed with it. */
export const made: { bag: Set<THREE.Texture> | null } = { bag: null };

const STALL = 20000,
  TRIES = 3;
/** Download with byte-level progress. A connection that goes quiet is dropped and tried again. */
export async function buffer(path: string, count = true): Promise<ArrayBuffer> {
  for (let k = 1; ; k++) {
    const before = got;
    try {
      return await once(path, count);
    } catch (e) {
      if (count) got = Math.min(got, before);
      if (k >= TRIES || (e as { final?: boolean }).final) throw e;
      await new Promise((r) => setTimeout(r, 600 * k));
    }
  }
}
async function once(path: string, count: boolean): Promise<ArrayBuffer> {
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), STALL);
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(), STALL);
  };
  try {
    const r = await fetch(url(path), { signal: stop.signal });
    // missing files do not appear by asking again
    if (!r.ok) throw Object.assign(new Error(`${path}: HTTP ${r.status}`), { final: r.status < 500 });
    const reader = r.body.getReader(),
      parts: Uint8Array[] = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      alive();
      parts.push(value);
      n += value.length;
      if (!count) continue;
      got += value.length;
      listener(Math.min(got, total()), total());
    }
    const out = new Uint8Array(n);
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out.buffer;
  } finally {
    clearTimeout(timer);
  }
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
  t.anisotropy = limited(aniso);
  t.needsUpdate = true;
  made.bag?.add(t);
  return t;
}

let ktx: KTX2Loader;
/** Must run once, before any compressed texture is requested. */
export function initTextures(renderer: THREE.WebGLRenderer) {
  ktx = new KTX2Loader()
    .setTranscoderPath(url('basis/'))
    .setWorkerLimit(LOW_MEMORY ? 2 : 4)
    .detectSupport(renderer);
}
/** GPU-compressed texture with its own mipmaps: a quarter of the memory of an image, and nothing to decode on upload. */
export async function compressed(path: string, o: { aniso?: number; count?: boolean } = {}): Promise<THREE.Texture> {
  const data = await buffer(path, o.count ?? true);
  const t = await new Promise<THREE.Texture>((ok, fail) => ktx.parse(data, ok, fail));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = limited(o.aniso ?? 8);
  made.bag?.add(t);
  return t;
}
