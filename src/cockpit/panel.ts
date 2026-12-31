// A flat panel floating in the cockpit. Works by fingertip, by pointing with the trigger, or with the mouse.
import * as THREE from 'three';

type Side = 'left' | 'right' | 'mouse';
/** What a pointer did this frame. */
export interface Touch {
  over: boolean;
  /** entered a new button */
  tick: boolean;
  pressed: string | null;
}

/** Subclasses draw the canvas and say which button lies where. */
export abstract class Panel {
  readonly root = new THREE.Group();
  protected g: CanvasRenderingContext2D;
  protected tex: THREE.CanvasTexture;
  protected hover: Record<Side, number> = { left: -1, right: -1, mouse: -1 };
  private armed: Record<Side, boolean> = { left: false, right: false, mouse: false };
  protected flash = -1;
  protected flashT = 0;
  protected acc = 1;
  protected inv = new THREE.Matrix4();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private dot: THREE.Mesh;
  protected PH: number;

  /** canvas size in pixels and panel width in metres */
  constructor(
    protected W: number,
    protected H: number,
    protected PW: number,
    /** part of the cockpit instead of a see-through overlay */
    solid = false,
  ) {
    this.PH = (PW * H) / W;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.g = c.getContext('2d');
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(PW, this.PH),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: !solid, toneMapped: false, fog: false }),
    );
    if (!solid) face.renderOrder = 20;
    this.dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.0035, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false, transparent: true }),
    );
    this.dot.position.z = 0.001;
    this.dot.renderOrder = 21;
    this.root.add(face, this.dot);
    this.root.visible = false;
  }

  /** button index at canvas pixel u, v, or -1 */
  protected abstract hit(u: number, v: number): number;
  protected abstract idOf(i: number): string;

  /** Put the panel at an offset from the eye, in the aircraft frame, facing the pilot. */
  protected put(parent: THREE.Object3D, eye: THREE.Vector3, dx: number, dy: number, dz: number) {
    parent.add(this.root);
    // orientation is worked out in the aircraft frame, so it does not depend on how the aircraft is flying
    this.root.position.set(dx, dy, dz).add(eye);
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
    const u = (x / this.PW + 0.5) * this.W,
      v = (0.5 - y / this.PH) * this.H;
    return u < 0 || u >= this.W || v < 0 || v >= this.H ? -1 : this.hit(u, v);
  }
  private press(i: number) {
    this.flash = i;
    this.flashT = 0.25;
    this.acc = 1;
    return this.idOf(i);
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
      near = Math.abs(p.x) < this.PW / 2 + 0.02 && Math.abs(p.y) < this.PH / 2 + 0.02 && p.z < 0.09 && p.z > -0.12;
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
    if (k <= 0 || Math.abs(x) > this.PW / 2 || Math.abs(y) > this.PH / 2) {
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
}
