// The sound bank: one download holding every recording, cut and decoded in the browser.
import { url } from '../world/assets';

interface Entry {
  at: number;
  n: number;
  loop?: boolean;
  /** engine speed at which a loop was recorded */
  base?: number;
}
export type Bank = Map<string, { buf: AudioBuffer; base: number }>;

/** Make a recording repeat without a click: its end is blended into its start. */
function seamless(ctx: BaseAudioContext, b: AudioBuffer) {
  const r = b.sampleRate,
    edge = Math.round(0.06 * r), // silence and ringing added by the encoder
    fade = Math.round(Math.min(0.7, b.duration * 0.15) * r),
    x = b.getChannelData(0),
    n = x.length - 2 * edge - fade,
    out = ctx.createBuffer(1, n, r),
    y = out.getChannelData(0);
  for (let i = 0; i < n; i++) y[i] = x[edge + i];
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    y[i] = x[edge + i] * Math.sqrt(k) + x[edge + n + i] * Math.sqrt(1 - k);
  }
  return out;
}

let files: Promise<[Record<string, Entry>, ArrayBuffer]>;
/** Download only. Called early, because decoding needs a click first. */
export function fetchBank() {
  const get = async (p: string) => {
    const r = await fetch(url(p));
    if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
    return r;
  };
  files ??= Promise.all([
    get('audio/bank.json').then((r) => r.json()),
    get('audio/bank.bin').then((r) => r.arrayBuffer()),
  ]);
  // a failed download may be tried again
  files.catch(() => (files = undefined));
  return files;
}

export async function loadBank(ctx: BaseAudioContext): Promise<Bank> {
  const [index, data] = await fetchBank();
  const bank: Bank = new Map();
  // a few at a time keeps the frame rate steady while flying has already begun
  const names = Object.keys(index);
  const work = async () => {
    for (let k = names.shift(); k; k = names.shift()) {
      const e = index[k],
        b = await ctx.decodeAudioData(data.slice(e.at, e.at + e.n));
      bank.set(k, { buf: e.loop ? seamless(ctx, b) : b, base: e.base ?? 1 });
    }
  };
  await Promise.all([work(), work(), work()]);
  return bank;
}
