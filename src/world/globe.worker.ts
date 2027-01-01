// Background thread of the endless map: fetches one square of the earth (satellite picture and heights), and returns a finished
// mesh. The picture stays smooth because nothing of this happens on the main thread.
export interface Ask {
  id: number;
  /** web map square */
  z: number;
  x: number;
  y: number;
  /** region frame: origin, metres per degree, heading of -z */
  lat: number;
  lon: number;
  mlat: number;
  mlon: number;
  hdg: number;
  /** cells along one side */
  n: number;
}
export interface Answer {
  id: number;
  ok: boolean;
  image?: ImageBitmap;
  position?: Float32Array;
  normal?: Int8Array;
  uv?: Float32Array;
  /** heights, (n + 1) squared, west to east, north to south */
  h?: Float32Array;
  /** corner the positions are relative to */
  cx?: number;
  cz?: number;
}
const PHOTO = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g',
  HEIGHT = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const R2D = 180 / Math.PI;

async function get(url: string, tries = 2): Promise<Blob> {
  for (let k = 0; ; k++) {
    const stop = new AbortController(),
      timer = setTimeout(() => stop.abort(), 12000);
    try {
      const r = await fetch(url, { signal: stop.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.blob();
    } catch (e) {
      if (k >= tries) throw e;
      await new Promise((r) => setTimeout(r, 700 * (k + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
}
/** Heights of one square, 256 x 256. Kept for a while: four picture squares share one of them. */
const known = new Map<string, Promise<Float32Array>>();
let pad: OffscreenCanvasRenderingContext2D;
function heights(z: number, x: number, y: number): Promise<Float32Array> {
  const k = `${z}/${x}/${y}`;
  let p = known.get(k);
  if (!p) {
    p = (async () => {
      const b = await createImageBitmap(await get(`${HEIGHT}/${k}.png`), {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
      });
      pad ??= new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true });
      pad.globalCompositeOperation = 'copy';
      pad.drawImage(b, 0, 0);
      b.close();
      const d = pad.getImageData(0, 0, 256, 256).data,
        h = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
      return h;
    })();
    p.catch(() => known.delete(k));
    known.set(k, p);
    if (known.size > 40) known.delete(known.keys().next().value);
  }
  return p;
}

async function make(q: Ask): Promise<[Answer, Transferable[]]> {
  // one step coarser heights are enough, and need a quarter of the downloads
  const up = q.z > 9 ? 1 : 0,
    [hs, photo] = await Promise.all([
      heights(q.z - up, q.x >> up, q.y >> up),
      get(`${PHOTO}/${q.z}/${q.y}/${q.x}.jpg`),
    ]),
    image = await createImageBitmap(photo, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }),
    n = q.n,
    w = n + 1,
    size = 2 ** q.z,
    span = up ? 128 : 256,
    ox = up ? (q.x & 1) * 128 : 0,
    oy = up ? (q.y & 1) * 128 : 0,
    c = Math.cos(q.hdg),
    s = Math.sin(q.hdg),
    rim = 4 * n,
    P = new Float32Array((w * w + rim) * 3),
    N = new Int8Array((w * w + rim) * 4),
    U = new Float32Array((w * w + rim) * 2),
    H = new Float32Array(w * w),
    X = new Float64Array(w * w),
    Z = new Float64Array(w * w);
  const sample = (u: number, v: number) => {
    const x = Math.min(254.999, Math.max(0, u - 0.5)),
      y = Math.min(254.999, Math.max(0, v - 0.5)),
      i = x | 0,
      j = y | 0,
      fx = x - i,
      fy = y - j,
      k = j * 256 + i;
    return (hs[k] * (1 - fx) + hs[k + 1] * fx) * (1 - fy) + (hs[k + 256] * (1 - fx) + hs[k + 257] * fx) * fy;
  };
  for (let j = 0; j < w; j++) {
    const ty = (q.y + j / n) / size,
      lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * ty))) * R2D;
    for (let i = 0; i < w; i++) {
      const lon = ((q.x + i / n) / size) * 360 - 180,
        e = (lon - q.lon) * q.mlon,
        o = (lat - q.lat) * q.mlat,
        k = j * w + i;
      X[k] = e * c - o * s;
      Z[k] = -(e * s + o * c);
      H[k] = Math.max(0, sample(ox + (i / n) * span, oy + (j / n) * span));
    }
  }
  // the height data has little bumps in the open sea: what is low and has water on nearly all sides is water
  for (let round = 0; round < 2; round++) {
    const was = H.slice();
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        if (was[k] <= 0) continue;
        let sea = 0,
          all = 0;
        for (let b = Math.max(0, j - 1); b <= Math.min(n, j + 1); b++)
          for (let a = Math.max(0, i - 1); a <= Math.min(n, i + 1); a++) {
            all++;
            if (was[b * w + a] <= 0) sea++;
          }
        if (sea / (all - 1) >= (was[k] < 60 ? 0.6 : 0.85)) H[k] = 0;
      }
  }
  const cx = X[0],
    cz = Z[0];
  for (let j = 0; j < w; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i,
        a = j * w + Math.max(0, i - 1),
        b = j * w + Math.min(n, i + 1),
        t = Math.max(0, j - 1) * w + i,
        d = Math.min(n, j + 1) * w + i;
      // two edges of the surface, and the direction across both
      const ux = X[b] - X[a],
        uy = H[b] - H[a],
        uz = Z[b] - Z[a],
        vx = X[d] - X[t],
        vy = H[d] - H[t],
        vz = Z[d] - Z[t];
      let nx = vy * uz - vz * uy,
        ny = vz * ux - vx * uz,
        nz = vx * uy - vy * ux;
      const l = Math.hypot(nx, ny, nz) * (ny < 0 ? -1 : 1) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      P.set([X[k] - cx, H[k], Z[k] - cz], k * 3);
      N.set([nx * 127, ny * 127, nz * 127], k * 4);
      U.set([i / n, j / n], k * 2);
    }
  // a curtain around the edge hides the gaps towards coarser neighbours
  const drop = 30 + 1500 / 2 ** (q.z - 8);
  let m = w * w;
  for (const at of [
    (i: number) => i,
    (i: number) => i * w + n,
    (i: number) => n * w + n - i,
    (i: number) => (n - i) * w,
  ])
    for (let i = 0; i < n; i++, m++) {
      const k = at(i);
      P.set([P[k * 3], P[k * 3 + 1] - drop, P[k * 3 + 2]], m * 3);
      N.set(N.subarray(k * 4, k * 4 + 4), m * 4);
      U.set(U.subarray(k * 2, k * 2 + 2), m * 2);
    }
  return [
    { id: q.id, ok: true, image, position: P, normal: N, uv: U, h: H, cx, cz },
    [image, P.buffer, N.buffer, U.buffer, H.buffer],
  ];
}

self.onmessage = (e: MessageEvent<Ask>) => {
  make(e.data).then(
    ([a, move]) => (self as unknown as Worker).postMessage(a, move),
    () => (self as unknown as Worker).postMessage({ id: e.data.id, ok: false } satisfies Answer),
  );
};
