// Things standing on the terrain: OpenStreetMap buildings, trees found in the aerial photo, runway, lights, PAPI.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { airportsIn, frame, fromRunway, type Runway, toRunway } from '../sim/places';
import { Solids } from '../sim/solid';
import { buffer, json, LOW_MEMORY, made, sceneryDir, texture } from './assets';
import { wallMaterial } from './airfield/buildings';
import { Ground, layRunway } from './airfield/ground';
import { lightMaterial } from './airfield/lights';
import { standing } from './shadows';
import { worn } from './surface';
import { heightAt, heightAt as groundAt } from './terrain';

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const rand = (i: number) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * `aerial`: photos for the roofs. `at`: buildings around another airport, in metres from it, with the ground each photo
 * covers: x0, x1, z0, z1.
 */
/** Houses are solid too. */
export const city = {
  solid: new Solids(),
  drop() {
    this.solid = new Solids();
  },
};
export async function buildBuildings(
  scene: THREE.Object3D,
  aerial: THREE.Texture[],
  file = 'buildings.json',
  at = { x: 0, z: 0 },
  env: THREE.Texture | null = null,
  ground: number[][] = [],
  skip: (outline: THREE.Vector2[], x: number, z: number) => boolean = () => false,
) {
  const list = await json<number[][]>(sceneryDir() + file),
    main = file === 'buildings.json',
    heightAt = (x: number, z: number) => groundAt(x + at.x, z + at.z);
  const wallMat = wallMaterial(main ? null : env);
  const roofMats = aerial.map((map) =>
    worn(new THREE.MeshStandardMaterial({ map, roughness: 0.95, envMapIntensity: 0.5 }), {
      dirt: 0.6,
      top: 0.1,
      high: '9.0',
    }),
  );
  if (!main) for (const m of roofMats) m.envMap = env;
  // roofs beyond the sharp photo have no picture of their own: plain concrete
  roofMats.push(
    worn(
      new THREE.MeshStandardMaterial({
        color: 0x8f8b85,
        roughness: 0.95,
        envMapIntensity: 0.5,
        envMap: main ? null : env,
      }),
      { dirt: 1, top: 0.3, high: '9.0' },
    ),
  );
  const cells = new Map<string, { P: number[]; N: number[]; W: number[]; RP: number[]; RU: number[] }>();
  list.forEach((b, bi) => {
    const pts: THREE.Vector2[] = [];
    let cx = 0,
      cz = 0;
    for (let i = 1; i < b.length; i += 2) pts.push(new THREE.Vector2(b[i] / 10, b[i + 1] / 10));
    for (const p of pts) {
      cx += p.x / pts.length;
      cz += p.y / pts.length;
    }
    if (main && Math.abs(cx) < 70 && Math.abs(cz) < 1100) return; // nothing belongs in the runway strip
    if (skip(pts, at.x, at.z)) return; // the airport draws its own
    if (THREE.ShapeUtils.area(pts) < 0) pts.reverse();
    // the photo that shows this roof, if any
    const photo = main
        ? -1
        : ground.findIndex(([a, b, c, d]) => cx + at.x > a && cx + at.x < b && cz + at.z > c && cz + at.z < d),
      size = main ? 1024 : 2200,
      key = `${Math.floor(cx / size)}_${Math.floor(cz / size)}_${photo}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { P: [], N: [], W: [], RP: [], RU: [] }));
    const lo = Math.min(...pts.map((p) => heightAt(p.x, p.y))) - 0.5,
      hi = heightAt(cx, cz) + b[0] / 10,
      // large low boxes are warehouses and shops, tall ones offices, the rest has windows in walls
      big = Math.abs(THREE.ShapeUtils.area(pts)),
      q0 = rand(bi + 0.5),
      kind = hi - lo > 22 && q0 < 0.45 ? 0 : big > 900 && hi - lo < 14 ? (q0 < 0.55 ? 1 : q0 < 0.8 ? 2 : 7) : 7;
    city.solid.add('a building', [{ ring: pts.map((p): [number, number] => [p.x + at.x, p.y + at.z]), lo, hi }]);
    let along = 0;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length],
        len = p.distanceTo(q),
        nx = (q.y - p.y) / len,
        nz = -(q.x - p.x) / len,
        u0 = along,
        u1 = along + len,
        v = hi - lo;
      along = u1;
      for (const w of [
        [p.x, lo, p.y, u0, 0],
        [p.x, hi, p.y, u0, v],
        [q.x, hi, q.y, u1, v],
        [p.x, lo, p.y, u0, 0],
        [q.x, hi, q.y, u1, v],
        [q.x, lo, q.y, u1, 0],
      ]) {
        c.P.push(w[0], w[1], w[2]);
        c.N.push(nx, 0, nz);
        c.W.push(w[3], w[4], kind, rand(bi));
      }
    });
    for (const t of THREE.ShapeUtils.triangulateShape(pts, []))
      for (const i of [t[0], t[2], t[1]]) {
        c.RP.push(pts[i].x, hi, pts[i].y);
        if (photo >= 0) {
          const [x0, x1, z0, z1] = ground[photo];
          c.RU.push((pts[i].x + at.x - x0) / (x1 - x0), (pts[i].y + at.z - z0) / (z1 - z0));
        } else c.RU.push((pts[i].x + (cx < 0 ? 2048 : 0)) / 2048, pts[i].y / 4096 + 0.5);
      }
  });
  for (const [key, c] of cells) {
    const w = new THREE.BufferGeometry();
    w.setAttribute('position', new THREE.Float32BufferAttribute(c.P, 3));
    w.setAttribute('normal', new THREE.Float32BufferAttribute(c.N, 3));
    w.setAttribute('wall', new THREE.Float32BufferAttribute(c.W, 4));
    const r = new THREE.BufferGeometry();
    r.setAttribute('position', new THREE.Float32BufferAttribute(c.RP, 3));
    r.setAttribute('uv', new THREE.Float32BufferAttribute(c.RU, 2));
    r.computeVertexNormals();
    scene.add(
      standing(new THREE.Mesh(w, wallMat)),
      new THREE.Mesh(
        r,
        roofMats[
          !main
            ? +key.split('_')[2] < 0
              ? aerial.length
              : +key.split('_')[2]
            : Math.abs(+key.split('_')[0] + 0.5) > 2 || Math.abs(+key.split('_')[1] + 0.5) > 2
              ? 2
              : key.startsWith('-')
                ? 0
                : 1
        ],
      ),
    );
  }
}

export async function buildTrees(
  scene: THREE.Object3D,
  may: (x: number, z: number, y: number) => boolean = () => true,
) {
  const [bin, a, b] = await Promise.all([
    buffer(sceneryDir() + 'trees.bin'),
    texture('textures/tree_a.webp'),
    texture('textures/tree_b.webp'),
  ]);
  const d = new Int32Array(bin);
  const plane = (r: number) => {
    const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateY(r);
    const n = g.attributes.normal,
      uv = g.attributes.uv;
    for (let i = 0; i < n.count; i++) {
      n.setXYZ(i, 0, 1, 0); // light the card like a canopy, not like a sheet of paper
      uv.setY(i, 1 - uv.getY(i));
    }
    return g;
  };
  const geo = mergeGeometries([plane(0), plane(Math.PI / 3), plane((2 * Math.PI) / 3)]);
  const mats = [a, b].map(
    (map) =>
      new THREE.MeshStandardMaterial({
        map,
        alphaTest: 0.16,
        side: THREE.DoubleSide,
        roughness: 1,
        envMapIntensity: 0.6,
      }),
  );
  for (const m of mats)
    m.onBeforeCompile = (s) => {
      // both sides of a card are lit like the sunny top of the crown
      s.fragmentShader = s.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;',
      );
    };
  const cells = new Map<string, number[]>();
  for (let i = 0; i < d.length; i += 4) {
    if (!may(d[i], d[i + 1], heightAt(d[i], d[i + 1]))) continue;
    const k = `${Math.floor(d[i] / 1024)}_${Math.floor(d[i + 1] / 1024)}_${i % 12 ? 1 : 0}`;
    const v = cells.get(k);
    if (v) v.push(i);
    else cells.set(k, [i]);
  }
  const stands: { im: THREE.InstancedMesh; all: number; c: THREE.Vector3 }[] = [];
  const M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    col = new THREE.Color(),
    white = new THREE.Color(1.15, 1.15, 1.05);
  for (const [k, ids] of cells) {
    const kind = Number(k.slice(-1)),
      im = new THREE.InstancedMesh(geo, mats[kind], ids.length);
    ids.forEach((i, n) => {
      const h = (d[i + 2] / 100) * (kind ? 1.15 : 0.8);
      Q.setFromAxisAngle(up, rand(i) * 6.28);
      M.compose(
        new THREE.Vector3(d[i], heightAt(d[i], d[i + 1]) - 0.15, d[i + 1]),
        Q,
        new THREE.Vector3(h * (kind ? 1.05 : 1.3), h, h * (kind ? 1.05 : 1.3)),
      );
      im.setMatrixAt(n, M);
      const r = (d[i + 3] >> 8) & 255,
        g = d[i + 3] & 255;
      im.setColorAt(
        n,
        col
          .setRGB(r / 60, g / 66, 0.9)
          .lerp(white, 0.6)
          .multiplyScalar(kind ? 0.6 : 0.8),
      );
    });
    im.computeBoundingSphere();
    scene.add(im);
    stands.push({ im, all: ids.length, c: im.boundingSphere.center });
  }
  // distant stands draw fewer trees (the list is in random order), and none once they are only a pixel or two tall
  const near = LOW_MEMORY ? 900 : 1600,
    far = LOW_MEMORY ? 3800 : 6000;
  return (p: THREE.Vector3) => {
    for (const s of stands) {
      const k = 1 - THREE.MathUtils.smoothstep(s.c.distanceTo(p) - 700, near, far);
      s.im.count = Math.ceil(s.all * k);
      s.im.visible = k > 0.02;
    }
  };
}

/** Runways: surface with shoulders, FAA precision markings, lights and PAPI. */
export async function buildRunways(scene: THREE.Object3D, list: Runway[], env: THREE.Texture | null = null) {
  const maps = await tarmac();
  const all = list.map((r) => {
    const ground = new Ground();
    layRunway(ground, r, CONCRETE_RUNWAYS.has(r.airport));
    ground.build(scene, maps, env);
    // built along its own axis, then turned into place
    const g = new THREE.Group();
    g.position.set(r.x, 0, r.z);
    g.rotation.y = -r.rot;
    scene.add(g);
    const papi = buildRunway(g, r);
    if (env)
      g.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
        if (m?.isMeshStandardMaterial) m.envMap = env;
      });
    return { r, papi };
  });
  return {
    update(p: THREE.Vector3) {
      for (const a of all) a.papi.update(...toRunway(a.r, p.x, p.z), p.y);
    },
  };
}
const CONCRETE_RUNWAYS = new Set(['klax', 'kpmd']);
let scans: Promise<{ map: THREE.Texture; normal: THREE.Texture }>;
/** Scanned surfaces shared by all paved ground. They outlive the region they were loaded for. */
export function tarmac() {
  const bag = made.bag;
  made.bag = null;
  scans ??= Promise.all([
    texture('textures/tarmac_d.webp', { repeat: true, srgb: false, aniso: 8 }),
    texture('textures/tarmac_n.webp', { repeat: true, srgb: false, aniso: 4 }),
  ]).then(([map, normal]) => ({ map, normal }));
  made.bag = bag;
  return scans;
}

function buildRunway(scene: THREE.Object3D, RWY: Runway) {
  const heightAt = (x: number, z: number) => groundAt(...fromRunway(RWY, x, z));
  const y = RWY.elev;

  // painted markings: quads sharing one worn-paint texture
  const paint = canvas(256, 256, (g) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 256, 256);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(0,0,0,${Math.random() * 0.16})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random(), 1 + Math.random());
    }
  });
  const quads: THREE.BufferGeometry[] = [];
  const q = (x: number, z: number, w: number, l: number) => {
    const g = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(x, 0, z);
    const p = g.attributes.position,
      u = g.attributes.uv;
    for (let i = 0; i < 4; i++) u.setXY(i, p.getX(i) / 3, p.getZ(i) / 3);
    quads.push(g);
  };
  const H = RWY.len / 2,
    hw = RWY.width / 2;
  for (const s of [-1, 1]) q(s * (hw - 0.9), 0, 0.9, RWY.len);
  for (let z = -H + 100; z < H - 100; z += 61) q(0, z, 0.9, 36.6);
  const shift = (e: number) => (e > 0 ? RWY.displaced : 0);
  for (const e of [-1, 1]) {
    const at = (dist: number) => e * (H - shift(e) - dist); // e = +1 is the landing end
    const bars = Math.floor((hw - 3) / 3.5);
    for (let i = 0; i < bars; i++) for (const s of [-1, 1]) q(s * (2.7 + i * 3.5), at(6 + 22.9), 1.75, 45.7);
    q(0, at(1), RWY.width, 1.5);
    for (const s of [-1, 1]) {
      if (RWY.len < 1500) {
        q(s * 6, at(160), 4, 30);
        continue;
      }
      q(s * (hw - 11), at(311 + 22.9), 9.1, 45.7); // aiming point
      for (const [dist, bars] of [
        [152, 3],
        [457, 2],
        [610, 1],
      ])
        for (let k = 0; k < bars; k++) q(s * (9.2 + 0.9 + k * 3.35), at(dist + 11), 1.8, 22.9);
    }
  }
  const markMat = new THREE.MeshStandardMaterial({
    map: paint,
    transparent: true,
    opacity: 0.86,
    color: 0xe9e7e0,
    roughness: 0.8,
    envMapIntensity: 0.5,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -14,
  });
  const marks = new THREE.Mesh(mergeGeometries(quads), markMat);
  marks.position.y = y + 0.09;
  marks.receiveShadow = true;
  marks.renderOrder = 1;
  scene.add(marks);
  const decal = (
    t: THREE.Texture,
    w: number,
    l: number,
    x: number,
    z: number,
    ry: number,
    order: number,
    opacity = 1,
  ) => {
    const p = new THREE.Mesh(
      new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: t,
        transparent: true,
        opacity,
        depthWrite: false,
        roughness: 0.85,
        envMapIntensity: 0.4,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -16,
      }),
    );
    p.position.set(x, y + 0.092, z);
    p.rotation.y = ry;
    p.renderOrder = order;
    p.receiveShadow = true;
    scene.add(p);
  };
  // number, and for parallel runways the letter below it
  const sign = (label: string, e: number, at: number, w: number) =>
    decal(
      canvas(
        512,
        512,
        (g) => {
          g.scale(2, 2);
          g.fillStyle = 'rgba(226,224,217,0.9)';
          g.font = 'bold 250px "Arial Narrow", Arial, sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(label, 128, 140, 230);
        },
        false,
      ),
      w,
      18.3,
      0,
      e * (H - shift(e) - at),
      e > 0 ? 0 : Math.PI,
      1,
    );
  for (const [id, e] of [
    [RWY.id, 1],
    [RWY.back, -1],
  ] as [string, number][]) {
    const letter = id.replace(/\d/g, '');
    if (letter) sign(letter, e, 66, 11);
    sign(id.replace(/\D/g, ''), e, letter ? 90 : 66, 14);
  }
  // ---- lights (emissive lenses on low fixtures) ----
  const lens = new THREE.SphereGeometry(0.11, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2),
    stand = new THREE.CylinderGeometry(0.05, 0.09, 0.3, 7).translate(0, 0.15, 0);
  const lamps = (list: [number, number][], color: number, boost: number) => {
    const a = new THREE.InstancedMesh(
        lens,
        new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(boost) }),
        list.length,
      ),
      b = new THREE.InstancedMesh(
        stand,
        new THREE.MeshStandardMaterial({ color: 0xd8a21a, roughness: 0.6 }),
        list.length,
      );
    const M = new THREE.Matrix4();
    list.forEach(([x, z], i) => {
      const g = heightAt(x, z);
      b.setMatrixAt(i, M.makeTranslation(x, g, z));
      a.setMatrixAt(i, M.makeTranslation(x, g + 0.3, z));
    });
    a.computeBoundingSphere();
    b.computeBoundingSphere();
    scene.add(a, b);
  };
  const edge: [number, number][] = [],
    thr: [number, number][] = [],
    end: [number, number][] = [],
    app: [number, number][] = [];
  for (let z = -H; z <= H; z += 60) for (const s of [-1, 1]) edge.push([s * (hw + 2.2), z]);
  for (let i = -5; i <= 5; i++) {
    thr.push([i * (hw / 5.3), H - RWY.displaced + 3]);
    end.push([i * (hw / 5.3), -H - 3]);
  }
  for (let k = 1; k <= 7; k++) for (let i = -2; i <= 2; i++) app.push([i * 1.1, H + 61 * k]);
  for (let i = -6; i <= 6; i++) if (Math.abs(i) > 2) app.push([i * 2.6, H + 305]);
  // the light itself: a point that stays visible from miles away, as real runway lights do
  const spots: number[] = [];
  const shine = (list: [number, number][], c: number, size: number, flash?: (i: number) => number) => {
    const k = new THREE.Color(c);
    list.forEach(([x, z], i) => spots.push(x, heightAt(x, z) + 0.45, z, k.r, k.g, k.b, size, flash ? flash(i) : 0));
  };
  const last = (z: number) => z < -H + 600 || (RWY.len < 1500 && z < -H + 300),
    precise = RWY.len > 1500,
    centre: [number, number][] = [],
    zone: [number, number][] = [],
    rabbit: [number, number][] = [],
    far: [number, number][] = [],
    taxi: [number, number][] = [];
  shine(
    edge.filter(([, z]) => !last(z)),
    0xffe9c8,
    1,
  );
  shine(
    edge.filter(([, z]) => last(z)),
    0xffb838,
    1,
  );
  shine(thr, 0x28ff60, 1.2);
  shine(end, 0xff2414, 1.1);
  if (precise) {
    for (let z = -H + 15; z < H - RWY.displaced; z += 30) centre.push([0.6, z]);
    for (let z = 30; z < 900; z += 30)
      for (const s of [-1, 1]) for (const o of [9.5, 11, 12.5]) zone.push([s * o, H - RWY.displaced - z]);
    for (let k = 8; k <= 14; k++) for (let i = -2; i <= 2; i++) far.push([i * 1.1, H + 61 * k]);
    for (let k = 14; k >= 5; k--) rabbit.push([0, H + 61 * k]);
    shine(centre, 0xfff2e0, 0.5);
    shine(zone, 0xfff2e0, 0.55);
    shine(app, 0xfff0d8, 1.3);
    shine(far, 0xfff0d8, 1.3);
    shine(rabbit, 0xffffff, 3, (i) => 0.02 + i * 0.033);
  }
  if (RWY.airport === 'ksba') for (let z = -H; z < H; z += 45) for (const x of [99, 136]) taxi.push([x, z]);
  shine(taxi, 0x2848ff, 0.8);
  {
    const n = spots.length / 8,
      P = new Float32Array(n * 3),
      C = new Float32Array(n * 3),
      S = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      P.set(spots.slice(i * 8, i * 8 + 3), i * 3);
      C.set(spots.slice(i * 8 + 3, i * 8 + 6), i * 3);
      S.set(spots.slice(i * 8 + 6, i * 8 + 8), i * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('tint', new THREE.BufferAttribute(C, 3));
    g.setAttribute('how', new THREE.BufferAttribute(S, 2));
    const p = new THREE.Points(g, lightMaterial());
    p.renderOrder = -6;
    scene.add(p);
  }
  lamps(edge, 0xfff0d0, 1.6);
  lamps(thr, 0x30ff70, 1.4);
  lamps(end, 0xff3020, 1.4);
  lamps(app, 0xfff4e0, 2.2);

  // ---- PAPI, left of runway 07 ----
  const papi: { m: THREE.MeshBasicMaterial; a: number }[] = [];
  [3.5, 3.17, 2.83, 2.5].forEach((ang, i) => {
    const x = -hw - 15 - i * 9;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.5, 0.8),
      new THREE.MeshStandardMaterial({ color: 0xc87f1a, roughness: 0.6 }),
    );
    box.position.set(x, y + 0.75, RWY.tdzZ);
    const mat = new THREE.MeshBasicMaterial({ fog: false });
    const lm = new THREE.Mesh(new THREE.CircleGeometry(0.42, 14), mat);
    lm.position.set(x, y + 0.77, RWY.tdzZ + 0.41);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex(),
        color: 0xffffff,
        transparent: true,
        depthWrite: false,
        fog: false,
        sizeAttenuation: false,
      }),
    );
    glow.scale.setScalar(0.009);
    glow.renderOrder = -6;
    glow.position.copy(lm.position).z += 0.3;
    glow.material.color = mat.color;
    scene.add(box, lm, glow);
    papi.push({ m: mat, a: ang });
  });
  return {
    update(_across: number, along: number, height: number) {
      const ang = THREE.MathUtils.radToDeg(Math.atan2(height - y - 0.7, Math.max(1, along - RWY.tdzZ)));
      for (const l of papi) l.m.color.setHex(ang > l.a ? 0xffffff : 0xff1a08);
    },
  };
}

let _glow: THREE.Texture;
function glowTex() {
  return (_glow ??= canvas(
    64,
    64,
    (g) => {
      const r = g.createRadialGradient(32, 32, 1, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.25, 'rgba(255,255,255,0.7)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
    },
    false,
  ));
}

export function buildWindsock(scene: THREE.Object3D, wind: THREE.Vector3) {
  const main = airportsIn(frame.region)[0], // the region's frame is centred on it
    x = -75,
    z = main.thrZ - 330,
    y = heightAt(x, z);
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.09, 6, 8),
    new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.5 }),
  );
  pole.position.set(x, y + 3, z);
  const sock = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.2, 2.8, 14, 6, true).rotateX(-Math.PI / 2).translate(0, 0, 1.4),
    new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      roughness: 0.9,
      map: canvas(8, 64, (g) => {
        for (let i = 0; i < 5; i++) {
          g.fillStyle = i % 2 ? '#f3f0ea' : '#f05a14';
          g.fillRect(0, i * 13, 8, 13);
        }
      }),
    }),
  );
  sock.position.set(x, y + 5.9, z);
  sock.userData.moves = true;
  scene.add(pole, sock);
  return (t: number) => {
    sock.rotation.set(
      0.45 - wind.length() * 0.07 + Math.sin(t * 3.1) * 0.05,
      Math.atan2(wind.x, wind.z) + Math.sin(t * 1.7) * 0.12,
      0,
      'YXZ',
    );
  };
}
