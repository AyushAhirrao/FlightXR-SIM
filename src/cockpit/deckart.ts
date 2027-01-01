// Painted surfaces of the A320 flight deck: engraved labels, panel seams, quarter-turn fasteners, wear, and the soft
// contact shadows around everything mounted on a panel. All drawing is in millimetres.
import * as THREE from 'three';
import { LOW_MEMORY } from '../world/assets';
import { type Cap, noteCaps } from './caps';

export type Mm = CanvasRenderingContext2D;
export const PANEL = '#566570'; // Airbus blue-grey as lit
const INK = '#e9eef0';

/** buttons and dials of the panel being painted */
let raised: Cap[] = [];
/** Canvas texture of w x h millimetres. */
export function art(w: number, h: number, px: number, draw: (g: Mm) => void) {
  const c = document.createElement('canvas');
  // finer than the headset shows, up to a size every graphics chip takes easily
  px = Math.min(px * (LOW_MEMORY ? 1.5 : 1.9), 3600 / Math.max(w, h), Math.sqrt(7e6 / (w * h)));
  c.width = Math.round(w * px);
  c.height = Math.round(h * px);
  const g = c.getContext('2d');
  g.scale(c.width / w, c.height / h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  raised = [];
  draw(g);
  const t = new THREE.CanvasTexture(c);
  noteCaps(t, w, h, raised);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
let seed = 5;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Sprayed metal: slight mottling, brighter towards the top where the windows are, scuffed edges. */
export function base(g: Mm, w: number, h: number, col = PANEL, shade = 0.22) {
  g.fillStyle = col;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 26; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.035)' : 'rgba(255,255,255,.03)';
    g.fillRect(rnd() * w, rnd() * h, 1.2, 1.2);
  }
  for (let i = 0; i < (w * h) / 5200; i++) {
    g.strokeStyle = `rgba(255,255,255,${0.02 + rnd() * 0.05})`;
    g.lineWidth = 0.25;
    const x = rnd() * w,
      y = rnd() * h;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 26, y + (rnd() - 0.5) * 8);
    g.stroke();
  }
  const s = g.createLinearGradient(0, 0, 0, h);
  s.addColorStop(0, `rgba(0,0,0,${shade * 1.5})`);
  s.addColorStop(0.16, 'rgba(0,0,0,0)');
  s.addColorStop(1, `rgba(0,0,0,${shade})`);
  g.fillStyle = s;
  g.fillRect(0, 0, w, h);
}
/** Soft shadow a mounted part throws on the panel, a little below it. */
export function contact(g: Mm, x: number, y: number, w: number, h: number, r = 6, blur = 9, a = 0.6) {
  g.save();
  g.shadowColor = `rgba(0,0,0,${a})`;
  g.shadowBlur = blur * 2.4;
  g.shadowOffsetY = blur * 0.8;
  g.fillStyle = '#23292d';
  g.beginPath();
  g.roundRect(x - w / 2, y - h / 2, w, h, r);
  g.fill();
  g.restore();
}
export function screw(g: Mm, x: number, y: number, r = 2.6) {
  g.save();
  g.shadowColor = 'rgba(0,0,0,.55)';
  g.shadowBlur = 3;
  g.shadowOffsetY = 1;
  g.fillStyle = '#8f9aa0';
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
  g.restore();
  g.fillStyle = '#6b767c';
  g.beginPath();
  g.arc(x, y, r * 0.72, 0, 7);
  g.fill();
  g.strokeStyle = '#23292d';
  g.lineWidth = r * 0.3;
  const a = rnd() * 3;
  g.beginPath();
  g.moveTo(x - Math.cos(a) * r * 0.6, y - Math.sin(a) * r * 0.6);
  g.lineTo(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6);
  g.stroke();
}
/** A separate plate: dark gap around it, lit upper edge, fasteners in the corners. */
export function plate(g: Mm, x: number, y: number, w: number, h: number, screws = true, col = '') {
  if (col) {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
  }
  g.strokeStyle = 'rgba(8,11,13,.9)';
  g.lineWidth = 1.3;
  g.strokeRect(x, y, w, h);
  g.strokeStyle = 'rgba(255,255,255,.17)';
  g.lineWidth = 0.6;
  g.beginPath();
  g.moveTo(x + 1.1, y + h - 1.1);
  g.lineTo(x + 1.1, y + 1.1);
  g.lineTo(x + w - 1.1, y + 1.1);
  g.stroke();
  if (screws)
    for (const [a, b] of [
      [6, 6],
      [w - 6, 6],
      [6, h - 6],
      [w - 6, h - 6],
    ])
      screw(g, x + a, y + b, Math.min(2.6, h / 12));
}
export function word(g: Mm, s: string, x: number, y: number, mm = 4.4, col = INK, w = 600) {
  g.fillStyle = col;
  // real legends are too small for a headset: a quarter taller and bolder, but hardly wider, so nothing collides
  const small = mm < 7,
    size = small ? mm * 1.26 : mm,
    font = (weight: number, px: number) => `${weight} ${px}px "Helvetica Neue", Arial, sans-serif`;
  s.split('\n').forEach((l, i, all) => {
    g.font = font(w, mm);
    const wide = g.measureText(l).width * (small ? 1.1 : 1);
    g.font = font(small ? 700 : w, size);
    g.fillText(l, x, y + (i - (small ? (all.length - 1) * 0.04 : 0)) * mm * (small ? 1.24 : 1.15), wide + 0.01);
  });
}
/** Square push button with a dark face and optional lit text. */
export function button(g: Mm, x: number, y: number, w = 13, h = 11, t = '', col = '#cfd6da') {
  raised.push({ x, y, w, h, up: Math.min(3.2, Math.max(1.8, h * 0.24)) });
  contact(g, x, y, w + 2, h + 2, 1.6, 2.2, 0.7);
  const f = g.createLinearGradient(0, y - h / 2, 0, y + h / 2);
  f.addColorStop(0, '#2b3034');
  f.addColorStop(1, '#1d2124');
  g.fillStyle = f;
  g.beginPath();
  g.roundRect(x - w / 2, y - h / 2, w, h, 1.2);
  g.fill();
  if (t) word(g, t, x, y + 0.2, Math.min(3.6, h * 0.42), col);
}
/** Painted small round knob, for places too small to deserve geometry. */
export function dial(g: Mm, x: number, y: number, r = 6, a = 0.5, col = '#c9ced0') {
  raised.push({ x, y, w: r * 2, h: r * 2, up: r * 1.15, round: true });
  contact(g, x, y, r * 2, r * 2, r, 3, 0.7);
  const f = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  f.addColorStop(0, '#f4f6f6');
  f.addColorStop(0.6, col);
  f.addColorStop(1, '#6d7579');
  g.fillStyle = f;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
  g.strokeStyle = '#1d2326';
  g.lineWidth = r * 0.16;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + Math.sin(a) * r * 0.92, y - Math.cos(a) * r * 0.92);
  g.stroke();
}
export function window7(g: Mm, x: number, y: number, w: number, h: number, t: string, col = '#ffb35a', mm = h * 0.62) {
  g.fillStyle = '#060708';
  g.beginPath();
  g.roundRect(x - w / 2, y - h / 2, w, h, 1.2);
  g.fill();
  g.strokeStyle = '#2a3135';
  g.lineWidth = 0.8;
  g.stroke();
  g.font = `700 ${mm}px Menlo, "Courier New", monospace`;
  g.fillStyle = col;
  g.fillText(t, x, y + mm * 0.05);
}
/** Printed scale around a rotary knob. */
export function scale(g: Mm, x: number, y: number, r: number, marks: string[], a0 = -2.1, a1 = 2.1, mm = 3.1) {
  g.strokeStyle = INK;
  g.lineWidth = 0.5;
  marks.forEach((m, i) => {
    const a = marks.length < 2 ? 0 : a0 + ((a1 - a0) * i) / (marks.length - 1);
    g.beginPath();
    g.moveTo(x + Math.sin(a) * r, y - Math.cos(a) * r);
    g.lineTo(x + Math.sin(a) * (r + 2.4), y - Math.cos(a) * (r + 2.4));
    g.stroke();
    word(g, m, x + Math.sin(a) * (r + 6.4), y - Math.cos(a) * (r + 5.2), mm);
  });
}

// ---------- surfaces ----------
const DU = 189;
/** centre instrument panel, 560 x 420 mm; x, y from the top left */
export const centrePanel = () =>
  art(560, 420, 2.3, (g) => {
    base(g, 560, 420);
    plate(g, 2, 2, 556, 416);
    plate(g, 8, 8, 158, 404, true);
    plate(g, 376, 8, 176, 404, true);
    for (const y of [106, 296]) contact(g, 260, y, DU + 4, DU + 2, 12, 9);
    word(g, 'N320SF', 88, 26, 10, INK, 700);
    word(g, 'LDG GEAR    VLE 280 KT / M .67\nVLO  EXT 250 KT   RET 220 KT', 88, 44, 4);
    word(g, 'VFE   1  230 KT    2  200 KT\n3  185 KT    FULL  177 KT', 88, 56, 4);
    contact(g, 102, 120, 92, 132, 7, 7);
    contact(g, 102, 240, 74, 74, 37, 6);
    contact(g, 102, 330, 74, 74, 37, 6);
    button(g, 30, 200, 15, 13, 'ON');
    word(g, 'TERR ON ND', 30, 187, 3.4);
    plate(g, 20, 376, 132, 30, true, 'rgba(0,0,0,.1)');
    // right column: gear lights, autobrake, gear lever, brake gauge
    contact(g, 455, 84, 118, 118, 4, 6);
    contact(g, 485, 255, 48, 160, 5, 6);
    word(g, 'L/G', 485, 168, 5);
    g.strokeStyle = INK;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(518, 215);
    g.lineTo(518, 290);
    g.moveTo(512, 281);
    g.lineTo(518, 291);
    g.lineTo(524, 281);
    g.stroke();
    word(g, 'UP', 518, 206, 5);
    word(g, 'DOWN', 520, 302, 5);
    button(g, 408, 190, 16, 14, 'ON');
    word(g, 'A/SKID &\nN/W STRG', 408, 170, 3.6);
    dial(g, 408, 240, 7, 0.4);
    word(g, 'TERR ON ND', 408, 225, 3.4);
    plate(g, 386, 346, 156, 58, true, 'rgba(0,0,0,.1)');
  });
/** side instrument panel, 520 x 340 mm, used on both sides */
export const sidePanel = () =>
  art(520, 340, 2.2, (g) => {
    base(g, 520, 340);
    plate(g, 2, 2, 516, 336);
    plate(g, 52, 6, 418, 212, false);
    for (const x of [161, 361]) {
      contact(g, x, 110, DU + 3, DU + 2, 12, 9);
      word(g, x === 161 ? 'PFD / ND' : 'XFR', x, 212, 3.6);
    }
    for (const [x, y] of [
      [58, 12],
      [464, 12],
      [58, 212],
      [464, 212],
    ])
      screw(g, x, y);
    // chrome table rail and its recess
    const f = g.createLinearGradient(0, 226, 0, 262);
    f.addColorStop(0, '#0c0f11');
    f.addColorStop(1, '#2a3237');
    g.fillStyle = f;
    g.fillRect(40, 228, 440, 34);
    plate(g, 24, 270, 472, 64, true, 'rgba(0,0,0,.16)');
    word(g, 'PULL FOR TABLE', 260, 245, 4, '#9aa6ac');
  });
/** outer panel beside the pilot, 230 x 340 mm */
export const wingPanel = () =>
  art(230, 340, 2, (g) => {
    base(g, 230, 340);
    plate(g, 2, 2, 226, 336);
    plate(g, 14, 14, 128, 112);
    word(g, 'PFD', 44, 28, 4.4);
    word(g, 'ND', 104, 28, 4.4);
    for (const [x, y] of [
      [44, 52],
      [104, 52],
    ]) {
      scale(g, x, y, 11, ['OFF', 'BRT'], -1.9, 1.9);
      dial(g, x, y, 9, 0.9);
    }
    button(g, 44, 104, 17, 14, 'XFR');
    word(g, 'PFD/ND', 44, 90, 3.6);
    scale(g, 104, 104, 10, ['OFF', '', 'BRT'], -1.9, 1.9);
    dial(g, 104, 104, 7, -0.4);
    word(g, 'LOUD SPEAKER', 104, 86, 3.6);
    // speaker mesh
    contact(g, 128, 240, 104, 104, 52, 7);
    g.fillStyle = '#111416';
    for (let a = -11; a <= 11; a++)
      for (let b = -11; b <= 11; b++)
        if (a * a + b * b < 122) {
          g.beginPath();
          g.arc(128 + a * 4.3 + (b % 2) * 2.1, 240 + b * 4, 1.35, 0, 7);
          g.fillStyle = '#4c575d';
          g.fill();
        }
    screw(g, 128, 183);
    screw(g, 128, 297);
    screw(g, 71, 240);
    screw(g, 185, 240);
  });
/** autopilot panel with the two EFIS panels beside it, 800 x 88 mm */
export const fcuPanel = () =>
  art(800, 88, 2.6, (g) => {
    base(g, 800, 88, '#5a6974', 0.3);
    plate(g, 1, 1, 198, 86);
    plate(g, 200, 1, 400, 86);
    plate(g, 601, 1, 198, 86);
    const lbl: [number, string][] = [
      [247, 'SPD'],
      [340, 'HDG'],
      [450, 'ALT'],
      [552, 'V/S'],
    ];
    for (const [x, t] of lbl) {
      contact(g, x, 60, 28, 28, 14, 4, 0.7);
      word(g, t, x + 25, 72, 4.6);
      word(g, 'PULL\nPUSH', x - 24, 56, 3);
    }
    word(g, 'UP', 578, 48, 3.4);
    word(g, 'DN', 578, 80, 3.4);
    for (const s of [0, 1]) {
      const X = (v: number) => (s ? 800 - v : v);
      ['CSTR', 'WPT', 'VOR.D', 'NDB', 'ARPT'].forEach((t, i) => word(g, t, X(61 + i * 26), 12, 3.4));
      word(g, 'inHg      hPa', X(26), 14, 3.2);
      window7(g, X(28), 27, 34, 13, '1013');
      word(g, 'QNH', X(28), 77, 4);
      dial(g, X(28), 56, 10, 0);
      scale(g, X(76), 58, 13, ['LS', 'VOR', 'NAV', 'ARC', 'PLAN'], -1.7, 1.7, 2.9);
      scale(g, X(138), 58, 13, ['10', '20', '40', '80', '160', '320'], -1.9, 1.9, 2.9);
      word(g, 'FD', X(178), 38, 3.6);
      button(g, X(178), 50, 13, 11, '≡', '#3cf07a');
      button(g, X(178), 72, 13, 11, 'LS');
    }
  });
/** glareshield ends with the warning lights, 520 x 86 mm */
export const shieldEnd = () =>
  art(520, 86, 2.2, (g) => {
    base(g, 520, 86, '#5a6974', 0.32);
    plate(g, 1, 1, 330, 84);
    plate(g, 333, 1, 186, 84);
    word(g, 'MASTER\nWARN', 121, 18, 3.8);
    word(g, 'MASTER\nCAUT', 165, 18, 3.8);
    for (const x of [121, 165]) contact(g, x, 47, 28, 21, 2, 4, 0.7);
    word(g, 'AUTO\nLAND', 60, 30, 3.8);
    button(g, 60, 52, 20, 15, 'AUTO', '#5a2320');
    word(g, 'SIDE STICK\nPRIORITY', 218, 26, 3.6);
    button(g, 218, 52, 18, 15, '');
    word(g, 'CHRONO', 276, 32, 3.8);
    button(g, 276, 50, 15, 13, '');
    word(g, 'CONSOLE / FLOOR', 420, 26, 3.6);
    dial(g, 390, 52, 7, 0.4);
    dial(g, 450, 52, 7, -0.6);
  });
const MCDU_KEYS = [
  ['DIR', 'PROG', 'PERF', 'INIT', 'DATA', ''],
  ['F-PLN', 'RAD\nNAV', 'FUEL\nPRED', 'SEC\nF-PLN', 'ATC\nCOMM', 'MCDU\nMENU'],
  ['AIR\nPORT', '', 'A', 'B', 'C', 'D'],
  ['←', '↑', 'F', 'G', 'H', 'I'],
  ['→', '↓', 'K', 'L', 'M', 'N'],
  ['1', '2', '3', 'P', 'Q', 'R'],
  ['4', '5', '6', 'U', 'V', 'W'],
  ['7', '8', '9', 'Z', '/', 'CLR'],
];
/** flight-management keyboard, 150 x 240 mm; the display is a separate surface */
export const mcduPanel = () =>
  art(150, 240, 5.6, (g) => {
    base(g, 150, 240, '#4b5963', 0.2);
    plate(g, 1, 1, 148, 238);
    contact(g, 75, 52, 108, 82, 4, 5);
    for (const s of [0, 1])
      for (let i = 0; i < 6; i++) {
        const x = s ? 138 : 12,
          y = 24 + i * 11.4;
        button(g, x, y, 10, 7);
        g.strokeStyle = INK;
        g.lineWidth = 0.7;
        g.beginPath();
        g.moveTo(x - 2.4, y);
        g.lineTo(x + 2.4, y);
        g.stroke();
      }
    MCDU_KEYS.forEach((r, j) =>
      r.forEach((k, i) => {
        if (!k && j === 0) return;
        const x = 20 + i * 22,
          y = 108 + j * 16;
        button(g, x, y, 18, 12.4);
        const n = k.split('\n').length;
        word(g, k, x, y - (n - 1) * 2, k.length === 1 ? 7 : 3.7);
      }),
    );
  });
/** pedestal top, 460 x 760 mm, front (towards the panel) at the top */
export const pedestalTop = () =>
  art(460, 760, 2.1, (g) => {
    base(g, 460, 760, '#54636e', 0.1);
    // radio and audio panels left and right of the thrust levers
    for (const s of [0, 1]) {
      const X = (v: number) => (s ? 460 - v : v);
      const r = (x: number, y: number, w: number, h: number) => plate(g, s ? 460 - x - w : x, y, w, h);
      r(6, 6, 122, 84);
      window7(g, X(38), 26, 44, 15, '119.70');
      window7(g, X(96), 26, 44, 15, '121.50');
      word(g, 'ACTIVE', X(38), 13, 3.4);
      word(g, 'STBY / CRS', X(96), 13, 3.4);
      ['VHF1', 'VHF2', 'VHF3', 'HF1', 'HF2', 'AM', 'NAV', 'VOR', 'LS', 'ADF'].forEach((t, i) =>
        button(g, X(22 + (i % 5) * 19), 50 + Math.floor(i / 5) * 17, 15, 11, t, i === 0 ? '#3cf07a' : '#cfd6da'),
      );
      dial(g, X(114), 60, 9, 0.3);
      r(6, 94, 122, 104);
      ['VHF1', 'VHF2', 'VHF3', 'HF1', 'HF2'].forEach((t, i) => {
        button(g, X(20 + i * 22), 110, 17, 11, t);
        dial(g, X(20 + i * 22), 134, 6.4, i * 0.8 - 1.6, '#aeb5b8');
      });
      ['INT', 'CAB', 'PA', 'VOR', 'MKR'].forEach((t, i) => {
        button(g, X(20 + i * 22), 160, 17, 10, t);
        dial(g, X(20 + i * 22), 183, 6.4, 1.4 - i * 0.7, '#aeb5b8');
      });
      r(6, 202, 122, 92);
      word(g, s ? 'ATC / TCAS' : 'WXR / LIGHTS', X(67), 214, 4.6);
      for (let i = 0; i < 3; i++) {
        scale(g, X(28 + i * 39), 246, 10, ['', '', '', '', ''], -1.8, 1.8);
        dial(g, X(28 + i * 39), 246, 8.5, i - 1);
        word(g, s ? ['STBY', 'ALT RPTG', 'TA/RA'][i] : ['SYS', 'GAIN', 'FLOOD LT'][i], X(28 + i * 39), 274, 3.6);
      }
    }
    // engine panel
    plate(g, 132, 330, 196, 118);
    word(g, 'ENG', 230, 342, 5.5);
    word(g, 'MASTER 1', 175, 356, 4.6);
    word(g, 'MASTER 2', 285, 356, 4.6);
    word(g, 'ON', 175, 367, 4);
    word(g, 'ON', 285, 367, 4);
    word(g, 'OFF', 175, 438, 4);
    word(g, 'OFF', 285, 438, 4);
    word(g, 'MODE', 230, 362, 4.4);
    word(g, 'NORM', 230, 372, 3.6);
    word(g, 'CRANK', 206, 385, 3.6);
    word(g, 'IGN\nSTART', 254, 382, 3.6);
    for (const x of [175, 285]) contact(g, x, 402, 20, 44, 5, 4);
    contact(g, 230, 402, 34, 34, 17, 4);
    word(g, '1\nFIRE', 143, 398, 4.4, '#c9574a');
    word(g, '2\nFIRE', 317, 398, 4.4, '#c9574a');
    // levers left and right, rudder trim, parking brake, printer
    for (const [x, t] of [
      [40, 'SPEED BRAKE'],
      [342, 'FLAPS'],
    ] as const) {
      plate(g, x - 34, 300, 112, 208);
      word(g, t, x + 22, 312, 4.8);
    }
    plate(g, 132, 452, 196, 108);
    word(g, 'RUD TRIM', 230, 464, 4.8);
    word(g, 'NOSE L                 NOSE R', 230, 480, 3.8);
    dial(g, 230, 508, 13, 0);
    window7(g, 178, 534, 40, 13, 'L 0.0');
    button(g, 284, 532, 20, 13, 'RESET');
    plate(g, 6, 512, 122, 92);
    plate(g, 332, 512, 122, 92);
    word(g, 'PARK BRK', 393, 526, 5.2);
    word(g, 'OFF', 356, 560, 4);
    word(g, 'ON', 393, 594, 4);
    word(g, 'GND SPLR', 67, 526, 5.2);
    word(g, 'PUSH TO ARM', 67, 594, 3.8);
    plate(g, 6, 610, 448, 146);
    g.fillStyle = '#0d1012';
    g.fillRect(130, 640, 200, 9);
    word(g, 'PRINTER', 230, 630, 4.4);
    g.fillStyle = '#eeece2';
    g.fillRect(140, 644, 180, 26);
    g.fillStyle = '#4a4f53';
    for (let i = 0; i < 4; i++) g.fillRect(150, 650 + i * 5, 60 + ((i * 47) % 80), 1.3);
    word(g, 'GRAVITY GEAR EXTN', 70, 700, 4);
    g.fillStyle = '#9d211a';
    g.fillRect(34, 712, 72, 26);
    word(g, 'HANDSET', 392, 700, 4);
    contact(g, 392, 722, 84, 26, 9, 5);
  });
/** thrust quadrant scale strip, wrapped over the drum: 60 mm wide, 300 mm around */
export const quadrantScale = () =>
  art(60, 300, 3, (g) => {
    g.fillStyle = '#2b3236';
    g.fillRect(0, 0, 60, 300);
    g.fillStyle = '#d8dedf';
    g.fillRect(4, 0, 1.2, 300);
    g.fillRect(55, 0, 1.2, 300);
    g.fillStyle = '#2fae5c';
    g.fillRect(8, 60, 5, 120);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = '#d8dedf';
      g.fillRect(44, i * 5, i % 5 ? 5 : 9, 0.8);
    }
    for (const [y, t] of [
      [36, 'TO GA'],
      [78, 'FLX\nMCT'],
      [122, 'CL'],
      [214, '0'],
      [262, 'REV'],
    ] as const)
      word(g, t, 28, y, 8);
  });
/** seat cloth: dark blue with fine stripes */
export const seatCloth = () => {
  const t = art(64, 64, 4, (g) => {
    g.fillStyle = '#26345a';
    g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.10)' : 'rgba(150,170,220,.08)';
      g.fillRect(rnd() * 64, rnd() * 64, 0.5, 1.8);
    }
    for (let x = 4; x < 64; x += 8) {
      g.fillStyle = 'rgba(160,178,214,.5)';
      g.fillRect(x, 0, 0.7, 64);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};
