// Ground school, in plain words. Used by the start menu and, shorter, by the tablet in the cockpit.
import type { CraftId } from '../sim/route';

export type Figure = 'attitude' | 'glide' | 'papi' | 'flaps' | 'speed' | 'pattern' | 'ils' | 'nose' | 'cockpit';
export interface Block {
  h: string;
  p: string;
  /** table rows */
  t?: string[][];
}
export interface Lesson {
  id: string;
  title: string;
  /** one line on what you will be able to do */
  aim: string;
  figure: Figure;
  only?: CraftId[];
  blocks: Block[];
}

export const LESSONS: Lesson[] = [
  {
    id: 'cockpit',
    title: 'Know your cockpit',
    aim: 'Find the things you look at most.',
    figure: 'cockpit',
    blocks: [
      {
        h: 'Where to look',
        p: 'Outside first, then a quick look at the numbers. Speed and height matter most.',
      },
      {
        h: 'The numbers',
        p: '',
        t: [
          ['Speed', 'knots (kt)', 'How fast the air passes. 1 kt = 1.85 km/h'],
          ['Altitude', 'feet (ft)', 'Height above the sea. 1,000 ft = 300 m'],
          ['Vertical speed', 'ft per minute', 'How fast you go up or down'],
          ['Heading', 'degrees', 'Compass direction: 090 is east, 270 is west'],
          ['Distance', 'nautical miles (NM)', '1 NM = 1.85 km'],
        ],
      },
    ],
  },
  {
    id: 'switches',
    title: 'Switches and knobs',
    aim: 'Press, turn and pick things in the cockpit.',
    figure: 'cockpit',
    blocks: [
      { h: 'Press a switch', p: 'Touch it with your fingertip. A ring shows what you are on, and you feel a click.' },
      {
        h: 'Turn a knob',
        p: 'Put your finger on it, hold the trigger or grip, and twist your hand. Turn right for more.',
      },
      {
        h: 'Without reaching',
        p: 'Flick the right thumbstick to move the ring. Press the stick to work the switch. On a knob: press, turn with the stick, press again.',
      },
      {
        h: 'A320 autopilot knobs',
        p: '',
        t: [
          ['Turn', 'You choose the speed, heading or altitude'],
          ['Press', 'Back to the flight plan'],
        ],
      },
    ],
  },
  {
    id: 'attitude',
    title: 'The artificial horizon',
    aim: 'Keep the aircraft level without looking outside.',
    figure: 'attitude',
    blocks: [
      {
        h: 'Blue is sky, brown is ground',
        p: 'The small wings in the middle are you. The line between the colours is the horizon.',
      },
      { h: 'Nose up or down', p: 'Wings above the line: the nose is up. The marks show how many degrees.' },
      {
        h: 'Turning',
        p: 'When the line tilts, you are banked. For a gentle turn hold 15-25 degrees, then level the wings.',
      },
    ],
  },
  {
    id: 'speed',
    title: 'Speed and nose',
    aim: 'Know why the speed goes up or down.',
    figure: 'speed',
    blocks: [
      {
        h: 'Nose up costs speed',
        p: 'Climbing uses engine power. If the speed falls, lower the nose a little or add power.',
      },
      { h: 'Nose down gives speed', p: 'Going down speeds you up, even with the throttle closed.' },
      {
        h: 'Too slow is dangerous',
        p: 'A wing needs fast air. Below the stall speed it stops lifting. Lower the nose, add power, then climb gently.',
      },
    ],
  },
  {
    id: 'flaps',
    title: 'Flaps',
    aim: 'Use flaps at the right moment.',
    figure: 'flaps',
    only: ['c172', 'a320'],
    blocks: [
      {
        h: 'What they do',
        p: 'They make the wing bigger and more curved. You can fly slower without falling, and you slow down more easily.',
      },
      {
        h: 'Take-off',
        p: 'A little flap helps you leave the ground sooner. Put them up in steps once you climb and speed up.',
      },
      { h: 'Landing', p: 'Lower them in steps as you slow down. Never above the speed limit of each step.' },
    ],
  },
  {
    id: 'takeoff',
    title: 'Take-off',
    aim: 'Get off the ground safely.',
    figure: 'nose',
    blocks: [
      { h: '1. Line up', p: 'Brakes off, throttle to full. Keep to the white centre line.' },
      { h: '2. Lift off', p: 'At lift-off speed pull back gently. Do not jerk the nose up.' },
      {
        h: '3. Climb',
        p: 'Watch the speed, not the ground. Gear up when you are clearly climbing, then flaps up in steps.',
      },
    ],
  },
  {
    id: 'glide',
    title: 'Coming down',
    aim: 'Know when to start down and how fast.',
    figure: 'glide',
    blocks: [
      {
        h: 'Height: miles x 300',
        p: 'At 5 miles from the runway you should be about 1,500 ft above it. At 3 miles, 900 ft.',
      },
      { h: 'Descent rate: speed x 5', p: 'At 140 kt go down 700 ft per minute. At 65 kt about 330.' },
      {
        h: 'Slow down first',
        p: 'Going down and slowing down at the same time is hard. Fly level for a while to lose speed.',
      },
    ],
  },
  {
    id: 'papi',
    title: 'Red and white lights',
    aim: 'Use the lights beside the runway.',
    figure: 'papi',
    blocks: [
      { h: 'Two white, two red: perfect', p: 'Four lights left of the runway show your height.' },
      { h: 'More white: too high', p: 'Go down a little faster.' },
      { h: 'More red: too low', p: 'Fly level until you see two and two again. Four red: climb.' },
    ],
  },
  {
    id: 'ils',
    title: 'The landing beam (ILS)',
    aim: 'Follow the diamonds to the runway.',
    figure: 'ils',
    blocks: [
      { h: 'Two radio beams', p: 'One tells you left or right, the other up or down.' },
      { h: 'Always fly towards the diamond', p: 'Diamond to the right: turn right. Diamond below you: go down.' },
      { h: 'Small corrections', p: 'The closer you are, the smaller the turns. Two or three degrees are enough.' },
    ],
  },
  {
    id: 'pattern',
    title: 'The circuit',
    aim: 'Fly around the airport and land again.',
    figure: 'pattern',
    blocks: [
      { h: 'A rectangle in the sky', p: 'Take off, turn, fly back beside the runway, turn twice more and land.' },
      {
        h: 'The best practice',
        p: 'Every circuit is one take-off and one landing. Choose the same airport twice in the flight plan.',
      },
    ],
  },
  {
    id: 'autopilot',
    title: 'Autopilot',
    aim: 'Let the aircraft follow the route.',
    figure: 'ils',
    blocks: [
      {
        h: 'Switch it on',
        p: 'After take-off press N, or AUTOPILOT on the tablet. It follows the blue line, the altitude and the speed.',
      },
      { h: 'You stay in charge', p: 'Move the stick and you are flying again.' },
      {
        h: 'Landing',
        p: 'The A320 can land by itself. In the Cessna and the F-22 the autopilot stops at 200 ft and you land.',
      },
    ],
  },
  {
    id: 'warnings',
    title: 'Warnings',
    aim: 'Know what to do when the cockpit shouts.',
    figure: 'speed',
    blocks: [
      {
        h: 'What it says, what you do',
        p: '',
        t: [
          ['Sink rate', 'Raise the nose a little, add power'],
          ['Pull up', 'Wings level, nose up, full power, now'],
          ['Stall', 'Nose down, add power'],
          ['Bank angle', 'Level the wings'],
          ['Too low, gear', 'Wheels down, or climb away'],
          ['Retard', 'Close the throttle, you are landing'],
        ],
      },
      {
        h: 'Never shy of a go-around',
        p: 'If the landing does not look right: full power, climb, try again. Good pilots do it.',
      },
    ],
  },
];

type Ctx = CanvasRenderingContext2D;
const FONT = 'system-ui, "Helvetica Neue", Arial, sans-serif';
/** Draws a lesson's picture into W x H. */
export function drawFigure(g: Ctx, f: Figure, W: number, H: number) {
  const text = (s: string, x: number, y: number, px = 15, col = '#dbe6f0', al: CanvasTextAlign = 'center', w = 600) => {
    g.font = `${w} ${px}px ${FONT}`;
    g.fillStyle = col;
    g.textAlign = al;
    g.textBaseline = 'middle';
    g.fillText(s, x, y);
  };
  const line = (p: number[][], col: string, w = 2, dash: number[] = []) => {
    g.beginPath();
    p.forEach(([x, y]) => g.lineTo(x, y));
    g.strokeStyle = col;
    g.lineWidth = w;
    g.setLineDash(dash);
    g.stroke();
    g.setLineDash([]);
  };
  const plane = (x: number, y: number, a: number, s = 1, col = '#f3f7fa') => {
    // airliner from the side, nose to the right
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(s, s);
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(34, 1);
    g.quadraticCurveTo(28, -7, 14, -7);
    g.lineTo(-22, -7);
    g.lineTo(-33, -22);
    g.lineTo(-40, -22);
    g.lineTo(-36, -4);
    g.quadraticCurveTo(-30, 5, -14, 6);
    g.lineTo(20, 6);
    g.quadraticCurveTo(32, 6, 34, 1);
    g.fill();
    g.fillStyle = '#8ea3b5';
    g.beginPath();
    g.moveTo(8, 1);
    g.lineTo(-14, 11);
    g.lineTo(-20, 11);
    g.lineTo(-8, 1);
    g.fill();
    g.fillStyle = '#23384b';
    g.fillRect(22, -5, 6, 3);
    g.restore();
  };
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1b2f45');
  bg.addColorStop(1, '#0f1c2a');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const cx = W / 2,
    cy = H / 2;
  if (f === 'attitude') {
    const draw = (x: number, pitch: number, bank: number, label: string) => {
      const r = Math.min(W / 6.8, H * 0.32);
      g.save();
      g.beginPath();
      g.arc(x, cy - 14, r, 0, 7);
      g.clip();
      g.translate(x, cy - 14);
      g.rotate((-bank * Math.PI) / 180);
      const y = pitch * r * 0.035;
      g.fillStyle = '#2f7fd0';
      g.fillRect(-r * 2, -r * 3, r * 4, r * 3 + y);
      g.fillStyle = '#7a5230';
      g.fillRect(-r * 2, y, r * 4, r * 3);
      line(
        [
          [-r * 2, y],
          [r * 2, y],
        ],
        '#fff',
        2.5,
      );
      for (const d of [-10, 10])
        line(
          [
            [-r * 0.25, y - d * r * 0.035],
            [r * 0.25, y - d * r * 0.035],
          ],
          '#fff',
          2,
        );
      g.restore();
      line(
        [
          [x - r * 0.6, cy - 14],
          [x - r * 0.2, cy - 14],
        ],
        '#ffd84a',
        5,
      );
      line(
        [
          [x + r * 0.2, cy - 14],
          [x + r * 0.6, cy - 14],
        ],
        '#ffd84a',
        5,
      );
      g.beginPath();
      g.arc(x, cy - 14, r, 0, 7);
      g.strokeStyle = '#56697b';
      g.lineWidth = 5;
      g.stroke();
      text(label, x, cy + r + 10, 15);
    };
    draw(W * 0.18, 0, 0, 'Level');
    draw(W * 0.5, 10, 0, 'Nose up 10°');
    draw(W * 0.82, 0, 25, 'Turning right');
  } else if (f === 'glide') {
    const gy = H - 44,
      x0 = W - 70,
      x1 = 40;
    line(
      [
        [0, gy],
        [W, gy],
      ],
      '#5f7a5c',
      3,
    );
    g.fillStyle = '#9aa7b2';
    g.fillRect(x0, gy - 3, 66, 6);
    line(
      [
        [x1, 46],
        [x0, gy],
      ],
      '#4aa8ff',
      3,
      [9, 6],
    );
    for (const m of [1, 3, 5, 7, 9]) {
      const k = m / 10,
        x = x0 - (x0 - x1) * k,
        y = gy - (gy - 46) * k;
      line(
        [
          [x, y],
          [x, gy],
        ],
        'rgba(200,215,228,.35)',
        1.5,
      );
      text(`${m} NM`, x, gy + 20, 13, '#a9bccd');
      text(`${(m * 300).toLocaleString('en')} ft`, x + 4, y - 16, 14, '#fff', 'left', 700);
    }
    plane(x0 - (x0 - x1) * 0.62, gy - (gy - 46) * 0.62, 0.02, 0.9);
  } else if (f === 'papi') {
    const cases: [number, string, string][] = [
      [4, 'Too high', '#ffd479'],
      [2, 'Just right', '#6fe39a'],
      [0, 'Too low', '#ff8b7b'],
    ];
    cases.forEach(([white, label, col], i) => {
      const x = W * (0.2 + i * 0.3);
      for (let k = 0; k < 4; k++) {
        const on = k >= 4 - white ? '#fff' : '#ff3b26';
        g.shadowColor = on;
        g.shadowBlur = 18;
        g.fillStyle = on;
        g.beginPath();
        g.arc(x - 42 + k * 28, cy - 14, 8.5, 0, 7);
        g.fill();
      }
      g.shadowBlur = 0;
      text(label, x, cy + 28, 17, col, 'center', 700);
    });
  } else if (f === 'flaps') {
    const wing = (x: number, a: number, label: string, sub: string) => {
      g.save();
      g.translate(x, cy - 14);
      g.fillStyle = '#d3dde6';
      g.beginPath();
      g.moveTo(-62, 4);
      g.bezierCurveTo(-60, -18, -10, -20, 34, -4);
      g.lineTo(34, 5);
      g.bezierCurveTo(0, 10, -50, 12, -62, 4);
      g.fill();
      g.translate(36, 0);
      g.rotate((a * Math.PI) / 180);
      g.fillStyle = '#4aa8ff';
      g.beginPath();
      g.moveTo(0, -5);
      g.lineTo(34 + a * 0.2, 1);
      g.lineTo(0, 6);
      g.fill();
      g.restore();
      text(label, x, cy + 34, 16, '#fff', 'center', 700);
      text(sub, x, cy + 56, 13, '#a9bccd');
    };
    wing(W * 0.19, 0, 'Up', 'Cruise');
    wing(W * 0.5, 16, 'Partly down', 'Take-off');
    wing(W * 0.81, 38, 'Fully down', 'Landing');
  } else if (f === 'speed' || f === 'nose') {
    const arr = (x: number, y: number, a: number, col: string) => {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      line(
        [
          [0, 0],
          [44, 0],
        ],
        col,
        4,
      );
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(56, 0);
      g.lineTo(42, -8);
      g.lineTo(42, 8);
      g.fill();
      g.restore();
    };
    const rows: [number, string, string, string][] =
      f === 'speed'
        ? [
            [-0.3, 'Nose up', 'speed falls', '#ffd479'],
            [0, 'Level', 'speed stays', '#6fe39a'],
            [0.3, 'Nose down', 'speed grows', '#ff8b7b'],
          ]
        : [
            [0, 'Full power', 'straight ahead', '#6fe39a'],
            [-0.16, 'Lift-off speed', 'pull gently', '#ffd479'],
            [-0.3, 'Climb', 'gear up, flaps up', '#6fe39a'],
          ];
    rows.forEach(([a, l, s, col], i) => {
      const x = W * (0.2 + i * 0.3),
        y = cy - 26 - (f === 'nose' ? i * 14 : 0);
      plane(x, y, a, 1.15);
      arr(x + Math.cos(a) * 46, y + Math.sin(a) * 46, a, col);
      text(l, x, cy + 40, 16, '#fff', 'center', 700);
      text(s, x, cy + 62, 14, col);
    });
    if (f === 'nose')
      line(
        [
          [0, cy + 14],
          [W * 0.62, cy + 14],
        ],
        '#7d8b97',
        3,
      );
  } else if (f === 'pattern') {
    const x0 = W * 0.2,
      x1 = W * 0.8,
      y0 = H * 0.24,
      y1 = H * 0.7;
    g.fillStyle = '#8c98a3';
    g.fillRect(cx - 80, y1 - 7, 160, 14);
    line(
      [
        [cx - 70, y1],
        [cx + 70, y1],
      ],
      '#fff',
      2,
      [10, 8],
    );
    line(
      [
        [cx - 80, y1],
        [x0, y1],
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [cx + 80, y1],
      ],
      '#4aa8ff',
      3,
    );
    text('1  Take off', (cx - 80 + x0) / 2, y1 + 22, 14);
    text('2  Turn', x0 - 10, cy - 10, 14, '#dbe6f0', 'right');
    text('3  Fly back beside the runway', cx, y0 - 18, 14);
    text('4  Turn', x1 + 10, cy - 10, 14, '#dbe6f0', 'left');
    text('5  Land', (cx + 80 + x1) / 2, y1 + 22, 14);
  } else if (f === 'ils') {
    const r = H * 0.34,
      y = cy - 8;
    const box = (x: number, dx: number, dy: number, label: string) => {
      g.fillStyle = '#0a1119';
      g.fillRect(x - r, y - r * 0.8, r * 2, r * 1.6);
      for (const k of [-2, -1, 1, 2]) {
        g.strokeStyle = '#c9d6e2';
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(x + k * r * 0.27, y + r * 0.62, 3.5, 0, 7);
        g.stroke();
        g.beginPath();
        g.arc(x + r * 0.84, y + k * r * 0.24 - r * 0.06, 3.5, 0, 7);
        g.stroke();
      }
      const dia = (u: number, v: number) => {
        g.fillStyle = '#ff5cf0';
        g.beginPath();
        g.moveTo(u, v - 9);
        g.lineTo(u + 9, v);
        g.lineTo(u, v + 9);
        g.lineTo(u - 9, v);
        g.fill();
      };
      dia(x + dx * r * 0.27, y + r * 0.62);
      dia(x + r * 0.84, y + dy * r * 0.24 - r * 0.06);
      line(
        [
          [x - r * 0.35, y],
          [x - r * 0.12, y],
        ],
        '#ffd84a',
        5,
      );
      line(
        [
          [x + r * 0.12, y],
          [x + r * 0.35, y],
        ],
        '#ffd84a',
        5,
      );
      text(label, x, y + r * 0.8 + 20, 15, '#fff', 'center', 700);
    };
    box(W * 0.2, 0, 0, 'On the beam');
    box(W * 0.5, 1.6, 0, 'Turn right');
    box(W * 0.8, 0, 1.6, 'Go down more');
  }
}
