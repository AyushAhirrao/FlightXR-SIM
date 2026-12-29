// Marks the switch a pointer is on: a ring around it and its name beside it.
import * as THREE from 'three';
import type { PokeTarget } from './cabin';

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
    c.height = 72;
    this.g = c.getContext('2d');
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.16, 0.0225),
      new THREE.MeshBasicMaterial({ map: this.tex, ...flat }),
    );
    this.ring.renderOrder = this.tag.renderOrder = 30;
    this.root.add(this.ring, this.tag);
    this.root.visible = false;
  }
  show(t: PokeTarget | null, eye: THREE.Vector3) {
    this.root.visible = !!t;
    if (!t) return;
    this.root.position.copy(t.pos);
    // face the pilot, in the aircraft frame
    const m = new THREE.Matrix4().lookAt(eye, t.pos, new THREE.Vector3(0, 1, 0));
    this.root.quaternion.setFromRotationMatrix(m);
    this.ring.scale.setScalar(t.r * (t.hot > 0 ? 0.85 : 1.05));
    this.tag.position.set(0, t.r + 0.018, 0.002);
    const s = t.label ?? '';
    this.tag.visible = !!s;
    if (s === this.shown) return;
    this.shown = s;
    const g = this.g;
    g.clearRect(0, 0, 512, 72);
    g.font = '600 40px system-ui, "Helvetica Neue", Arial, sans-serif';
    const w = Math.min(508, g.measureText(s).width + 36);
    g.fillStyle = 'rgba(8,12,18,.86)';
    g.beginPath();
    g.roundRect(256 - w / 2, 4, w, 64, 14);
    g.fill();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(s, 256, 38, 480);
    this.tex.needsUpdate = true;
  }
}

export class PointerLabels {
  private marks = { left: new Mark(), right: new Mark(), mouse: new Mark() };
  update(aims: Record<'left' | 'right' | 'mouse', PokeTarget | null>, cabin: THREE.Object3D, eye: THREE.Vector3) {
    for (const k of ['left', 'right', 'mouse'] as const) {
      const m = this.marks[k];
      if (m.root.parent !== cabin) cabin.add(m.root);
      m.show(aims[k], eye);
    }
  }
}
