import * as THREE from 'three';

const BASE = import.meta.env?.BASE_URL ?? './';
export const url = (p: string) => BASE + p;

/** Standalone headsets get half-resolution ground textures to stay inside GPU memory. */
export const LOW_MEMORY = typeof navigator !== 'undefined' && /OculusBrowser|Quest|Android/i.test(navigator.userAgent);

let total = 0,
  done = 0;
let listener: (f: number) => void = () => {};
export const onProgress = (fn: (f: number) => void) => (listener = fn);
function track<T>(p: Promise<T>): Promise<T> {
  total++;
  return p.then((v) => {
    done++;
    listener(done / total);
    return v;
  });
}

async function get(path: string) {
  const r = await fetch(url(path));
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r;
}

export interface TexOptions {
  srgb?: boolean;
  repeat?: boolean;
  maxSize?: number;
  aniso?: number;
}
/** Load an image off the main thread. Textures are not flipped: v = 0 is the top row. */
export function texture(path: string, o: TexOptions = {}): Promise<THREE.Texture> {
  const { srgb = true, repeat = false, maxSize = 0, aniso = 8 } = o;
  return track(
    (async () => {
      const blob = await (await get(path)).blob();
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
    })(),
  );
}
export const buffer = (path: string) => track(get(path).then((r) => r.arrayBuffer()));
export const json = <T>(path: string): Promise<T> => track(get(path).then((r) => r.json()));
