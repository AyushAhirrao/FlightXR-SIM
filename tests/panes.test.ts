import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { MAX_PANES, Panes } from '../src/xr/panes';

/** A headset that accepts layers, as far as this code can tell. */
function headset(o: { features?: string[]; broken?: boolean } = {}) {
  const base = { base: true },
    log: string[] = [];
  const gl = new Proxy({}, { get: (_, k) => (k === 'texSubImage2D' ? () => log.push('picture') : () => 0) });
  const session = {
    enabledFeatures: o.features ?? ['layers'],
    renderState: { layers: [base] as unknown[] },
    updateRenderState(s: { layers: unknown[] }) {
      this.renderState = s;
    },
  };
  const binding = {
    createQuadLayer: (i: object) => ({ ...i, needsRedraw: false, destroy: () => log.push('gone') }),
    getSubImage: () => {
      if (o.broken) throw new Error('no');
      return { colorTexture: {} };
    },
  };
  const none = () => {};
  const renderer = {
    getContext: () => gl,
    state: { activeTexture: none, bindTexture: none, unbindTexture: none, pixelStorei: none },
    xr: { getBinding: () => binding, getBaseLayer: () => base, getFrame: () => ({}), getReferenceSpace: () => ({}) },
  };
  const own = new THREE.MeshBasicMaterial(),
    root = new THREE.Group(),
    rig = new THREE.Group(),
    screens = Array.from({ length: 18 }, (_, i) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.1), own);
      mesh.position.set(i, 1, -2);
      root.add(mesh);
      return { mesh, tex: { image: { width: 64, height: 32 }, version: 1 } as unknown as THREE.CanvasTexture };
    });
  root.add(rig);
  const panes = new Panes(renderer as unknown as THREE.WebGLRenderer, { value: 1 });
  panes.show(screens);
  return {
    panes,
    session,
    base,
    log,
    screens,
    own,
    root,
    rig,
    start: (on = true) => panes.start(session as never, on),
  };
}
beforeAll(() => {
  (globalThis as { XRRigidTransform?: unknown }).XRRigidTransform = class {
    constructor(
      public position: unknown,
      public orientation: unknown,
    ) {}
  };
});

describe('sharp screens', () => {
  it('go behind the 3D picture, the tablet in front of the other screens', () => {
    const h = headset();
    h.start();
    const l = h.session.renderState.layers;
    expect(l.length).toBe(MAX_PANES + 1);
    expect(l[l.length - 1]).toBe(h.base);
    for (let i = 0; i < 20; i++) h.panes.update(h.root, h.rig);
    expect(h.panes.count).toBe(MAX_PANES);
    const tablet = l[l.length - 2] as { transform: { position: { x: number } } };
    expect(tablet.transform.position.x).toBe(0);
  });
  it('one picture per frame, and only when it has changed; the hole opens after the first', () => {
    const h = headset();
    h.start();
    h.panes.update(h.root, h.rig);
    expect(h.log.length).toBe(1);
    expect(h.screens[0].mesh.material).not.toBe(h.own);
    expect(h.screens[1].mesh.material).toBe(h.own);
    for (let i = 0; i < 20; i++) h.panes.update(h.root, h.rig);
    expect(h.log.length).toBe(MAX_PANES);
    (h.screens[2].tex as { version: number }).version++;
    h.panes.update(h.root, h.rig);
    h.panes.update(h.root, h.rig);
    expect(h.log.length).toBe(MAX_PANES + 1);
  });
  it('gives the screens back when it ends, is switched off, or fails', () => {
    const h = headset();
    h.start();
    for (let i = 0; i < 20; i++) h.panes.update(h.root, h.rig);
    h.start(false);
    expect(h.session.renderState.layers).toEqual([h.base]);
    expect(h.screens.every((x) => x.mesh.material === h.own)).toBe(true);
    const b = headset({ broken: true });
    b.start();
    for (let i = 0; i < 4; i++) b.panes.update(b.root, b.rig);
    expect(b.session.renderState.layers).toEqual([b.base]);
    expect(b.screens.every((x) => x.mesh.material === b.own)).toBe(true);
    expect(b.panes.why).toContain('not working');
  });
  it('stays out of the way on headsets without layers', () => {
    const h = headset({ features: [] });
    h.start();
    h.panes.update(h.root, h.rig);
    expect(h.panes.count).toBe(0);
  });
});

describe('when the headset takes only a few layers', () => {
  it('tries again with fewer before giving up', () => {
    const h = headset(),
      set = h.session.updateRenderState.bind(h.session);
    h.session.updateRenderState = (s) => {
      if (s.layers.length > 10) throw new Error('too many layers');
      set(s);
    };
    h.start();
    for (let i = 0; i < 20; i++) h.panes.update(h.root, h.rig);
    expect(h.panes.count).toBe(8);
    expect(h.panes.why).toBe('');
  });
});
