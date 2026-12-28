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

  let s0;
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

  // mixture: stops at the lock, passes it with the trigger, engine dies and START brings it back
  const M = [0.072, 0.215 - (516 - 120) * 0.00102, -0.72];
  await place('right', M);
  await wait();
  await press('right', 'squeeze', 1);
  await wait();
  await place('right', [M[0], M[1], M[2] + 0.2]);
  await wait();
  s0 = await state();
  assert.equal(s0.R, 'mixture');
  assert.ok(Math.abs(s0.mix - 0.5) < 0.01, `mixture lock, got ${s0.mix}`);
  await press('right', 'trigger', 1);
  await wait();
  s0 = await state();
  assert.ok(s0.mix < 0.05 && s0.brakeL === 0, 'trigger releases the lock without braking');
  await press('right', 'trigger', 0);
  await press('right', 'squeeze', 0);
  await wait(3000);
  const running = () => page.evaluate(() => window.__sim.flight.running);
  assert.equal(await running(), false, 'idle cut-off stops the engine');

  // panel: X opens it, a fingertip presses START ENGINE once
  await press('left', 'x-button', 1);
  await wait();
  await press('left', 'x-button', 0);
  assert.ok(await page.evaluate(() => window.__sim.menu.open), 'X opens the panel');
  /** move the right fingertip to a panel point (metres from its centre, z towards the pilot) */
  const finger = async (x, y, z) => {
    await page.evaluate(
      ([x, y, z]) => {
        const s = window.__sim,
          d = s.camera.position.clone().set(x, y, z).applyMatrix4(s.menu.root.matrix).sub(s.input.hands.right.tip),
          k = d.length();
        d.transformDirection(s.ac.rig.matrix.clone().invert()).multiplyScalar(k);
        const c = window.xr.controllers.right.position;
        c.set(c.x + d.x, c.y + d.y, c.z + d.z);
      },
      [x, y, z],
    );
    await wait(150);
  };
  const row = (i) => 0.27 * (768 / 832) * (0.5 - (238 + 132.5 * (i + 0.5)) / 768);
  await finger(-0.067, row(1), 0.05);
  await finger(-0.067, row(1), -0.01);
  await wait(3500);
  assert.equal(await running(), true, 'START ENGINE by fingertip');
  assert.ok((await state()).mix > 0.85, 'START sets the mixture rich');
  // pointing: aim the ray at PARK BRAKE and pull the trigger
  const park0 = (await state()).park;
  await page.evaluate((y) => {
    const s = window.__sim,
      V = s.camera.position,
      o = V.clone().set(0.067, y, 0.3).applyMatrix4(s.menu.root.matrix),
      d = V.clone().set(0, 0, -1).transformDirection(s.menu.root.matrix);
    const q = s.camera.quaternion.clone().setFromUnitVectors(V.clone().set(0, 0, -1), d);
    const v = o.applyMatrix4(s.ac.rig.matrix.clone().invert());
    window.xr.controllers.right.position.set(v.x, v.y + window.__head, v.z);
    window.xr.controllers.right.quaternion.set(q.x, q.y, q.z, q.w);
  }, row(1));
  await wait();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.', '-menu.') });
  await press('right', 'trigger', 1);
  await wait();
  s0 = await state();
  assert.equal(s0.park, !park0, 'pointing + trigger presses a button');
  assert.equal(s0.brakeL, 0, 'and does not brake');
  await press('right', 'trigger', 0);
  await page.evaluate(() => {
    window.xr.controllers.right.quaternion.set(0, 0, 0, 1);
    window.__sim.input.act('menu');
  });
  await wait(600);
  console.log('ok mixture lock, engine restart, panel by finger and pointer');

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

  // visible control surfaces: trailing-edge movement in the aircraft frame (x right, y up)
  const move = await page.evaluate(() => {
    const { ac, flight: f, S, camera } = window.__sim,
      V = camera.position,
      pose = { yokeRoll: 0, yokePitch: 0, flapLever: 0, lights: false };
    S.frozen = true;
    const local = (m, i) => {
      ac.root.updateMatrixWorld(true);
      return V.clone()
        .fromBufferAttribute(m.geometry.attributes.position, i)
        .applyMatrix4(m.matrixWorld)
        .applyMatrix4(ac.root.matrixWorld.clone().invert());
    };
    const set = (o) => {
      Object.assign(f.ctl, { ail: 0, elev: 0, rud: 0, trim: 0, ...o });
      f.flapDeg = o.flap ?? 0;
      ac.animate(f, pose, 0, 0.001);
    };
    const delta = (part, o) => {
      set({});
      let best = null;
      ac.parts[part].traverse((m) => {
        for (let i = 0; m.isMesh && i < m.geometry.attributes.position.count; i++) {
          const p = local(m, i);
          if (!best || p.z > best.p.z) best = { p, m, i };
        }
      });
      set(o);
      const d = local(best.m, best.i).sub(best.p);
      return { x: d.x, y: d.y };
    };
    return {
      flapL: delta('flapL', { flap: 30 }).y,
      flapR: delta('flapR', { flap: 30 }).y,
      ailL: delta('ailL', { ail: 1 }).y,
      ailR: delta('ailR', { ail: 1 }).y,
      elevator: delta('elevator', { elev: 1 }).y,
      rudder: delta('rudder', { rud: 1 }).x,
    };
  });
  const dir = Object.fromEntries(Object.entries(move).map(([k, v]) => [k, Math.abs(v) < 0.03 ? 0 : Math.sign(v)]));
  assert.deepEqual(dir, { flapL: -1, flapR: -1, ailL: -1, ailR: 1, elevator: 1, rudder: 1 });
  console.log('ok control surfaces');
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
