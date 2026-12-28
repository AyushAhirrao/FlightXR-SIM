// Compress images to KTX2 (Basis ETC1S): they stay compressed in GPU memory, which saves memory, bandwidth and heat on
// standalone headsets. Usage: node tools/encode_ktx2.mjs <in.png> <out.ktx2> [quality 1-255] [crop] [size]
//                         or: node tools/encode_ktx2.mjs <cache-dir>   (all baked terrain tiles)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { encodeToKTX2 } from 'ktx2-encoder';

// optional crop "x0,y0,x1,y1" and size "WxH": the encoder accepts at most 12 megapixels
const PY = `import sys, struct
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
im = Image.open(sys.argv[1]).convert('RGBA')
if sys.argv[2]: im = im.crop(tuple(map(int, sys.argv[2].split(','))))
if sys.argv[3]: im = im.resize(tuple(map(int, sys.argv[3].split('x'))), Image.LANCZOS)
sys.stdout.buffer.write(struct.pack('<II', *im.size) + im.tobytes())`;
export async function encode(src, dst, quality = 160, crop = '', size = '') {
  const raw = execFileSync('python3', ['-c', PY, src, crop, size], { maxBuffer: 1 << 30 });
  const width = raw.readUInt32LE(0),
    height = raw.readUInt32LE(4);
  const out = await encodeToKTX2(new Uint8Array([0]), {
    isUASTC: false,
    qualityLevel: quality,
    compressionLevel: 2,
    generateMipmap: true,
    isPerceptual: true,
    isSetKTX2SRGBTransferFunc: true,
    enableDebug: false,
    imageDecoder: async () => ({
      width,
      height,
      data: new Uint8Array(raw.buffer, raw.byteOffset + 8, width * height * 4),
    }),
  });
  writeFileSync(dst, out);
  return out.length;
}

const [a, b, q, crop, size] = process.argv.slice(2);
if (b) console.log(b, ((await encode(a, b, +(q ?? 160), crop, size)) / 1e6).toFixed(2), 'MB');
else {
  const from = join(a, 'tiles'),
    to = 'public/scenery/ksba/tiles';
  mkdirSync(to, { recursive: true });
  let n = 0,
    sum = 0;
  for (const f of readdirSync(from).filter((x) => /^\d+_\d+\.png$/.test(x))) {
    const dst = join(to, basename(f, '.png') + '.ktx2');
    if (existsSync(dst)) continue;
    sum += await encode(join(from, f), dst, 128);
    n++;
  }
  console.log(n, 'tiles', (sum / 1e6).toFixed(1), 'MB');
}
