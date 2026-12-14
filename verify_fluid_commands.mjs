import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as P from './physics.mjs';

const CYCLE = 4 * Math.PI, { RAD } = P;
function bench(overrides, cycles = 3) {
  const c = P.config({ rpm: 2000, ...overrides }), rows = [];
  // Compare hydraulic schedules from the same seated master base-circle state;
  // legacy named-mode initialization otherwise carries a different coil transient.
  const start = c.kind === 'multiair' ? c.intakeOpen : 0, state = P.makeTrain(c, start);
  const count = 2880, da = CYCLE / count, dt = da / c.omega;
  for (let n = 1; n <= count * cycles; n++) {
    const theta = start + n * da, row = P.advanceTrain(state, theta, dt, c);
    if (n > count * (cycles - 1)) rows.push({ ...row, theta: theta % CYCLE });
  }
  return { c, rows, peakI: Math.max(...rows.map(r => r.hi)), peakE: Math.max(...rows.map(r => r.he)) };
}
function largestDifference(a, b, key) {
  return Math.max(...a.rows.map((row, i) => Math.abs(row[key] - b.rows[i][key])));
}

test('MultiAir custom lock window changes actual lift without changing the master', () => {
  const base = { plate: 'fiat-mito', multi: 'custom' };
  const full = bench({ ...base, multiLock: 0, multiRelease: 1 });
  const partial = bench({ ...base, multiLock: .16, multiRelease: .65 });
  const named = bench({ plate: 'fiat-mito', multi: 'partial' });
  const late = bench({ ...base, multiLock: .40, multiRelease: .65 });
  assert.ok(full.peakI > .0085 && full.peakI < .0095);
  assert.ok(partial.peakI < full.peakI * .95 && partial.peakI > .001);
  assert.ok(late.peakI < partial.peakI * .7 && late.peakI > .0001);
  assert.ok(largestDifference(full, late, 'masterH') < 1e-14);
  assert.ok(largestDifference(partial, named, 'hi') < 1e-12);
  let finiteGate = 0, pressureLoaded = 0;
  for (const row of partial.rows) {
    assert.equal(row.multiGateCommand, row.multiWindow ? 1 : 0);
    assert.equal(row.multiSolenoid, row.multiGateCommand === 1);
    assert.ok(Math.abs(row.multiGate + row.bleed - 1) < 1e-12);
    if (row.multiGate > .01 && row.multiGate < .99) finiteGate++;
    if (row.hi > .001 && row.hydraulicPressure > 1e6) pressureLoaded++;
  }
  assert.ok(finiteGate > 0 && pressureLoaded > 0);
  console.log(JSON.stringify({ case: 'multiair-windows', full_mm: full.peakI * 1000,
    partial_mm: partial.peakI * 1000, late_mm: late.peakI * 1000, finiteGate, pressureLoaded }));
});

test('MultiAir reversed, zero-width and return-flank locks cannot manufacture pump rise', () => {
  for (const [lock, release] of [[.8, .2], [.4, .4], [.65, 1], [1, 1]]) {
    const result = bench({ plate: 'fiat-mito', multi: 'custom', multiLock: lock, multiRelease: release });
    assert.ok(result.c.multiRelease >= result.c.multiLock);
    assert.ok(result.peakI < .0001, `No useful positive rise for ${lock}/${release}: ${result.peakI}`);
    if (lock >= .5) assert.ok(result.rows.every(row => !row.multiGateCommand || row.multiRemainingRise === 0));
  }
  const result = bench({ plate: 'fiat-mito', multi: 'custom', multiLock: -1, multiRelease: 2 });
  assert.equal(result.c.multiLock, 0); assert.equal(result.c.multiRelease, 1);
  assert.ok(result.peakI > .0085 && result.peakI < .0095);
});

test('MultiAir custom cannot start with a fictitious cam-imposed opening on the return flank', () => {
  const c = P.config({ plate: 'fiat-mito', rpm: 2000, multi: 'custom', multiLock: .65, multiRelease: 1 });
  const start = c.intakeOpen + .75 * c.intakeDuration, state = P.makeTrain(c, start);
  assert.equal(state.intake.h, 0, 'An initially unpressurized custom circuit starts seated, not at master lift');
  let peak = 0;
  for (let n = 1; n <= 200; n++) {
    const row = P.advanceTrain(state, start + n * .25 * RAD, .25 * RAD / c.omega, c);
    peak = Math.max(peak, row.hi);
  }
  assert.ok(peak < .0001);
});

for (const plate of ['koenigsegg-tfg', 'qoros-qamfree']) {
  test(`${plate}: independent commands move their own actual representative channel`, () => {
    const nominal = bench({ plate, rpm: 4000 });
    const intake = bench({ plate, rpm: 4000, open: 28 * RAD, duration: 160 * RAD, lift: .005 });
    const exhaust = bench({ plate, rpm: 4000, freeExhaustOpen: 450 * RAD,
      freeExhaustDuration: 180 * RAD, freeExhaustLift: .0055 });
    assert.ok(intake.peakI > .0048 && intake.peakI < .0052);
    assert.ok(exhaust.peakE > .0053 && exhaust.peakE < .0057);
    assert.ok(largestDifference(nominal, intake, 'hi') > .003);
    assert.ok(largestDifference(nominal, intake, 'he') < 1e-12);
    assert.ok(largestDifference(nominal, exhaust, 'he') > .002);
    assert.ok(largestDifference(nominal, exhaust, 'hi') < 1e-12);
    for (const row of exhaust.rows) {
      assert.equal(row.freeLatchE, row.freeLatchStateE !== 0);
      if (row.freeLatchStateE === 2) assert.equal(row.freeForceE, 0);
      if (row.freeAirE > 0) assert.equal(row.freeLatchStateE, 0);
    }
    const shifted = bench({ plate, rpm: 4000, open: (28 + 720) * RAD, duration: 160 * RAD, lift: .005 });
    assert.ok(largestDifference(intake, shifted, 'hi') < 1e-12, 'Opening commands wrap through one cycle');
    const bounded = bench({ plate, rpm: 4000, lift: .1, freeExhaustLift: .1,
      duration: 1000 * RAD, freeExhaustDuration: 1000 * RAD });
    assert.ok(bounded.peakI <= .0152 && bounded.peakE <= .0152);
    assert.equal(bounded.c.duration, 360 * RAD);
    assert.equal(bounded.c.freeExhaustDuration, 360 * RAD);
    assert.ok(bounded.c.freeCommandRange.reconstructed);
    console.log(JSON.stringify({ case: plate, nominalIntake_mm: nominal.peakI * 1000,
      commandedIntake_mm: intake.peakI * 1000, commandedExhaust_mm: exhaust.peakE * 1000,
      boundedIntake_mm: bounded.peakI * 1000, boundedExhaust_mm: bounded.peakE * 1000 }));
  });
}

test('TFG keeps the actual second exhaust stage while Qoros repeats its representative channel', () => {
  const low = bench({ plate: 'koenigsegg-tfg', rpm: 2000 });
  const high = bench({ plate: 'koenigsegg-tfg', rpm: 4000 });
  assert.ok(low.peakE > .007 && low.rows.every(row => row.he2 === 0));
  assert.ok(Math.max(...high.rows.map(row => row.he2)) > .007);
  assert.ok(high.rows.every(row => Math.abs(row.he2 - row.he) < 1e-12));
});

test('Freevalve keeps nominal clearance and visible hazardous command consequences', () => {
  const nominal = bench({ plate: 'qoros-qamfree', rpm: 6000 });
  const collision = bench({ plate: 'qoros-qamfree', rpm: 6000, open: -65 * RAD,
    duration: 310 * RAD, lift: .013 });
  const limited = bench({ plate: 'qoros-qamfree', rpm: 6000, open: 0,
    duration: 20 * RAD, lift: .013 });
  assert.ok(nominal.rows.at(-1).minClearance > 0);
  assert.ok(collision.rows.at(-1).collisionWarning && collision.rows.at(-1).minClearance < 0);
  assert.ok(limited.peakI < .013 * .8);
  assert.ok(!limited.rows.at(-1).seatWarning, 'A force-limited target must not fabricate a hard landing');
  const fast = bench({ plate: 'qoros-qamfree', rpm: 6000, open: 0,
    duration: 50 * RAD, lift: .013 });
  assert.ok(fast.rows.at(-1).seatWarning);
  console.log(JSON.stringify({ case: 'freevalve-consequences', nominalClearance_mm: nominal.rows.at(-1).minClearance * 1000,
    collisionClearance_mm: collision.rows.at(-1).minClearance * 1000,
    limitedLift_mm: limited.peakI * 1000, limitedSeatSpeed_m_s: limited.rows.at(-1).maxSeatSpeed,
    fastSeatSpeed_m_s: fast.rows.at(-1).maxSeatSpeed }));
});
