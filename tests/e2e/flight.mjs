// The copilot flies from the gate into the air, or lands and taxies to a stand, several times faster than real time. Fails when
// the aircraft touches anything. Run with `npm run test:flight`, or for one case: AP=klax PLANE=a320 LAND=1 node tests/e2e/flight.mjs
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const exe =
  process.env.BROWSER_PATH ??
  [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/usr/bin/google-chrome',
  ].find(existsSync);
const URL = process.env.URL ?? 'http://localhost:4198',
  /** seconds of real time for one case */
  LIMIT = +(process.env.LIMIT ?? 150),
  cases = process.env.AP
    ? [[process.env.AP, process.env.PLANE ?? 'a320', !!process.env.LAND]]
    : [
        ['klax', 'a320', false],
        ['klax', 'a320', true],
        ['ksba', 'a320', true],
        ['vabb', 'a320', false],
        ['ksba', 'c172', false],
      ];
const srv = process.env.URL
  ? null
  : spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', '4198', '--bypass-lock'], { stdio: 'ignore' });
if (srv) await new Promise((r) => setTimeout(r, 2000));
const browser = await chromium.launch({
  executablePath: exe,
  headless: true,
  args: ['--use-angle=metal', '--ignore-gpu-blocklist'],
});
let bad = 0;
try {
  for (const [from, kind, land] of cases)
    for (let n = 0; n < +(process.env.TIMES ?? 1); n++) {
      const context = await browser.newContext({ viewport: { width: 320, height: 200 } }),
        page = await context.newPage(),
        to = land ? from : from === 'klax' ? 'ksba' : 'klax';
      page.on('pageerror', (e) => console.log('page error', e.message));
      await page.addInitScript(
        (s) => {
          localStorage.setItem('setup', JSON.stringify(s));
          // a clock of our own: 25 pictures for every second of the simulation, drawn as fast as they can be
          let now = 0,
            list = [];
          const c = new MessageChannel(),
            go = () => c.port2.postMessage(0);
          c.port1.onmessage = () => {
            const q = list;
            list = [];
            now = window.fast ? now + 40 : Math.max(now, performance.now());
            for (const f of q) f(now);
          };
          window.requestAnimationFrame = (f) => {
            if (list.push(f) === 1) {
              if (window.fast) go();
              else setTimeout(go, 12);
            }
            return list.length;
          };
        },
        {
          kind,
          from,
          to,
          cruise: 4500,
          crew: 'fly',
          look: 'f',
          weather: 'calm',
          start: land ? 'runway' : 'gate',
          time: 'day',
          clouds: 'clear',
        },
      );
      await page.goto(`${URL}/?plane=${kind}&airport=${from}&to=${to}`);
      await page.waitForFunction(() => window.__sim && !document.getElementById('btnDesktop').disabled, null, {
        timeout: 90000,
      });
      await page.click('#btnDesktop');
      await page.waitForFunction(() => window.__sim.S.flying);
      await page.waitForTimeout(1500);
      const t0 = Date.now(),
        name = `${kind} ${from} ${land ? 'landing to stand' : 'gate to airborne'}`;
      await page.evaluate((l) => {
        window.__sim.input.act(l ? 'final' : 'ops:go');
        window.fast = true;
      }, land);
      let r,
        end = '';
      while (!end) {
        await page.waitForTimeout(500);
        r = await page.evaluate(() => {
          const s = window.__sim,
            f = s.flight;
          return {
            phase: s.ops.phase,
            left: Math.round(s.ops.left),
            agl: f.tel.agl,
            crash: f.crashed ? f.crashReason : '',
            time: Math.round(s.S.time),
          };
        });
        if (r.crash) end = `FAILED: ${r.crash}, ${r.left} m to go`;
        else if (land ? r.phase === 'parked' : r.agl > 100) end = 'ok';
        else if (Date.now() - t0 > LIMIT * 1000) end = `FAILED: out of time in ${r.phase}, ${r.left} m to go`;
      }
      if (end !== 'ok') {
        bad++;
        console.log(
          await page.evaluate(() => {
            // what is around the aircraft
            window.fast = false;
            const s = window.__sim,
              f = s.flight,
              { w, x, y, z } = f.q,
              h = -Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + x * x)),
              rel = (px, pz) => {
                const dx = px - f.pos.x,
                  dz = pz - f.pos.z;
                return `right ${(dx * Math.cos(h) + dz * Math.sin(h)).toFixed(1)} front ${(dx * Math.sin(h) - dz * Math.cos(h)).toFixed(1)}`;
              },
              out = [`off the route ${s.ops.xtk?.toFixed(1)} at ${f.pos.x.toFixed(0)} ${f.pos.z.toFixed(0)}`];
            for (const a of s.airfields.values()) {
              for (const o of a.solid.all)
                if (o.parts.some((p) => p.ring.some((c) => Math.hypot(c[0] - f.pos.x, c[1] - f.pos.z) < 26))) {
                  const c = o.parts[0].ring;
                  out.push(`${o.what} (${o.parts.length}) ${rel((c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2)}`);
                }
              for (const c of a.cars.list)
                if (Math.hypot(c.x - f.pos.x, c.z - f.pos.z) < 40)
                  out.push(
                    `moving ${c.kind} ${rel(c.x, c.z)} speed ${c.now.toFixed(1)} still for ${c.stuck.toFixed(0)}`,
                  );
            }
            out.push(`traffic ${s.traffic.state.map(String).join(' ; ')}`);
            return out.join('\n');
          }),
        );
      }
      console.log(`${name}: ${end} (${r.time} s in ${Math.round((Date.now() - t0) / 1000)} s)`);
      await context.close();
    }
} finally {
  await browser.close();
  srv?.kill();
}
process.exitCode = bad ? 1 : 0;
