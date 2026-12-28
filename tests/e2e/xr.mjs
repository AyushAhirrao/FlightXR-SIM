// Drives the built app in a real browser with an emulated Quest 3 (IWER): both controllers must grab, move and feel
// the controls. Run with `npm run test:xr` (needs Chrome, Edge or Brave; set BROWSER_PATH to choose).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const exe =
  process.env.BROWSER_PATH ??
  [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/usr/bin/google-chrome',
  ].find(existsSync);
const srv = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', '4199'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2000));
const browser = await chromium.launch({
  executablePath: exe,
  args:
    process.platform === 'darwin'
      ? ['--use-angle=metal', '--ignore-gpu-blocklist']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(readFileSync('node_modules/iwer/build/iwer.js', 'utf8'));
  await page.addInitScript(() => {
    const d = new window.IWER.XRDevice(window.IWER.metaQuest3);
    d.installRuntime({ forceInstall: true });
    window.xr = d;
  });
  await page.goto('http://localhost:4199/');
  await page
    .waitForFunction(() => window.__sim && !document.getElementById('btnVR').disabled, null, { timeout: 60000 })
    .catch(async (e) => {
      console.error(
        'page state:',
        errors,
        await page.evaluate(() => [!!window.__sim, !!window.xr, document.body.innerText]),
      );
      throw e;
    });
  await page.click('#btnVR');
  await page.waitForFunction(() => window.__sim.renderer.xr.isPresenting, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => (window.__head = window.xr.position.y));
  const wait = (ms = 250) => page.waitForTimeout(ms);
  /** place a controller at a point given in the aircraft frame */
  const place = (side, p) =>
    page.evaluate(
      ([side, p]) => {
        const s = window.__sim,
          v = s.camera.position
            .clone()
            .set(...p)
            .applyMatrix4(s.ac.rig.matrix.clone().invert());
        // the emulator's 'local' space starts at the headset, controller positions are in room space
        window.xr.controllers[side].position.set(v.x, v.y + window.__head, v.z);
      },
      [side, p],
    );
  const press = (side, id, v) =>
    page.evaluate(([s, id, v]) => window.xr.controllers[s].updateButtonValue(id, v), [side, id, v]);
  const state = () =>
    page.evaluate(() => {
      const { input: i, flight: f } = window.__sim;
      return {
        L: i.hands.left.held,
        R: i.hands.right.held,
        roll: i.yokeRoll,
        pitch: i.yokePitch,
        ...f.ctl,
        dbg:
          i.debugText +
          ' pos ' +
          ['left', 'right'].map((k) => i.hands[k].pos.toArray().map((v) => v.toFixed(3))).join(' | ') +
          ' rig ' +
          window.__sim.ac.rig.position.toArray().map((v) => v.toFixed(3)) +
          ' cam ' +
          window.__sim.camera.position.toArray().map((v) => v.toFixed(3)),
      };
    });
  const Y = { cx: -0.2295, cy: -0.0788, z: -0.475 };

  // each hand alone, on each control
  for (const side of ['left', 'right']) {
    const sx = side === 'left' ? -1 : 1;
    await place(side, [Y.cx + sx * 0.137, Y.cy + 0.045, Y.z]);
    await wait();
    await press(side, 'squeeze', 1);
    await wait();
    let s = await state();
    assert.equal(s[side === 'left' ? 'L' : 'R'], 'yoke', `${side} hand should hold the yoke: ${s.dbg}`);
    await place(side, [Y.cx + sx * 0.137, Y.cy + 0.045, Y.z + 0.06]);
    await wait();
    s = await state();
    assert.ok(s.pitch > 0.5, `${side} pull -> nose up, got ${s.pitch}`);
    await press(side, 'squeeze', 0);
    await wait(900);
    s = await state();
    assert.ok(Math.abs(s.pitch) < 0.05, 'released yoke centres');
    console.log('ok', side, 'yoke');

    await place(side, [0.013, -0.185, -0.63]);
    await wait();
    await press(side, 'squeeze', 1);
    await wait();
    await place(side, [0.013, -0.185, -0.78]);
    await wait();
    s = await state();
    assert.ok(s.thr > 0.95, `${side} throttle full, got ${s.thr}`);
    await place(side, [0.013, -0.185, -0.6]);
    await wait();
    assert.ok((await state()).thr < 0.05, 'throttle idle');
    await press(side, 'squeeze', 0);
    console.log('ok', side, 'throttle');

    const y0 = 0.215 - (492 - 120) * 0.00102;
    await place(side, [0.146, y0, -0.67]);
    await wait();
    await press(side, 'squeeze', 1);
    await wait();
    await place(side, [0.146, y0 - 0.08, -0.67]);
    await wait();
    s = await state();
    assert.equal(s.flaps, 2, `${side} flaps two notches`);
    await place(side, [0.146, y0, -0.67]);
    await wait();
    await press(side, 'squeeze', 0);
    await wait();
    assert.equal((await state()).flaps, 0);
    console.log('ok', side, 'flaps');
  }

  // both hands on the wheel: turn right
  await place('left', [Y.cx - 0.137, Y.cy + 0.045, Y.z]);
  await place('right', [Y.cx + 0.137, Y.cy + 0.045, Y.z]);
  await wait();
  await press('left', 'squeeze', 1);
  await press('right', 'squeeze', 1);
  await wait();
  await place('left', [Y.cx - 0.1, Y.cy + 0.105, Y.z]);
  await place('right', [Y.cx + 0.144, Y.cy - 0.015, Y.z]);
  await wait();
  let s = await state();
  assert.ok(s.L === 'yoke' && s.R === 'yoke' && s.roll > 0.2, `two-handed roll right: ${JSON.stringify(s)}`);
  if (process.env.SHOT) {
    // look down at the hands
    await page.evaluate(() => window.xr.quaternion.set(-0.3, 0, 0, 0.954));
    await wait();
    await page.screenshot({ path: process.env.SHOT });
  }
  // triggers brake both wheels equally, without rudder
  await press('right', 'trigger', 1);
  await wait();
  s = await state();
  assert.ok(s.brakeL === s.brakeR && s.brakeL > 0.9 && s.rud === 0, 'brakes symmetric, no rudder');
  console.log('ok two hands, brakes');
  assert.deepEqual(errors, []);
  console.log('XR interaction test passed');
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  srv.kill();
}
process.exit(failed ? 1 : 0);
