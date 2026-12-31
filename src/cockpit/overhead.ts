// A320 overhead panel. Positions are millimetres on the panel, measured from photographs: x from the left edge, y from
// the aft edge (top, as the pilot reads it). Every item with an id is a working switch of the systems model.
import * as THREE from 'three';
import { crisp, crispTexture } from './crisp';
import type { Systems, SwitchId } from '../sim/systems';
import { POSITIONS } from '../sim/systems';
import type { PokeTarget } from './cabin';
import type { CabinMaterials } from './materials';

type Kind = 'pb' | 'tog' | 'knob' | 'fire' | 'guard';
interface Item {
  k: Kind;
  x: number;
  y: number;
  label: string;
  id?: SwitchId;
  /** spoken name for the pointer label */
  name?: string;
}
export const OH = { w: 800, h: 700, colL: 215, colR: 585 };
const C = OH.colL,
  R = OH.colR;
const pb = (x: number, y: number, label: string, id?: SwitchId, name?: string): Item => ({
  k: 'pb',
  x,
  y,
  label,
  id,
  name,
});
const tog = (x: number, y: number, label: string, id?: SwitchId, name?: string): Item => ({
  k: 'tog',
  x,
  y,
  label,
  id,
  name,
});
const knob = (x: number, y: number, label: string, id?: SwitchId, name?: string): Item => ({
  k: 'knob',
  x,
  y,
  label,
  id,
  name,
});
const ITEMS: Item[] = [
  // ---- centre ----
  { k: 'fire', x: C + 75, y: 44, label: 'ENG 1', id: 'fire1', name: 'ENG 1 FIRE' },
  { k: 'fire', x: C + 185, y: 40, label: 'APU', id: 'fireApu', name: 'APU FIRE' },
  { k: 'fire', x: C + 295, y: 44, label: 'ENG 2', id: 'fire2', name: 'ENG 2 FIRE' },
  pb(C + 24, 30, 'AGENT 1'),
  pb(C + 128, 30, 'AGENT 2'),
  pb(C + 242, 30, 'AGENT 1'),
  pb(C + 347, 30, 'AGENT 2'),
  pb(C + 70, 137, 'ENG 1 PUMP', 'hydG', 'HYD GREEN PUMP'),
  { k: 'guard', x: C + 128, y: 132, label: 'RAT MAN ON' },
  pb(C + 185, 137, 'ELEC PUMP', 'hydB', 'HYD BLUE PUMP'),
  pb(C + 245, 116, 'PTU', 'ptu', 'HYD PTU'),
  pb(C + 300, 137, 'ENG 2 PUMP', 'hydY', 'HYD YELLOW PUMP'),
  pb(C + 345, 132, 'ELEC PUMP', 'hydYe', 'YELLOW ELEC PUMP'),
  pb(C + 185, 184, 'X FEED', 'xfeed', 'FUEL X FEED'),
  pb(C + 48, 214, 'L TK 1', 'pumpL1', 'FUEL PUMP L1'),
  pb(C + 82, 214, 'L TK 2', 'pumpL2', 'FUEL PUMP L2'),
  pb(C + 142, 214, 'CTR 1', 'pumpC1', 'FUEL PUMP CTR 1'),
  pb(C + 185, 214, 'MODE SEL'),
  pb(C + 228, 214, 'CTR 2', 'pumpC2', 'FUEL PUMP CTR 2'),
  pb(C + 288, 214, 'R TK 1', 'pumpR1', 'FUEL PUMP R1'),
  pb(C + 322, 214, 'R TK 2', 'pumpR2', 'FUEL PUMP R2'),
  pb(C + 30, 268, 'GALY & CAB', 'galley', 'GALLEY'),
  pb(C + 168, 262, 'BAT 1', 'bat1', 'BATTERY 1'),
  pb(C + 202, 262, 'BAT 2', 'bat2', 'BATTERY 2'),
  pb(C + 330, 268, 'AC ESS FEED'),
  pb(C + 185, 305, 'BUS TIE', 'bustie'),
  { k: 'guard', x: C + 28, y: 335, label: 'IDG 1' },
  pb(C + 74, 335, 'GEN 1', 'gen1', 'GENERATOR 1'),
  pb(C + 138, 335, 'APU GEN', 'apugen', 'APU GENERATOR'),
  pb(C + 235, 335, 'EXT PWR', 'ext', 'EXTERNAL POWER'),
  pb(C + 298, 335, 'GEN 2', 'gen2', 'GENERATOR 2'),
  { k: 'guard', x: C + 343, y: 335, label: 'IDG 2' },
  knob(C + 125, 388, 'COCKPIT'),
  knob(C + 185, 388, 'FWD CABIN'),
  knob(C + 245, 388, 'AFT CABIN'),
  pb(C + 338, 384, 'HOT AIR', 'hotair'),
  pb(C + 32, 415, 'PACK 1', 'pack1'),
  pb(C + 338, 418, 'PACK 2', 'pack2'),
  pb(C + 74, 455, 'ENG 1 BLEED', 'bleed1'),
  pb(C + 132, 455, 'RAM AIR', 'ramair'),
  pb(C + 185, 455, 'APU BLEED', 'apubleed'),
  knob(C + 240, 452, 'X BLEED'),
  pb(C + 296, 455, 'ENG 2 BLEED', 'bleed2'),
  pb(C + 30, 508, 'WING', 'aiWing', 'WING ANTI ICE'),
  pb(C + 92, 508, 'ENG 1', 'aiEng1', 'ENG 1 ANTI ICE'),
  pb(C + 126, 508, 'ENG 2', 'aiEng2', 'ENG 2 ANTI ICE'),
  pb(C + 185, 508, 'PROBE HEAT', 'probe', 'PROBE HEAT'),
  pb(C + 243, 508, 'MODE SEL'),
  knob(C + 294, 508, 'LDG ELEV'),
  pb(C + 345, 508, 'DITCHING', 'ditching'),
  tog(C + 28, 575, 'STROBE', 'strobe', 'STROBE LIGHTS'),
  tog(C + 66, 575, 'BEACON', 'beacon', 'BEACON LIGHT'),
  tog(C + 104, 575, 'WING', 'wingLt', 'WING LIGHTS'),
  tog(C + 142, 575, 'NAV & LOGO', 'nav', 'NAV LIGHTS'),
  tog(C + 28, 648, 'RWY TURN', 'rwyTurn', 'RUNWAY TURN OFF LIGHTS'),
  tog(C + 66, 648, 'LAND L', 'landL', 'LEFT LANDING LIGHT'),
  tog(C + 104, 648, 'LAND R', 'landR', 'RIGHT LANDING LIGHT'),
  tog(C + 142, 648, 'NOSE', 'nose', 'NOSE LIGHT'),
  pb(C + 192, 578, 'MASTER SW', 'apumaster', 'APU MASTER'),
  pb(C + 192, 640, 'START', 'apustart', 'APU START'),
  knob(C + 240, 578, 'OVHD INTEG'),
  tog(C + 290, 575, 'DOME', 'dome', 'DOME LIGHT'),
  tog(C + 338, 575, 'ANN LT'),
  tog(C + 240, 648, 'SEAT BELTS', 'belts', 'SEAT BELT SIGN'),
  tog(C + 285, 648, 'NO SMOKING', 'smoke', 'NO SMOKING SIGN'),
  tog(C + 338, 648, 'EMER EXIT', 'emer', 'EMERGENCY EXIT LIGHT'),
  // ---- left ----
  pb(45, 72, 'ADR 1'),
  pb(107, 72, 'ADR 3'),
  pb(170, 72, 'ADR 2'),
  knob(45, 132, 'IR 1', 'ir1', 'ADIRS IR 1'),
  knob(107, 132, 'IR 3', 'ir3', 'ADIRS IR 3'),
  knob(170, 132, 'IR 2', 'ir2', 'ADIRS IR 2'),
  pb(50, 238, 'ELAC 1', 'elac1'),
  pb(107, 238, 'SEC 1', 'sec1'),
  pb(164, 238, 'FAC 1', 'fac1'),
  pb(50, 298, 'COMMAND'),
  pb(107, 298, 'HORN OFF'),
  tog(164, 298, 'CAPT & PURS'),
  { k: 'guard', x: 40, y: 358, label: 'EMER GEN TEST' },
  pb(98, 358, 'GEN 1 LINE'),
  { k: 'guard', x: 160, y: 358, label: 'MAN ON' },
  pb(28, 414, 'TERR'),
  pb(66, 414, 'SYS'),
  pb(104, 414, 'G/S'),
  pb(142, 414, 'FLAP'),
  pb(180, 414, 'LDG FLAP 3'),
  pb(50, 466, 'GND CTL'),
  pb(107, 466, 'CVR ERASE'),
  pb(164, 466, 'CVR TEST'),
  { k: 'guard', x: 45, y: 522, label: 'MASK MAN ON' },
  pb(107, 522, 'PASSENGER'),
  pb(164, 522, 'CREW SUPPLY'),
  pb(36, 580, 'MECH'),
  pb(82, 580, 'FWD'),
  pb(128, 580, 'AFT'),
  pb(174, 580, 'EMER'),
  pb(50, 648, 'RAIN RPLNT'),
  knob(140, 648, 'WIPER', 'wiperL', 'LEFT WIPER'),
  // ---- right ----
  pb(R + 32, 118, 'VHF 1'),
  pb(R + 68, 118, 'VHF 2'),
  pb(R + 104, 118, 'VHF 3'),
  pb(R + 140, 118, 'HF 1'),
  pb(R + 176, 118, 'HF 2'),
  knob(R + 60, 172, 'VOL'),
  knob(R + 150, 172, 'TUNE'),
  pb(R + 34, 238, 'ELAC 2', 'elac2'),
  pb(R + 82, 238, 'SEC 2', 'sec2'),
  pb(R + 130, 238, 'SEC 3', 'sec3'),
  pb(R + 178, 238, 'FAC 2', 'fac2'),
  pb(R + 30, 300, 'HOT AIR'),
  knob(R + 80, 305, 'FWD CARGO'),
  knob(R + 135, 305, 'AFT CARGO'),
  pb(R + 185, 300, 'ISOL VALVE'),
  { k: 'guard', x: R + 40, y: 368, label: 'FWD DISCH' },
  pb(R + 107, 368, 'TEST'),
  { k: 'guard', x: R + 174, y: 368, label: 'AFT DISCH' },
  pb(R + 50, 430, 'BLOWER'),
  pb(R + 107, 430, 'EXTRACT'),
  pb(R + 164, 430, 'CAB FANS'),
  pb(R + 34, 492, 'MAN START 1'),
  pb(R + 82, 492, 'MAN START 2'),
  pb(R + 134, 492, 'N1 MODE 1'),
  pb(R + 180, 492, 'N1 MODE 2'),
  pb(R + 60, 570, 'CARGO LT'),
  pb(R + 150, 570, 'MAINT'),
  knob(R + 75, 648, 'WIPER', 'wiperR', 'RIGHT WIPER'),
  pb(R + 164, 648, 'RAIN RPLNT'),
];
/** section boxes: x, y, w, h, title, vertical title on the side */
const BOXES: [number, number, number, number, string, boolean?][] = [
  [C, 0, 370, 82, 'FIRE', true],
  [C, 82, 370, 76, 'HYD', true],
  [C, 158, 370, 74, 'FUEL', true],
  [C, 232, 370, 124, 'ELEC', true],
  [C, 356, 370, 122, 'AIR COND', true],
  [C, 478, 160, 54, 'ANTI ICE'],
  [C + 160, 478, 56, 54, ''],
  [C + 216, 478, 154, 54, 'CABIN PRESS'],
  [C, 532, 168, 168, 'EXT LT'],
  [C + 168, 532, 48, 168, 'APU'],
  [C + 216, 532, 154, 84, 'INT LT'],
  [C + 216, 616, 154, 84, 'SIGNS'],
  [0, 0, C, 200, 'ADIRS'],
  [0, 200, C, 62, 'FLT CTL'],
  [0, 262, C, 60, 'EVAC'],
  [0, 322, C, 58, 'EMER ELEC PWR'],
  [0, 380, C, 52, 'GPWS'],
  [0, 432, C, 54, 'RCDR'],
  [0, 486, C, 58, 'OXYGEN'],
  [0, 544, C, 60, 'CALLS'],
  [0, 604, C, 96, ''],
  [R, 0, 215, 200, 'RADIO'],
  [R, 200, 215, 62, 'FLT CTL'],
  [R, 262, 215, 76, 'CARGO HEAT'],
  [R, 338, 215, 56, 'CARGO SMOKE'],
  [R, 394, 215, 60, 'VENTILATION'],
  [R, 454, 215, 66, 'ENG'],
  [R, 520, 215, 84, ''],
  [R, 604, 215, 96, ''],
];
/** green flow lines */
const FLOW: [number, number][][] = [
  [
    [C + 70, 125],
    [C + 70, 98],
  ],
  [
    [C + 185, 125],
    [C + 185, 98],
  ],
  [
    [C + 300, 125],
    [C + 300, 98],
  ],
  [
    [C + 70, 103],
    [C + 300, 103],
  ],
  [
    [C + 345, 120],
    [C + 345, 108],
    [C + 300, 108],
  ],
  [
    [C + 65, 200],
    [C + 65, 172],
  ],
  [
    [C + 305, 200],
    [C + 305, 172],
  ],
  [
    [C + 65, 178],
    [C + 305, 178],
  ],
  [
    [C + 142, 200],
    [C + 142, 178],
  ],
  [
    [C + 228, 200],
    [C + 228, 178],
  ],
  [
    [C + 74, 322],
    [C + 74, 246],
  ],
  [
    [C + 298, 322],
    [C + 298, 246],
  ],
  [
    [C + 74, 288],
    [C + 298, 288],
  ],
  [
    [C + 138, 322],
    [C + 138, 312],
    [C + 235, 312],
    [C + 235, 322],
  ],
  [
    [C + 185, 292],
    [C + 185, 288],
  ],
  [
    [C + 48, 420],
    [C + 322, 420],
  ],
  [
    [C + 74, 442],
    [C + 74, 420],
  ],
  [
    [C + 296, 442],
    [C + 296, 420],
  ],
  [
    [C + 185, 442],
    [C + 185, 430],
    [C + 240, 430],
    [C + 240, 420],
  ],
];

const PX = 2.56; // background resolution, pixels per millimetre

function background() {
  const c = document.createElement('canvas');
  c.width = OH.w * PX;
  c.height = Math.round(OH.h * PX);
  const g = c.getContext('2d');
  g.scale(PX, PX);
  g.fillStyle = '#5a6b75';
  g.fillRect(0, 0, OH.w, OH.h);
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},0.022)`;
    g.fillRect(Math.random() * OH.w, Math.random() * OH.h, 2, 2);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [x, y, w, h, t, side] of BOXES) {
    g.strokeStyle = 'rgba(14,20,24,.85)';
    g.lineWidth = 1.6;
    g.strokeRect(x + 0.8, y + 0.8, w - 1.6, h - 1.6);
    g.strokeStyle = 'rgba(255,255,255,.16)';
    g.lineWidth = 0.6;
    g.strokeRect(x + 2.2, y + 2.2, w - 4.4, h - 4.4);
    for (const [sx, sy] of [
      [x + 6, y + 6],
      [x + w - 6, y + 6],
      [x + 6, y + h - 6],
      [x + w - 6, y + h - 6],
    ]) {
      g.fillStyle = '#8b979e';
      g.beginPath();
      g.arc(sx, sy, 2.4, 0, 7);
      g.fill();
      g.strokeStyle = '#2c353a';
      g.lineWidth = 0.7;
      g.beginPath();
      g.moveTo(sx - 1.6, sy - 1);
      g.lineTo(sx + 1.6, sy + 1);
      g.stroke();
    }
    g.fillStyle = '#f2f5f6';
    if (side) {
      g.font = 'bold 8.5px Arial, sans-serif';
      for (const q of [x + 9, x + w - 9])
        [...t].forEach((ch, i) => ch !== ' ' && g.fillText(ch, q, y + h / 2 + (i - (t.length - 1) / 2) * 9));
    } else if (t) {
      g.font = 'bold 8px Arial, sans-serif';
      g.fillText(t, x + w / 2, y + 9);
    }
  }
  g.strokeStyle = '#35d06a';
  g.lineWidth = 1.7;
  for (const l of FLOW) {
    g.beginPath();
    l.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }
  const tag = (x: number, y: number, t: string) => {
    g.font = 'bold 6.4px Arial, sans-serif';
    const w = g.measureText(t).width + 6;
    g.fillStyle = '#5a6b75';
    g.fillRect(x - w / 2, y - 5, w, 10);
    g.strokeStyle = '#f2f5f6';
    g.lineWidth = 0.8;
    g.strokeRect(x - w / 2, y - 5, w, 10);
    g.fillStyle = '#f2f5f6';
    g.fillText(t, x, y + 0.5);
  };
  tag(C + 70, 92, 'GREEN');
  tag(C + 185, 92, 'BLUE');
  tag(C + 300, 92, 'YELLOW');
  tag(C + 65, 167, 'ENG 1');
  tag(C + 305, 167, 'ENG 2');
  tag(C + 74, 243, 'DC BUS 1');
  tag(C + 298, 243, 'DC BUS 2');
  for (const it of ITEMS) {
    const r = it.k === 'fire' ? 24 : it.k === 'knob' ? 15 : it.k === 'tog' ? 13 : 9;
    g.fillStyle = '#f4f6f7';
    g.font = `700 ${it.k === 'fire' ? 10 : 6.6}px "Arial Narrow", Arial, sans-serif`;
    g.fillText(it.label, it.x, it.y - r - (it.k === 'fire' ? 9 : 5));
    if (it.k === 'tog') {
      g.fillStyle = '#c9d0d4';
      g.beginPath();
      g.arc(it.x, it.y, 6.5, 0, 7);
      g.fill();
      g.fillStyle = '#7d888e';
      g.beginPath();
      g.arc(it.x, it.y, 4.4, 0, 7);
      g.fill();
      g.fillStyle = '#f4f6f7';
      g.font = '700 5.8px "Arial Narrow", Arial, sans-serif';
      const n = it.id ? (POSITIONS[it.id] ?? 2) : 2,
        three =
          it.id === 'nose' ? ['T.O', 'TAXI', 'OFF'] : it.id === 'dome' ? ['BRT', 'DIM', 'OFF'] : ['ON', 'AUTO', 'OFF'];
      const set = n === 3 ? three : ['ON', '', 'OFF'];
      set.forEach((q, i) => q && g.fillText(q, it.x + (i === 1 ? 15 : 13), it.y + (i - 1) * 9));
    }
    if (it.k === 'pb') {
      g.strokeStyle = '#20282c';
      g.lineWidth = 1.2;
      g.strokeRect(it.x - 9.4, it.y - 9.4, 18.8, 18.8);
    }
    if (it.k === 'knob') {
      g.strokeStyle = '#f4f6f7';
      g.lineWidth = 0.7;
      g.beginPath();
      for (let a = -2.3; a <= 2.31; a += 0.575) {
        g.moveTo(it.x + Math.sin(a) * 14, it.y - Math.cos(a) * 14);
        g.lineTo(it.x + Math.sin(a) * 16.5, it.y - Math.cos(a) * 16.5);
      }
      g.stroke();
    }
  }
  // battery voltmeters and radio frequency windows
  g.fillStyle = '#0a0c0d';
  for (const [x, y, w, h] of [
    [C + 108, 254, 34, 15],
    [C + 226, 254, 34, 15],
    [R + 24, 34, 70, 26],
    [R + 120, 34, 70, 26],
  ])
    g.fillRect(x, y, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildOverhead(M: CabinMaterials, targets: PokeTarget[], toDeck: THREE.Matrix4) {
  const root = new THREE.Group();
  const W = OH.w / 1000,
    H = OH.h / 1000,
    X = (mm: number) => mm / 1000 - W / 2,
    Y = (mm: number) => H / 2 - mm / 1000;
  const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.03, H + 0.03, 0.05), M.plastic(0x2b3338, 0.6));
  back.position.z = -0.027;
  const map = background(),
    faceMat = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.62,
      envMapIntensity: 1.1,
      // panel lighting: brighter with the dome light
      emissiveMap: map,
      emissive: 0xffffff,
      emissiveIntensity: 0.3,
    });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), faceMat);
  root.add(back, face);

  const of = (k: Kind) => ITEMS.filter((i) => i.k === k);
  const inst = (g: THREE.BufferGeometry, m: THREE.Material, list: Item[]) => {
    const o = new THREE.InstancedMesh(g, m, list.length);
    o.frustumCulled = false;
    root.add(o);
    return o;
  };
  const m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    e = new THREE.Euler(),
    p = new THREE.Vector3(),
    one = new THREE.Vector3(1, 1, 1);
  const place = (o: THREE.InstancedMesh, i: number, it: Item, z: number, rx = 0, rz = 0) =>
    o.setMatrixAt(i, m4.compose(p.set(X(it.x), Y(it.y), z), q.setFromEuler(e.set(rx, 0, rz)), one));

  const pbs = of('pb'),
    togs = of('tog'),
    knobs = of('knob'),
    fires = of('fire'),
    guards = of('guard');
  const black = M.plastic(0x15181a, 0.42),
    ivory = M.plastic(0xd9d6cc, 0.45),
    red = M.plastic(0xb81510, 0.38);
  for (const m of [black, ivory, red]) m.emissive.copy(m.color);
  const pbM = inst(new THREE.BoxGeometry(0.0165, 0.0165, 0.007), black, pbs);
  // paddle toggles and winged rotary knobs, as on the real panel
  const togM = inst(
    new THREE.CylinderGeometry(0.0042, 0.0026, 0.021, 10)
      .scale(1.25, 1, 0.8)
      .translate(0, 0.0105, 0)
      .rotateX(Math.PI / 2),
    ivory,
    togs,
  );
  const knobBase = inst(
    new THREE.CylinderGeometry(0.0105, 0.0118, 0.009, 24).rotateX(Math.PI / 2).translate(0, 0, 0.0045),
    ivory,
    knobs,
  );
  const knobM = inst(new THREE.BoxGeometry(0.0062, 0.024, 0.011).translate(0, 0.001, 0.0135), ivory, knobs);
  const guardM = inst(new THREE.BoxGeometry(0.019, 0.026, 0.013).translate(0, 0, 0.0065), red, guards);
  const fireM = inst(new THREE.BoxGeometry(0.05, 0.036, 0.012).translate(0, 0, 0.006), red, fires);
  knobs.forEach((k, i) => place(knobBase, i, k, 0));
  guards.forEach((k, i) => place(guardM, i, k, 0));

  // lit legends: one transparent canvas over all buttons, redrawn only when something changes
  const LP = 2.4,
    lc = document.createElement('canvas');
  lc.width = OH.w * LP;
  lc.height = OH.h * LP;
  const lg = lc.getContext('2d'),
    ltex = new THREE.CanvasTexture(lc);
  ltex.colorSpace = THREE.SRGBColorSpace;
  crispTexture(ltex);
  const lights = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    crisp(
      new THREE.MeshBasicMaterial({ map: ltex, transparent: true, depthWrite: false, toneMapped: false, fog: false }),
      'screen',
    ),
  );
  lights.position.z = 0.0074;
  lights.renderOrder = 3;
  lights.userData.dyn = true;
  root.add(lights);

  // tilted up towards the back, above and between the pilots
  root.position.set(0, 0.485, -0.16);
  const slope = 0.31;
  root.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, Math.sin(slope), Math.cos(slope)),
      new THREE.Vector3(0, -Math.cos(slope), Math.sin(slope)),
    ),
  );
  root.updateMatrix();
  const own = new Map<Item, PokeTarget>();
  for (const it of ITEMS) {
    if (!it.id) continue;
    const t: PokeTarget = {
      id: 'sw:' + it.id,
      label: it.name ?? it.label,
      pos: new THREE.Vector3(X(it.x), Y(it.y), it.k === 'tog' || it.k === 'knob' ? 0.02 : 0.008)
        .applyMatrix4(root.matrix)
        .applyMatrix4(toDeck),
      n: new THREE.Vector3(0, 0, 1).transformDirection(root.matrix),
      r: it.k === 'fire' ? 0.024 : 0.013,
      hot: 0,
    };
    own.set(it, t);
    targets.push(t);
  }

  let rev = -1,
    wasHot = false,
    blink = false;
  return {
    root,
    update(sys: Systems, time: number) {
      const hot = [...own.values()].some((t) => t.hot > 0),
        b = sys.align < 1 && Math.floor(time * 2) % 2 === 0;
      if (rev === sys.rev && !hot && !wasHot && b === blink) return;
      rev = sys.rev;
      wasHot = hot;
      blink = b;
      pbs.forEach((it, i) => place(pbM, i, it, 0.0035 - (own.get(it)?.hot > 0 ? 0.0025 : 0)));
      fires.forEach((it, i) => place(fireM, i, it, it.id && sys.sw[it.id] ? -0.005 : 0));
      togs.forEach((it, i) => {
        const n = it.id ? (POSITIONS[it.id] ?? 2) : 2,
          k = it.id ? sys.sw[it.id] / (n - 1) : 0;
        place(togM, i, it, 0, 0.42 - k * 0.84);
      });
      knobs.forEach((it, i) => {
        const n = it.id ? (POSITIONS[it.id] ?? 2) : 1;
        place(knobM, i, it, 0, 0, it.id ? 0.7 - (sys.sw[it.id] / Math.max(1, n - 1)) * 1.4 : 0);
      });
      for (const o of [pbM, fireM, togM, knobM]) o.instanceMatrix.needsUpdate = true;
      faceMat.emissiveIntensity = sys.dc ? [0.16, 0.34, 0.55][sys.sw.dome] : 0.06;
      black.emissiveIntensity = red.emissiveIntensity = ivory.emissiveIntensity = sys.dc ? 0.28 : 0.05;
      const g = lg;
      g.setTransform(LP, 0, 0, LP, 0, 0);
      g.clearRect(0, 0, OH.w, OH.h);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const it of pbs) {
        if (!it.id) continue;
        const l = sys.light(it.id);
        l.forEach(([t, c], i) => {
          const y = it.y + (l.length > 1 ? (i ? 4.2 : -4.2) : t === 'OFF' || t === 'ON' ? 4.2 : -4.2);
          g.font = `bold ${t.length > 4 ? 5.2 : 6.8}px "Arial Narrow", Arial, sans-serif`;
          g.fillStyle = c;
          g.fillText(t, it.x, y);
          if (t === 'OFF' || t === 'ON') {
            g.strokeStyle = c;
            g.lineWidth = 0.7;
            g.strokeRect(it.x - 7, y - 3.6, 14, 7.2);
          }
        });
      }
      for (const it of fires) {
        g.fillStyle = sys.dc ? '#ffb0a4' : '#5a1712';
        g.font = 'bold 9px Arial, sans-serif';
        g.fillText('FIRE', it.x, it.y - 3);
        g.font = 'bold 6px Arial, sans-serif';
        g.fillText(sys.sw[it.id] ? 'PUSHED' : 'PUSH', it.x, it.y + 8);
      }
      if (sys.dc) {
        g.fillStyle = '#ffd9a0';
        g.font = 'bold 11px Menlo, monospace';
        const volts = sys.ac ? '28.2' : '25.6';
        g.fillText(sys.sw.bat1 ? volts : '26.1', C + 125, 262);
        g.fillText(sys.sw.bat2 ? volts : '26.1', C + 243, 262);
        g.fillStyle = '#ffb060';
        g.font = 'bold 15px Menlo, monospace';
        g.fillText('119.70', R + 59, 47.5);
        g.fillText('121.50', R + 155, 47.5);
      }
      ltex.needsUpdate = true;
    },
  };
}
