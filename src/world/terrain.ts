// Real terrain in three nested levels (4 km / 16 km / 82 km) draped with aerial photography.
// Water is part of the same mesh: a mask switches the material to a rippled reflective surface.
import * as THREE from 'three';
import { frame } from '../sim/places';
import { buffer, compressed, json, sceneryDir, texture } from './assets';
import { LEAN, surface } from './lean';
import { sky } from './mood';
import { decodeHeights, OuterTerrain, type TileIndex } from './outer';

type LevelName = 'near' | 'mid' | 'far';
export interface Level {
  size: number;
  n: number;
  h: Float32Array;
}
const LEVELS = {} as Record<LevelName, Level>;
const EXT: { level: Level | null; x: number; z: number } = { level: null, x: 0, z: 0 };

function sample(l: Level, x: number, z: number) {
  const s = (l.n - 1) / l.size;
  const u = Math.min(l.n - 1.0001, Math.max(0, (x + l.size / 2) * s)),
    v = Math.min(l.n - 1.0001, Math.max(0, (z + l.size / 2) * s));
  const i = u | 0,
    j = v | 0,
    fu = u - i,
    fv = v - j,
    k = j * l.n + i,
    h = l.h;
  // same diagonal as the mesh triangles
  const a = h[k],
    b = h[k + 1],
    c = h[k + l.n],
    d = h[k + l.n + 1];
  return fu + fv <= 1 ? a + (b - a) * fu + (c - a) * fv : d + (c - d) * (1 - fu) + (b - d) * (1 - fv);
}

/** Ground outside the region, set by the endless map. */
export const beyond: { height: ((x: number, z: number) => number | null) | null } = { height: null };

/** Ground height in metres above sea level at runway-frame x, z. */
export function heightAt(x: number, z: number): number {
  const m = Math.max(Math.abs(x), Math.abs(z));
  if (m > 40960) {
    // beyond the first square: the one that continues down the coast, else open sea
    const e = EXT.level;
    if (!e) return beyond.height?.(x, z) ?? 0;
    const u = x - EXT.x,
      v = z - EXT.z,
      h = e.size / 2;
    return Math.abs(u) <= h && Math.abs(v) <= h ? sample(e, u, v) : (beyond.height?.(x, z) ?? 0);
  }
  const l = LEVELS.near && m < 2048 ? LEVELS.near : LEVELS.mid && m < 8192 ? LEVELS.mid : LEVELS.far;
  return l ? sample(l, x, z) : 0;
}

/** Tileable ripple normal map from summed periodic waves. */
function rippleNormals(size = 256) {
  const d = new Uint8Array(size * size * 4);
  const waves = Array.from({ length: 28 }, (_, i) => {
    const kx = Math.round(Math.sin(i * 12.9) * (3 + i * 0.7)),
      ky = Math.round(Math.cos(i * 7.3) * (3 + i * 0.7));
    return { kx, ky, a: 1 / (2.5 + Math.hypot(kx, ky)), p: i * 2.4 };
  });
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let dx = 0,
        dy = 0;
      for (const w of waves) {
        const c = Math.cos(((w.kx * x + w.ky * y) / size) * Math.PI * 2 + w.p) * w.a;
        dx += c * w.kx;
        dy += c * w.ky;
      }
      const n = new THREE.Vector3(-dx * 0.16, -dy * 0.16, 1).normalize(),
        k = (y * size + x) * 4;
      d[k] = (n.x * 0.5 + 0.5) * 255;
      d[k + 1] = (n.y * 0.5 + 0.5) * 255;
      d[k + 2] = (n.z * 0.5 + 0.5) * 255;
      d[k + 3] = 255;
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

/** Tileable fractal noise: r, g = warp offsets, b = soil variation, a = clumpy vegetation. */
function detailNoise(size = 512) {
  const layer = (seed: number, oct: [number, number][], ridge = false) => {
    const out = new Float32Array(size * size);
    for (const [cells, amp] of oct) {
      const g = new Float32Array(cells * cells);
      let a = seed + cells * 977;
      for (let i = 0; i < g.length; i++) g[i] = (a = (a * 1664525 + 1013904223) >>> 0) / 4294967296;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = (x / size) * cells,
            v = (y / size) * cells,
            i = u | 0,
            j = v | 0;
          let fu = u - i,
            fv = v - j;
          fu = fu * fu * (3 - 2 * fu);
          fv = fv * fv * (3 - 2 * fv);
          const at = (p: number, q: number) => g[(q % cells) * cells + (p % cells)];
          const n =
            (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) +
            (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
          out[y * size + x] += (ridge ? 1 - Math.abs(n * 2 - 1) : n) * amp;
        }
    }
    let lo = Infinity,
      hi = -Infinity;
    for (const v of out) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    return out.map((v) => ((v - lo) / (hi - lo)) * 255);
  };
  const L = [
    layer(1, [
      [24, 1],
      [64, 0.7],
      [160, 0.4],
    ]),
    layer(2, [
      [24, 1],
      [64, 0.7],
      [160, 0.4],
    ]),
    layer(3, [
      [8, 0.6],
      [32, 0.8],
      [90, 0.9],
      [220, 0.8],
    ]),
    layer(
      4,
      [
        [14, 0.8],
        [36, 1],
        [90, 0.7],
        [200, 0.4],
      ],
      true,
    ),
  ];
  const d = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) for (let c = 0; c < 4; c++) d[i * 4 + c] = L[c][i];
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Where the drawing origin is in the region's frame: the scene is shifted so the aircraft stays near zero. */
export const origin = new THREE.Vector3();
export const shared = {
  uOrigin: { value: origin },
  uNoise: { value: null as THREE.Texture },
  uTime: { value: 0 },
  uRipple: { value: null as THREE.Texture },
  uGrass: { value: null as THREE.Texture },
  /** shadows of clouds on the land: how dark, and how far they have drifted, m */
  uShade: { value: new THREE.Vector3() },
};

export interface TileUniforms {
  uTile: { value: THREE.Texture | null };
  /** tile corner x, z and size, metres */
  uRect: { value: THREE.Vector3 };
  uFade: { value: number };
}
/**
 * Street and house lights where the night photograph from space is bright. They sit on a street grid whose spacing
 * follows the size of a pixel on the ground, so they stay points from any height and never shimmer.
 */
const CITY = /* glsl */ `
  uniform float uNight; uniform sampler2D uCity; uniform vec4 uCityRect;
  float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec3 lampGrid(vec2 w, float s, mat2 toPixels, float size, float m) {
    vec2 p = w / s, c = floor(p); float h = h21(c);
    if (h > m) return vec3(0.0);
    vec2 u = p - c - 0.5 - (vec2(h21(c + 17.0), h21(c + 41.0)) - 0.5) * vec2(0.62, 0.16);
    // round on the screen, whatever the slant of the ground
    float r = length(toPixels * (u * s)) / size;
    float k = h21(c + 5.0);
    vec3 col = k < 0.55 ? vec3(1.0, 0.56, 0.2) : k < 0.92 ? vec3(1.0, 0.86, 0.66) : vec3(0.72, 0.86, 1.0);
    return col * exp(-r * r) * (0.25 + 1.5 * pow(h21(c + 71.0), 2.0));
  }
  vec3 cityLights(vec2 w) {
    vec2 q = (w - uCityRect.xy) / uCityRect.zw;
    vec2 dx = dFdx(w), dy = dFdy(w);
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return vec3(0.0);
    float m = textureLod(uCity, q, 0.0).r; m = m * m * 0.9;
    if (m < 0.003) return vec3(0.0);
    float a = length(dx), b = length(dy), big = max(a, b), px = sqrt(a * b);
    float l = max(0.0, log2(max(px * 15.0, big * 5.0) / 34.0)), k = floor(l);
    const mat2 T = mat2(0.978, -0.208, 0.208, 0.978); // the streets are not in line with the runway
    vec2 p = T * w;
    mat2 J = T * mat2(dx, dy); float det = J[0][0] * J[1][1] - J[1][0] * J[0][1];
    if (abs(det) < 1e-9) return vec3(0.0);
    mat2 toPixels = mat2(J[1][1], -J[0][1], -J[1][0], J[0][0]) / det;
    float size = clamp(1.0 / px, 1.05, 7.0);
    float s = 34.0 * exp2(k);
    // parks, blocks and centres: some quarters are brighter than others
    vec4 n1 = texture2D(uNoise, w / 9000.0), n2 = texture2D(uNoise, w.yx / 37000.0 + 0.4);
    float town = clamp(0.35 + 1.5 * (n1.b - 0.5) + 1.7 * (n2.b - 0.42), 0.06, 1.5), q1 = min(1.0, m * (0.35 + 0.65 * town));
    vec3 c = (lampGrid(p, s, toPixels, size, q1) * (1.0 - (l - k)) + lampGrid(p, s * 2.0, toPixels, size, q1) * (l - k)) * (0.35 + 0.9 * town);
    // main roads every half mile, lamp beside lamp: a line of light from the air
    vec2 g = p / 804.0, id = floor(g), e = abs(fract(g) - 0.5) * 804.0;
    vec2 wide = vec2(max(9.0, 1.1 * length(vec2(J[0][0], J[1][0]))), max(9.0, 1.1 * length(vec2(J[0][1], J[1][1]))));
    vec2 on = exp(-e * e / (wide * wide)) * min(vec2(1.0), 11.0 / wide + 0.05);
    on *= vec2(step(0.3, h21(vec2(id.x, floor(g.y / 5.0)))), step(0.3, h21(vec2(floor(g.x / 5.0), id.y + 91.0))));
    vec3 road = vec3(1.0, 0.58, 0.24) * max(on.x, on.y) * m * (0.25 + 0.5 * town);
    // close by, the single lamps
    vec2 pole = abs(fract(p.yx / 42.0) - 0.5) * 42.0;
    road *= mix(3.2 * exp(-pow((on.x > on.y ? pole.x : pole.y) / 5.0, 2.0)), 1.0, smoothstep(2.0, 9.0, big));
    return c * 2.3 + road * 0.62 + vec3(1.0, 0.6, 0.3) * m * town * 0.022;
  }
`;
/**
 * `detail` adds close-up grain. With `tile`, a sharper photo of one square fades in over the base map, and texture
 * coordinates come from the position instead of a vertex attribute.
 */
export function terrainMaterial(
  map: THREE.Texture,
  water: { map: THREE.Texture; span: number; x?: number; z?: number } | null,
  detail: number,
  texel = new THREE.Vector2(),
  outer = 0,
  tile: TileUniforms | null = null,
) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0, envMapIntensity: 0.55 });
  m.customProgramCacheKey = () =>
    `terrain${water ? 1 : 0}${detail ? 1 : 0}${outer ? `${outer}_${water?.x ?? 0}` : 0}${tile ? 1 : 0}`;
  m.onBeforeCompile = (s) => {
    Object.assign(
      s.uniforms,
      shared,
      {
        uWater: { value: water?.map },
        uSpan: { value: new THREE.Vector3(water?.span ?? 1, water?.x ?? 0, water?.z ?? 0) },
        uTexel: { value: texel },
        uNight: sky.night,
        uCity: sky.city,
        uCityRect: sky.cityRect,
      },
      tile ?? {},
    );
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform vec3 uOrigin;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz; vW += uOrigin;',
      );
    if (outer)
      s.vertexShader = s.vertexShader.replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>\nvMapUv = ((modelMatrix * vec4(position, 1.0)).xz + uOrigin.xz - vec2(${(water?.x ?? 0).toFixed(1)}, ${(water?.z ?? 0).toFixed(1)})) / ${outer.toFixed(1)} + 0.5;`,
      );
    let f = s.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      varying vec3 vW; uniform float uTime; uniform vec2 uTexel; uniform vec3 uOrigin; uniform sampler2D uRipple, uGrass, uNoise; uniform vec3 uShade;
      ${water ? 'uniform sampler2D uWater; uniform vec3 uSpan;' : ''} float wet = 0.0;
      ${tile ? 'uniform sampler2D uTile; uniform vec3 uRect; uniform float uFade;' : ''}
      ${CITY}`,
    );
    f = f.replace(
      '#include <map_fragment>',
      `float camD = distance(vW - uOrigin, cameraPosition);
      ${
        detail
          ? `// breaking up the photo: a small random offset hides its square pixels, then multi-scale noise adds grain
      vec4 nA = texture2D(uNoise, vW.xz / 46.0), nB = ${LEAN ? 'vec4(0.5)' : 'texture2D(uNoise, vW.zx / 171.0 + 0.3)'};
      float near1 = 1.0 - smoothstep(250.0, 1500.0, camD);
      vec4 sampledDiffuseColor = texture2D(map, vMapUv + (nA.rg - 0.5) * uTexel * near1);`
          : 'vec4 sampledDiffuseColor = texture2D(map, vMapUv);'
      }
      ${
        tile
          ? 'sampledDiffuseColor = mix(sampledDiffuseColor, texture2D(uTile, (vW.xz - uRect.xy + (nA.rg - 0.5) * 18.0 * near1) / uRect.z), uFade);'
          : ''
      }
      diffuseColor *= sampledDiffuseColor;
      ${water ? 'wet = smoothstep(0.35, 0.65, texture2D(uWater, (vW.xz - uSpan.yz) / uSpan.x + 0.5).r);' : ''}
      ${
        detail
          ? `{
        float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        float green = smoothstep(-0.012, 0.02, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
        float veg = max(green, 1.0 - smoothstep(0.03, 0.09, lum));
        float soil = (nA.b - 0.5) * 0.75 + (nB.b - 0.5) * 0.45, bush = (nA.a - 0.62) * 1.7 + (nB.a - 0.62) * 0.6;
        // roofs, roads and markings are bright or grey: leave them clean
        float grey = 1.0 - smoothstep(0.02, 0.07, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
        float amp = mix(1.0, 0.25, grey * (1.0 - veg));
        diffuseColor.rgb *= clamp(1.0 + mix(soil, bush, veg) * near1 * (1.0 - wet) * amp, 0.35, 1.9);
        // standing on it: scanned grass
        float k = (1.0 - wet) * (1.0 - smoothstep(15.0, 90.0, camD));
        ${
          LEAN
            ? ''
            : `vec3 g1 = texture2D(uGrass, vW.xz * 0.42).rgb;
        diffuseColor.rgb *= mix(vec3(1.0), clamp(g1 * 6.0, 0.4, 1.8), k * amp * 0.8);`
        }
      }`
          : ''
      }
      if (uShade.x > 0.0) diffuseColor.rgb *= 1.0 - uShade.x * smoothstep(0.47, 0.6, texture2D(uNoise, (vW.xz + uShade.yz) / 15000.0).b);
      // some aerial photos show dry grass in turquoise
      { float teal = smoothstep(-0.004, 0.03, diffuseColor.b - diffuseColor.r) * step(diffuseColor.r, diffuseColor.g) * (1.0 - wet), l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(diffuseColor.rgb, l * vec3(1.06, 1.0, 0.64), teal * 0.9); }
      // the photos already contain sun shading and haze; restore some contrast
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 1.02);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004, 0.022, 0.034) + diffuseColor.rgb * 0.35, wet);`,
    );
    f = f.replace(
      '#include <roughnessmap_fragment>',
      'float roughnessFactor = mix(roughness, 0.16 + 0.2 * smoothstep(300.0, 9000.0, camD), wet);',
    );
    f = f.replace(
      '#include <normal_fragment_maps>',
      `if (wet > 0.01) {
        vec2 a = texture2D(uRipple, vW.xz * 0.021 + uTime * vec2(0.008, 0.013)).xy + texture2D(uRipple, vW.zx * 0.0063 - uTime * vec2(0.004, 0.0025)).xy
               + texture2D(uRipple, vW.xz * 0.0011 + uTime * 0.0006).xy - 1.5;
        vec3 wn = normalize(vec3(a.x * 0.55, 1.0, a.y * 0.55));
        normal = normalize(mix(normal, (viewMatrix * vec4(wn, 0.0)).xyz, wet));
      }`,
    );
    f = f.replace(
      '#include <emissivemap_fragment>',
      'if (uNight > 0.3) totalEmissiveRadiance += cityLights(vW.xz) * smoothstep(0.3, 1.0, uNight) * (1.0 - wet);',
    );
    s.fragmentShader = f;
  };
  return surface(m, 'ground');
}

/** Build one level as chunks so off-screen parts are culled. `skip` returns true for cells covered by a finer level. */
function meshLevel(
  l: Level,
  mat: THREE.Material,
  uv: (x: number, z: number) => [number, number],
  skip: (x: number, z: number) => boolean,
  chunks: number,
) {
  const g = new THREE.Group(),
    { n, size, h } = l,
    step = size / (n - 1),
    per = Math.ceil((n - 1) / chunks);
  const nrm = (i: number, j: number) => {
    const at = (a: number, b: number) => h[Math.min(n - 1, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a))];
    return new THREE.Vector3(at(i - 1, j) - at(i + 1, j), 2 * step, at(i, j - 1) - at(i, j + 1)).normalize();
  };
  for (let cj = 0; cj < n - 1; cj += per)
    for (let ci = 0; ci < n - 1; ci += per) {
      const idx = new Map<number, number>(),
        P: number[] = [],
        N: number[] = [],
        U: number[] = [],
        I: number[] = [];
      const vert = (i: number, j: number) => {
        const k = j * n + i;
        let v = idx.get(k);
        if (v === undefined) {
          const x = i * step - size / 2,
            z = j * step - size / 2,
            q = nrm(i, j);
          v = P.length / 3;
          idx.set(k, v);
          P.push(x, h[k], z);
          N.push(q.x, q.y, q.z);
          U.push(...uv(x, z));
        }
        return v;
      };
      for (let j = cj; j < Math.min(n - 1, cj + per); j++)
        for (let i = ci; i < Math.min(n - 1, ci + per); i++) {
          if (skip((i + 0.5) * step - size / 2, (j + 0.5) * step - size / 2)) continue;
          const a = vert(i, j),
            b = vert(i + 1, j),
            c = vert(i, j + 1),
            d = vert(i + 1, j + 1);
          I.push(a, c, b, b, c, d);
        }
      if (!I.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      geo.setIndex(I);
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      g.add(m);
    }
  return g;
}

/** Curtain hanging from the outer edge of a level, hiding cracks towards tiles drawn with a coarser grid. */
function skirt(l: Level, mat: THREE.Material) {
  const P: number[] = [],
    N: number[] = [],
    U: number[] = [],
    I: number[] = [],
    s = l.size / (l.n - 1),
    e = l.n - 1;
  for (const at of [(i: number) => [i, 0], (i: number) => [e, i], (i: number) => [i, e], (i: number) => [0, i]])
    for (let i = 0; i < l.n; i++) {
      const [a, b] = at(i),
        x = a * s - l.size / 2,
        z = b * s - l.size / 2,
        k = P.length / 3;
      for (const drop of [0, 90]) {
        P.push(x, l.h[b * l.n + a] - drop, z);
        N.push(0, 1, 0);
        U.push(x / l.size + 0.5, z / l.size + 0.5);
      }
      if (i) I.push(k - 2, k - 1, k, k, k - 1, k + 1, k - 2, k, k - 1, k, k + 1, k - 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  const m = new THREE.Mesh(g, mat);
  m.matrixAutoUpdate = false;
  return m;
}

/** Sharp ground around another airport, laid over the base terrain. x0, x1, z0, z1 in metres. */
export function patchMesh(
  [x0, x1, z0, z1]: number[],
  map: THREE.Texture,
  water: { map: THREE.Texture; span: number; x?: number; z?: number },
) {
  // vertices fall on the 64 m grid of the terrain below, so both surfaces are the same shape
  const w = Math.round((x1 - x0) / 64),
    d = Math.round((z1 - z0) / 64),
    P: number[] = [],
    N: number[] = [],
    U: number[] = [],
    I: number[] = [];
  for (let j = 0; j <= d; j++)
    for (let i = 0; i <= w; i++) {
      const x = x0 + i * 64,
        z = z0 + j * 64,
        n = new THREE.Vector3(
          heightAt(x - 64, z) - heightAt(x + 64, z),
          128,
          heightAt(x, z - 64) - heightAt(x, z + 64),
        ).normalize();
      P.push(i * 64, heightAt(x, z), j * 64);
      N.push(n.x, n.y, n.z);
      U.push(i / w, j / d);
      if (i < w && j < d) {
        const a = j * (w + 1) + i;
        I.push(a, a + w + 1, a + 1, a + 1, a + w + 1, a + w + 2);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  const mat = terrainMaterial(map, water, 1, new THREE.Vector2(3.6 / (x1 - x0), 3.6 / (z1 - z0)));
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -12;
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  m.position.set(x0, 0, z0);
  m.updateMatrix();
  m.matrixAutoUpdate = false;
  return m;
}

/** The square that continues the region along the coast. Loaded while flying, or before the start if the flight needs it. */
export async function loadExtension(
  scene: THREE.Object3D,
  renderer: THREE.WebGLRenderer,
  env: THREE.Texture | null,
  rest: () => Promise<void>,
  /** false once the region has been left: nothing of it may be put in place any more */
  alive: () => boolean = () => true,
) {
  const D = `${sceneryDir()}ext/`,
    [index, hz, map, water] = await Promise.all([
      json<TileIndex>(`${D}tiles.json`),
      buffer(`${D}h.z`, false),
      compressed(`${D}base.ktx2`, { aniso: 16, count: false }),
      texture(`${D}water.png`, { srgb: false, aniso: 2 }),
    ]);
  const level: Level = { size: index.n * index.size, n: index.grid, h: await decodeHeights(hz, index.grid) };
  // both squares share the edge between them: give it exactly the same heights
  const { far } = LEVELS,
    s = level.size / (level.n - 1),
    last = level.n - 1;
  for (let i = 0; i < level.n; i++) {
    const x = i * s - level.size / 2 + index.x;
    if (Math.abs(x) <= 40960) level.h[last * level.n + i] = sample(far, x, -40960);
  }
  if (!alive()) throw new Error('left the region');
  Object.assign(EXT, { level, x: index.x, z: index.z });
  const outer = new OuterTerrain(renderer, index, map, water, 0, 'ext/tiles/');
  outer.lit(env);
  await outer.create(scene, level, rest);
  return { outer, water: { map: water, span: level.size, x: index.x, z: index.z } };
}

/** Forget the heights of the region being left. */
export function clearTerrain() {
  for (const k of Object.keys(LEVELS) as LevelName[]) delete LEVELS[k];
  EXT.level = null;
}

/** The ground under an airport is made level, blending into the land around it over a few hundred metres. */
function level(l: Level, away: (x: number, z: number) => number, elev: number) {
  const s = l.size / (l.n - 1);
  for (let j = 0; j < l.n; j++)
    for (let i = 0; i < l.n; i++) {
      const k = THREE.MathUtils.smoothstep(away(i * s - l.size / 2, j * s - l.size / 2), 70, 420);
      if (k < 1) l.h[j * l.n + i] = elev + (l.h[j * l.n + i] - elev) * k;
    }
}

export async function buildTerrain(
  scene: THREE.Object3D,
  renderer: THREE.WebGLRenderer,
  rest?: () => Promise<void>,
  /** distance to the main airport's pavement, and its height */
  flat?: { away: (x: number, z: number) => number; elev: number },
) {
  const DIR = sceneryDir(),
    // the sharpest strip covers the main runway: 3 km long at Santa Barbara, 4 km at Mumbai
    fieldLen = frame.region === 'ksba' ? 3072 : 4096;
  const names: LevelName[] = ['near', 'mid', 'far'];
  const [bins, maps, masks, field, grass, approach, outerH, tiles] = await Promise.all([
    Promise.all(['near', 'mid'].map((k) => buffer(`${DIR}${k}_h.bin`))),
    Promise.all(['near_l', 'near_r', 'mid', 'far'].map((k) => compressed(`${DIR}${k}.ktx2`, { aniso: 16 }))),
    Promise.all(names.map((k) => texture(`${DIR}${k}_water.png`, { srgb: false, aniso: 2 }))),
    compressed(`${DIR}field.ktx2`, { aniso: 16 }),
    texture('textures/grass_d.webp', { repeat: true }),
    compressed(`${DIR}approach.ktx2`, { aniso: 16 }),
    buffer(`${DIR}outer_h.z`),
    json<TileIndex>(`${DIR}tiles.json`),
  ]);
  const sizes = { near: [4096, 129], mid: [16384, 257] } as const;
  (['near', 'mid'] as const).forEach((k, i) => {
    LEVELS[k] = { size: sizes[k][0], n: sizes[k][1], h: Float32Array.from(new Int16Array(bins[i]), (v) => v / 10) };
  });
  LEVELS.far = { size: tiles.n * tiles.size, n: tiles.grid, h: await decodeHeights(outerH, tiles.grid) };
  if (flat) for (const l of [LEVELS.near, LEVELS.mid]) level(l, flat.away, flat.elev);
  // stitch the edge of each level to the next coarser one
  const { near, mid, far } = LEVELS;
  for (const [fine, coarse] of [
    [near, mid],
    [mid, far],
  ])
    for (let i = 0; i < fine.n; i++)
      for (const [a, b] of [
        [i, 0],
        [i, fine.n - 1],
        [0, i],
        [fine.n - 1, i],
      ]) {
        const s = fine.size / (fine.n - 1);
        fine.h[b * fine.n + a] = sample(coarse, a * s - fine.size / 2, b * s - fine.size / 2);
      }

  shared.uRipple.value ??= rippleNormals();
  shared.uGrass.value = grass;
  shared.uNoise.value ??= detailNoise();
  // warp amplitude: about 1.8 photo pixels
  const tx = (w: number, h: number) => new THREE.Vector2(3.6 / w, 3.6 / h);
  const uvFor =
    (sx: number, sz = sx) =>
    (x: number, z: number): [number, number] => [x / sx + 0.5, z / sz + 0.5];
  const inBox =
    (hx: number, hz = hx) =>
    (x: number, z: number) =>
      Math.abs(x) < hx && Math.abs(z) < hz;
  const [nearL, nearR, midMap, farMap] = maps,
    nearMaps = [nearL, nearR],
    midMat = terrainMaterial(midMap, { map: masks[1], span: 16384 }, 1, tx(3072, 3072));
  const g = new THREE.Group();
  const inField = inBox(512, fieldLen / 2);
  const inApproach = (x: number, z: number) => Math.abs(x) < 1024 && z > 2048 && z < 6144;
  g.add(
    meshLevel(
      near,
      terrainMaterial(field, null, 1, tx(2048, 6144)),
      uvFor(1024, fieldLen),
      (x, z) => !inField(x, z),
      4,
    ),
    // the sharpest photo comes in a left and a right half
    ...[0, 1].map((k) =>
      meshLevel(
        near,
        terrainMaterial(nearMaps[k], { map: masks[0], span: 4096 }, 1, tx(2048, 4096)),
        (x, z) => [(x + (k ? 0 : 2048)) / 2048, z / 4096 + 0.5],
        (x, z) => inField(x, z) || x < 0 === !!k,
        4,
      ),
    ),
    // extra sharp strip under the final approach, inside the middle level
    meshLevel(
      mid,
      terrainMaterial(approach, null, 1, tx(2048, 4096)),
      (x, z) => [x / 2048 + 0.5, (z - 2048) / 4096],
      (x, z) => !inApproach(x, z),
      8,
    ),
    meshLevel(mid, midMat, uvFor(16384), (x, z) => inBox(2048)(x, z) || inApproach(x, z), 8),
    skirt(mid, midMat),
  );
  scene.add(g);
  const outer = await new OuterTerrain(renderer, tiles, farMap, masks[2], mid.size / 2).create(scene, far, rest);
  return {
    group: g,
    nearMaps,
    outer,
    water: { map: masks[2], span: 81920 },
    update(t: number, pos: THREE.Vector3, vel: THREE.Vector3) {
      shared.uTime.value = t % 10000;
      outer.update(pos, vel);
    },
  };
}
