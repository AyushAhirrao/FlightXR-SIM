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
  // alone in the cockpit: a copilot would work the same controls
  await page.addInitScript(() =>
    localStorage.setItem(
      'setup',
      JSON.stringify({
        kind: 'c172',
        from: 'ksba',
        to: 'ksba',
        cruise: 1500,
        crew: 'off',
        look: 'none',
        weather: 'calm',
        start: 'runway',
      }),
    ),
  );
  await page.goto('http://localhost:4199/?plane=c172&time=day');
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

  // tablet: X brings it closer, a fingertip presses the start button once
  await press('left', 'x-button', 1);
  await wait();
  await press('left', 'x-button', 0);
  await page.evaluate(() => window.__sim.input.act('e:page:sim'));
  await wait(900);
  assert.ok(await page.evaluate(() => window.__sim.efb.up), 'X brings the tablet closer');
  /** centre of a tablet button, metres from the middle of the screen */
  const spot = (id) =>
    page.evaluate((id) => {
      const e = window.__sim.efb,
        b = e.btns.find((q) => q.id === id);
      return [((b.x + b.w / 2) / e.W - 0.5) * e.PW, (0.5 - (b.y + b.h / 2) / e.H) * e.PH];
    }, id);
  /** move the right fingertip to a panel point (metres from its centre, z towards the pilot) */
  const finger = async (x, y, z) => {
    await page.evaluate(
      ([x, y, z]) => {
        const s = window.__sim,
          d = s.camera.position.clone().set(x, y, z).applyMatrix4(s.efb.root.matrix).sub(s.input.hands.right.tip),
          k = d.length();
        d.transformDirection(s.ac.rig.matrix.clone().invert()).multiplyScalar(k);
        const c = window.xr.controllers.right.position;
        c.set(c.x + d.x, c.y + d.y, c.z + d.z);
      },
      [x, y, z],
    );
    await wait(150);
  };
  const start = await spot('start');
  await finger(...start, 0.05);
  await finger(...start, -0.01);
  await wait(3500);
  assert.equal(await running(), true, 'START ENGINE by fingertip');
  assert.ok((await state()).mix > 0.85, 'START sets the mixture rich');
  // pointing: aim the ray at PARK BRAKE and pull the trigger
  const park0 = (await state()).park;
  await page.evaluate(
    ([x, y]) => {
      const s = window.__sim,
        V = s.camera.position,
        o = V.clone().set(x, y, 0.2).applyMatrix4(s.efb.root.matrix),
        d = V.clone().set(0, 0, -1).transformDirection(s.efb.root.matrix);
      const q = s.camera.quaternion.clone().setFromUnitVectors(V.clone().set(0, 0, -1), d);
      const v = o.applyMatrix4(s.ac.rig.matrix.clone().invert());
      window.xr.controllers.right.position.set(v.x, v.y + window.__head, v.z);
      window.xr.controllers.right.quaternion.set(q.x, q.y, q.z, q.w);
    },
    await spot('park'),
  );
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
  console.log('ok mixture lock, engine restart, tablet by finger and pointer');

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
  await press('right', 'trigger', 0);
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

  // ---------- F-22 ----------
  await page.evaluate(() => {
    const s = window.__sim;
    s.S.frozen = false;
    for (const c of ['left', 'right']) {
      window.xr.controllers[c].quaternion.set(0, 0, 0, 1);
      window.xr.controllers[c].updateButtonValue('squeeze', 0);
    }
    s.fly('f22');
    // high and fast, so letting go of everything is safe
    s.input.act('final');
    s.flight.ctl.gearDown = false;
    s.flight.pos.y = 4000;
    s.flight.q.identity();
    s.flight.vel.set(0, 0, -230);
  });
  await wait(600);
  const E = [0, 0.9, -6.28],
    rel = (x, y, z) => [E[0] + x, E[1] + y, E[2] + z];
  const tilt = (side, x, z) =>
    page.evaluate(
      ([s, x, z]) => window.xr.controllers[s].quaternion.set(x, 0, z, Math.sqrt(1 - x * x - z * z)),
      [side, x, z],
    );
  const jet = () =>
    page.evaluate(() => {
      const { flight: f, input: i } = window.__sim;
      return {
        L: i.hands.left.held,
        R: i.hands.right.held,
        pitch: i.yokePitch,
        roll: i.yokeRoll,
        thr: f.ctl.thr,
        down: f.ctl.gearDown,
        g: f.tel.g,
        p: -f.om.z,
        ab: f.tel.ab,
        crashed: f.crashed,
      };
    });
  // side stick with the right hand: tilting the wrist back pulls, tilting right rolls right
  await place('right', rel(0.315, -0.425, -0.31));
  await wait();
  await press('right', 'squeeze', 1);
  await wait();
  let j = await jet();
  assert.equal(j.R, 'yoke', 'right hand holds the side stick');
  await tilt('right', 0.12, 0);
  await wait(1200);
  j = await jet();
  assert.ok(j.pitch > 0.4 && Math.abs(j.roll) < 0.1 && j.g > 2, `wrist back pulls: ${JSON.stringify(j)}`);
  await tilt('right', 0, -0.12);
  await wait(400);
  j = await jet();
  assert.ok(j.roll > 0.35 && Math.abs(j.pitch) < 0.1 && j.p > 0.5, `wrist right rolls right: ${JSON.stringify(j)}`);
  await tilt('right', 0, 0);
  await press('right', 'squeeze', 0);
  await wait(500);
  assert.ok(Math.abs((await jet()).roll) < 0.05, 'released stick centres');
  console.log('ok F-22 side stick');
  // throttle: a push stops at military power, pushing through the step lights the afterburner
  await page.evaluate(() => (window.__sim.flight.ctl.thr = 0.4));
  const tz = -0.2 - 0.16 * 0.4;
  await place('left', rel(-0.315, -0.425, tz));
  await wait();
  await press('left', 'squeeze', 1);
  await wait();
  await place('left', rel(-0.315, -0.425, tz - 0.095));
  await wait();
  j = await jet();
  assert.equal(j.L, 'throttle');
  assert.ok(Math.abs(j.thr - 0.8) < 0.001, `stops at the step, got ${j.thr}`);
  await place('left', rel(-0.315, -0.425, tz - 0.2));
  await wait(2500);
  j = await jet();
  assert.ok(j.thr > 0.98 && j.ab > 0.5, `afterburner: ${JSON.stringify(j)}`);
  await press('left', 'squeeze', 0);
  console.log('ok F-22 throttle and afterburner step');
  // gear handle
  await place('left', rel(-0.345, -0.32, -0.535));
  await wait();
  await press('left', 'squeeze', 1);
  await wait();
  assert.equal((await jet()).L, 'gear');
  await place('left', rel(-0.345, -0.39, -0.535));
  await wait();
  assert.equal((await jet()).down, true, 'handle down lowers the gear');
  await place('left', rel(-0.345, -0.31, -0.535));
  await wait();
  await press('left', 'squeeze', 0);
  j = await jet();
  assert.ok(!j.down && !j.crashed, 'handle up raises it');
  console.log('ok F-22 gear handle');
  // swapped: stick on the left console, thumbsticks still work the throttle
  await page.evaluate(() => {
    window.__sim.input.act('side');
    window.__sim.flight.ctl.thr = 0.5;
  });
  await place('left', rel(-0.315, -0.425, -0.31));
  await wait(500);
  await press('left', 'squeeze', 1);
  await wait();
  await tilt('left', 0, -0.12);
  await wait(400);
  j = await jet();
  assert.ok(j.L === 'yoke' && j.roll > 0.35, `left-hand stick rolls right: ${JSON.stringify(j)}`);
  await tilt('left', 0, 0);
  await page.evaluate(() => window.xr.controllers.left.updateAxes('thumbstick', 0, -1));
  await wait(500);
  assert.ok((await jet()).thr > 0.55, 'left thumbstick adds power');
  await page.evaluate(() => window.xr.controllers.left.updateAxes('thumbstick', 0, 0));
  await wait(400);
  // steering with a thumb that is not quite level leaves the throttle alone
  const before = (await jet()).thr;
  for (const [x, y] of [
    [0.8, -0.5],
    [-0.8, 0.5],
  ]) {
    await page.evaluate(([x, y]) => window.xr.controllers.left.updateAxes('thumbstick', x, y), [x, y]);
    await wait(500);
    const r = await page.evaluate(() => [window.__sim.flight.ctl.thr, window.__sim.flight.ctl.rud]);
    assert.equal(r[0], before, 'steering does not change the throttle');
    assert.ok(r[1] * x > 0.3, `thumbstick steers: ${r}`);
  }
  await page.evaluate(() => window.xr.controllers.left.updateAxes('thumbstick', 0, 0));
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.', '-left.') });
  await press('left', 'squeeze', 0);
  await wait(400);
  await page.evaluate(() => window.__sim.input.act('side'));
  console.log('ok F-22 controls swapped');
  // visible surfaces
  const jm = await page.evaluate(() => {
    const { planes, S, camera } = window.__sim,
      ac = planes.f22.model,
      f = planes.f22.flight,
      V = camera.position,
      pose = { yokeRoll: 0, yokePitch: 0, flapLever: 0, lights: false, gearLever: 1 };
    S.frozen = true;
    const keep = { ...f.eff };
    const zero = { pitch: 0, roll: 0, yaw: 0, nozzle: 0, brake: 0, flap: 0 };
    const local = (m, i) => {
      ac.root.updateMatrixWorld(true);
      return V.clone()
        .fromBufferAttribute(m.geometry.attributes.position, i)
        .applyMatrix4(m.matrixWorld)
        .applyMatrix4(ac.root.matrixWorld.clone().invert());
    };
    const delta = (part, e) => {
      Object.assign(f.eff, zero);
      ac.animate(f, pose, 0, 0.001);
      let best = null;
      ac.parts[part].traverse((m) => {
        for (let i = 0; m.isMesh && i < m.geometry.attributes.position.count; i++) {
          const p = local(m, i);
          if (!best || p.z > best.p.z) best = { p, m, i };
        }
      });
      Object.assign(f.eff, zero, e);
      ac.animate(f, pose, 0, 0.001);
      return local(best.m, best.i).sub(best.p);
    };
    const r = {
      stabUp: delta('stabL', { pitch: 1 }).y,
      stabUpR: delta('stabR', { pitch: 1 }).y,
      flapL: -delta('flapL', { flap: 1 }).y,
      flapR: -delta('flapR', { flap: 1 }).y,
      ailR: delta('ailR', { roll: 1 }).y,
      ailL: -delta('ailL', { roll: 1 }).y,
      rudL: delta('rudL', { yaw: 1 }).x,
      rudR: delta('rudR', { yaw: 1 }).x,
    };
    Object.assign(f.eff, keep);
    return r;
  });
  for (const [k, v] of Object.entries(jm)) assert.ok(v > 0.03, `F-22 ${k} moves the wrong way (${v})`);
  console.log('ok F-22 control surfaces');
  if (process.env.SHOT) {
    await page.evaluate(() => {
      window.__sim.S.frozen = false;
      window.__sim.input.act('rwy');
      window.xr.quaternion.set(-0.2, 0, 0, 0.98);
    });
    await place('right', rel(0.315, -0.425, -0.31));
    await place('left', rel(-0.315, -0.425, -0.2));
    await wait(400);
    await press('right', 'squeeze', 1);
    await press('left', 'squeeze', 1);
    await wait(500);
    await page.screenshot({ path: process.env.SHOT.replace('.', '-f22.') });
  }
  // Cessna from the right-hand seat: the other control wheel is live
  await page.evaluate(() => {
    const s = window.__sim;
    s.S.frozen = false;
    for (const c of ['left', 'right']) window.xr.controllers[c].updateButtonValue('squeeze', 0);
    s.fly('c172');
  });
  await wait(500);
  await page.evaluate(() => window.__sim.input.act('side'));
  await wait(500);
  await place('left', [0.2245 - 0.137, Y.cy + 0.045, Y.z]);
  await wait();
  await press('left', 'squeeze', 1);
  await wait();
  await place('left', [0.2245 - 0.137, Y.cy + 0.045, Y.z + 0.06]);
  await wait();
  s = await state();
  assert.ok(s.L === 'yoke' && s.pitch > 0.5, `right seat yoke: ${s.dbg}`);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.', '-seat.') });
  await press('left', 'squeeze', 0);
  console.log('ok Cessna right seat');

  // ---------- A320 ----------
  await page.evaluate(() => {
    const s = window.__sim;
    s.input.act('side'); // Cessna back to the left seat
    s.fly('a320');
    for (const c of ['left', 'right']) window.xr.controllers[c].quaternion.set(0, 0, 0, 1);
  });
  await wait(700);
  const Dk = [0, 0.78, -13.4],
    dk = (x, y, z) => [Dk[0] + x, Dk[1] + y, Dk[2] + z];
  const bus = () =>
    page.evaluate(() => {
      const { flight: f, input: i } = window.__sim;
      return {
        L: i.hands.left.held,
        R: i.hands.right.held,
        pitch: i.yokePitch,
        roll: i.yokeRoll,
        thr: f.ctl.thr,
        rev: f.ctl.rev,
        flaps: f.ctl.flaps,
        spoil: f.ctl.spoiler,
        apu: f.sys.sw.apumaster,
        hdg: f.ap.hdg,
        aim: i.aims.left?.id,
      };
    });
  // captain's side stick with the left hand
  await place('left', dk(-0.93, -0.405, -0.37));
  await wait();
  await press('left', 'squeeze', 1);
  await wait();
  await tilt('left', 0.12, -0.12);
  await wait(400);
  let a3 = await bus();
  assert.ok(a3.L === 'yoke' && a3.pitch > 0.35 && a3.roll > 0.3, `A320 side stick: ${JSON.stringify(a3)}`);
  await tilt('left', 0, 0);
  await press('left', 'squeeze', 0);
  // thrust levers with the right hand: into the climb detent, then below idle for reverse (on the ground)
  await place('right', dk(0, -0.41, -0.16));
  await wait();
  await press('right', 'squeeze', 1);
  await wait();
  assert.equal((await bus()).R, 'throttle');
  await place('right', dk(0, -0.41, -0.16 - 0.24 * 0.66));
  await wait();
  a3 = await bus();
  assert.ok(Math.abs(a3.thr - 0.65) < 0.001, `climb detent, got ${a3.thr}`);
  await place('right', dk(0, -0.41, -0.16 + 0.07));
  await wait();
  a3 = await bus();
  assert.ok(a3.thr === 0 && a3.rev > 0.7, `reverse: ${JSON.stringify(a3)}`);
  await place('right', dk(0, -0.41, -0.16));
  await wait();
  await press('right', 'squeeze', 0);
  await wait(400);
  // flap lever: two notches back from 2 to FULL
  await place('right', dk(0.17, -0.455, -0.07 + 2 * 0.027));
  await wait();
  await press('right', 'squeeze', 1);
  await wait();
  await place('right', dk(0.17, -0.455, -0.07 + 4.2 * 0.027));
  await wait();
  a3 = await bus();
  assert.ok(a3.R === 'flaps' && a3.flaps === 4, `flaps FULL: ${JSON.stringify(a3)}`);
  await press('right', 'squeeze', 0);
  await wait(500);
  console.log('ok A320 side stick, thrust levers, flaps');
  // aim a controller at a switch
  const aim = async (id) => {
    await page.evaluate((id) => {
      const s = window.__sim,
        V = s.camera.position,
        t = s.planes.a320.targets.find((t) => t.id === id).pos,
        from = V.clone().set(-0.2, 0.55, -13.25),
        inv = s.ac.rig.matrix.clone().invert(),
        o = from.clone().applyMatrix4(inv),
        d = t.clone().applyMatrix4(inv).sub(o).normalize(),
        q = s.camera.quaternion.clone().setFromUnitVectors(V.clone().set(0, 0, -1), d);
      window.xr.controllers.left.position.set(o.x, o.y + window.__head, o.z);
      window.xr.controllers.left.quaternion.set(q.x, q.y, q.z, q.w);
    }, id);
    await wait(450);
  };
  await aim('sw:apumaster');
  a3 = await bus();
  assert.equal(a3.aim, 'sw:apumaster', 'pointing finds the switch');
  await press('left', 'trigger', 1);
  await wait();
  await press('left', 'trigger', 0);
  assert.equal((await bus()).apu, 1, 'trigger works an overhead switch');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.', '-ovhd.') });
  await aim('turn:hdg');
  const h0 = (await bus()).hdg;
  await page.evaluate(() => window.xr.controllers.left.updateAxes('thumbstick', 0, -1));
  await wait(700);
  await page.evaluate(() => window.xr.controllers.left.updateAxes('thumbstick', 0, 0));
  a3 = await bus();
  assert.ok(a3.hdg > h0 && a3.thr === 0, `thumbstick turns the heading knob: ${h0} -> ${a3.hdg}`);
  await page.evaluate(() => window.xr.controllers.left.quaternion.set(0, 0, 0, 1));
  await place('left', dk(-0.9, -0.2, 0.1));
  console.log('ok A320 overhead switch and autopilot knob by pointing');
  // ---- touching: the right fingertip goes to a point in front of a switch, along its axis ----
  const reach = async (id, out, twist = 0) => {
    await page.evaluate(
      ([id, out, twist]) => {
        const s = window.__sim,
          c = window.xr.controllers.right,
          t = s.input.o.targets.find((t) => t.id === id),
          V = s.camera.position,
          n = t.n ? t.n.clone() : V.clone().set(0, 0, 1),
          inv = s.ac.rig.matrix.clone().invert(),
          to = t.pos.clone().addScaledVector(n, out),
          turn = s.camera.quaternion.clone().setFromAxisAngle(n.clone().transformDirection(inv), twist);
        c.quaternion.set(turn.x, turn.y, turn.z, turn.w);
        // the fingertip in the hand's own axes, for this attitude
        const h = s.input.hands.right,
          grip = h.gp && h.quat.clone(),
          tip = h.tip.clone().sub(h.pos).applyQuaternion(grip.invert());
        window.__tip = tip;
        window.__to = to.applyMatrix4(inv);
      },
      [id, out, twist],
    );
    // after a jump the hand waits until the controller is steady
    await wait(240);
    // now that the attitude is known, correct the position
    for (let k = 0; k < 2; k++) {
      await page.evaluate(() => {
        const s = window.__sim,
          c = window.xr.controllers.right,
          inv = s.ac.rig.matrix.clone().invert(),
          d = window.__to.clone().sub(s.input.hands.right.tip.clone().applyMatrix4(inv));
        c.position.set(c.position.x + d.x, c.position.y + d.y, c.position.z + d.z);
      });
      await wait(k ? 60 : 240);
    }
  };
  const ap = () =>
    page.evaluate(() => {
      const { flight: f, input: i } = window.__sim;
      return {
        spd: f.ap.spd,
        own: f.ap.own,
        brk: f.sys.sw.autobrk,
        poke: i.hands.right.poke?.id,
        knob: i.hands.right.knob?.id,
        brake: f.ctl.brakeL,
        ring: i.aims.stick?.id,
        turning: i.turning,
      };
    });
  await place('right', dk(0.3, -0.2, -0.3));
  await wait(500);
  {
    // a controller that falls asleep reports a made-up place near the head: the hand stays where it was
    const at = () => page.evaluate(() => window.__sim.input.hands.right.pos.toArray().map((v) => +v.toFixed(3)));
    const was = await at();
    await page.evaluate(() => (window.__sim.input.hands.right.honest = true)); // the emulator calls every place a guess
    await place('right', dk(0, 0.3, -0.1));
    await wait(500);
    assert.deepEqual(await at(), was, 'a sleeping controller does not move the hand');
    await page.evaluate(() =>
      Object.defineProperty(window.__sim.input.hands.right, 'honest', { value: false, writable: false }),
    );
    await wait(500);
    assert.notDeepEqual(await at(), was, 'awake again, the hand follows');
    assert.ok(await page.evaluate(() => !!window.__sim.me), 'the pilot has a body');
    await place('right', dk(0.3, -0.2, -0.3));
    await wait(400);
  }
  const p0 = await ap();
  await reach('sw:autobrk', 0.03);
  assert.equal((await ap()).poke, 'sw:autobrk', 'the finger is over the switch');
  assert.equal((await ap()).brk, p0.brk, 'hovering does nothing');
  await reach('sw:autobrk', -0.008);
  await wait(400);
  let q1 = await ap();
  assert.equal(q1.brk, (p0.brk + 1) % 4, 'touching works the switch once');
  await reach('sw:autobrk', -0.012);
  await wait(500);
  assert.equal((await ap()).brk, q1.brk, 'staying on it does not repeat');
  await reach('sw:autobrk', 0.03);
  await reach('sw:autobrk', -0.005);
  await wait(200);
  assert.equal((await ap()).brk, (q1.brk + 1) % 4, 'drawing back arms it again');
  // pinch and twist
  await place('right', dk(0.1, -0.15, -0.35));
  await wait();
  await reach('turn:spd', 0.012);
  assert.equal((await ap()).poke, 'turn:spd');
  await press('right', 'trigger', 1);
  await wait(120);
  q1 = await ap();
  assert.ok(q1.knob === 'turn:spd' && q1.brake === 0, `the trigger pinches, no braking: ${JSON.stringify(q1)}`);
  await reach('turn:spd', 0.012, -0.5);
  const up = await ap();
  assert.ok(up.spd > q1.spd && up.own, `twisting right raises the speed: ${q1.spd} -> ${up.spd}`);
  await reach('turn:spd', 0.012, 0.3);
  assert.ok((await ap()).spd < up.spd, 'twisting left lowers it');
  await press('right', 'trigger', 0);
  await wait(120);
  assert.equal((await ap()).knob, undefined);
  console.log('ok touch switch, pinch and twist knob');
  // right thumbstick: ring, press, turn; the trigger is a brake again
  await place('right', dk(0.3, -0.3, 0.1));
  await wait(500);
  const stick = async (x, y, ms = 120) => {
    await page.evaluate(([x, y]) => window.xr.controllers.right.updateAxes('thumbstick', x, y), [x, y]);
    await wait(ms);
    await page.evaluate(() => window.xr.controllers.right.updateAxes('thumbstick', 0, 0));
    await wait(120);
  };
  await stick(1, 0);
  const r1 = (await ap()).ring;
  assert.ok(r1, 'a flick shows the ring');
  await stick(1, 0);
  assert.notEqual((await ap()).ring, r1, 'the next flick moves it');
  await page.evaluate(() => {
    const i = window.__sim.input;
    i.aims.stick = i.o.targets.find((t) => t.id === 'turn:spd');
  });
  const click = async () => {
    await press('right', 'thumbstick', 1);
    await wait(120);
    await press('right', 'thumbstick', 0);
    await wait(120);
  };
  await click();
  q1 = await ap();
  assert.ok(q1.turning, 'pressing the stick takes the knob');
  await stick(1, 0, 700);
  assert.ok((await ap()).spd > q1.spd + 2, 'the stick turns it');
  await press('right', 'trigger', 1);
  await wait(150);
  assert.ok((await ap()).brake > 0.9, 'the right trigger still brakes');
  await press('right', 'trigger', 0);
  await click();
  assert.equal((await ap()).turning, false, 'pressing again lets go');
  await page.evaluate(() => window.xr.controllers.right.quaternion.set(0, 0, 0, 1));
  console.log('ok right thumbstick works switches and knobs');
  const am = await page.evaluate(() => {
    const { planes, S, camera } = window.__sim,
      ac = planes.a320.model,
      f = planes.a320.flight,
      V = camera.position,
      pose = { yokeRoll: 0, yokePitch: 0, flapLever: 0, lights: false, gearLever: 1 };
    S.frozen = true;
    const local = (m, i) => {
      ac.root.updateMatrixWorld(true);
      return V.clone()
        .fromBufferAttribute(m.geometry.attributes.position, i)
        .applyMatrix4(m.matrixWorld)
        .applyMatrix4(ac.root.matrixWorld.clone().invert());
    };
    const set = (o) => {
      Object.assign(f.eff, { pitch: 0, roll: 0, yaw: 0, ...o });
      f.conf = o.conf ?? 0;
      f.spoil = o.spoil ?? 0;
      ac.animate(f, pose, 0, 0.001);
    };
    /** vertical (or sideways) movement of the rearmost or foremost point */
    const move = (part, o, axis = 'y', front = false) => {
      set({});
      let best = null;
      part.traverse((m) => {
        for (let i = 0; m.isMesh && i < m.geometry.attributes.position.count; i++) {
          const p = local(m, i);
          if (!best || (front ? p.z < best.p.z : p.z > best.p.z)) best = { p, m, i };
        }
      });
      set(o);
      return local(best.m, best.i).sub(best.p)[axis];
    };
    const P = ac.parts,
      r = {
        elevL: move(P.elev[0], { pitch: 1 }),
        elevR: move(P.elev[1], { pitch: 1 }),
        ailL: -move(P.ail[0], { roll: 1 }),
        ailR: move(P.ail[1], { roll: 1 }),
        rudder: move(P.rudder, { yaw: 1 }, 'x'),
        flaps: Math.min(...P.flaps.map((q) => -move(q, { conf: 4 }))),
        slats: Math.min(...P.slats.map((q) => -move(q, { conf: 4 }, 'y', true))),
        spoilers: Math.min(...P.spoilers.map((q) => move(q, { spoil: 1 }))),
      };
    S.frozen = false;
    planes.a320.flight.reset('runway');
    return r;
  });
  for (const [k, v] of Object.entries(am)) assert.ok(v > 0.02, `A320 ${k} moves the wrong way (${v})`);
  console.log('ok A320 control surfaces');
  // another region: the headset stays on, the flight starts again there
  for (const to of ['vabb', 'ksba']) {
    await page.evaluate(() => {
      window.__sim.S.flying = true;
      window.__sim.input.act('airport');
    });
    await wait(700);
    await page.waitForFunction((to) => window.__sim.S.flying && window.__sim.setup.from === to, to, { timeout: 60000 });
    const r = await page.evaluate(() => [window.__sim.renderer.xr.isPresenting, window.__sim.flight.crashed]);
    assert.deepEqual(r, [true, false], `in ${to}, still in the headset`);
  }
  console.log('ok changing region without leaving the headset');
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
