// Sharp screens in the headset. Everything in a 3D picture is sampled twice on its way to the lenses, which softens small
// text. The headset can also take flat pictures and place them itself, at the full sharpness of its panel: this is what its
// own menus use. The tablet and the cockpit displays are handed over that way. In the 3D picture a hole is left where they
// are, so hands, yoke and frames still pass in front of them.
import * as THREE from 'three';

export interface Pane {
  /** a PlaneGeometry showing `tex` */
  mesh: THREE.Mesh;
  tex: THREE.CanvasTexture;
  /** width and height, m, if the mesh is not a plane of that size */
  size?: [number, number];
  /** brightness, if not that of the displays */
  level?: { value: number };
}
interface Slot extends Pane {
  layer: XRQuadLayer & { quality?: string };
  own: THREE.Material | THREE.Material[];
  /** texture version last sent */
  sent: number;
  shown: boolean;
  at: THREE.Matrix4;
  /** turn in which it was last sent */
  when: number;
}
/** The headset allows about sixteen layers; one is the 3D picture. */
export const MAX_PANES = 15;
const FEWER = 8;

const inv = new THREE.Matrix4(),
  m4 = new THREE.Matrix4(),
  p = new THREE.Vector3(),
  q = new THREE.Quaternion(),
  s = new THREE.Vector3();

export class Panes {
  private slots: Slot[] = [];
  private wanted: Pane[] = [];
  private binding: XRWebGLBinding | null = null;
  private session: XRSession | null = null;
  private limit = MAX_PANES;
  private turn = 0;
  private holes = new Map<{ value: number }, THREE.ShaderMaterial>();
  /** why it is not in use, for the settings page */
  why = 'off';

  constructor(
    private renderer: THREE.WebGLRenderer,
    /** display brightness 0..1 */
    private dim: { value: number },
  ) {}
  private hole(dim = this.dim) {
    // clears the picture and its opacity; the display behind shows through. Partly opaque black dims it at night.
    let m = this.holes.get(dim);
    if (m) return m;
    m = new THREE.ShaderMaterial({
      uniforms: { dim },
      vertexShader:
        'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n#include <own_depth>\n}',
      fragmentShader:
        'uniform float dim; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - pow(clamp(dim, 0.0, 1.0), 0.4545)); }',
      blending: THREE.NoBlending,
      defines: { OWN_DEPTH: '' },
    });
    this.holes.set(dim, m);
    return m;
  }
  get count() {
    return this.slots.filter((x) => x.shown).length;
  }

  start(session: XRSession, on: boolean) {
    this.stop();
    this.why = on ? 'not offered by this headset' : 'off';
    const has = (session as XRSession & { enabledFeatures?: string[] }).enabledFeatures?.includes('layers');
    if (!on || !has) return;
    const b = this.renderer.xr.getBinding() as XRWebGLBinding | null;
    if (!b || typeof b.createQuadLayer !== 'function') return;
    this.binding = b;
    this.session = session;
    this.why = '';
    this.show(this.wanted);
  }
  /** Give every screen its normal picture back. */
  stop() {
    if (this.session)
      try {
        this.session.updateRenderState({ layers: [this.renderer.xr.getBaseLayer() as XRLayer] });
      } catch {
        /* session over */
      }
    for (const x of this.slots) this.drop(x);
    this.slots = [];
    this.binding = this.session = null;
  }
  private drop(x: Slot) {
    x.mesh.material = x.own;
    try {
      x.layer.destroy();
    } catch {
      /* went with the session */
    }
  }

  /** The screens of the cockpit in use, most important first. */
  show(list: Pane[]) {
    this.wanted = list;
    if (!this.binding) return;
    const room = (this.session as XRSession & { maxRenderLayers?: number }).maxRenderLayers ?? 16,
      keep = list.slice(0, Math.min(this.limit, room - 1)),
      old = this.slots;
    this.guard(() => {
      this.slots = keep.map((n) => old.find((x) => x.mesh === n.mesh) ?? this.make(n));
      for (const x of old) if (!this.slots.includes(x)) this.drop(x);
      this.arrange();
    });
  }
  private make({ mesh, tex, size, level }: Pane): Slot {
    const plane = (mesh.geometry as THREE.PlaneGeometry).parameters,
      [width, height] = size ?? [plane.width, plane.height],
      c = tex.image as HTMLCanvasElement,
      init = {
        space: this.renderer.xr.getReferenceSpace(),
        viewPixelWidth: c.width,
        viewPixelHeight: c.height,
        // half sizes, as headset browsers take them
        width: width / 2,
        height: height / 2,
        clearOnAccess: false,
      };
    let layer: Slot['layer'];
    try {
      layer = this.binding.createQuadLayer({ ...init, mipLevels: 3 } as XRQuadLayerInit);
    } catch {
      layer = this.binding.createQuadLayer(init as XRQuadLayerInit);
    }
    try {
      layer.quality = 'text-optimized';
    } catch {
      /* default quality */
    }
    return {
      mesh,
      tex,
      level,
      layer,
      own: mesh.material,
      sent: -1,
      when: 0,
      shown: false,
      at: new THREE.Matrix4().makeScale(0, 0, 0),
    };
  }
  /** All flat pictures lie behind the 3D picture; the tablet, first in the list, in front of the other ones. */
  private arrange() {
    this.session.updateRenderState({
      layers: [...this.slots.map((x) => x.layer).reverse(), this.renderer.xr.getBaseLayer() as XRLayer],
    });
  }
  /** Any trouble with the headset's layers: back to screens inside the 3D picture. */
  private guard(work: () => void) {
    try {
      work();
    } catch (e) {
      console.warn('sharp screens', e);
      if (this.limit > FEWER && this.session) {
        // perhaps only too many at once
        const s = this.session;
        this.limit = FEWER;
        this.stop();
        return this.start(s, true);
      }
      this.stop();
      this.why = 'not working on this headset';
    }
  }

  /** Every frame, before drawing. `rig` holds the headset's own space inside the aircraft `root`. */
  update(root: THREE.Object3D, rig: THREE.Object3D) {
    if (!this.binding) return;
    const frame = this.renderer.xr.getFrame(),
      live = this.session.renderState.layers;
    if (!frame || !live) return;
    this.guard(() => {
      root.updateWorldMatrix(true, false);
      inv.multiplyMatrices(root.matrixWorld, rig.matrix).invert();
      let next: Slot | null = null;
      for (const x of this.slots) {
        x.mesh.updateWorldMatrix(true, false);
        m4.multiplyMatrices(inv, x.mesh.matrixWorld);
        if (m4.elements.some((v, i) => Math.abs(v - x.at.elements[i]) > 1e-5)) {
          x.at.copy(m4);
          m4.decompose(p, q, s);
          x.layer.transform = new XRRigidTransform({ x: p.x, y: p.y, z: p.z }, { x: q.x, y: q.y, z: q.z, w: q.w });
        }
        // one picture per frame keeps the frame time flat; whoever has waited longest is next
        if (
          live.includes(x.layer) &&
          (x.sent !== x.tex.version || x.layer.needsRedraw) &&
          (!next || x.when < next.when)
        )
          next = x;
      }
      if (next) {
        this.send(next, frame);
        next.when = ++this.turn;
      }
    });
  }
  private send(x: Slot, frame: XRFrame) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext,
      sub = this.binding.getSubImage(x.layer, frame),
      { state } = this.renderer;
    state.activeTexture(gl.TEXTURE0);
    state.bindTexture(gl.TEXTURE_2D, sub.colorTexture);
    state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    state.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, x.tex.image as HTMLCanvasElement);
    if (x.layer.mipLevels > 1) gl.generateMipmap(gl.TEXTURE_2D);
    state.unbindTexture();
    x.sent = x.tex.version;
    if (!x.shown) {
      x.shown = true;
      x.mesh.material = this.hole(x.level);
    }
  }
}

/** Collected while a cockpit is built. The mesh stays on its own when the others are merged. */
export function pane(list: Pane[], mesh: THREE.Mesh, tex: THREE.Texture, more: Partial<Pane> = {}) {
  mesh.userData.dyn = true;
  list.push({ mesh, tex: tex as THREE.CanvasTexture, ...more });
  return mesh;
}

/** Reflections in front of a screen: only add light, and leave the opacity below alone, or they would close the hole. */
export const onlyLight = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} satisfies THREE.MaterialParameters;
