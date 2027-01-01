// Turns detailed vehicle models into one pack for the simulator: three levels of detail each, sharing one set of textures.
//   node tools/bake_vehicles.mjs <cache-dir>
// Models: Mint (https://mint.gg/free-3d-models), CC0. The list is in tools/vehicles.json; needs python3 with Pillow for the textures.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { MeshoptSimplifier } from '../node_modules/three/examples/jsm/libs/meshopt_simplifier.module.js';
import { encodeToKTX2 } from 'ktx2-encoder';

const CACHE = process.argv[2],
  PYTHON = process.env.PYTHON ?? 'python3',
  LIST = JSON.parse(readFileSync(new URL('./vehicles.json', import.meta.url), 'utf8')),
  OUT = new URL('../public/vehicles/', import.meta.url).pathname,
  COLS = 8,
  ROWS = 4;
mkdirSync(CACHE, { recursive: true });
mkdirSync(OUT, { recursive: true });
await MeshoptSimplifier.ready;

const index = {},
  chunks = [];
let at = 0;
const push = (a) => {
  const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength),
    pad = (4 - (b.length % 4)) % 4,
    o = at;
  chunks.push(b, Buffer.alloc(pad));
  at += b.length + pad;
  return o;
};
for (const [cell, [name, v]] of Object.entries(LIST).entries()) {
  const file = join(CACHE, `${v.model}.glb`);
  if (!existsSync(file) || statSync(file).size < 1000)
    execFileSync('curl', [
      '-sL',
      '-f',
      '-A',
      'scenery-tool/1.0',
      '-o',
      file,
      `https://mint.gg/free-3d-models/download/${v.model}`,
    ]);
  const d = readFileSync(file),
    n = d.readUInt32LE(12),
    j = JSON.parse(d.subarray(20, 20 + n).toString()),
    bin = d.subarray(28 + n),
    view = (i) => {
      const b = j.bufferViews[i];
      return bin.subarray(b.byteOffset ?? 0, (b.byteOffset ?? 0) + b.byteLength);
    },
    read = (i) => {
      const a = j.accessors[i],
        q = view(a.bufferView),
        T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType],
        c = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
      return new T(
        q.buffer.slice(
          q.byteOffset + (a.byteOffset ?? 0),
          q.byteOffset + (a.byteOffset ?? 0) + a.count * c * T.BYTES_PER_ELEMENT,
        ),
      );
    },
    prim = j.meshes[0].primitives[0],
    P = read(prim.attributes.POSITION),
    N = read(prim.attributes.NORMAL),
    U = read(prim.attributes.TEXCOORD_0),
    I = Uint32Array.from(read(prim.indices)),
    mat = j.materials[0],
    image = (t) => view(j.images[j.textures[t.index].source].bufferView);
  writeFileSync(join(CACHE, `${name}_d.jpg`), image(mat.pbrMetallicRoughness.baseColorTexture));
  writeFileSync(join(CACHE, `${name}_r.jpg`), image(mat.pbrMetallicRoughness.metallicRoughnessTexture));
  writeFileSync(join(CACHE, `${name}_n.jpg`), image(mat.normalTexture));
  // real size, standing on the ground, front at -z
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9],
    count = P.length / 3;
  for (let i = 0; i < count; i++) {
    for (const A of [P, N]) {
      const [x, y, z] = A.subarray(i * 3, i * 3 + 3);
      A.set([-x, y, -z], i * 3);
    }
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], P[i * 3 + k]);
      hi[k] = Math.max(hi[k], P[i * 3 + k]);
    }
  }
  const all = v.length / (hi[2] - lo[2]),
    s = [v.width ? v.width / (hi[0] - lo[0]) : all, v.height ? v.height / (hi[1] - lo[1]) : all, all];
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      P[i * 3 + k] = (P[i * 3 + k] - (k === 1 ? lo[1] : (lo[k] + hi[k]) / 2)) * s[k];
      N[i * 3 + k] /= s[k];
    }
    const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
    for (let k = 0; k < 3; k++) N[i * 3 + k] /= l;
  }
  // rims and tyres of ordinary cars keep their colour when the car is painted: their triangles on the picture
  const rims = [];
  if (v.painted) {
    const down = [[], []];
    for (let i = 0; i < count; i++) if (P[i * 3 + 1] < 0.03) down[P[i * 3 + 2] < 0 ? 0 : 1].push(P[i * 3 + 2]);
    const axles = down.map((z) => z.reduce((a, b) => a + b, 0) / z.length),
      // a little inside the tyre's edge, where the wheel arch begins
      R = v.painted;
    for (let t = 0; t < I.length; t += 3) {
      const c = [0, 1, 2].map((k) => I[t + k]);
      if (c.every((k) => axles.some((z) => Math.hypot(P[k * 3 + 2] - z, P[k * 3 + 1] - R) < R * 1.04)))
        rims.push(c.flatMap((k) => [+U[k * 2].toFixed(4), +U[k * 2 + 1].toFixed(4)]));
    }
    console.log(
      name,
      'axles',
      axles.map((z) => z.toFixed(2)),
      'wheel triangles',
      rims.length,
    );
  }
  writeFileSync(join(CACHE, `${name}_rims.json`), JSON.stringify(rims));
  const A = new Float32Array(count * 5);
  for (let i = 0; i < count; i++) A.set([N[i * 3], N[i * 3 + 1], N[i * 3 + 2], U[i * 2], U[i * 2 + 1]], i * 5);
  const thin = (from, tris, err, flags = []) =>
    MeshoptSimplifier.simplifyWithAttributes(
      from,
      P,
      3,
      A,
      5,
      [0.25, 0.25, 0.25, 1.2, 1.2],
      null,
      tris * 3,
      err,
      flags,
    )[0];
  const l0 = thin(I, 4200, 0.03),
    l1 = thin(l0, 1100, 0.1, ['Permissive', 'Prune']);
  // far away only the outline and the colours count
  const [l2] = MeshoptSimplifier.simplifySloppy(l1, P, 3, null, 260 * 3, 0.2);
  // corners in use, renumbered
  const map = new Map(),
    order = [];
  const ix = [l0, l1, l2].map((l) =>
    Uint16Array.from(l, (k) => {
      let m = map.get(k);
      if (m === undefined) {
        map.set(k, (m = order.length));
        order.push(k);
      }
      return m;
    }),
  );
  const m = order.length,
    p = new Int16Array(m * 4),
    q = new Int8Array(m * 4),
    u = new Uint16Array(m * 2),
    big = Math.max(...[0, 1, 2].map((k) => (hi[k] - lo[k]) * s[k]));
  const cx = cell % COLS,
    cy = Math.floor(cell / COLS);
  order.forEach((k, i) => {
    for (let c = 0; c < 3; c++) {
      p[i * 4 + c] = Math.round((P[k * 3 + c] / big) * 32767);
      q[i * 4 + c] = Math.round(N[k * 3 + c] * 127);
    }
    // a little inside its cell, so that neighbours do not shine through
    const e = 5 / 512,
      f = (t) => e + (1 - 2 * e) * (((t % 1) + 1) % 1 || (t === 1 ? 1 : 0));
    u[i * 2] = Math.round(((cx + f(U[k * 2])) / COLS) * 65535);
    u[i * 2 + 1] = Math.round(((cy + f(U[k * 2 + 1])) / ROWS) * 65535);
  });
  index[name] = {
    n: m,
    scale: big,
    size: [(hi[0] - lo[0]) * s[0], (hi[1] - lo[1]) * s[1], v.length].map((x) => +x.toFixed(2)),
    p: push(p),
    q: push(q),
    u: push(u),
    lod: ix.map((l) => [push(l), l.length]),
  };
  console.log(name, m, 'corners', ix.map((l) => l.length / 3).join(' / '), 'triangles', index[name].size.join(' x '));
}
writeFileSync(join(OUT, 'kit.bin'), deflateSync(Buffer.concat(chunks), { level: 9 }));
writeFileSync(join(OUT, 'kit.json'), JSON.stringify(index));

// one sheet for colours, one for the fine relief, one for roughness and metal
execFileSync(
  PYTHON,
  [
    '-c',
    `
import sys, json
from PIL import Image, ImageDraw
cache, cols, rows, names = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4].split(',')
for kind, size in (('d', 512), ('n', 256), ('r', 256)):
    sheet = Image.new('RGB', (cols * size, rows * size), (128, 128, 255) if kind == 'n' else (110, 110, 110))
    for i, n in enumerate(names):
        pad = max(1, round(5 / 512 * size)); inner = size - 2 * pad
        im = Image.open(f'{cache}/{n}_{kind}.jpg').convert('RGB')
        if kind == 'r':
            # red: where a colour may go on
            mask = Image.new('L', im.size, 255); d = ImageDraw.Draw(mask)
            for t in json.load(open(f'{cache}/{n}_rims.json')):
                d.polygon([(t[k] * im.width, t[k + 1] * im.height) for k in (0, 2, 4)], fill=0, outline=0, width=6)
            im = Image.merge('RGB', (mask, *im.split()[1:]))
        cell = im.resize((size, size), Image.LANCZOS)
        cell.paste(im.resize((inner, inner), Image.LANCZOS), (pad, pad))
        sheet.paste(cell, ((i % cols) * size, (i // cols) * size))
    sheet.save(f'{cache}/sheet_{kind}.png')
`,
    CACHE,
    String(COLS),
    String(ROWS),
    Object.keys(LIST).join(','),
  ],
  { stdio: 'inherit' },
);
const decode = (png) => {
  const raw = execFileSync(
    PYTHON,
    [
      '-c',
      `import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert('RGBA')\nsys.stdout.buffer.write(im.width.to_bytes(4,'little')+im.height.to_bytes(4,'little')+im.tobytes())`,
      png,
    ],
    { maxBuffer: 1 << 28 },
  );
  return { width: raw.readUInt32LE(0), height: raw.readUInt32LE(4), data: new Uint8Array(raw.subarray(8)) };
};
for (const kind of ['d', 'n', 'r']) {
  const out = await encodeToKTX2(new Uint8Array(readFileSync(join(CACHE, `sheet_${kind}.png`))), {
    isUASTC: kind === 'n',
    enableRDO: kind === 'n',
    rdoQualityLevel: 2,
    qualityLevel: 190,
    compressionLevel: 2,
    generateMipmap: true,
    isPerceptual: kind === 'd',
    isSetKTX2SRGBTransferFunc: kind === 'd',
    isNormalMap: kind === 'n',
    needSupercompression: true,
    imageDecoder: async () => decode(join(CACHE, `sheet_${kind}.png`)),
  });
  writeFileSync(join(OUT, `kit_${kind}.ktx2`), out);
  console.log(kind, (out.length / 1e6).toFixed(2), 'MB');
}
