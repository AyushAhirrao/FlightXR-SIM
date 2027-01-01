// Time of day. Everything that depends on it reads these shared values: sky, sun or moon, haze, clouds, ground, glass and
// cockpit. Only morning/day/evening/night exist; changing between them happens behind a dark screen.
import * as THREE from 'three';
import type { Hour } from '../sim/daytime';
import { fromLatLon, frame, RWY } from '../sim/places';

export type TimeOfDay = Hour;
export type Cover = 'random' | 'clear' | 'few' | 'many';
type C3 = [number, number, number];

export interface Mood {
  /** height of the sun or moon, and its true direction, degrees */
  elev: number;
  azimuth: number;
  light: C3;
  power: number;
  /** haze at the horizon, sky higher up and overhead */
  horizon: C3;
  mid: C3;
  top: C3;
  /** glow around the low sun */
  glow: C3;
  /** sunlit and shaded side of clouds */
  lit: C3;
  shade: C3;
  ground: C3;
  /** cockpit: ceiling, light from the windows, floor */
  cabin: [C3, C3, C3];
  night: number;
  haze: number;
  /** strength of reflections of the sun in the glass, and of the scenery's mirror image */
  glint: number;
}
const DAY: Mood = {
  elev: 48,
  azimuth: 0,
  light: [1, 0.88, 0.72],
  power: 3.4,
  horizon: [0.456, 0.546, 0.672],
  mid: [0.2, 0.36, 0.66],
  top: [0.08, 0.19, 0.46],
  glow: [0, 0, 0],
  lit: [0.88, 0.88, 0.87],
  shade: [0.33, 0.385, 0.48],
  ground: [0.24, 0.22, 0.17],
  cabin: [
    [0.34, 0.33, 0.31],
    [1.12, 1.13, 1.15],
    [0.17, 0.155, 0.135],
  ],
  night: 0,
  haze: 0.000026,
  glint: 1,
};
export const MOODS: Record<TimeOfDay, Mood> = {
  day: DAY,
  evening: {
    elev: 7,
    azimuth: 262,
    light: [1, 0.52, 0.22],
    power: 3,
    horizon: [0.62, 0.33, 0.2],
    mid: [0.3, 0.27, 0.36],
    top: [0.05, 0.085, 0.2],
    glow: [1.5, 0.62, 0.16],
    lit: [1.0, 0.55, 0.3],
    shade: [0.2, 0.16, 0.22],
    ground: [0.12, 0.085, 0.06],
    cabin: [
      [0.2, 0.17, 0.155],
      [0.86, 0.58, 0.44],
      [0.1, 0.08, 0.07],
    ],
    night: 0.45,
    haze: 0.000032,
    glint: 0.9,
  },
  morning: {
    elev: 12,
    azimuth: 104,
    light: [1, 0.7, 0.46],
    power: 2.9,
    horizon: [0.68, 0.53, 0.46],
    mid: [0.36, 0.44, 0.6],
    top: [0.09, 0.17, 0.37],
    glow: [1.1, 0.66, 0.34],
    lit: [1.0, 0.82, 0.66],
    shade: [0.32, 0.33, 0.42],
    ground: [0.16, 0.14, 0.115],
    cabin: [
      [0.26, 0.245, 0.235],
      [0.92, 0.84, 0.8],
      [0.13, 0.115, 0.105],
    ],
    night: 0.1,
    haze: 0.00004,
    glint: 0.9,
  },
  night: {
    elev: 38,
    azimuth: 215,
    light: [0.62, 0.76, 1],
    power: 0.16,
    horizon: [0.02, 0.024, 0.036],
    mid: [0.0085, 0.013, 0.027],
    top: [0.0035, 0.0055, 0.014],
    glow: [0.01, 0.012, 0.016],
    lit: [0.05, 0.058, 0.075],
    shade: [0.012, 0.015, 0.023],
    ground: [0.02, 0.018, 0.016],
    // red-free warm flood light from the ceiling, as pilots set it
    cabin: [
      [0.34, 0.27, 0.2],
      [0.035, 0.038, 0.05],
      [0.03, 0.025, 0.02],
    ],
    night: 1,
    haze: 0.000024,
    glint: 0.05,
  },
};

/** Towards the sun or the moon. One object, updated in place: lights, glass and clouds all point at it. */
export const SUN_DIR = new THREE.Vector3(0.55, 0.743, 0.38).normalize();
const PHOTO_SUN = SUN_DIR.clone();
const color = () => ({ value: new THREE.Color() });
export const sky = {
  horizon: color(),
  mid: color(),
  top: color(),
  glowCol: color(),
  lit: color(),
  shade: color(),
  sun: { value: SUN_DIR },
  photoSun: { value: PHOTO_SUN },
  sunCol: color(),
  /** 1: the photograph as it is */
  photo: { value: 1 },
  night: { value: 0 },
  glint: { value: 1 },
  /** how deep inside a cloud the aircraft is */
  inside: { value: 0 },
  time: { value: 0 },
  /** grey, low sky: 0 clear, 1 nothing but mist */
  murk: { value: 0 },
  city: { value: null as THREE.Texture },
  /** x0, z0, width, depth of the city light map; the same numbers are in tools/bake_lights.py */
  cityRect: { value: new THREE.Vector4() },
};

export let mood = DAY;
export let hour: TimeOfDay = 'day';
export function setMood(t: TimeOfDay) {
  hour = t;
  const m = (mood = MOODS[t]);
  if (t === 'day') SUN_DIR.copy(PHOTO_SUN);
  else {
    // a direction on the map, turned into the region's frame
    const a = (m.azimuth * Math.PI) / 180,
      e = (m.elev * Math.PI) / 180,
      [x0, z0] = fromLatLon(frame.region, 0, 0),
      [xn, zn] = fromLatLon(frame.region, 1, 0),
      [xe, ze] = fromLatLon(frame.region, 0, 1),
      n = new THREE.Vector2(xn - x0, zn - z0).normalize(),
      o = new THREE.Vector2(xe - x0, ze - z0).normalize();
    SUN_DIR.set(
      (n.x * Math.cos(a) + o.x * Math.sin(a)) * Math.cos(e),
      Math.sin(e),
      (n.y * Math.cos(a) + o.y * Math.sin(a)) * Math.cos(e),
    );
  }
  const put = (u: { value: THREE.Color }, c: C3) => u.value.setRGB(...c);
  put(sky.horizon, m.horizon);
  put(sky.mid, m.mid);
  put(sky.top, m.top);
  put(sky.glowCol, m.glow);
  put(sky.lit, m.lit);
  put(sky.shade, m.shade);
  put(sky.sunCol, m.light);
  sky.photo.value = t === 'day' ? 1 : 0;
  sky.night.value = m.night;
  sky.glint.value = m.glint;
  return m;
}
void RWY;
setMood('day');
