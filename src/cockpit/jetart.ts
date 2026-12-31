// Printed surfaces of the F-22 cockpit: console tops, sloping switch panels and the canopy placard. Millimetres.
import { art, base, contact, plate, word, type Mm } from './deckart';

const BLACK = '#202224',
  INK = '#d5d8d6';
const legend = (g: Mm, x: number, y: number, s: string, mm = 3.4) => word(g, s, x, y, mm, INK);
const box = (g: Mm, x: number, y: number, w: number, h: number, title: string) => {
  plate(g, x, y, w, h, true, '#27292b');
  const tw = title.length * 2.6 + 4;
  g.strokeStyle = 'rgba(213,216,214,.55)';
  g.lineWidth = 0.5;
  g.beginPath();
  g.moveTo(x + 12, y + 7);
  g.lineTo(x + w / 2 - tw / 2, y + 7);
  g.moveTo(x + w / 2 + tw / 2, y + 7);
  g.lineTo(x + w - 12, y + 7);
  g.stroke();
  legend(g, x + w / 2, y + 7.4, title, 3.7);
};

/** 170 x 980 mm, front edge at the top. Clear in the middle, where stick and throttles stand. */
export const consoleTop = (side: number) =>
  art(170, 980, 2.1, (g) => {
    const L = side < 0;
    base(g, 170, 980, BLACK, 0.1);
    box(g, 3, 40, 164, 122, L ? 'ENGINE' : 'COMM');
    (L ? ['L GEN', 'R GEN', 'APU'] : ['COM 1', 'COM 2', 'IFF']).forEach((t, i) => legend(g, 30 + i * 25, 63, t));
    (L ? ['L START', 'R START', 'PUMP'] : ['DATA', 'NAV', 'ANT']).forEach((t, i) => legend(g, 30 + i * 25, 117, t));
    legend(g, 135, 78, L ? 'IDLE TRIM' : 'VOLUME');
    // outboard strip next to the stick or throttles
    const x = L ? 3 : 127;
    box(g, x, 200, 40, 160, L ? 'FUEL' : 'ELEC');
    (L ? ['L FEED', 'R FEED', 'XFER', 'DUMP'] : ['BATT', 'L BUS', 'R BUS', 'EXT']).forEach((t, i) =>
      legend(g, x + 20, 243 + i * 37, t),
    );
    plate(g, L ? 47 : 3, 200, 120, 460, true);
    box(g, 3, 672, 164, 74, L ? 'LIGHTS' : 'TEST');
    (L ? ['FORM', 'STROBE', 'TAXI'] : ['LAMP', 'BIT', 'FLCS']).forEach((t, i) => legend(g, 30 + i * 35, 727, t));
    legend(g, 142, 706, L ? 'EXTERIOR' : 'MAINT');
    box(g, 3, 750, 164, 78, L ? 'OXYGEN' : 'AIR');
    [33, 85, 137].forEach((q, i) => {
      contact(g, q, 790, 25, 25, 12, 4, 0.7);
      for (let k = -3; k <= 3; k++) {
        const a = k * 0.62;
        g.strokeStyle = INK;
        g.lineWidth = 0.5;
        g.beginPath();
        g.moveTo(q + Math.sin(a) * 15, 790 - Math.cos(a) * 15);
        g.lineTo(q + Math.sin(a) * 18, 790 - Math.cos(a) * 18);
        g.stroke();
      }
      legend(g, q, 815, (L ? ['FLOW', 'MIX', 'SUIT'] : ['TEMP', 'FAN', 'DEFOG'])[i]);
    });
    box(g, 3, 832, 164, 60, L ? 'INTERIOR LIGHT' : 'RECORD');
    plate(g, 3, 896, 164, 80);
  });

/** 116 x 106 mm. */
export const subPanel = (side: number) =>
  art(116, 106, 4, (g) => {
    base(g, 116, 106, BLACK, 0.1);
    box(g, 1, 1, 114, 104, side < 0 ? 'EMERGENCY' : 'ENVIRONMENT');
    (side < 0 ? ['HOOK', 'GEAR', 'BRAKE', 'SKID'] : ['CABIN', 'ICE', 'RAM', 'BLEED']).forEach((t, i) =>
      legend(g, 16 + i * 28, 47, t, 3.6),
    );
    (side < 0 ? ['PANEL', 'FLOOD', 'HUD'] : ['TEMP', 'FLOW', 'SEAT']).forEach((t, i) =>
      legend(g, 22 + i * 36, 96, t, 3.6),
    );
  });

export const placard = () =>
  art(75, 30, 6, (g) => {
    g.fillStyle = '#141516';
    g.fillRect(0, 0, 75, 30);
    g.strokeStyle = '#e6e8e6';
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(2, 2, 71, 26, 4);
    g.stroke();
    word(g, 'CANOPY\nSWITCH', 22, 12, 6, '#e6e8e6', 700);
    word(g, 'UP\nHOLD\nDOWN', 57, 8.5, 5.2, '#e6e8e6', 700);
  });
