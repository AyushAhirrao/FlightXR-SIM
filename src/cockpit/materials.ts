// Procedural PBR materials for the cockpit. Everything is generated at start-up from seeded noise, so there are
// no image downloads and the look is reproducible.
import * as THREE from 'three';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(
  size: number,
  draw: (g: CanvasRenderingContext2D, s: number) => void,
  srgb: boolean,
  repeat = 1,
) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Fine moulded-plastic grain (height map). */
export function grainTexture() {
  return canvasTexture(
    256,
    (g, s) => {
      const r = rng(11);
      g.fillStyle = '#808080';
      g.fillRect(0, 0, s, s);
      for (let i = 0; i < 26000; i++) {
        const v = 90 + r() * 80;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(r() * s, r() * s, 1 + r() * 1.5, 1 + r() * 1.5);
      }
    },
    false,
    10,
  );
}

/** Leather: pores plus a darker crease network. Returns colour and bump maps. */
export function leatherTextures(base: string) {
  const map = canvasTexture(
    512,
    (g, s) => {
      const r = rng(5);
      g.fillStyle = base;
      g.fillRect(0, 0, s, s);
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.12})`;
        g.beginPath();
        g.arc(r() * s, r() * s, 0.8 + r() * 1.6, 0, 7);
        g.fill();
      }
    },
    true,
    4,
  );
  const bump = canvasTexture(
    512,
    (g, s) => {
      const r = rng(6);
      g.fillStyle = '#9a9a9a';
      g.fillRect(0, 0, s, s);
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = `rgba(30,30,30,${0.35 + r() * 0.4})`;
        g.beginPath();
        g.arc(r() * s, r() * s, 1 + r() * 1.8, 0, 7);
        g.fill();
      }
      g.strokeStyle = 'rgba(40,40,40,0.5)';
      g.lineWidth = 1.5;
      for (let i = 0; i < 60; i++) {
        g.beginPath();
        let x = r() * s,
          y = r() * s;
        g.moveTo(x, y);
        for (let k = 0; k < 6; k++) g.lineTo((x += (r() - 0.5) * 50), (y += (r() - 0.5) * 50));
        g.stroke();
      }
    },
    false,
    4,
  );
  return { map, bump };
}

/** Woven fabric (headliner, carpet). */
export function fabricTextures(base: string, line: string) {
  const make = (srgb: boolean) =>
    canvasTexture(
      256,
      (g, s) => {
        g.fillStyle = srgb ? base : '#888';
        g.fillRect(0, 0, s, s);
        g.strokeStyle = srgb ? line : '#555';
        g.lineWidth = 1;
        for (let i = 0; i < s; i += 3) {
          g.globalAlpha = 0.5;
          g.beginPath();
          g.moveTo(i, 0);
          g.lineTo(i, s);
          g.stroke();
          g.beginPath();
          g.moveTo(0, i + 1);
          g.lineTo(s, i + 1);
          g.stroke();
        }
        g.globalAlpha = 1;
      },
      srgb,
      18,
    );
  return { map: make(true), bump: make(false) };
}

/** Brushed metal roughness variation. */
export function brushedTexture() {
  return canvasTexture(
    256,
    (g, s) => {
      const r = rng(3);
      g.fillStyle = '#707070';
      g.fillRect(0, 0, s, s);
      for (let i = 0; i < 1400; i++) {
        const v = 80 + r() * 110;
        g.fillStyle = `rgba(${v},${v},${v},0.35)`;
        g.fillRect(0, r() * s, s, 1);
      }
    },
    false,
    3,
  );
}

export interface CockpitMaterials {
  plastic: (color: number, rough?: number) => THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  yokeLeather: THREE.MeshStandardMaterial;
  headliner: THREE.MeshStandardMaterial;
  carpet: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  instrumentGlass: THREE.MeshStandardMaterial;
}

export function createCockpitMaterials(): CockpitMaterials {
  const grain = grainTexture();
  const brushed = brushedTexture();
  const lea = leatherTextures('#4a3b2e');
  const yl = leatherTextures('#17181a');
  const hl = fabricTextures('#9aa0a8', '#7d838b');
  const cp = fabricTextures('#34383e', '#25282d');
  return {
    plastic: (color, rough = 0.62) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: rough,
        metalness: 0,
        bumpMap: grain,
        bumpScale: 0.6,
        envMapIntensity: 0.06,
      }),
    leather: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: lea.map,
      bumpMap: lea.bump,
      bumpScale: 1.4,
      roughness: 0.55,
      envMapIntensity: 0.1,
    }),
    yokeLeather: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: yl.map,
      bumpMap: yl.bump,
      bumpScale: 1.6,
      roughness: 0.5,
      envMapIntensity: 0.1,
    }),
    headliner: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hl.map,
      bumpMap: hl.bump,
      bumpScale: 0.8,
      roughness: 0.95,
      envMapIntensity: 0.06,
    }),
    carpet: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: cp.map,
      bumpMap: cp.bump,
      bumpScale: 1.2,
      roughness: 1,
      envMapIntensity: 0.04,
    }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd2d6dd, metalness: 1, roughness: 0.2, envMapIntensity: 0.9 }),
    steel: new THREE.MeshStandardMaterial({
      color: 0x9aa0a8,
      metalness: 0.9,
      roughness: 0.38,
      roughnessMap: brushed,
      envMapIntensity: 1,
    }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0e0f10, roughness: 0.85, bumpMap: grain, bumpScale: 0.8 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x9fb8c4,
      transparent: true,
      opacity: 0.07,
      roughness: 0.04,
      metalness: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      envMapIntensity: 0.7,
    }),
    // adds only the reflection on top of the gauge faces below it
    instrumentGlass: new THREE.MeshStandardMaterial({
      color: 0x000000,
      roughness: 0.03,
      metalness: 0,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      envMapIntensity: 0.012,
    }),
  };
}
