// Marks the switch a pointer is on: a ring around it and its name beside it.
import * as THREE from 'three';
import type { PokeTarget } from './cabin';
import { crisp, crispTexture } from './crisp';

class Mark {
  root = new THREE.Group();
  private ring: THREE.Mesh;
  private tag: THREE.Mesh;
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private shown = '';
  constructor() {
    const flat = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false };
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.06, 40),
      new THREE.MeshBasicMaterial({ color: 0x9fd4ff, ...flat }),
    );
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    this.g = c.getContext('2d');
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    crispTexture(this.tex);
    this.tag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.176, 0.044),
      crisp(new THREE.MeshBasicMaterial({ map: this.tex, ...flat }), 'screen'),
    );
    this.ring.renderOrder = this.tag.renderOrder = 30;
    this.root.add(this.ring, this.tag);
    this.root.visible = false;
  }
  /** `busy`: the knob is being turned. */
  show(t: PokeTarget | null, eye: THREE.Vector3, busy = false, hint = '') {
    this.root.visible = !!t;
    if (!t) return;
    this.root.position.copy(t.pos);
    // face the pilot, in the aircraft frame
    const m = new THREE.Matrix4().lookAt(eye, t.pos, new THREE.Vector3(0, 1, 0));
    this.root.quaternion.setFromRotationMatrix(m);
    this.ring.scale.setScalar(t.r * (t.hot > 0 ? 0.85 : 1.05));
    (this.ring.material as THREE.MeshBasicMaterial).color.setHex(busy ? 0x5dff9b : 0x9fd4ff);
    this.tag.position.set(0, t.r + 0.029, 0.002);
    const name = t.label ?? '',
      value = t.value?.() ?? '',
      s = `${name}|${value}|${busy ? '' : hint}`;
    this.tag.visible = !!name;
    if (s === this.shown) return;
    this.shown = s;
    const g = this.g,
      top = value ? `${name}  ${value}` : name,
      low = busy ? '' : hint;
    g.clearRect(0, 0, 512, 128);
    const font = (px: number) => `600 ${px}px system-ui, "Helvetica Neue", Arial, sans-serif`;
    g.font = font(46);
    let w = g.measureText(top).width;
    g.font = font(32);
    w = Math.min(508, Math.max(w, low ? g.measureText(low).width : 0) + 36);
    const h = low ? 108 : 66;
    g.fillStyle = 'rgba(8,12,18,.9)';
    g.beginPath();
    g.roundRect(256 - w / 2, 124 - h, w, h, 14);
    g.fill();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = busy ? '#8dffb8' : '#fff';
    g.font = font(46);
    g.fillText(top, 256, 124 - h + 34, 480);
    if (low) {
      g.fillStyle = '#a9c4dc';
      g.font = font(32);
      g.fillText(low, 256, 124 - h + 82, 480);
    }
    this.tex.needsUpdate = true;
  }
}

type Aim = 'left' | 'right' | 'mouse' | 'stick';
export class PointerLabels {
  private marks = { left: new Mark(), right: new Mark(), mouse: new Mark(), stick: new Mark() };
  update(
    aims: Record<Aim, PokeTarget | null>,
    turning: Record<Aim, boolean>,
    cabin: THREE.Object3D,
    eye: THREE.Vector3,
  ) {
    for (const k of ['left', 'right', 'mouse', 'stick'] as const) {
      const m = this.marks[k],
        t = aims[k];
      if (m.root.parent !== cabin) cabin.add(m.root);
      const how = {
        left: 'hold trigger and twist',
        right: 'hold trigger and twist',
        mouse: 'mouse wheel',
        stick: 'press stick, then turn',
      };
      m.show(t, eye, turning[k], t?.turn ? how[k] : '');
    }
  }
}
