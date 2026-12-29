/**
 * Cessna 172S data.
 *
 * Aerodynamic derivatives and tables: JSBSim `c172p` model (JSBSim-Team/jsbsim, compiled from published
 * wind-tunnel / flight-test reports). Weights, power and speeds: Cessna 172S Information Manual.
 * Only CD0 and the propeller tables (from JSBSim `prop_75in2f`) were tuned, so that the model reproduces the handbook performance
 * (see tests/performance.test.ts).
 */
import type { Table1, Table2 } from './tables';

const IN = 0.0254;
/** loaded CG, inches aft of datum (empty 41, two aboard with fuel about 44.5) */
const CG_STATION = 44.5;
const AERO_REF = 43.2;
/** JSBSim structural frame (inches: x aft, y right, z up) -> body frame about the CG (metres: x right, y up, z aft) */
export const fromStation = (x: number, y: number, z: number): [number, number, number] => [
  y * IN,
  (z - 36.5) * IN,
  (x - CG_STATION) * IN,
];

export const C172 = {
  S: 16.17, // wing area, m2
  b: 10.91, // span, m
  c: 1.494, // mean chord, m
  emptyMass: 754, // 1663 lb
  Ixx: 1285, // roll
  Iyy: 1825, // pitch
  Izz: 2667, // yaw
  maxPower: 134200, // 180 bhp at 2700 rpm, W
  maxRpm: 2700,
  propD: 1.93, // 76 in
  propI: 2.26,
  // control surface travel, rad
  elevUp: (28 * Math.PI) / 180,
  elevDn: (23 * Math.PI) / 180,
  ail: (17.5 * Math.PI) / 180,
  rud: (16 * Math.PI) / 180,
  CD0: 0.0295,
  CDde: 0.06,
  CDb: 0.17,
  CYb: -0.3926,
  CYdr: -0.187,
  CLde: 0.43,
  CLq: 3.9,
  CLad: 1.7,
  Cm0: 0.1,
  Cma: -1.8,
  Cmq: -12.4,
  Cmad: -7.27,
  Cmde: -1.122,
  Clb: -0.0923,
  Clp: -0.484,
  Clda: 0.229,
  Cldr: -0.0147,
  Cnb: 0.0587,
  Cnp: -0.0278,
  Cnr: -0.0937,
  Cnda: -0.0053,
  Cndr: 0.043,
  /** pitching moment from lift acting ahead of the CG */
  Cmcl: (CG_STATION - AERO_REF) / 58.8,
  cpScale: 0.9,
} as const;

// lift coefficient vs alpha (rad); second column applies after a full stall until alpha drops again
export const CL_ALPHA: Table2 = {
  cols: [0, 1],
  rows: [
    [-0.3, -0.75, -0.75],
    [-0.2, -0.85, -0.85],
    [-0.09, -0.22, -0.22],
    [0, 0.25, 0.25],
    [0.09, 0.73, 0.73],
    [0.1, 0.83, 0.78],
    [0.12, 0.92, 0.79],
    [0.14, 1.02, 0.81],
    [0.16, 1.08, 0.82],
    [0.17, 1.13, 0.83],
    [0.19, 1.19, 0.85],
    [0.21, 1.25, 0.86],
    [0.24, 1.35, 0.88],
    [0.26, 1.44, 0.9],
    [0.28, 1.47, 0.92],
    [0.3, 1.43, 0.95],
    [0.32, 1.38, 0.99],
    [0.34, 1.3, 1.05],
    [0.36, 1.15, 1.15],
    [0.79, 1.0, 1.0],
    [1.57, 0.0, 0.0],
  ],
};
export const CL_FLAP: Table1 = [
  [0, 0],
  [10, 0.2],
  [20, 0.3],
  [30, 0.35],
];
// Lowering flaps raises the nose of a 172: the stronger downwash on the tail outweighs the wing's own nose-down moment.
// The JSBSim values (-0.065 to -0.114) made it dive hands-off, so they are scaled down until the nose rises about 5
// degrees at the first notch and the aircraft settles a few knots slower.
export const CM_FLAP: Table1 = [
  [0, 0],
  [10, -0.03],
  [20, -0.047],
  [30, -0.055],
];
export const CD_FLAP: Table1 = [
  [0, 0],
  [10, 0.007],
  [20, 0.012],
  [30, 0.018],
];
export const CD_ALPHA: Table2 = {
  cols: [0, 10, 20, 30],
  rows: [
    [-0.0873, 0.0041, 0.0, 0.0005, 0.0014],
    [-0.0524, 0.0001, 0.0023, 0.0059, 0.0084],
    [-0.0349, 0.0003, 0.0057, 0.0108, 0.0141],
    [-0.0175, 0.002, 0.0105, 0.0172, 0.0212],
    [0.0, 0.0052, 0.0168, 0.0251, 0.0299],
    [0.0175, 0.0099, 0.0248, 0.0346, 0.0402],
    [0.0349, 0.0162, 0.0342, 0.0457, 0.0521],
    [0.0524, 0.024, 0.0452, 0.0583, 0.0655],
    [0.0698, 0.0334, 0.0577, 0.0724, 0.0804],
    [0.0873, 0.0442, 0.0718, 0.0881, 0.0968],
    [0.1047, 0.0566, 0.0874, 0.1053, 0.1148],
    [0.1222, 0.0706, 0.1045, 0.124, 0.1343],
    [0.1396, 0.086, 0.1232, 0.1442, 0.1554],
    [0.1745, 0.1069, 0.1479, 0.1708, 0.183],
    [0.2094, 0.1298, 0.1746, 0.1995, 0.2126],
    [0.2443, 0.1565, 0.2054, 0.2323, 0.2464],
    [0.2793, 0.1782, 0.2302, 0.2587, 0.2735],
    // beyond the published range: flat-plate drag rise, so a stalled aircraft sinks and slows
    [0.42, 0.33, 0.38, 0.41, 0.43],
    [0.79, 0.75, 0.8, 0.82, 0.84],
    [1.57, 1.3, 1.3, 1.3, 1.3],
  ],
};
// ground effect vs wing height / span
export const GE_CD: Table1 = [
  [0, 0.48],
  [0.1, 0.515],
  [0.15, 0.629],
  [0.2, 0.709],
  [0.3, 0.815],
  [0.4, 0.882],
  [0.5, 0.928],
  [0.6, 0.962],
  [0.7, 0.988],
  [0.8, 1],
];
export const GE_CL: Table1 = [
  [0, 1.203],
  [0.1, 1.127],
  [0.15, 1.09],
  [0.2, 1.073],
  [0.3, 1.046],
  [0.5, 1.019],
  [0.7, 1.008],
  [1.1, 1],
];
export const CL_R: Table2 = {
  cols: [0, 30],
  rows: [
    [0, 0.0798, 0.1246],
    [0.094, 0.1869, 0.2317],
  ],
};
// fixed-pitch propeller vs advance ratio
export const PROP_CT: Table1 = [
  [0, 0.0815],
  [0.2, 0.0805],
  [0.3, 0.0793],
  [0.4, 0.077],
  [0.5, 0.0725],
  [0.6, 0.0645],
  [0.7, 0.0535],
  [0.8, 0.0425],
  [0.9, 0.0316],
  [1.0, 0.0223],
  [1.1, 0.0121],
  [1.2, -0.0056],
  [1.4, -0.0223],
  [1.8, -0.0577],
  [2.3, -0.0679],
];
export const PROP_CP: Table1 = [
  [0, 0.066],
  [0.1, 0.07],
  [0.2, 0.07],
  [0.3, 0.066],
  [0.4, 0.06],
  [0.5, 0.053],
  [0.6, 0.0501],
  [0.7, 0.0469],
  [0.8, 0.0426],
  [0.9, 0.036],
  [1.0, 0.0282],
  [1.1, 0.0191],
  [1.2, 0.0055],
  [1.3, -0.006],
  [1.6, -0.02],
  [2.3, -0.03],
];
