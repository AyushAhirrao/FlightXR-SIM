// Soft shadows for the cockpits: how much of its surroundings each vertex sees, one byte each, public/ao/<aircraft>.bin.
// Run again after changing a cockpit:  npm run dev  in one terminal, then  node tools/bake_ao.mjs [http://localhost:5173]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const exe = [
  process.env.BROWSER_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/usr/bin/google-chrome',
].find((p) => p && existsSync(p));
const url = process.argv[2] ?? 'http://localhost:5173',
  browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ['--use-angle=metal', '--ignore-gpu-blocklist'],
  }),
  page = await browser.newPage();
await page.goto(url);
await page.waitForFunction(() => window.__sim && !document.getElementById('btnDesktop').disabled, null, {
  timeout: 180000,
});
mkdirSync('public/ao', { recursive: true });
const ints = (t) => {
  const b = Buffer.from(t, 'base64');
  return new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
const RAYS = 48,
  FAR = 0.42;
// evenly spread directions in a half sphere, denser towards its top
const dirs = Array.from({ length: RAYS }, (_, i) => {
  const u = (i + 0.5) / RAYS,
    a = i * 2.399963,
    r = Math.sqrt(u);
  return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - u));
});
for (const kind of ['c172', 'f22', 'a320']) {
  const data = await page.evaluate((kind) => {
    const s = window.__sim,
      root = s.planes[kind].model.cabin.root;
    let top = root;
    while (top.parent && top.parent !== s.scene) top = top.parent;
    const was = top.visible;
    top.visible = true;
    top.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert(),
      P = [],
      N = [],
      I = [];
    let base = 0;
    for (const m of s.solids(root)) {
      const M = inv.clone().multiply(m.matrixWorld),
        p = m.geometry.attributes.position.clone().applyMatrix4(M),
        n = m.geometry.attributes.normal.clone().transformDirection(M);
      P.push(p.array);
      N.push(n.array);
      for (const i of m.geometry.index?.array ?? Array.from({ length: p.count }, (_, k) => k)) I.push(i + base);
      base += p.count;
    }
    top.visible = was;
    const b64 = (list, Type = Float32Array) => {
      const n = list.reduce((a, x) => a + x.length, 0),
        f = new Type(n);
      let at = 0;
      for (const x of list) {
        f.set(x, at);
        at += x.length;
      }
      const u = new Uint8Array(f.buffer);
      let t = '';
      for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode(...u.subarray(i, i + 32768));
      return btoa(t);
    };
    return [b64(P), b64(N), b64([Uint32Array.from(I)], Uint32Array)];
  }, kind);
  const [P, N] = data.slice(0, 2).map((t) => {
      const b = Buffer.from(t, 'base64');
      return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    }),
    count = P.length / 3,
    g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setIndex(new THREE.BufferAttribute(ints(data[2]), 1));
  const bvh = new MeshBVH(g),
    out = new Uint8Array(count + 4),
    seen = new Map(),
    ray = new THREE.Ray(),
    n = new THREE.Vector3(),
    t = new THREE.Vector3(),
    b = new THREE.Vector3();
  new DataView(out.buffer).setUint32(0, count, true);
  for (let i = 0; i < count; i++) {
    const k =
      [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]].map((v) => Math.round(v * 2000)).join() +
      '|' +
      [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]].map((v) => Math.round(v * 12)).join();
    let v = seen.get(k);
    if (v === undefined) {
      n.set(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]).normalize();
      t.set(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0)
        .cross(n)
        .normalize();
      b.crossVectors(n, t);
      let hit = 0;
      for (const d of dirs) {
        ray.origin.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).addScaledVector(n, 0.0018);
        ray.direction.set(0, 0, 0).addScaledVector(t, d.x).addScaledVector(b, d.y).addScaledVector(n, d.z);
        const h = bvh.raycastFirst(ray, THREE.DoubleSide, 0, FAR);
        // what is near covers fully, what is far hardly
        if (h) hit += Math.pow(1 - h.distance / FAR, 0.7);
      }
      v = Math.round(255 * Math.min(0.86, Math.pow(hit / RAYS, 1.15) * 1.05));
      seen.set(k, v);
    }
    out[i + 4] = v;
  }
  writeFileSync(`public/ao/${kind}.bin`, out);
  console.log(
    kind,
    count,
    'vertices,',
    seen.size,
    'different, mean',
    (out.reduce((a, v) => a + v, 0) / count / 255).toFixed(3),
  );
}
await browser.close();
