// Pop-up panel to the pilot's right. Works by fingertip, by pointing with the trigger, or with the mouse.
import type * as THREE from 'three';
import type { Telemetry } from '../sim/flight';
import { frame } from '../sim/places';
import { Panel } from './panel';

export type Kind = 'c172' | 'f22' | 'a320';
export const NEXT: Record<Kind, [Kind, string]> = {
  c172: ['f22', 'FLY F-22'],
  f22: ['a320', 'FLY A320'],
  a320: ['c172', 'FLY CESSNA'],
};
const buttons = (kind: Kind, swapped: boolean): [id: string, label: string][] => [
  ['rwy', 'RESTART'],
  ['final', 'ILS FINAL'],
  ['start', 'START ENGINE'],
  ['park', 'PARK BRAKE'],
  ['lights', 'LIGHTS'],
  ['view', 'VIEW'],
  ['center', 'RE-CENTER'],
  ['range', 'MAP RANGE'],
  ['guide', 'FLIGHT GUIDE'],
  ['airport', frame.region === 'ksba' ? 'GO TO MUMBAI' : 'GO TO SANTA BARBARA'],
  ['side', kind === 'f22' ? (swapped ? 'STICK RIGHT' : 'STICK LEFT') : swapped ? 'LEFT SEAT' : 'RIGHT SEAT'],
  ['plane', NEXT[kind][1]],
  ['menu', 'CLOSE'],
  ...((kind === 'f22' ? [['gear', 'GEAR']] : kind === 'a320' ? [['cold', 'COLD & DARK']] : []) as [string, string][]),
];
const W = 832,
  H = 1165,
  TOP = 238, // buttons start here, canvas px
  BW = W / 2,
  BH = (H - TOP) / 7;

export interface MenuState {
  t: Telemetry;
  running: boolean;
  park: boolean;
  lights: boolean;
}
export class Menu extends Panel {
  private buttons = buttons('c172', false);
  constructor() {
    super(W, H, 0.27);
  }

  /** Hang the panel in a cockpit, beside the pilot and facing them. */
  place(parent: THREE.Object3D, eye: THREE.Vector3, kind: Kind, swapped: boolean) {
    const jet = kind !== 'c172';
    this.buttons = buttons(kind, swapped);
    // from the right-hand seat the free side is towards the middle of the cabin
    this.put(parent, eye, jet ? 0.3 : swapped ? -0.325 : 0.325, jet ? -0.1 : -0.17, jet ? -0.44 : -0.42);
  }
  protected hit(u: number, v: number) {
    if (v < TOP) return -1;
    const i = Math.floor((v - TOP) / BH) * 2 + Math.floor(u / BW);
    return i < this.buttons.length ? i : -1;
  }
  protected idOf(i: number) {
    return this.buttons[i][0];
  }

  update(s: MenuState, dt: number) {
    if (!this.open) return;
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) {
      this.flash = -1;
      this.acc = 1;
    }
    if ((this.acc += dt) < 0.2) return;
    this.acc = 0;
    const g = this.g,
      t = s.t,
      font = (px: number, w = 600) => (g.font = `${w} ${px}px system-ui, "Helvetica Neue", Arial, sans-serif`);
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(11,16,22,.94)';
    g.beginPath();
    g.roundRect(0, 0, W, H, 34);
    g.fill();
    g.textBaseline = 'middle';
    const cells: [string, string][] = [
      ['SPEED kt', t.ias.toFixed(0)],
      ['ALT ft', t.altFt.toFixed(0)],
      ['CLIMB fpm', (Math.round(t.vsFpm / 10) * 10 || 0).toFixed(0)],
      ['HEADING', String(Math.round(t.hdg) % 360 || 360).padStart(3, '0')],
      ['POWER %', (t.power * 100).toFixed(0)],
      ['FLAPS °', t.flapDeg.toFixed(0)],
    ];
    g.textAlign = 'center';
    cells.forEach(([a, b], i) => {
      const x = (W / 3) * ((i % 3) + 0.5),
        y = 22 + Math.floor(i / 3) * 104;
      g.fillStyle = '#8fa0b4';
      font(27);
      g.fillText(a, x, y + 16);
      g.fillStyle = '#fff';
      font(54);
      g.fillText(b, x, y + 62);
    });
    this.buttons.forEach(([id, label], i) => {
      const x = (i % 2) * BW,
        y = TOP + Math.floor(i / 2) * BH,
        on = (id === 'park' && s.park) || (id === 'lights' && s.lights),
        alert = (id === 'start' && !s.running) || (id === 'rwy' && t.crashed),
        hot = Object.values(this.hover).includes(i);
      g.fillStyle = this.flash === i ? '#7db0ff' : alert ? '#b8641a' : on ? '#23603f' : hot ? '#38557c' : '#1d2b3d';
      g.beginPath();
      g.roundRect(x + 14, y + 8, BW - 28, BH - 18, 22);
      g.fill();
      if (hot) {
        g.strokeStyle = '#cfe2ff';
        g.lineWidth = 5;
        g.stroke();
      }
      g.fillStyle = '#fff';
      font(42);
      g.fillText(label, x + BW / 2, y + BH / 2);
    });
    this.tex.needsUpdate = true;
  }
}
