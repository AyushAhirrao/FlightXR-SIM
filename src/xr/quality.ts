// Picture sharpness in the headset. The browser's default is well below what the lenses can show, with strong blur away
// from the middle, which is where the instruments are. This asks for more, watches the frame rate, and gives a little
// back only when the headset cannot keep up.
import type * as THREE from 'three';

/** Share of the picture size, and blur towards the edges (0 none .. 1 most). Sharpest first. */
export const STEPS: [number, number][] = [
  // a slightly smaller picture looks better than coarse blocks at the edges, so the blur stays low
  [1, 0],
  [0.94, 0.2],
  [0.87, 0.33],
  [0.8, 0.45],
  [0.72, 0.6],
];
/** Picture size against the browser's default; never above the panel's own resolution. */
export const WANTED = 1.35;

export class Governor {
  step = 1;
  private slow = 0;
  private n = 0;
  private calm = 0;
  /** sharper step that proved too heavy, and how long to leave it alone */
  private banned = 0;
  /** Frame time in seconds. True when the step changed. */
  frame(dt: number, hz = 72) {
    this.banned = Math.max(0, this.banned - dt);
    if (dt > 0.2) return false; // a hitch from loading says nothing about the picture
    this.n++;
    if (dt > 1.45 / hz) this.slow++;
    if (this.n < hz * 1.5) return false;
    const share = this.slow / this.n;
    this.n = this.slow = 0;
    if (share > 0.22 && this.step < STEPS.length - 1) {
      this.step++;
      this.calm = 0;
      this.banned = 90;
      return true;
    }
    this.calm = share < 0.03 ? this.calm + 1 : 0;
    if (this.calm >= 6 && this.step > 0 && !this.banned) {
      this.step--;
      this.calm = 0;
      return true;
    }
    return false;
  }
}

/** Before the session starts drawing. */
export function prepareSession(renderer: THREE.WebGLRenderer, session: XRSession) {
  let native = WANTED;
  try {
    native = XRWebGLLayer.getNativeFramebufferScaleFactor(session);
  } catch {
    /* not offered here */
  }
  renderer.xr.setFramebufferScaleFactor(Math.max(1, Math.min(WANTED, native)));
}

export function applyStep(renderer: THREE.WebGLRenderer, step: number) {
  const [size, blur] = STEPS[step];
  renderer.xr.setFoveation(blur);
  const ref = renderer.xr.getReferenceSpace(),
    views = ref && renderer.xr.getFrame()?.getViewerPose(ref)?.views;
  for (const v of views ?? []) (v as XRView & { requestViewportScale?(k: number): void }).requestViewportScale?.(size);
}
