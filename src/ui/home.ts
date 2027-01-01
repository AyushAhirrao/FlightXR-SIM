// The start menu: choose aircraft, route, copilot and weather, read the briefing, learn, and go flying.
import { AIRPORTS, type AirportId, airportsIn, frame } from '../sim/places';
import { clockIn, hourAtAirport } from '../sim/daytime';
import { type CraftId, makePlan, NM, PERF, type Plan } from '../sim/route';
import type { CrewMode } from '../sim/copilot';
import { url } from '../world/assets';
import type { Cover, TimeOfDay } from '../world/mood';
import { Chart, type ChartView } from './chart';
import { drawFigure, type Lesson, LESSONS } from './lessons';

export type Weather = 'live' | 'calm' | 'breezy' | 'gusty';
export interface Setup {
  kind: CraftId;
  from: AirportId;
  to: AirportId;
  cruise: number;
  /** whole trip with pushback and taxiing, or straight on the runway */
  start: 'gate' | 'runway';
  crew: CrewMode;
  look: 'f' | 'm' | 'none';
  weather: Weather;
  /** 'live': as it is there right now. Anything else holds until the page is closed and is never saved. */
  time: 'live' | TimeOfDay;
  clouds: Cover;
  /** displays drawn by the headset itself */
  sharp: boolean;
}
interface Host {
  setup: Setup;
  /** something changed; the host saves it and prepares the scenery */
  changed: (what: keyof Setup) => void;
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const num = (n: number) => Math.round(n).toLocaleString('en');

export const CRAFT: Record<CraftId, { name: string; line: string; facts: [string, string][] }> = {
  c172: {
    name: 'Cessna 172',
    line: 'Small propeller aircraft. The best one to learn on.',
    facts: [
      ['Speed', '110 kt'],
      ['Seats', '2 pilots'],
      ['Level', 'Easy'],
    ],
  },
  a320: {
    name: 'Airbus A320',
    line: 'Airliner with autopilot and automatic landing.',
    facts: [
      ['Speed', '290 kt'],
      ['Seats', '2 pilots'],
      ['Level', 'Medium'],
    ],
  },
  f22: {
    name: 'F-22 Raptor',
    line: 'Fighter jet. Very fast, very agile.',
    facts: [
      ['Speed', '380 kt and more'],
      ['Seats', '1 pilot'],
      ['Level', 'Medium'],
    ],
  },
};

/** VR control, keyboard, what it does */
const CONTROLS: Record<'all' | CraftId, [string, string, string][]> = {
  all: [
    ['Grip button near a control', 'Arrow keys', 'Hold and fly with the stick or yoke'],
    ['Left thumbstick', 'W S and A D', 'Power and rudder'],
    ['A button', 'P on the ground, G in the air', 'Parking brake, landing gear'],
    ['Triggers', 'B', 'Wheel brakes'],
    ['X button', 'X or U', 'Bring the tablet closer'],
    ['Tablet: Autopilot', 'N', 'Autopilot follows the route'],
    ['B button', 'C', 'Outside view'],
    ['Y button', '', 'Re-centre your view'],
    ['Tablet: Settings', 'R', 'Start again'],
    ['Touch it with your finger', 'Click', 'Any switch or button'],
    ['Touch a knob, hold the trigger, twist', 'Mouse wheel', 'Turn a knob'],
    ['Right thumbstick: flick, then press', '', 'Pick and work switches from your seat'],
  ],
  c172: [
    ['White lever', 'F and V', 'Flaps down, up'],
    ['Red knob', "' and ;", 'Mixture'],
    ['Trim wheel', '[ and ]', 'Trim'],
  ],
  a320: [
    ['Flap lever', 'F and V', 'Flaps down, up'],
    ['Speed brake lever', 'K', 'Speed brake'],
    ['Turn the speed, heading or altitude knob', 'Mouse wheel', 'You choose the value'],
    ['Press the same knob', 'Click', 'Back to the flight plan'],
    ['A/THR and APPR buttons', 'J and H', 'Autothrust, landing beam'],
  ],
  f22: [
    ['Push the throttle past its stop', 'Release W, press again', 'Afterburner'],
    ['Pull the stick all the way', 'Shift + arrow down', 'Very tight turns'],
  ],
};

export class Home {
  chart: Chart;
  plan: Plan;
  private view: ChartView | null = null;
  private map = $<HTMLCanvasElement>('map');
  private lesson = LESSONS[0];
  private spots: Record<string, { x: number; y: number; t: string }[]> = {};

  constructor(private host: Host) {
    this.chart = new Chart(frame.region);
    this.plan = this.make();
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-tab]'))
      b.onclick = () => this.tab(b.dataset.tab);
    this.crafts();
    this.selects();
    this.school();
    this.controls();
    this.refresh();
    void this.chart.ready.then(() => this.refresh());
    addEventListener('resize', () => this.drawMap());
    this.drag();
    fetch(url('ui/spots.json'))
      .then((r) => r.json())
      .then((j) => {
        this.spots = j;
        this.showLesson(this.lesson);
      })
      .catch(() => {});
  }
  /** The region has changed: its own map, airports and heights. */
  async region() {
    this.chart = new Chart(frame.region);
    this.view = null;
    this.sync();
    setInterval(() => this.clock(), 20000);
    await this.chart.ready;
    this.refresh();
  }
  private get s() {
    return this.host.setup;
  }
  private make() {
    const s = this.s;
    return makePlan(s.kind, s.from, s.to, s.cruise, (x, z) => this.chart.height(x, z));
  }
  /** Set by code, e.g. from the tablet. */
  sync() {
    this.selects();
    this.refresh();
  }

  tab(id: string) {
    for (const b of document.querySelectorAll<HTMLElement>('[data-tab]'))
      b.setAttribute('aria-selected', String(b.dataset.tab === id));
    for (const p of document.querySelectorAll<HTMLElement>('[data-page]')) p.hidden = p.dataset.page !== id;
    if (id === 'fly') this.drawMap();
    if (id === 'school') this.showLesson(this.lesson);
  }

  private set<K extends keyof Setup>(k: K, v: Setup[K]) {
    this.s[k] = v;
    if (k === 'kind') this.s.cruise = PERF[this.s.kind].cruiseFt[1];
    this.host.changed(k);
    this.selects();
    this.refresh();
    if (k === 'kind') {
      this.crafts();
      this.school();
      this.controls();
    }
  }

  private crafts() {
    $('crafts').innerHTML = (Object.keys(CRAFT) as CraftId[])
      .map((k) => {
        const c = CRAFT[k];
        return `<button class="craft" data-kind="${k}" aria-pressed="${k === this.s.kind}">
          <img src="${url(`ui/${k}.webp`)}" alt="" width="480" height="270" loading="lazy" />
          <span class="nm">${c.name}</span><span class="ln">${c.line}</span>
          <span class="fx">${c.facts.map(([a, b]) => `<i>${a}<b>${b}</b></i>`).join('')}</span></button>`;
      })
      .join('');
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-kind]'))
      b.onclick = () => this.set('kind', b.dataset.kind as CraftId);
  }

  private selects() {
    const s = this.s,
      fill = (id: string, all: [string, string][], v: string, on: (v: string) => void) => {
        const e = $<HTMLSelectElement>(id);
        e.innerHTML = all
          .map(([a, b]) => `<option value="${a}"${a === v ? ' selected' : ''}>${esc(b)}</option>`)
          .join('');
        e.onchange = () => on(e.value);
      };
    // departure: every airport; destination: those on the same map
    const label = (id: AirportId) => `${AIRPORTS[id].name} (${AIRPORTS[id].icao})`;
    fill(
      'from',
      (Object.keys(AIRPORTS) as AirportId[]).map((a) => [a, label(a)]),
      s.from,
      (v) => this.set('from', v as AirportId),
    );
    fill(
      'to',
      airportsIn(AIRPORTS[s.from].region).map((a) => [
        a.airport,
        a.airport === s.from ? `${a.name}, circuit` : label(a.airport),
      ]),
      s.to,
      (v) => this.set('to', v as AirportId),
    );
    const c = PERF[s.kind].cruiseFt,
      r = $<HTMLInputElement>('cruise');
    r.min = String(c[0]);
    r.max = String(Math.min(c[2], 39000));
    r.step = s.kind === 'c172' ? '500' : '1000';
    r.value = String(s.cruise);
    r.oninput = () => {
      this.s.cruise = +r.value;
      this.refresh();
    };
    r.onchange = () => this.host.changed('cruise');
    $('cruiseRow').hidden = s.from === s.to;
    const seg = (id: string, all: [string, string][], v: string, on: (v: string) => void, off = false) => {
      const e = $(id);
      e.innerHTML = all
        .map(
          ([a, b]) =>
            `<button type="button" data-v="${a}" aria-pressed="${a === v}"${off ? ' disabled' : ''}>${b}</button>`,
        )
        .join('');
      for (const b of e.querySelectorAll('button')) b.onclick = () => on(b.dataset.v);
    };
    seg(
      'start',
      [
        ['gate', s.kind === 'a320' ? 'At the gate' : 'Parked'],
        ['runway', 'On the runway'],
      ],
      s.start,
      (v) => this.set('start', v as Setup['start']),
    );
    const solo = s.kind === 'f22';
    seg(
      'crew',
      [
        ['off', 'None'],
        ['assist', 'Helps me'],
        ['fly', 'Flies for me'],
      ],
      solo ? 'off' : s.crew,
      (v) => this.set('crew', v as CrewMode),
      solo,
    );
    seg(
      'look',
      [
        ['f', 'Woman'],
        ['m', 'Man'],
        ['none', 'Voice only'],
      ],
      s.look,
      (v) => this.set('look', v as Setup['look']),
      solo || s.crew === 'off',
    );
    $('crewNote').textContent = solo
      ? 'The F-22 has one seat.'
      : {
          off: 'You do everything yourself.',
          assist: 'Works gear and flaps, and tells you when something is wrong.',
          fly: 'Flies the whole trip. Good for a first look.',
        }[s.crew];
    seg(
      'hour',
      [
        ['live', 'Real'],
        ['morning', 'Morning'],
        ['day', 'Day'],
        ['evening', 'Evening'],
        ['night', 'Night'],
      ],
      s.time,
      (v) => this.set('time', v as Setup['time']),
    );
    this.clock();
    seg(
      'clouds',
      [
        ['random', 'Surprise'],
        ['clear', 'None'],
        ['few', 'Some'],
        ['many', 'Many'],
      ],
      s.clouds,
      (v) => this.set('clouds', v as Cover),
    );
    seg(
      'sharp',
      [
        ['1', 'Sharp'],
        ['0', 'Simple'],
      ],
      s.sharp ? '1' : '0',
      (v) => this.set('sharp', v === '1'),
    );
    seg(
      'weather',
      [
        ['live', 'Real, now'],
        ['calm', 'Calm'],
        ['breezy', 'Breezy'],
        ['gusty', 'Gusty'],
      ],
      s.weather,
      (v) => this.set('weather', v as Weather),
    );
  }

  /** What the clock says at the departure airport. */
  private clock() {
    const a = AIRPORTS[this.s.from];
    $('hourNote').textContent =
      `It is ${clockIn(a.region)} at ${a.name}` +
      (this.s.time === 'live' ? ` (${hourAtAirport(this.s.from)}).` : '. Your choice holds until you close the game.');
  }
  private refresh() {
    this.plan = this.make();
    this.view = null;
    this.drawMap();
    const p = this.plan,
      f = PERF[p.craft],
      A = AIRPORTS[p.from],
      B = AIRPORTS[p.to];
    $('cruiseVal').textContent = `${num(p.cruiseFt)} ft`;
    $('title').textContent = p.from === p.to ? `Circuit at ${A.name}` : `${A.name} to ${B.name}`;
    $('sums').innerHTML = [
      ['Distance', `${(p.length / NM).toFixed(0)} NM`],
      ['Flight time', p.minutes >= 60 ? `${Math.floor(p.minutes / 60)} h ${p.minutes % 60} min` : `${p.minutes} min`],
      ['Cruise', `${num(p.cruiseFt)} ft`],
      ['Fuel needed', `${num(p.fuel + f.reserve)} ${f.unit}`],
    ]
      .map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`)
      .join('');
    $('warn').innerHTML = p.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
    const rows = p.fixes.map((x, i) => {
      const leg = i ? ((x.at - p.fixes[i - 1].at) / NM).toFixed(0) : '',
        a = p.fixes[Math.max(0, i - 1)],
        hd = i
          ? (((Math.atan2(x.x - a.x, -(x.z - a.z)) * 180) / Math.PI + frame.hdgMag + 720) % 360)
              .toFixed(0)
              .padStart(3, '0') + '°'
          : '';
      return `<tr><td><b>${esc(x.id)}</b><small>${esc(x.name)}</small></td><td>${hd}</td><td>${leg}</td><td>${num(x.alt)}</td><td>${i ? x.spd.toFixed(0) : ''}</td></tr>`;
    });
    $('fixes').innerHTML = rows.join('');
    const steps: [string, string][] = [
      ...(this.s.start === 'gate'
        ? ([
            [
              'On the ground',
              p.craft === 'a320'
                ? 'Press A (or P) for pushback. The engines start by themselves. Then follow the green lights, 20 kt at most.'
                : 'Release the parking brake with A (or P) and follow the green lights to the runway.',
            ],
          ] as [string, string][])
        : []),
      [
        'Before take-off',
        `Flaps ${f.takeoffFlaps}. Runway ${A.id} is ${num(A.len)} m long. Parking brake off, full power.`,
      ],
      [
        'Take-off',
        `${f.v
          .slice(0, -1)
          .map(([a, b]) => `${a} ${b} kt`)
          .join(', ')}. Then climb at ${f.climb} kt.`,
      ],
      p.from === p.to
        ? ['Circuit', `Climb to ${num(p.cruiseFt)} ft, fly back beside the runway, turn in and land.`]
        : [
            'Cruise',
            `Level at ${num(p.cruiseFt)} ft and ${f.cruise} kt. Highest ground on the way: ${num(p.ground)} ft.`,
          ],
      ['Going down', `Start about ${num(topOfDescent(p))} NM before landing. Be at ${f.approach} kt when you line up.`],
      [
        'Landing',
        `Runway ${B.id}, ${num(B.len)} m. Flaps ${f.landingFlaps}, ${f.final} kt, about ${num(Math.round((f.final * 5) / 50) * 50)} ft per minute down.`,
      ],
    ];
    $('steps').innerHTML = steps.map(([a, b]) => `<li><b>${a}</b><span>${b}</span></li>`).join('');
  }

  // ---------- map ----------
  private drawMap() {
    const c = this.map,
      r = c.getBoundingClientRect();
    if (r.width < 20) return;
    const d = Math.min(2, devicePixelRatio);
    c.width = r.width * d;
    c.height = r.height * d;
    const g = c.getContext('2d');
    g.scale(d, d);
    this.view ??= this.chart.fit(this.plan, this.s.from, r.width, r.height, 70);
    this.chart.draw(g, 0, 0, r.width, r.height, this.view, { plan: this.plan });
  }
  private drag() {
    let at: { x: number; y: number } | null = null;
    this.map.onpointerdown = (e) => {
      at = { x: e.clientX, y: e.clientY };
      this.map.setPointerCapture(e.pointerId);
    };
    this.map.onpointermove = (e) => {
      if (!at || !this.view) return;
      this.view.e -= (e.clientX - at.x) * this.view.scale;
      this.view.n += (e.clientY - at.y) * this.view.scale;
      at = { x: e.clientX, y: e.clientY };
      this.drawMap();
    };
    this.map.onpointerup = () => (at = null);
    this.map.onwheel = (e) => {
      e.preventDefault();
      this.zoom(Math.exp(e.deltaY * 0.0012));
    };
    $('zin').onclick = () => this.zoom(0.65);
    $('zout').onclick = () => this.zoom(1.55);
    $('zall').onclick = () => {
      this.view = null;
      this.drawMap();
    };
  }
  private zoom(k: number) {
    if (!this.view) return;
    this.view.scale = Math.min(260, Math.max(8, this.view.scale * k));
    this.drawMap();
  }

  // ---------- school ----------
  private school() {
    const list = LESSONS.filter((l) => !l.only || l.only.includes(this.s.kind));
    if (!list.includes(this.lesson)) this.lesson = list[0];
    $('lessons').innerHTML = list
      .map(
        (l, i) =>
          `<button data-lesson="${l.id}"><i>${i + 1}</i><span><b>${l.title}</b><small>${l.aim}</small></span></button>`,
      )
      .join('');
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-lesson]'))
      b.onclick = () => this.showLesson(list.find((l) => l.id === b.dataset.lesson));
    this.showLesson(this.lesson);
  }
  private showLesson(l: Lesson) {
    this.lesson = l;
    for (const b of document.querySelectorAll<HTMLElement>('[data-lesson]'))
      b.setAttribute('aria-current', String(b.dataset.lesson === l.id));
    const k = this.s.kind,
      f = PERF[k];
    const mine: [string, string][] =
      l.id === 'takeoff'
        ? [
            ['Flaps', f.takeoffFlaps],
            ...f.v.slice(0, -1).map(([a, b]) => [a, `${b} kt`] as [string, string]),
            ['Then climb at', `${f.climb} kt`],
          ]
        : l.id === 'glide' || l.id === 'ils' || l.id === 'papi'
          ? [
              ['Final speed', `${f.final} kt`],
              ['Descent', `${num(Math.round((f.final * 5) / 50) * 50)} ft/min`],
              ['Flaps', f.landingFlaps],
            ]
          : l.id === 'flaps'
            ? k === 'a320'
              ? [
                  ['Flaps 1', 'below 215 kt'],
                  ['Flaps 2', 'below 200 kt'],
                  ['Flaps 3', 'below 185 kt'],
                  ['FULL', 'below 177 kt'],
                ]
              : [
                  ['10°', 'below 110 kt'],
                  ['20° and 30°', 'below 85 kt'],
                ]
            : l.id === 'speed'
              ? k === 'a320'
                ? [
                    ['Without flaps', 'above 180 kt'],
                    ['Landing', '140 kt'],
                    ['Maximum', '350 kt'],
                  ]
                : k === 'f22'
                  ? [
                      ['Landing', '145 kt'],
                      ['Cruise', '380 kt'],
                      ['Afterburner', 'faster than sound'],
                    ]
                  : [
                      ['Stall', '48-53 kt'],
                      ['Climb', '74 kt'],
                      ['Cruise', '110 kt'],
                    ]
              : [];
    const spots = this.spots[k] ?? [];
    $('lesson').innerHTML = `<h2>${l.title}</h2><p class="aim">${l.aim}</p>
      ${
        l.figure === 'cockpit'
          ? `<div class="photo"><img src="${url(`ui/pit_${k}.webp`)}" alt="Cockpit of the ${CRAFT[k].name}" width="1400" height="788" />${spots
              .map((q, i) => `<i style="left:${q.x}%;top:${q.y}%">${i + 1}</i>`)
              .join('')}</div><ol class="spots">${spots.map((q) => `<li>${esc(q.t)}</li>`).join('')}</ol>`
          : '<canvas id="fig" role="img"></canvas>'
      }
      ${l.blocks
        .map(
          (b) =>
            `<h3>${b.h}</h3>${b.p ? `<p>${b.p}</p>` : ''}${b.t ? `<table>${b.t.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>` : ''}`,
        )
        .join('')}
      ${mine.length ? `<div class="mine"><h3>${CRAFT[k].name}</h3><dl>${mine.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></div>` : ''}`;
    const c = document.getElementById('fig') as HTMLCanvasElement;
    if (c) {
      c.setAttribute('aria-label', l.title);
      const r = c.getBoundingClientRect(),
        d = Math.min(2, devicePixelRatio);
      if (r.width < 20) return;
      c.width = r.width * d;
      c.height = r.height * d;
      const g = c.getContext('2d');
      g.scale(d, d);
      drawFigure(g, l.figure, r.width, r.height);
    }
  }

  private controls() {
    const row = ([a, b, c]: [string, string, string]) =>
      `<tr><td>${c}</td><td>${a}</td><td>${
        b
          ? b
              .split(' ')
              .map((w) =>
                /^(and|on|the|in|air,?|ground,?|or|press|again|wheel|keys|Release|Mouse|down|\+)$/.test(w)
                  ? w
                  : `<kbd>${w.replace(/,$/, '')}</kbd>`,
              )
              .join(' ')
          : ''
      }</td></tr>`;
    const head = '<tr><th>What it does</th><th>VR</th><th>Keyboard</th></tr>';
    $('keys').innerHTML =
      `<h2>Controls</h2><p class="aim">In VR you hold the real controls. Look at your hand, move it to a control and squeeze the grip.</p>
      <h3>Every aircraft</h3><table>${head}${CONTROLS.all.map(row).join('')}</table>
      <h3>${CRAFT[this.s.kind].name}</h3><table>${head}${CONTROLS[this.s.kind].map(row).join('')}</table>`;
  }
}

/** Miles before landing at which the plan leaves its cruise altitude. */
function topOfDescent(p: Plan) {
  const f = PERF[p.craft],
    B = AIRPORTS[p.to];
  return Math.max(f.join + f.slow, f.join + f.slow + (p.cruiseFt - B.elev / 0.3048 - f.joinFt) / f.grad);
}
