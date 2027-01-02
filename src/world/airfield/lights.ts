// Airfield lights as points, and the signs beside the taxiways. A light is a hot core with a soft halo, never smaller than a
// couple of pixels, dimmer with distance and haze.
import * as THREE from 'three';
import { ahead, dist, type Field, type Pt, resample } from '../../sim/field';
import { sky } from '../mood';
import { heightAt } from '../terrain';

let _lights: THREE.ShaderMaterial;
export function lightMaterial() {
  return (_lights ??= new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { night: sky.night, time: sky.time, inside: sky.inside },
    vertexShader: /* glsl */ `
      attribute vec3 tint; attribute vec2 how; uniform float night, time, inside; varying vec3 c;
      void main() {
        vec4 v = modelViewMatrix * vec4(position, 1.0); float d = -v.z;
        float px = 1500.0 * projectionMatrix[1][1] * 0.5 * (0.3 + 1.1 * night) * how.x / max(d, 1.0);
        // never smaller than three pixels, or it would come and go between them; what is added in size is taken from the light
        // small lamps cannot be seen in sunshine from afar: only those that are made for it keep a minimum
        float least = max(3.0, 1.5 + 2.6 * night * sqrt(how.x)), k0 = clamp(px / least, 0.0, 1.0);
        float dim = mix(max(k0 * k0, 0.25 * smoothstep(1.4, 3.0, how.x)), 1.0, night);
        gl_PointSize = clamp(px, least, 15.0);
        float k = how.y > 0.0 ? step(fract(time * 2.0 - how.y), 0.07) * 2.0 : 1.0;
        c = tint * k * dim * mix((0.22 + 0.1 * max(how.x - 1.5, 0.0)) * exp(-d / mix(2500.0, 9000.0, smoothstep(1.5, 5.0, how.x))), 1.25 * exp(-d / 14000.0) + 0.12, smoothstep(0.0, 1.0, night)) * smoothstep(28000.0, 20000.0, d) * (1.0 - inside * 0.85);
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 c;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float a = max(0.0, 1.0 - r);
        gl_FragColor = vec4(c * (a * a * 0.8 + smoothstep(0.45, 0.1, r)), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
}
/** x, y, z, colour, size, flash */
export class Lamps {
  private P: number[] = [];
  private C: number[] = [];
  private S: number[] = [];
  add(x: number, y: number, z: number, colour: number, size: number, flash = 0) {
    const k = new THREE.Color(colour);
    this.P.push(x, y, z);
    this.C.push(k.r, k.g, k.b);
    this.S.push(size, flash);
  }
  get count() {
    return this.S.length / 2;
  }
  build() {
    const g = new THREE.BufferGeometry(),
      // near the first lamp, so that numbers stay small
      [x, , z] = this.P;
    for (let i = 0; i < this.P.length; i += 3) {
      this.P[i] -= x;
      this.P[i + 2] -= z;
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('how', new THREE.Float32BufferAttribute(this.S, 2));
    const p = new THREE.Points(g, lightMaterial());
    p.position.set(x, 0, z);
    p.renderOrder = -2;
    return p;
  }
}

/** Blue edge lights, red bars at the holding points, floodlights over the stands. */
export function fieldLights(to: THREE.Object3D, f: Field) {
  const l = new Lamps();
  f.strips.forEach((s, i) => {
    if (s.lane) return;
    const q = resample(s.p, 4);
    let wait = 0;
    q.forEach((p, k) => {
      if (!k) return;
      wait += 4;
      const w = Math.atan2(p[0] - q[k - 1][0], -(p[1] - q[k - 1][1]));
      if (wait < 32) return;
      wait = 0;
      for (const side of [-1, 1]) {
        const e = ahead(p, w + (side * Math.PI) / 2, s.width / 2 + 1);
        if (f.offStrip(...e, i) > 0.5 && f.offRunway(...e) > 4 && !f.onApron(...e))
          l.add(e[0], heightAt(...e) + 0.35, e[1], 0x2848ff, 0.7);
      }
    });
  });
  for (const h of f.holds)
    if (h.runway)
      for (let k = -h.width / 2; k <= h.width / 2; k += 3) {
        const p = ahead(ahead(h.p, h.way, -2), h.way + Math.PI / 2, k);
        l.add(p[0], heightAt(...p) + 0.06, p[1], 0xff2010, 0.45);
      }
  if (l.count) to.add(l.build());
}

/** Signs: where you are (yellow on black), and the runway ahead (white on red). One texture and two draw calls an airport. */
export function signs(to: THREE.Object3D, f: Field) {
  const list: { text: string; kind: 'red' | 'here' | 'way'; p: Pt; way: number }[] = [];
  for (const h of f.holds) {
    if (!h.runway || !h.sign) continue;
    for (const side of [-1, 1])
      list.push({
        text: h.sign,
        kind: 'red',
        p: ahead(h.p, h.way + (side * Math.PI) / 2, h.width / 2 + 7),
        way: h.way,
      });
    // the taxiway's own name beside the left one
    const own = f.nameAt(h.p);
    if (own) list.push({ text: own, kind: 'here', p: ahead(h.p, h.way - Math.PI / 2, h.width / 2 + 11.4), way: h.way });
  }
  // names where taxiways meet
  for (const s of f.strips) {
    if (!s.ref || s.lane || s.p.length < 2) continue;
    const q = resample(s.p, 40);
    for (let i = 2; i < q.length - 2; i += 9) {
      const way = Math.atan2(q[i + 1][0] - q[i][0], -(q[i + 1][1] - q[i][1])),
        p = ahead(q[i], way - Math.PI / 2, s.width / 2 + 8);
      if (f.offStrip(...p) > 4 && f.offRunway(...p) > 20 && !f.onApron(...p)) {
        list.push({ text: s.ref, kind: 'here', p, way }, { text: s.ref, kind: 'here', p, way: way + Math.PI });
      }
    }
  }
  if (!list.length) return;
  const texts = [...new Set(list.map((s) => `${s.kind}|${s.text}`))].slice(0, 120),
    COLS = 4,
    CW = 256,
    CH = 64,
    rows = Math.ceil(texts.length / COLS),
    c = document.createElement('canvas');
  c.width = COLS * CW;
  c.height = THREE.MathUtils.ceilPowerOfTwo(rows * CH);
  const g = c.getContext('2d');
  const wide = new Map<string, number>();
  texts.forEach((t, i) => {
    const [kind, text] = t.split('|'),
      x = (i % COLS) * CW,
      y = Math.floor(i / COLS) * CH;
    g.font = '700 46px "Helvetica Neue", Arial, sans-serif';
    const w = Math.min(CW, g.measureText(text).width + 30);
    wide.set(t, w / CH);
    g.fillStyle = kind === 'red' ? '#b3140c' : kind === 'here' ? '#0c0c0c' : '#f2b90c';
    g.fillRect(x, y, CW, CH);
    g.fillStyle = kind === 'red' ? '#fff' : kind === 'here' ? '#f8c21c' : '#111';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x + w / 2, y + CH / 2 + 3, w - 12);
    if (kind === 'here') {
      g.strokeStyle = '#f8c21c';
      g.lineWidth = 3;
      g.strokeRect(x + 5, y + 5, w - 10, CH - 10);
    }
  });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.flipY = false;
  const P: number[] = [],
    U: number[] = [],
    N: number[] = [],
    I: number[] = [],
    BP: number[] = [],
    BN: number[] = [],
    BI: number[] = [];
  const done: Pt[] = [];
  for (const s of list) {
    const key = `${s.kind}|${s.text}`,
      i = texts.indexOf(key);
    if (i < 0) continue;
    const H = 0.95,
      w = wide.get(key) * H,
      y = heightAt(...s.p) + 0.35,
      r = ahead([0, 0], s.way + Math.PI / 2, 1),
      back = ahead([0, 0], s.way, 1),
      k = P.length / 3,
      u0 = ((i % COLS) * CW) / c.width,
      u1 = u0 + (w / H) * (CH / c.width),
      v0 = (Math.floor(i / COLS) * CH) / c.height,
      v1 = v0 + CH / c.height;
    for (const [a, b] of [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 1],
    ]) {
      P.push(s.p[0] + (r[0] * a * w) / 2 - back[0] * 0.13, y + b * H, s.p[1] + (r[1] * a * w) / 2 - back[1] * 0.13);
      U.push(a < 0 ? u0 : u1, b ? v0 : v1);
      N.push(-back[0], 0.15, -back[1]);
    }
    I.push(k, k + 1, k + 2, k, k + 2, k + 3);
    if (done.some((p) => dist(p, s.p) < 0.1)) continue;
    done.push(s.p);
    // case and feet
    const box = new THREE.BoxGeometry(w + 0.12, H + 0.45, 0.22)
        .rotateY(-s.way)
        .translate(s.p[0], y + H / 2 - 0.16, s.p[1]),
      n = BP.length / 3;
    BP.push(...box.attributes.position.array);
    BN.push(...box.attributes.normal.array);
    BI.push(...[...box.index.array].map((v) => v + n));
  }
  const geo = (p: number[], n: number[], i: number[], u?: number[]) => {
    const q = new THREE.BufferGeometry(),
      [x, , z] = p;
    for (let k = 0; k < p.length; k += 3) {
      p[k] -= x;
      p[k + 2] -= z;
    }
    q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    q.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    if (u) q.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    q.setIndex(i);
    return { q, x, z };
  };
  const face = new THREE.MeshStandardMaterial({
    map,
    emissiveMap: map,
    emissive: 0xffffff,
    emissiveIntensity: 0.12,
    roughness: 0.6,
  });
  face.onBeforeCompile = (q) => {
    q.uniforms.uNight = sky.night;
    q.fragmentShader = q.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1.0 + 9.0 * uNight;',
      );
  };
  for (const [{ q, x, z }, m] of [
    [geo(BP, BN, BI), new THREE.MeshStandardMaterial({ color: 0x4a4c4e, roughness: 0.7 })],
    [geo(P, N, I, U), face],
  ] as [ReturnType<typeof geo>, THREE.Material][]) {
    const o = new THREE.Mesh(q, m);
    o.position.set(x, 0, z);
    to.add(o);
  }
}
