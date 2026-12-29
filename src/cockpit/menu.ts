// Pop-up panel to the pilot's right. Works by fingertip, by pointing with the trigger, or with the mouse.
import * as THREE from 'three';
import type { Telemetry } from '../sim/flight';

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
  ['side', kind === 'f22' ? (swapped ? 'STICK RIGHT' : 'STICK LEFT') : swapped ? 'LEFT SEAT' : 'RIGHT SEAT'],
  ['plane', NEXT[kind][1]],
  ['menu', 'CLOSE'],
  ...((kind === 'f22' ? [['gear', 'GEAR']] : kind === 'a320' ? [['cold', 'COLD & DARK']] : []) as [string, string][]),
];
const W = 832,
  H = 1032,
  PW = 0.27,
  PH = (PW * H) / W,
  TOP = 238, // buttons start here, canvas px
  BW = W / 2,
  BH = (H - TOP) / 6;

export interface MenuState {
  t: Telemetry;
  running: boolean;
  park: boolean;
  lights: boolean;
}
type Side = 'left' | 'right' | 'mouse';
/** What a pointer did this frame. */
export interface Touch {
  over: boolean;
  /** entered a new button */
  tick: boolean;
  pressed: string | null;
}

export class Menu {
  readonly root = new THREE.Group();
  private buttons = buttons('c172', false);
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private hover: Record<Side, number> = { left: -1, right: -1, mouse: -1 };
  private armed: Record<Side, boolean> = { left: false, right: false, mouse: false };
  private flash = -1;
  private flashT = 0;
  private acc = 1;
  private inv = new THREE.Matrix4();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private dot: THREE.Mesh;

  constructor() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.g = c.getContext('2d');
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(PW, PH),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false, fog: false }),
    );
    face.renderOrder = 20;
    this.dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.0035, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false, transparent: true }),
    );
    this.dot.position.z = 0.001;
    this.dot.renderOrder = 21;
    this.root.add(face, this.dot);
    this.root.visible = false;
  }

  /** Hang the panel in a cockpit, beside the pilot and facing them. */
  place(parent: THREE.Object3D, eye: THREE.Vector3, kind: Kind, swapped: boolean) {
    const jet = kind !== 'c172';
    this.buttons = buttons(kind, swapped);
    parent.add(this.root);
    // orientation is worked out in the aircraft frame, so it does not depend on how the aircraft is flying
    // from the right-hand seat the free side is towards the middle of the cabin
    this.root.position.set(jet ? 0.3 : swapped ? -0.325 : 0.325, jet ? -0.1 : -0.17, jet ? -0.44 : -0.42).add(eye);
    this.a.copy(eye).sub(this.root.position).normalize();
    const m = new THREE.Matrix4().lookAt(this.a, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    this.root.quaternion.setFromRotationMatrix(m);
    this.root.updateMatrix();
    this.inv.copy(this.root.matrix).invert();
    this.toggle(false);
  }

  get open() {
    return this.root.visible;
  }
  toggle(on = !this.open) {
    this.root.visible = on;
    this.acc = 1;
    for (const s of ['left', 'right', 'mouse'] as Side[]) {
      this.hover[s] = -1;
      this.armed[s] = false;
    }
  }

  private buttonAt(x: number, y: number) {
    const u = (x / PW + 0.5) * W,
      v = (0.5 - y / PH) * H;
    if (u < 0 || u >= W || v < TOP || v >= H) return -1;
    const i = Math.floor((v - TOP) / BH) * 2 + Math.floor(u / BW);
    return i < this.buttons.length ? i : -1;
  }
  private press(i: number) {
    this.flash = i;
    this.flashT = 0.25;
    this.acc = 1;
    return this.buttons[i][0];
  }
  private setHover(side: Side, i: number) {
    const changed = i !== this.hover[side];
    if (changed) {
      this.hover[side] = i;
      this.acc = 1;
    }
    return changed && i >= 0;
  }

  /** Fingertip position in the aircraft frame. A button fires once, when the finger goes through the face. */
  finger(side: Side, tip: THREE.Vector3): Touch {
    const r: Touch = { over: false, tick: false, pressed: null };
    if (!this.open) return r;
    const p = this.a.copy(tip).applyMatrix4(this.inv),
      near = Math.abs(p.x) < PW / 2 + 0.02 && Math.abs(p.y) < PH / 2 + 0.02 && p.z < 0.09 && p.z > -0.12;
    if (!near) {
      this.armed[side] = false;
      return r;
    }
    r.over = true;
    const i = this.buttonAt(p.x, p.y);
    r.tick = this.setHover(side, i);
    // must arrive from the front, and pull back before the next press
    if (p.z > 0.014) this.armed[side] = true;
    else if (p.z < 0.003 && this.armed[side]) {
      this.armed[side] = false;
      if (i >= 0) r.pressed = this.press(i);
    }
    return r;
  }

  /** Pointer ray in the aircraft frame; `click` is true on the frame the trigger or mouse button goes down. */
  ray(side: Side, origin: THREE.Vector3, dir: THREE.Vector3, click: boolean): Touch {
    const r: Touch = { over: false, tick: false, pressed: null };
    if (!this.open) return r;
    const o = this.a.copy(origin).applyMatrix4(this.inv),
      d = this.b.copy(dir).transformDirection(this.inv),
      k = d.z < -0.05 ? -o.z / d.z : -1,
      x = o.x + d.x * k,
      y = o.y + d.y * k;
    if (k <= 0 || Math.abs(x) > PW / 2 || Math.abs(y) > PH / 2) {
      this.setHover(side, -1);
      return r;
    }
    r.over = true;
    this.dot.visible = true;
    this.dot.position.set(x, y, 0.001);
    const i = this.buttonAt(x, y);
    r.tick = this.setHover(side, i);
    if (click && i >= 0) r.pressed = this.press(i);
    return r;
  }

  beginFrame() {
    this.dot.visible = false;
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
