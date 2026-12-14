import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import * as P from './physics.mjs';

const RAD = Math.PI / 180, CYCLE = 4 * Math.PI;
const close = (actual, expected, tolerance = 1e-10) => assert(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected} (±${tolerance})`);
function intakeEdges(c) {
  const edges = [];
  let previous = -60 * RAD, active = P.cam(previous, c).active;
  for (let degrees = -59.5; degrees <= 390; degrees += .5) {
    const theta = degrees * RAD, next = P.cam(theta, c).active;
    if (next !== active) {
      let lo = previous, hi = theta;
      for (let n = 0; n < 36; n++) {
        const middle = (lo + hi) / 2;
        if (P.cam(middle, c).active === active) lo = middle; else hi = middle;
      }
      edges.push((lo + hi) / 2); active = next;
    }
    previous = theta;
  }
  assert.equal(edges.length, 2);
  return edges;
}

test('Prius shifts both edges of one fixed long-duration cam within its intake-only travel', () => {
  const nominal = P.config({plate: 'prius-1nz'});
  for (const [command, opening, closing] of [[-90, -25, 252], [-17, -25, 252], [0, -8, 269], [16, 8, 285], [90, 8, 285]]) {
    const c = P.config({plate: 'prius-1nz', intakePhase: command * RAD, exhaustPhase: 40 * RAD, lateClose: 120 * RAD, lobe: 'high'});
    const [io, ic] = intakeEdges(c);
    close(io / RAD, opening, 1e-7); close(ic / RAD, closing, 1e-7);
    close((ic - io) / RAD, 277, 1e-7); close(c.exhaustPhase, 0);
    for (let degree = 0; degree < 720; degree += 3) {
      const a = P.cam(degree * RAD + c.intakePhase, c), b = P.cam(degree * RAD, nominal);
      for (const key of ['h', 'd1', 'd2', 'd3']) close(a[key], b[key], 1e-10);
    }
  }
});

test('KJ-ZEM and the original Differential do not acquire an unevidenced closing trim', () => {
  const nominal = P.config({plate: 'mazda-kjzem'});
  const modified = P.config({plate: 'mazda-kjzem', lateClose: 140 * RAD, intakePhase: -50 * RAD, exhaustPhase: 40 * RAD, lobe: 'mild'});
  const [io, ic] = intakeEdges(modified);
  close(io / RAD, -8, 1e-7); close(ic / RAD, 250, 1e-7);
  for (let degree = 0; degree <= 720; degree += 2) for (const side of ['intake', 'exhaust']) {
    close(P.cam(degree * RAD, modified, side).h, P.cam(degree * RAD, nominal, side).h);
  }
  const original = P.config({plate: 'atkinson-1882', lateClose: 100 * RAD, intakePhase: 20 * RAD, exhaustPhase: -20 * RAD});
  close(original.intakePhase, 0); close(original.exhaustPhase, 0); close(original.lateClose, 0);
  assert.equal(original.thermodynamic, false); close(original.cycleAngle, 2 * Math.PI);
});

test('the legacy generic Atkinson rig retains its independent late-close teaching control', () => {
  const short = intakeEdges(P.config({kind: 'atkinson', lateClose: 20 * RAD}));
  const long = intakeEdges(P.config({kind: 'atkinson', lateClose: 80 * RAD}));
  close(short[0], long[0]); close((long[1] - short[1]) / RAD, 60, 1e-7);
});

test('Prius replay uses a bounded oil-driven phase state on every cylinder', () => {
  const replay = P.controlTransient({plate: 'prius-1nz', rpm: 1500, intakePhase: -17 * RAD}, {intakePhase: 16 * RAD}, {theta: 95 * RAD, dt: .0005, duration: .2});
  close(replay.rows[0].intakePhase / RAD, -17);
  assert(replay.settled, 'the hydraulic command must settle');
  assert(replay.rows.some(r => r.intakePhase > -16 * RAD && r.intakePhase < 15 * RAD && r.phaserFlowI > 0), 'the cam must pass through intermediate oil-driven states');
  for (const row of replay.rows) {
    assert(row.intakePhase >= -17 * RAD - 1e-12 && row.intakePhase <= 16 * RAD + 1e-12);
    assert(Math.abs(row.phaserRateI) <= replay.c.phaserFlowMax / replay.c.phaserDisplacement + 1e-9);
    for (let cylinder = 0; cylinder < 4; cylinder++) {
      const r = P.controlCylinder(row, cylinder);
      close(r.intakePhase, row.intakePhase); close(r.exhaustPhase, 0);
    }
  }
});

test('N42 commands traverse the finite eccentric travel rather than jumping or following the crank', () => {
  for (const [fromLift, toLift, sign] of [[.0003, .0097, 1], [.0097, .0003, -1]]) {
    const replay = P.controlTransient({plate: 'bmw-n42', rpm: 1200, lift: fromLift}, {lift: toLift}, {theta: 95 * RAD, dt: .0005, duration: .5});
    const first = replay.rows[0], last = replay.rows.at(-1);
    close(first.eccentricAngle / RAD, sign > 0 ? -60 : 60);
    close(last.eccentricAngle / RAD, sign > 0 ? 60 : -60, .01);
    assert(replay.settled, 'the finite-angle motor command must settle');
    let previous = first;
    for (const row of replay.rows.slice(1)) {
      const rate = (row.eccentricAngle - previous.eccentricAngle) / (row.time - previous.time);
      assert(sign * rate >= -1e-9 && Math.abs(rate) <= 360 * RAD + 1e-8, 'eccentric shaft exceeds the stated reconstructed 360°/s slew');
      for (let cylinder = 0; cylinder < 4; cylinder++) {
        const r = P.controlCylinder(row, cylinder);
        close(r.eccentricAngle, row.eccentricAngle); close(r.intakePhase, row.intakePhase);
        assert(Number.isFinite(r.camHi) && Number.isFinite(r.hi));
      }
      previous = row;
    }
    assert(replay.rows.some(r => Math.abs(r.eccentricAngle) < 30 * RAD), 'a command must contain intermediate positions');
  }
  const held = P.controlTransient({plate: 'bmw-n42', rpm: 1200, lift: .005}, {lift: .005}, {dt: .001, duration: .11});
  assert(held.rows.at(-1).theta >= held.rows[0].theta + CYCLE - 1e-10);
  for (const row of held.rows) close(row.eccentricAngle, held.rows[0].eccentricAngle);
  const stopped = P.controlTransient({plate: 'bmw-n42', rpm: 0, lift: .0003}, {lift: .0097}, {theta: 95 * RAD, dt: .001, duration: .4});
  close(stopped.rows.at(-1).theta, 95 * RAD); close(stopped.rows.at(-1).eccentricAngle / RAD, 60, .01);
  for (const [command, peak] of [[-.01, .0003], [.02, .0097]]) {
    const c = P.config({plate: 'bmw-n42', lift: command}), s = P.makeTrain(c);
    close(s.variable.peak, peak);
  }
});

test('moving N42 geometry differentiates both motor motion and the separate paired cam drive', () => {
  const dt = .00001;
  const replay = P.controlTransient({plate: 'bmw-n42', rpm: 1200, lift: .002, hydraulic: false, lash: 0}, {lift: .008}, {theta: 35 * RAD, dt, duration: .01});
  let checked = 0;
  for (let i = 2; i < replay.rows.length - 1; i++) {
    const a = replay.rows[i - 1], b = replay.rows[i], c = replay.rows[i + 1];
    if (Math.min(a.desired, b.desired, c.desired) < .0001 || Math.abs(b.eccentricRate - 360 * RAD) > 1e-8) continue;
    close(b.desiredV, (c.desired - a.desired) / (2 * dt), 2e-5);
    close(b.desiredA, (c.desired - 2 * b.desired + a.desired) / (dt * dt), .05);
    checked++;
  }
  assert(checked > 100, 'the finite-difference witness must cover moving, open-valve geometry');
});

if (process.env.CAM_COMMAND_GEOMETRY === '1') test('actual command replay meshes retain contact, clear the reconstructed pistons and keep fixed cam/bucket geometry', async () => {
  const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
  const html = await readFile(new URL('./engine-valve-evolution.html', import.meta.url), 'utf8');
  const physics = await readFile(new URL('./physics.mjs', import.meta.url), 'utf8');
  const source = id => {
    const match = html.match(new RegExp(`<script id="${id}"[^>]*>([\\s\\S]*?)</script>`));
    assert(match, `missing ${id}`); return match[1];
  };
  const browser = await chromium.launch({...(process.env.CHROME_BIN ? {executablePath: process.env.CHROME_BIN} : {channel: 'chrome'}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  try {
    const width = Number(process.env.INSPECT_WIDTH) || 720;
    const page = await browser.newPage({viewport: {width, height: width < 500 ? 285 : 400}, reducedMotion: 'reduce'}), errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.context().setOffline(true);
    const clean = text => text.replace(/<\/script/gi, '<\\/script');
    await page.setContent(`<meta charset="utf-8"><style>body{margin:0}#fixture{position:absolute;inset:0}canvas{width:100%;height:100%}</style><div id="fixture"></div><script id="museum-plates" type="application/json">${clean(source('museum-plates'))}</script><script>${clean(source('three-r171'))}</script><script>${clean(source('specials-source'))}</script><script>${clean(source('stage-source'))}</script><script type="module">try{const P=await import(URL.createObjectURL(new Blob([${JSON.stringify(physics)}],{type:'text/javascript'})));window.commandGeometry=(${inspectCommands.toString()})(P);}catch(error){window.commandGeometryError=String(error.stack||error);}</script>`);
    await page.waitForFunction(() => window.commandGeometry !== undefined || window.commandGeometryError, undefined, {timeout: 30000});
    assert.equal(await page.evaluate(() => window.commandGeometryError), undefined);
    const report = await page.evaluate(() => window.commandGeometry);
    console.log(JSON.stringify({camCommandGeometry: report}));
    assert.deepEqual(errors, []); assert.deepEqual(report.failures, []);
  } finally { await browser.close(); }
});

function inspectCommands(P) {
  const {THREE: T, OrbitControls} = window.ExhibitLibraries, RAD = Math.PI / 180, CYCLE = 4 * Math.PI;
  let root, camera;
  class WitnessRenderer extends T.WebGLRenderer {
    constructor(...args) {
      super(...args);
      this.render = (scene, view) => {root = scene.children.find(o => o.name === 'Mechanical assembly') || root; camera = view;};
    }
  }
  const stage = createStage({...T, WebGLRenderer: WitnessRenderer}, OrbitControls, document.getElementById('fixture'), P, () => {});
  stage.pins(false);
  const failures = [], cases = [], vector = new T.Vector3(), inverse = new T.Matrix4(), relative = new T.Matrix4();
  const collect = name => {const a = []; root.traverse(o => {if (o.name === name) a.push(o);}); return a;};
  function contour(mesh, axis) {
    const p = mesh.geometry.attributes.position, points = new Map(), axial = i => axis === 'y' ? p.getY(i) : p.getZ(i);
    let top = -Infinity;
    for (let i = 0; i < p.count; i++) top = Math.max(top, axial(i));
    for (let i = 0; i < p.count; i++) if (axial(i) === top) {
      const x = p.getX(i), y = axis === 'y' ? p.getZ(i) : p.getY(i);
      if (Math.hypot(x, y) > 1e-8) points.set(`${Math.round(x * 1e9)},${Math.round(y * 1e9)}`, [p.getX(i), p.getY(i), p.getZ(i)]);
    }
    const ring = [...points.values()].sort((a, b) => Math.atan2(axis === 'y' ? a[2] : a[1], a[0]) - Math.atan2(axis === 'y' ? b[2] : b[1], b[0]));
    ring.push(ring[0]);
    return {mesh, ring, xy: new Float64Array(2 * ring.length), project() {
      relative.multiplyMatrices(inverse, mesh.matrixWorld);
      for (let i = 0; i < ring.length; i++) {vector.fromArray(ring[i]).applyMatrix4(relative); this.xy[2 * i] = vector.x; this.xy[2 * i + 1] = vector.y;}
    }};
  }
  function camGap(a, b) {
    let gap = Infinity, ymin = Infinity, ymax = -Infinity, xmax = -Infinity;
    for (let j = 0; j < b.length - 2; j += 2) {ymin = Math.min(ymin, b[j + 1]); ymax = Math.max(ymax, b[j + 1]); xmax = Math.max(xmax, b[j]);}
    for (let i = 0; i < a.length - 2; i += 2) {
      const low = Math.min(a[i + 1], a[i + 3]), high = Math.max(a[i + 1], a[i + 3]);
      if (low > ymax || high < ymin || Math.min(a[i], a[i + 2]) - xmax >= gap) continue;
      const slopeA = a[i + 1] === a[i + 3] ? 0 : (a[i + 2] - a[i]) / (a[i + 3] - a[i + 1]);
      const baseA = a[i + 1] === a[i + 3] ? Math.min(a[i], a[i + 2]) : a[i];
      for (let j = 0; j < b.length - 2; j += 2) {
        const lo = Math.max(low, Math.min(b[j + 1], b[j + 3])), hi = Math.min(high, Math.max(b[j + 1], b[j + 3]));
        if (lo > hi) continue;
        const slopeB = b[j + 1] === b[j + 3] ? 0 : (b[j + 2] - b[j]) / (b[j + 3] - b[j + 1]);
        const baseB = b[j + 1] === b[j + 3] ? Math.max(b[j], b[j + 2]) : b[j];
        gap = Math.min(gap, baseA + slopeA * (lo - a[i + 1]) - baseB - slopeB * (lo - b[j + 1]), baseA + slopeA * (hi - a[i + 1]) - baseB - slopeB * (hi - b[j + 1]));
      }
    }
    return gap;
  }
  for (const plate of ['prius-1nz', 'mazda-kjzem', 'bmw-n42']) {
    const base = {plate, rpm: 1200, load: .35};
    const from = plate === 'prius-1nz' ? {...base, intakePhase: -17 * RAD} : plate === 'bmw-n42' ? {...base, lift: .0003} : base;
    const to = plate === 'prius-1nz' ? {...base, intakePhase: 16 * RAD} : plate === 'bmw-n42' ? {...base, lift: .0097} : {...base, lateClose: 100 * RAD};
    const result = P.simulate(to); stage.setModel(result); stage.camera('Mechanism detail'); stage.draw(0, 0);
    const features = new Set();
    root.traverse(o => {if (o.userData.teachingFeature) o.traverse(part => {if (part.isMesh && !part.userData.notSolid) features.add(part);});});
    const initialGeometry = new Map();
    root.traverse(o => {if (o.isMesh && (o.userData.flatFollower || /N42 intake master cam section/.test(o.name))) initialGeometry.set(o.geometry, new Float32Array(o.geometry.attributes.position.array));});
    const ranges = new Map((root.userData.gauges || []).map(g => [g, {label: g.label, min: Infinity, max: -Infinity}]));
    const cams = plate === 'bmw-n42' ? collect('N42 intake master cam section') : [], rollers = plate === 'bmw-n42' ? collect('N42 cam-contact roller') : [];
    const pairs = cams.map((cam, i) => [contour(cam, 'z'), contour(rollers[i], 'y')]);
    const buckets = collect('Direct-acting flat bucket tappet'), supportCams = [];
    root.traverse(o => {if (o.userData.auditRole === 'support-c3 cam') supportCams.push(o);});
    const bucketPairs = supportCams.map((cam, i) => {
      const bucket = buckets[i]; bucket.geometry.computeBoundingBox();
      const p = bucket.geometry.attributes.position, top = bucket.geometry.boundingBox.max.y, rim = new Map();
      for (let j = 0; j < p.count; j++) if (Math.abs(p.getY(j) - top) < 1e-9 && Math.hypot(p.getX(j), p.getZ(j)) > 1e-8) rim.set(`${p.getX(j)},${p.getZ(j)}`, [p.getX(j), p.getZ(j)]);
      const edges = [...rim.values()].sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
      let radius = Infinity;
      for (let j = 0; j < edges.length; j++) {const a = edges[j], b = edges[(j + 1) % edges.length]; radius = Math.min(radius, Math.abs(a[0] * b[1] - a[1] * b[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]));}
      return {cam, bucket, top, radius};
    });
    const rotor = root.getObjectByName(plate === 'bmw-n42' ? 'N42 eccentric shaft rotor' : '1NZ-FXE cam-side vane rotor');
    const worm = root.getObjectByName('N42 drive worm');
    const replay = P.controlTransient(from, to, {theta: 95 * RAD, dt: .002, duration: .5});
    const frames = plate === 'mazda-kjzem' ? Array.from({length: 37}, (_, i) => ({theta: i * CYCLE / 36})) : replay.rows;
    let minCamGap = Infinity, maxCamGap = -Infinity, minBucketGap = Infinity, maxAttachedBucketGap = -Infinity, minBucketFootprint = Infinity;
    let geometryChange = 0, poseCount = 0, rotorMotion = 0, wormMotion = 0, maximumFeatureNdc = 0, projectionFailure = false, previousRotor, previousWorm;
    const check = (theta, row) => {
      stage.draw(theta, 0, row); root.updateMatrixWorld(true); poseCount++;
      camera.updateMatrixWorld(true);
      for (const mesh of features) {
        const p = mesh.geometry.attributes.position;
        for (let j = 0; j < p.count; j++) {vector.fromBufferAttribute(p, j).applyMatrix4(mesh.matrixWorld).project(camera); maximumFeatureNdc = Math.max(maximumFeatureNdc, Math.abs(vector.x), Math.abs(vector.y));}
      }
      if (maximumFeatureNdc > 1.001 && !projectionFailure) {projectionFailure = true; failures.push({plate, view: 'Mechanism detail', theta, maximumFeatureNdc, width: innerWidth});}
      if (rotor) {if (previousRotor !== undefined) rotorMotion += Math.abs(rotor.rotation.z - previousRotor); previousRotor = rotor.rotation.z;}
      if (worm) {if (previousWorm !== undefined) wormMotion += Math.abs(worm.rotation.y - previousWorm); previousWorm = worm.rotation.y;}
      for (const [g, range] of ranges) {
        const value = g.measure(); range.min = Math.min(range.min, value); range.max = Math.max(range.max, value);
        if ((!Number.isFinite(value) || value < g.min - 1e-8 || value > g.max + 1e-8) && !range.failure) {range.failure = {theta, value, allowed: [g.min, g.max]}; failures.push({plate, gauge: g.label, ...range.failure});}
      }
      for (let i = 0; i < bucketPairs.length; i++) {
        const pair = bucketPairs[i], p = pair.cam.geometry.attributes.position;
        relative.copy(pair.bucket.matrixWorld).invert().multiply(pair.cam.matrixWorld);
        let low = Infinity, footprint = Infinity;
        for (let j = 0; j < p.count; j++) {vector.fromBufferAttribute(p, j).applyMatrix4(relative); low = Math.min(low, vector.y);}
        for (let j = 0; j < p.count; j++) {vector.fromBufferAttribute(p, j).applyMatrix4(relative); if (vector.y <= low + 1e-8) footprint = Math.min(footprint, pair.radius - Math.hypot(vector.x, vector.z));}
        const gap = low - pair.top, exhaust = pair.cam.name.startsWith('exhaust');
        const attached = row && row['cylinder_contact' + (exhaust ? 'E' : '')]?.[Math.floor(i / 4)] > .99;
        minBucketGap = Math.min(minBucketGap, gap); minBucketFootprint = Math.min(minBucketFootprint, footprint);
        if (attached) maxAttachedBucketGap = Math.max(maxAttachedBucketGap, gap);
        if ((gap < -3e-6 || footprint < 0 || attached && gap > 3e-6) && !pair.failure) {pair.failure = true; failures.push({plate, bucket: i + 1, theta, gap, footprint, attached});}
      }
      if (pairs.length) {
        inverse.copy(cams[0].parent.matrixWorld).invert();
        for (let i = 0; i < pairs.length; i++) {
          const [cam, roller] = pairs[i]; cam.project(); roller.project(); const gap = camGap(cam.xy, roller.xy);
          minCamGap = Math.min(minCamGap, gap); maxCamGap = Math.max(maxCamGap, gap);
          if (!(gap >= -1e-8 && gap <= 4e-6) && !pairs[i].failure) {pairs[i].failure = true; failures.push({plate, contact: i + 1, theta, gap});}
        }
      }
      for (const [g, original] of initialGeometry) {
        const current = g.attributes.position.array;
        for (let i = 0; i < original.length; i++) geometryChange = Math.max(geometryChange, Math.abs(original[i] - current[i]));
      }
    };
    for (const row of frames) check(((row.theta % CYCLE) + CYCLE) % CYCLE, plate === 'mazda-kjzem' ? undefined : row);
    // Reverse commands traverse different cam/valve loading states, not just the same animation backwards.
    if (plate !== 'mazda-kjzem') {
      const reverse = P.controlTransient(to, from, {theta: 359.75 * RAD, dt: .002, duration: .5});
      for (const row of reverse.rows) check(((row.theta % CYCLE) + CYCLE) % CYCLE, row);
    }
    if (geometryChange !== 0) failures.push({plate, geometryChange});
    if (plate !== 'mazda-kjzem' && !(rotorMotion > .1)) failures.push({plate, missing: 'actual actuator rotation'});
    if (plate === 'bmw-n42' && !(wormMotion > 10)) failures.push({plate, missing: 'motor-driven worm rotation'});
    const material = [...ranges.values()].filter(r => /crown|liner|bucket|bearing|tangency|working-arc/.test(r.label));
    cases.push({plate, poses: poseCount, camContacts: pairs.length, bucketContacts: bucketPairs.length,
      minCamGap_m: pairs.length ? minCamGap : undefined, maxCamGap_m: pairs.length ? maxCamGap : undefined,
      minBucketGap_m: bucketPairs.length ? minBucketGap : undefined,
      maxAttachedBucketGap_m: bucketPairs.length && plate !== 'mazda-kjzem' ? maxAttachedBucketGap : undefined,
      minBucketFootprint_m: bucketPairs.length ? minBucketFootprint : undefined,
      rotorTravel_rad: rotorMotion, wormTravel_rad: wormMotion, geometryChange, maximumFeatureNdc, gauges: material});
  }
  return {cases, failures};
}
