#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { performance } from 'node:perf_hooks';

const RAD = Math.PI / 180;
const TURN = 2 * Math.PI;
const CYCLE = 4 * Math.PI;
const rpm = value => value * Math.PI / 30;
const HOT_K = 1573.15;
const sections = new Map();
const checks = [];
const sectionReports = [];
const simulationCache = new Map();
let P;
let currentSection = 'setup';
let htmlPromise;
let chaptersPromise;
let platesPromise;
let stagePromise;

function check(name, ok, metrics, rule) {
  const result = { section: currentSection, name, ok: ok === true, rule, metrics };
  checks.push(result);
  return result;
}

async function example(name, run) {
  try {
    await run();
  } catch (error) {
    checks.push({
      section: currentSection,
      name,
      ok: false,
      rule: 'The real simulation and all required observables must be available.',
      metrics: {},
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    });
  }
}

function required(value, message) {
  if (!value) throw new Error(message);
}

function rel(actual, expected, scale = Number.MIN_VALUE) {
  return Math.abs(actual - expected) / Math.max(Math.abs(expected), scale);
}

function minmax(values) {
  let min = Infinity, max = -Infinity;
  for (const value of values) {
    if (!Number.isFinite(value)) return { min: NaN, max: NaN };
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max };
}

function numericProblems(value, path = 'metrics', problems = []) {
  if (typeof value === 'number' && !Number.isFinite(value)) problems.push(path);
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) numericProblems(child, `${path}.${key}`, problems);
  }
  return problems;
}

function sim(overrides) {
  // Nested SI geometry must participate in the key; a top-level replacer discards it.
  const key = JSON.stringify(overrides);
  if (!simulationCache.has(key)) {
    const result = P.simulate(overrides);
    required(result && result.c && Array.isArray(result.rows) && result.metrics,
      'simulate() must return {c,rows,metrics}.');
    simulationCache.set(key, result);
  }
  return simulationCache.get(key);
}

function html() {
  return htmlPromise ??= readFile(new URL('./engine-valve-evolution.html', import.meta.url), 'utf8');
}

function script(source, id, type) {
  const opening = /<script\b([^>]*)>/gi;
  const matches = [];
  let match;
  while ((match = opening.exec(source))) {
    const attrs = new Map();
    for (const attribute of match[1].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) {
      attrs.set(attribute[1].toLowerCase(), attribute[2] ?? attribute[3] ?? attribute[4]);
    }
    const closing = /<\/script\s*>/gi;
    closing.lastIndex = opening.lastIndex;
    const end = closing.exec(source);
    required(end, `Unclosed script element: ${attrs.get('id') ?? '(unnamed)'}.`);
    if (attrs.get('id') === id) {
      matches.push({ text: source.slice(opening.lastIndex, end.index), type: attrs.get('type') ?? '' });
    }
    opening.lastIndex = closing.lastIndex;
  }
  required(matches.length === 1, `Expected one script#${id}; found ${matches.length}.`);
  if (type !== undefined) required(matches[0].type === type, `script#${id} must have type="${type}".`);
  return matches[0].text;
}

async function chapters() {
  return chaptersPromise ??= html().then(source => {
    const parsed = JSON.parse(script(source, 'chapters', 'application/json'));
    required(Array.isArray(parsed) && parsed.length > 0, 'chapters must be a nonempty JSON array.');
    return parsed;
  });
}

async function museumPlates() {
  return platesPromise ??= html().then(source => {
    const parsed = JSON.parse(script(source, 'museum-plates', 'application/json'));
    required(Array.isArray(parsed) && parsed.length > 0, 'museum-plates must be a nonempty JSON array.');
    return parsed;
  });
}

function engineGeometry(c) {
  return c.geometry ?? P.E;
}

async function stage() {
  return stagePromise ??= html().then(source => {
    const code = script(source, 'stage-source');
    const functions = runInNewContext(`${code}\n;({stagePose,stageCamOutline,stageFlowTrack,stageCurtainVelocity,stageCurtainTrack,stageTracerResidual});`, {}, {
      filename: 'engine-valve-evolution.html#stage-source', timeout: 2000,
    });
    required(typeof functions.stagePose === 'function' && typeof functions.stageCamOutline === 'function',
      'The executed stage source must expose stagePose and stageCamOutline.');
    return functions;
  });
}

function interpolate(a, b, key, theta) {
  return a[key] + (b[key] - a[key]) * ((theta - a.theta) / (b.theta - a.theta));
}

// Integrate recorded pressure and signed volume, never the solver's work accumulator.
function faceWork(rows, pressure, volume, from = 0, to = CYCLE) {
  let sum = 0;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    const left = Math.max(from, a.theta), right = Math.min(to, b.theta);
    if (right <= left) continue;
    const pa = interpolate(a, b, pressure, left), pb = interpolate(a, b, pressure, right);
    const va = interpolate(a, b, volume, left), vb = interpolate(a, b, volume, right);
    sum += (pa + pb) * 0.5 * (vb - va);
  }
  return sum;
}

function work(rows, from = 0, to = CYCLE) {
  const cap = faceWork(rows, 'P', 'V', from, to);
  return rows[0].Vrod === undefined ? cap : cap + faceWork(rows, 'Prod', 'Vrod', from, to);
}

// Intake is 0..180 degrees; exhaust is 540..720 degrees. Burn TDC is 360 degrees.
function pumpingWork(rows) {
  return work(rows, 0, Math.PI) + work(rows, 3 * Math.PI, CYCLE);
}

function sampleScalar(rows, key, theta) {
  const index = Math.max(0, Math.min(rows.length - 2, Math.floor(theta / RAD)));
  return interpolate(rows[index], rows[index + 1], key, theta);
}

function flowIntegral(rows, key, omega) {
  let sum = 0;
  for (let i = 1; i < rows.length; i++) {
    sum += 0.5 * (rows[i - 1][key] + rows[i][key]) * (rows[i].theta - rows[i - 1].theta) / omega;
  }
  return sum;
}

function reverseFlowMass(rows, key, omega, from = 0, to = CYCLE) {
  let mass = 0;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    const left = Math.max(from, a.theta), right = Math.min(to, b.theta);
    if (right <= left) continue;
    const qa = interpolate(a, b, key, left), qb = interpolate(a, b, key, right);
    const dt = (right - left) / omega;
    if (qa <= 0 && qb <= 0) mass -= (qa + qb) * 0.5 * dt;
    else if (qa < 0) mass += 0.5 * qa * qa / (qb - qa) * dt;
    else if (qb < 0) mass += 0.5 * qb * qb / (qa - qb) * dt;
  }
  return mass;
}

// Intersect positive, linearly sampled physical conditions inside each crank cell.
// Simpson integration also integrates the quadratic flow × burned-fraction product.
function exchangeWindows(result, conditions) {
  const { rows, c } = result, intervals = [];
  let angle = 0, intakeMass = 0, exhaustMass = 0, burnedIntake = 0, burnedExhaust = 0;
  let minPe = Infinity, maxPe = -Infinity;
  const at = (a, b, key, u) => a[key] + (b[key] - a[key]) * u;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    let left = 0, right = 1;
    for (const condition of conditions) {
      const va = condition(a), vb = condition(b);
      required(Number.isFinite(va) && Number.isFinite(vb), 'Flow-window conditions require finite physical samples.');
      if (va <= 0 && vb <= 0) { right = 0; break; }
      if (va <= 0) left = Math.max(left, va / (va - vb));
      if (vb <= 0) right = Math.min(right, va / (va - vb));
    }
    if (right <= left) continue;
    for (const key of ['qi', 'qe', 'residual', 'exhaustResidual', 'exhaustP']) {
      required(Number.isFinite(a[key]) && Number.isFinite(b[key]), `Flow windows require sampled ${key}.`);
    }
    const cell = b.theta - a.theta, span = (right - left) * cell, dt = span / c.omega;
    const start = a.theta + left * cell, end = a.theta + right * cell, middle = (left + right) / 2;
    const qi0 = at(a, b, 'qi', left), qi1 = at(a, b, 'qi', right);
    const qe0 = at(a, b, 'qe', left), qe1 = at(a, b, 'qe', right);
    const di = (qi0 + qi1) * 0.5 * dt, de = (qe0 + qe1) * 0.5 * dt;
    const bi = (Math.max(0, -qi0) * at(a, b, 'residual', left)
      + 4 * Math.max(0, -at(a, b, 'qi', middle)) * at(a, b, 'residual', middle)
      + Math.max(0, -qi1) * at(a, b, 'residual', right)) * dt / 6;
    const be = (Math.max(0, -qe0) * at(a, b, 'exhaustResidual', left)
      + 4 * Math.max(0, -at(a, b, 'qe', middle)) * at(a, b, 'exhaustResidual', middle)
      + Math.max(0, -qe1) * at(a, b, 'exhaustResidual', right)) * dt / 6;
    const p0 = at(a, b, 'exhaustP', left), p1 = at(a, b, 'exhaustP', right);
    let interval = intervals.at(-1);
    if (!interval || Math.abs(interval.to_rad - start) > 1e-10) {
      interval = { from_rad: start, to_rad: start, angle_rad: 0, duration_s: 0,
        intakeMass_kg: 0, exhaustMass_kg: 0, burnedIntakeReversion_kg: 0, burnedExhaustIngress_kg: 0,
        minExhaustP_Pa: Math.min(p0, p1), maxExhaustP_Pa: Math.max(p0, p1) };
      intervals.push(interval);
    }
    interval.to_rad = end; interval.angle_rad += span; interval.duration_s += dt;
    interval.intakeMass_kg += di; interval.exhaustMass_kg += de;
    interval.burnedIntakeReversion_kg += bi; interval.burnedExhaustIngress_kg += be;
    interval.minExhaustP_Pa = Math.min(interval.minExhaustP_Pa, p0, p1);
    interval.maxExhaustP_Pa = Math.max(interval.maxExhaustP_Pa, p0, p1);
    angle += span; intakeMass += di; exhaustMass += de; burnedIntake += bi; burnedExhaust += be;
    minPe = Math.min(minPe, p0, p1); maxPe = Math.max(maxPe, p0, p1);
  }
  return { angle_rad: angle, duration_s: angle / c.omega, intakeMass_kg: intakeMass, exhaustMass_kg: exhaustMass,
    burnedIntakeReversion_kg: burnedIntake, burnedExhaustIngress_kg: burnedExhaust,
    minExhaustP_Pa: intervals.length ? minPe : null, maxExhaustP_Pa: intervals.length ? maxPe : null,
    exhaustBoundaryP_Pa: c.exhaustP, intervals };
}

// A controlled pressure bench isolates train dynamics from the gas-exchange solver.
function trainTrace(c, dt, count, pressure, recordFrom = 0) {
  const state = P.makeTrain(c), rows = [];
  for (let i = 0; i < count; i++) {
    const time = (i + 1) * dt, theta = time * c.omega;
    const s = P.advanceTrain(state, theta, dt, c, pressure(time), 100000, 100000);
    if (i >= recordFrom) rows.push({ theta, hi: s.hi, he: s.he, vi: s.vi, ve: s.ve,
      reaction: s.reaction, force: s.force, gap: s.gap, seatSpeed: s.seatSpeed });
  }
  return rows;
}

function trainBench(overrides, cycles, observe, step = 0.5 * RAD) {
  const c = P.config(overrides), state = P.makeTrain(c);
  const perCycle = Math.round(CYCLE / step), da = CYCLE / perCycle, dt = da / c.omega;
  let last;
  for (let i = 1; i <= cycles * perCycle; i++) {
    const theta = i * da;
    last = P.advanceTrain(state, theta, dt, c, 101325, 101325, 101325);
    if (i > (cycles - 1) * perCycle) observe(last, theta, c, state);
  }
  return { c, state, last };
}

function hotAngle(rows, threshold = HOT_K) {
  let angle = 0;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i], span = b.theta - a.theta;
    if (a.T > threshold && b.T > threshold) angle += span;
    else if ((a.T > threshold) !== (b.T > threshold)) {
      const crossing = (threshold - a.T) / (b.T - a.T);
      angle += span * (a.T > threshold ? crossing : 1 - crossing);
    }
  }
  return angle;
}

function independentClearance(row, c) {
  const g = engineGeometry(c), r = (g.stroke ?? 2 * g.r) / 2;
  const x = r * (1 - Math.cos(row.theta)) + g.rod
    - Math.sqrt(g.rod ** 2 - (r * Math.sin(row.theta)) ** 2);
  // A centerline projection is not a solid-mesh interference proof.
  // Side valves and slide valves are outside the piston sweep.
  const intakeProjection = Math.cos(c.intakeValveAngle ?? 0);
  const exhaustProjection = Math.cos(c.exhaustValveAngle ?? 0);
  const intrusion = c.valvesOverPiston === false || c.kind === 'flathead' || c.kind === 'steam' ? 0
    : Math.max(row.hi * intakeProjection, (row.hi2 ?? row.hi) * intakeProjection,
      row.he * exhaustProjection, (row.he2 ?? row.he) * exhaustProjection);
  return g.deck + x - intrusion;
}

function measuredPeriodicity(result) {
  if (result.active) {
    required(result.resting, 'Cylinder deactivation must retain the actual resting cycle.');
    const active = measuredPeriodicity(result.active), resting = measuredPeriodicity(result.resting);
    return { active, resting, maximum: Math.max(active.maximum, resting.maximum) };
  }
  const { rows, c, metrics } = result, first = rows[0], last = rows.at(-1);
  const endpoints = { mass: rel(last.m, first.m), pressure: rel(last.P, first.P),
    internalEnergy: rel(last.m * last.T, first.m * first.T) };
  if (first.Vrod !== undefined) {
    endpoints.rodMass = rel(last.mrod, first.mrod);
    endpoints.rodPressure = rel(last.Prod, first.Prod);
    endpoints.rodInternalEnergy = rel(last.mrod * last.Trod, first.mrod * first.Trod);
  }
  const cycles = { peakPressure: 0, trappedMass: 0, trappedFresh: 0 };
  const runner = { intakePressure: 0, exhaustPressure: 0, velocity: 0 };
  let previous, current;
  if (c.kind !== 'steam') {
    previous = metrics.previousCycle; current = metrics.currentCycle;
    required(previous && current, 'Actual previous/current cycles must expose peakP, trappedMass and trappedFresh.');
    cycles.peakPressure = rel(current.peakP, previous.peakP);
    cycles.trappedMass = rel(current.trappedMass, previous.trappedMass);
    cycles.trappedFresh = rel(current.trappedFresh, previous.trappedFresh, 1e-12);
  }
  if (c.kind !== 'closed' && c.kind !== 'steam') {
    runner.intakePressure = Math.abs(last.intakeP - first.intakeP) / c.manifoldP;
    runner.exhaustPressure = Math.abs(last.exhaustP - first.exhaustP) / c.exhaustP;
    // The model's runner-velocity periodicity scale is 350 m/s, not current u≈0.
    runner.velocity = Math.max(Math.abs(last.ui - first.ui), Math.abs(last.ue - first.ue)) / 350;
  }
  return { endpoints, cycles, runner, previousCycle: previous, currentCycle: current,
    maximum: Math.max(...Object.values(endpoints), ...Object.values(cycles), ...Object.values(runner)) };
}

function inspectPeriodicity(label, result, allowSteelFloat) {
  const { rows, c, metrics } = result, measured = measuredPeriodicity(result);
  const warnings = warningCodes(result);
  const statusOK = metrics.periodicTolerance === 0.005 && Number.isFinite(metrics.periodicDrift)
    && metrics.periodic === (metrics.periodicDrift < 0.005)
    && metrics.periodicStatus === (metrics.periodic ? 'periodic' : 'unresolved')
    && warnings.includes('unresolved-cycle') === !metrics.periodic
    && (metrics.periodic || metrics.converged === false)
    && Math.abs(metrics.periodicDrift - measured.maximum) < 1e-8;
  const steady = measured.maximum < 0.005 && metrics.periodic === true
    && Math.abs(metrics.massDrift) < 0.005 && Math.abs(metrics.pressureDrift) < 0.005;
  let maxGap = 0, minReaction = Infinity, separatedForce = 0;
  if (allowSteelFloat) {
    for (const row of rows) {
      maxGap = Math.max(maxGap, row.gap);
      minReaction = Math.min(minReaction, row.reaction);
      if (row.gap > 1e-6) separatedForce = Math.max(separatedForce, Math.abs(row.force));
    }
  }
  const physicalException = allowSteelFloat && c.kind === 'standard' && c.spring === 'steel'
    && measured.maximum >= 0.005 && maxGap > 1e-6 && Number.isFinite(maxGap) && minReaction < 0
    && separatedForce < 1e-6 && metrics.periodic === false && metrics.converged === false
    && metrics.periodicStatus === 'unresolved' && warnings.includes('unresolved-cycle');
  const outcome = check(`${label}: honest periodicity disposition`, statusOK && (steady || physicalException),
    { hardware: c.spring, measured, reportedPeriodicDrift: metrics.periodicDrift,
      reportedPeriodic: metrics.periodic, reportedStatus: metrics.periodicStatus, internalConvergence: metrics.converged,
      cycles: metrics.cycles, warningCodes: warnings,
      maximumSeparation_m: allowSteelFloat ? maxGap : null,
      minimumRequiredReaction_N: allowSteelFloat ? minReaction : null,
      maximumAppliedForceWhileSeparated_N: allowSteelFloat ? separatedForce : null },
    allowSteelFloat
      ? 'Either every measured periodic drift is <0.5%, or real tensile reaction/contact release accompanies measured nonperiodicity and an explicit unresolved, non-converged warning. Conservation is checked separately in both cases.'
      : 'All measured endpoint, runner, successive peak-pressure and trapped-charge drifts are <0.5%; periodic status and warning must tell the same truth.');
  outcome.classification = physicalException && statusOK ? 'expected-physical-exception' : steady && statusOK ? 'periodic' : 'failed-periodicity';
  outcome.certifiesSteady = steady && statusOK;
  if (c.kind !== 'steam') {
    const current = metrics.currentCycle;
    const sampledTrapped = sampleScalar(rows, 'm', current.trappedAngle);
    let sampledPeak = -Infinity;
    for (const row of rows) sampledPeak = Math.max(sampledPeak, row.P);
    check(`${label}: independently recorded periodic observables`, current.trappedAngle >= 0 && current.trappedAngle <= CYCLE
      && rel(sampledTrapped, current.trappedMass) < 0.001 && rel(sampledPeak, current.peakP) < 0.01,
    { trappedAngle_rad: current.trappedAngle, reportedTrappedMass_kg: current.trappedMass,
      independentlySampledTrappedMass_kg: sampledTrapped, reportedPeakP_Pa: current.peakP,
      independentlySampledPeakP_Pa: sampledPeak },
    'Current trapped mass agrees with independently sampled rows within 0.1%, and actual cycle peak pressure within 1%, whether periodic or unresolved.');
  }
}

function inspectEnergy(label, result) {
  const balance = result.metrics.energyBalance;
  required(balance && ['deltaU', 'enthalpyIn', 'enthalpyOut', 'heat', 'wall', 'work']
    .every(key => Number.isFinite(balance[key])), 'A finite first-law energy ledger is required.');
  const expectedDelta = balance.enthalpyIn - balance.enthalpyOut + balance.heat - balance.wall - balance.work;
  const scale = Math.max(1, Math.abs(balance.enthalpyIn) + Math.abs(balance.enthalpyOut)
    + Math.abs(balance.heat) + Math.abs(balance.wall) + Math.abs(balance.work));
  const residual = balance.deltaU - expectedDelta, sampledWork = work(result.rows);
  check(`${label}: first-law energy balance`, Math.abs(residual) / scale < 0.005
    && Number.isFinite(result.metrics.energyResidual) && Math.abs(result.metrics.energyResidual) / scale < 0.005
    && rel(sampledWork, balance.work, engineGeometry(result.c).vd * 100000) < 0.01,
  { deltaInternalEnergy_J: balance.deltaU, signedIntakeEnthalpy_J: balance.enthalpyIn,
    signedExhaustEnthalpy_J: balance.enthalpyOut, combustionHeat_J: balance.heat,
    heatToWall_J: balance.wall, boundaryWork_J: balance.work, independentlySampledWork_J: sampledWork,
    independentEnergyResidual_J: residual, reportedEnergyResidual_J: result.metrics.energyResidual,
    relativeEnergyResidual: Math.abs(residual) / scale },
  'Periodic and unresolved states alike obey ΔU=Hin−Hout+Qburn−Qwall−W within 0.5%; independent ∮P dV agrees within 1%.');
}

function inspectCycle(label, result, { nominal = false, allowSteelFloat = false } = {}) {
  const { rows, c, metrics } = result;
  if (c.thermodynamic === false || result.thermodynamic === false) {
    inspectLinkageCycle(label, result);
    return;
  }
  const g = engineGeometry(c), r = (g.stroke ?? 2 * g.r) / 2;
  required(rows.length > 1, `${label}: no recorded cycle.`);
  const requiredRow = ['theta', 'V', 'P', 'T', 'm', 'residual', 'hi', 'he', 'vi', 've',
    'qi', 'qe', 'ui', 'ue', 'burn', 'force', 'gap', 'clearance'];
  const requiredMetric = ['imep', 'pmep', 've', 'peakT', 'peakP', 'hotAngle', 'minClearance',
    'maxSeatSpeed', 'actuatorWork', 'backflow', 'massDrift', 'pressureDrift', 'cycles',
    'manifoldP', 'residual', 'exhaustEnergy'];
  const problems = numericProblems(metrics);
  let maxThetaError = 0, maxVolumeError = 0;
  let minP = Infinity, maxP = -Infinity, minT = Infinity, maxT = -Infinity;
  let minM = Infinity, maxM = -Infinity, minLift = Infinity, maxLift = -Infinity;
  let minClearance = Infinity, rawClearance = Infinity;
  for (const key of requiredMetric) if (!Number.isFinite(metrics[key])) problems.push(`metrics.${key}`);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    for (const key of requiredRow) if (!Number.isFinite(row[key])) problems.push(`rows[${i}].${key}`);
    maxThetaError = Math.max(maxThetaError, Math.abs(row.theta - i * RAD));
    const x = r * (1 - Math.cos(row.theta)) + g.rod
      - Math.sqrt(g.rod ** 2 - (r * Math.sin(row.theta)) ** 2);
    maxVolumeError = Math.max(maxVolumeError, Math.abs(row.V - (g.vc + g.area * x)));
    minP = Math.min(minP, row.P); maxP = Math.max(maxP, row.P);
    minT = Math.min(minT, row.T); maxT = Math.max(maxT, row.T);
    minM = Math.min(minM, row.m); maxM = Math.max(maxM, row.m);
    minLift = Math.min(minLift, row.hi, row.he, row.hi2 ?? row.hi, row.he2 ?? row.he);
    maxLift = Math.max(maxLift, row.hi, row.he, row.hi2 ?? row.hi, row.he2 ?? row.he);
    minClearance = Math.min(minClearance, row.clearance);
    rawClearance = Math.min(rawClearance, independentClearance(row, c));
    if (!(row.residual >= 0 && row.residual <= 1)) problems.push(`rows[${i}].residual range`);
    if (!(row.burn >= 0 && row.burn <= 1)) problems.push(`rows[${i}].burn range`);
    if (!(row.gap >= -1e-12)) problems.push(`rows[${i}].gap range`);
    for (const key of ['coils', 'coilsE']) {
      if (row[key] !== undefined) {
        for (const displacement of row[key]) if (!Number.isFinite(displacement)) problems.push(`rows[${i}].${key}`);
      }
    }
  }
  check(`${label}: finite physical cycle`, problems.length === 0 && minP > 0 && minT > 0 && minM > 0 && minLift >= -1e-12,
    { sampleCount: rows.length, nonfiniteOrRangeErrors: problems.length, firstErrors: problems.slice(0, 6),
      pressure_Pa: { min: minP, max: maxP }, temperature_K: { min: minT, max: maxT },
      mass_kg: { min: minM, max: maxM }, lift_m: { min: minLift, max: maxLift },
      reportedPeakP_Pa: metrics.peakP, reportedPeakT_K: metrics.peakT,
      imep_Pa: metrics.imep, pmep_Pa: metrics.pmep, volumetricEfficiency: metrics.ve },
    'All required state/metric values are finite; P,T,m>0; lift≥0; fractions remain in [0,1].');
  check(`${label}: crank and volume sampling`, rows.length === 721 && maxThetaError < 1e-10 && maxVolumeError < 1e-12,
    { samples: rows.length, firstTheta_rad: rows[0].theta, lastTheta_rad: rows.at(-1).theta,
      maxThetaError_rad: maxThetaError, maxVolumeError_m3: maxVolumeError },
    '721 samples cover exactly 0..4π at one crank degree; V follows the exact slider-crank geometry.');
  if (c.kind !== 'steam') {
    const first = rows[0], last = rows.at(-1);
    let maxMassBalance = 0, missing = 0;
    for (const row of rows) {
      if (!Number.isFinite(row.massIn) || !Number.isFinite(row.massOut)) missing++;
      maxMassBalance = Math.max(maxMassBalance,
        Math.abs((row.m - first.m) - (row.massIn - row.massOut)) / Math.max(first.m, row.m));
    }
    const initialFlux = Math.max(Math.abs(first.massIn), Math.abs(first.massOut));
    check(`${label}: conservative mass ledger`, missing === 0 && initialFlux < 1e-15 && maxMassBalance < 0.001,
      { maxRelativeMassBalanceError: maxMassBalance, missingFluxSamples: missing,
        initialCumulativeFlux_kg: initialFlux, deltaMass_kg: last.m - first.m,
        signedIntake_kg: last.massIn, signedExhaust_kg: last.massOut,
        sampledIntakeIntegral_kg: flowIntegral(rows, 'qi', c.omega),
        sampledExhaustIntegral_kg: flowIntegral(rows, 'qe', c.omega) },
      'At every sample, Δm = integrated signed intake − integrated signed exhaust, with error <0.1%.');
  }
  inspectPeriodicity(label, result, allowSteelFloat);
  inspectEnergy(label, result);
  if (nominal) {
    check(`${label}: positive model piston clearance`, minClearance > 0 && rawClearance > 0 && metrics.minClearance > 0,
      { sampledMinClearance_m: minClearance, independentlyProjectedMinClearance_m: rawClearance,
        reportedMinClearance_m: metrics.minClearance,
        scope: 'Centerline valve projection only; actual swept-mesh interference is checked separately.' },
      'Every shipped nominal preset has strictly positive clearance in its declared SI geometry and valve-axis projection; this is not a solid-mesh or historical-performance certification.');
  }
}

function profile(c, side = 'intake') {
  const samples = new Float64Array(721);
  let maximum = 0, duration = 0;
  for (let i = 0; i <= 720; i++) {
    samples[i] = P.cam(i * RAD, c, side).h;
    maximum = Math.max(maximum, samples[i]);
    if (i < 720 && samples[i] > 1e-6) duration += RAD;
  }
  return { samples, maximum, duration };
}

function profileError(a, b) {
  let maximum = 0;
  for (let i = 0; i < a.samples.length; i++) maximum = Math.max(maximum, Math.abs(a.samples[i] - b.samples[i]));
  return maximum;
}

function risingHalfPhase(c, sampled) {
  const half = sampled.maximum / 2;
  required(half > 0, 'A physical master cam must have positive lift.');
  for (let i = 1; i < sampled.samples.length; i++) {
    if (sampled.samples[i - 1] < half && sampled.samples[i] >= half) {
      let left = (i - 1) * RAD, right = i * RAD;
      for (let n = 0; n < 40; n++) {
        const middle = (left + right) / 2;
        if (P.cam(middle, c).h < half) left = middle;
        else right = middle;
      }
      return (left + right) / 2;
    }
  }
  throw new Error('The physical master cam has no rising half-lift crossing.');
}

function liftPeaks(rows, from = 0, to = Math.PI + 80 * RAD, prominence = 0.0001) {
  let direction = 0, low = 0, high = 0;
  const peaks = [];
  for (const row of rows) {
    if (row.theta < from || row.theta > to) continue;
    if (!direction) { low = row.hi; high = row.hi; direction = 1; }
    if (direction > 0) {
      high = Math.max(high, row.hi);
      if (high - row.hi >= prominence) { if (high - low >= prominence) peaks.push(high); low = row.hi; direction = -1; }
    } else {
      low = Math.min(low, row.hi);
      if (row.hi - low >= prominence) { high = row.hi; direction = 1; }
    }
  }
  return peaks;
}

function flutterTravel(rows) {
  let variation = Math.abs(rows[0].hi - rows.at(-1).hi);
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < rows.length; i++) {
    low = Math.min(low, rows[i].hi);
    high = Math.max(high, rows[i].hi);
    if (i) variation += Math.abs(rows[i].hi - rows[i - 1].hi);
  }
  return { amplitude: Math.max(0, (variation - 2 * (high - low)) / 2), variation, mainExcursion: high - low };
}

function suctionRebounds(result) {
  const { c, rows } = result;
  const area = Math.PI * c.intakeDiameter ** 2 / 4;
  const fullOpenDrop = (c.automaticPreload + c.automaticK * c.automaticStop) / area;
  required(Number.isFinite(fullOpenDrop) && fullOpenDrop > 0, 'Automatic spring and pressure-area constants must be exposed.');
  const rebounds = [];
  let previous, direction = 0, peak, trough;
  for (const row of rows) {
    required(Number.isFinite(row.intakeP), 'Sampled intake runner pressure is required for quasi-static demand.');
    // Only compare rebounds against a continuously full-open force equilibrium.
    // Low-speed inlet-pressure forcing can otherwise masquerade as valve flutter.
    const fullDemand = row.theta <= Math.PI + 40 * RAD && row.intakeP - row.P >= fullOpenDrop;
    if (!fullDemand) { previous = undefined; direction = 0; peak = undefined; trough = undefined; continue; }
    if (previous) {
      const change = row.hi - previous.hi;
      if (direction > 0 && change < -1e-12) {
        if (peak && trough) rebounds.push({ start_rad: peak.theta, trough_rad: trough.theta,
          end_rad: previous.theta, amplitude_m: Math.max(0, Math.min(peak.hi, previous.hi) - trough.hi),
          firstPeak_m: peak.hi, trough_m: trough.hi, secondPeak_m: previous.hi });
        peak = previous;
        trough = previous;
      }
      if (peak && (!trough || row.hi < trough.hi)) trough = row;
      if (Math.abs(change) > 1e-12) direction = Math.sign(change);
    }
    previous = row;
  }
  let amplitude = 0;
  for (const rebound of rebounds) amplitude = Math.max(amplitude, rebound.amplitude_m);
  return { amplitude, rebounds, fullOpenDrop };
}

function checkFinalCharge(label, result) {
  const firstBurn = result.rows.findIndex(row => row.burn > 0);
  required(firstBurn > 0, `${label}: a real preignition state must precede combustion.`);
  const before = result.rows[firstBurn - 1];
  const error = rel(result.metrics.trappedFresh, before.fresh);
  check(`${label}: final trapped fresh charge`, Number.isFinite(before.fresh) && before.fresh > 0 && error < 0.005,
    { reportedTrappedFreshAir_kg: result.metrics.trappedFresh, preignitionFreshAir_kg: before.fresh,
      relativeTrappedFreshError: error, finalClosingAngle_rad: result.metrics.trappedAngle,
      preignitionSampleAngle_rad: before.theta, volumetricEfficiency: result.metrics.ve },
    'Trapped fresh charge agrees with the actual preignition cylinder state within 0.5%, not an earlier bounce or first hydraulic pulse.');
}

function warningCodes(result) {
  required(Array.isArray(result.metrics.warnings), 'metrics.warnings must be an array of stable warning codes.');
  return result.metrics.warnings.map(warning => typeof warning === 'string' ? warning : warning.code);
}

function inspectLinkageCycle(label, result) {
  const { c, rows, metrics, period } = result;
  required(Array.isArray(rows) && rows.length > 1, `${label}: actual linkage coordinates are required.`);
  required(Number.isFinite(period) && period > 0, `${label}: the actual shaft period must be explicit.`);
  const gasFields = ['P', 'T', 'm', 'U', 'qi', 'qe', 'burn', 'heatRelease', 'work', 'imep', 'pmep', 'torque'];
  let nonfinite = numericProblems(metrics).length, gasValues = 0, clockError = 0, minimumVolume = Infinity;
  let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    nonfinite += numericProblems(row).length;
    for (const key of ['theta', 'pistonA', 'pistonB']) if (!Number.isFinite(row[key])) nonfinite++;
    for (const key of gasFields) if (row[key] !== undefined) gasValues++;
    if (row.V !== undefined) minimumVolume = Math.min(minimumVolume, row.V);
    clockError = Math.max(clockError, Math.abs(row.theta - i * period / (rows.length - 1)));
    minA = Math.min(minA, row.pistonA); maxA = Math.max(maxA, row.pistonA);
    minB = Math.min(minB, row.pistonB); maxB = Math.max(maxB, row.pistonB);
  }
  for (const key of gasFields) if (metrics[key] !== undefined) gasValues++;
  const periodicError = Math.max(Math.abs(rows[0].pistonA - rows.at(-1).pistonA),
    Math.abs(rows[0].pistonB - rows.at(-1).pistonB));
  const outcome = check(`${label}: finite, honestly linkage-only recording`, c.thermodynamic === false
    && result.thermodynamic === false && nonfinite === 0 && gasValues === 0 && rows.length === 721
    && clockError < 1e-10 && periodicError < 1e-8 && Math.max(maxA - minA, maxB - minB) > 0.001
    && (minimumVolume === Infinity || minimumVolume > 0),
  { shaftPeriod_rad: period, samples: rows.length, nonfiniteOrMissingCoordinates: nonfinite,
    fabricatedGasObservables: gasValues, maximumClockError_rad: clockError, endpointClosureError_m: periodicError,
    pistonATravel_m: maxA - minA, pistonBTravel_m: maxB - minB,
    minimumGeometricVolume_m3: minimumVolume === Infinity ? null : minimumVolume,
    scope: 'Kinematics only. No pressure, temperature, work, torque or historical performance is certified.' },
  'A declared kinematics-only plate records finite moving physical coordinates over its explicit shaft period; it must not substitute a generic gas-engine trace or fabricated zero-valued thermodynamics.');
  outcome.classification = 'kinematics-only';
  outcome.certifiesHistoricalPerformance = false;
  if (c.plate === 'atkinson-1882') {
    let volumeError = 0, faceError = 0;
    const scratch = {};
    for (const row of rows) {
      const p = P.chargeDifferentialPose(row.theta, scratch);
      faceError = Math.max(faceError, Math.abs(row.pistonA - p.xA), Math.abs(row.pistonB - p.xB));
      volumeError = Math.max(volumeError, Math.abs(row.V - Math.PI * 0.044 ** 2 / 4 * (row.pistonB - row.pistonA)));
    }
    check(`${label}: recorded opposed faces and one-turn chamber volume`, period === TURN && faceError < 1e-10 && volumeError < 1e-12,
      { maximumFaceRecordingError_m: faceError, maximumVolumeEquationError_m3: volumeError, shaftPeriod_rad: period },
      'The chart records the actual opposed linkage faces and chamber volume through one 360° original shaft turn, not a rescaled generic 720° slider-crank.');
  }
}

// Published bore/stroke specifications are independent of the model defaults.
// Rods and compression ratios are included only where the cited specification supports them.
const historicalDimensions = new Map([
  ['daimler-standuhr-1886', { bore: 0.070, stroke: 0.120, cr: 2.6, source: 'Mercedes-Benz 1886 motor-carriage archive specification; rod reconstructed.' }],
  ['ford-model-t-1919', { bore: 0.09525, stroke: 0.10160, source: 'Ford 1919 factory manual, engine specification and cuts 2–3.' }],
  ['buick-model-b-1904', { bore: 0.1143, stroke: 0.127, source: 'Buick factory December 1904 letter: 4½ × 5 inches; same-family layout reconstruction.' }],
  ['peugeot-l76-1912', { bore: 0.110, stroke: 0.200, source: 'The Automobile, 26 September 1912, pp. 607–608; rod and compression ratio reconstructed.' }],
  ['buick-ohv-mechanical', { bore: 0.0809625, stroke: 0.104775, rod: 0.187325, cr: 6.6, source: '1952 Buick Series 40, Synchromesh factory specifications.' }],
  ['buick-ohv-hydraulic', { bore: 0.0809625, stroke: 0.104775, rod: 0.187325, cr: 7.2, source: '1952 Buick Series 40, Dynaflow factory specifications.' }],
  ['mercedes-w196', { bore: 0.076, stroke: 0.0688, cr: 12, source: 'Mercedes-Benz W196 technical data; valve travel is reconstructed.' }],
  ['ducati-125-trialbero', { bore: 0.05525, stroke: 0.052, cr: 10, source: 'Cycle World, December 1966, Ducati History technical specification; not a modern Ducati head.' }],
  ['renault-ef15-pneumatic', { bore: 0.086, stroke: 0.0428, source: 'Renault EF15 Type E specification; rod and compression ratio inferred.' }],
  ['bmw-vanos-1992', { bore: 0.084, stroke: 0.075, cr: 10.5, source: 'BMW M50B25TU technical specification.' }],
  ['b16a-1989', { bore: 0.081, stroke: 0.0774, cr: 10.5, source: 'Honda B16A specification.' }],
  ['vtec-e', { bore: 0.075, stroke: 0.0845, cr: 9.3, source: 'Honda Civic fact book, September 1991, D15B VTEC-E specification.' }],
  ['i-vtec-k20', { bore: 0.086, stroke: 0.086, cr: 11.5, source: 'Honda Integra Type R fact book, July 2001, engine specification.' }],
  ['bmw-n42', { bore: 0.084, stroke: 0.081, cr: 10.2, source: 'BMW N42B18 technical training.' }],
  ['prius-1nz', { bore: 0.075, stroke: 0.0847, cr: 13, source: 'Toyota 1NZ-FXE New Car Features, EG-3.' }],
  ['mazda-kjzem', { bore: 0.0803, stroke: 0.0742, cr: 10, source: 'JSAE Mazda KJ-ZEM specification.' }],
  ['koenigsegg-tfg', { bore: 0.095, stroke: 0.0935, cr: 9.5, source: 'Koenigsegg TFG manufacturer specification.' }],
  ['cadillac-1981', { bore: 0.09652, stroke: 0.103124, cr: 8.2, source: 'Cadillac L62 compiled specification; geometry dimensions are secondary-source data.' }],
  ['gm-afm-2005', { bore: 0.096, stroke: 0.092, cr: 9.9, source: 'GM model-year 2005 LH6 specification.' }],
  ['gm-dfm-2019', { bore: 0.096, stroke: 0.092, cr: 11, source: 'GM L84 factory datasheet, p. 2.' }],
]);

const historicalValveCounts = new Map([
  ['daimler-standuhr-1886', [1, 1]], ['ford-model-t-1919', [1, 1]],
  ['buick-model-b-1904', [1, 1]], ['peugeot-l76-1912', [2, 2]],
  ['buick-ohv-mechanical', [1, 1]], ['buick-ohv-hydraulic', [1, 1]],
  ['mercedes-w196', [1, 1]], ['ducati-125-trialbero', [1, 1]],
  ['renault-ef15-pneumatic', [2, 2]], ['bmw-vanos-1992', [2, 2]],
  ['b16a-1989', [2, 2]], ['vtec-e', [2, 2]], ['i-vtec-k20', [2, 2]],
  ['bmw-n42', [2, 2]], ['prius-1nz', [2, 2]], ['mazda-kjzem', [2, 2]],
  ['koenigsegg-tfg', [2, 2]], ['qoros-qamfree', [2, 2]],
  ['cadillac-1981', [1, 1]], ['gm-afm-2005', [1, 1]], ['gm-dfm-2019', [1, 1]],
]);

function inspectHistoricalIdentity(label, c) {
  const fixture = historicalDimensions.get(c.plate), g = c.geometry;
  if (fixture) {
    const measured = {}, expected = {};
    let matches = true;
    for (const [key, value] of Object.entries(fixture)) {
      if (key === 'source') continue;
      measured[key] = g[key]; expected[key] = value;
      matches &&= Math.abs(g[key] - value) <= Math.max(1e-10, Math.abs(value) * 1e-9);
    }
    check(`${label}: independently specified engine dimensions`, matches,
      { expected, actual: measured, basis: fixture.source },
      'The selected named engine retains the independently specified dimensions and edition; unmeasured rods or normalized compression ratios are not presented as source measurements.');
  }
  const counts = historicalValveCounts.get(c.plate);
  if (counts) {
    check(`${label}: actual inlet and exhaust valve count`, c.intakeValves === counts[0] && c.exhaustValves === counts[1],
      { expectedIntakePerCylinder: counts[0], expectedExhaustPerCylinder: counts[1],
        actualIntakePerCylinder: c.intakeValves, actualExhaustPerCylinder: c.exhaustValves },
      'The gas model uses this hardware’s valve count, not the generic modern four-valve default.');
  }
}

function inspectHistoricalGeometry(entry, result) {
  const { c } = result, g = c.geometry;
  required(g && typeof g === 'object', `${entry.id}: a resolved SI geometry is required.`);
  const fields = ['bore', 'stroke', 'r', 'rod', 'cr', 'area', 'vd', 'vc', 'deck', 'base'];
  required(fields.every(key => Number.isFinite(g[key])), `${entry.id}: geometry fields must be finite.`);
  const r = g.stroke / 2, area = Math.PI * g.bore ** 2 / 4;
  const valid = g.bore > 0 && g.stroke > 0 && g.rod > r && g.cr > 1 && g.deck > 0 && g.base > 0;
  check(`${entry.id}: self-consistent SI cylinder dimensions`, valid
    && Math.abs(g.r - r) < 1e-12 && Math.abs(g.area - area) < 1e-12
    && Math.abs(g.vd - area * g.stroke) < 1e-12 && Math.abs(g.vc - area * g.stroke / (g.cr - 1)) < 1e-12,
  { geometry: g, declaredApproximation: entry.approx,
    scope: 'Configured or reconstructed dimensions; not a measurement of an original specimen.' },
  'Radius is half the stroke, bore determines area and displacement, and compression ratio determines clearance volume; all lengths are metres.');

  const independentX = theta => r * (1 - Math.cos(theta)) + g.rod
    - Math.sqrt(g.rod ** 2 - (r * Math.sin(theta)) ** 2);
  let rodError = 0, crankError = 0, sliderError = 0, volumeError = 0, velocityError = 0, accelerationError = 0, nonfinite = 0;
  const epsilon = 1e-4;
  for (let degree = 0; degree <= 720; degree += 3) {
    const theta = degree * RAD, k = P.kin(theta, c.omega, c), x = independentX(theta);
    nonfinite += numericProblems(k).length;
    crankError = Math.max(crankError, Math.abs(k.pinX - r * Math.sin(theta)), Math.abs(k.pinY - r * Math.cos(theta)));
    rodError = Math.max(rodError, Math.abs(Math.hypot(k.pinX, k.wristY - k.pinY) - g.rod));
    sliderError = Math.max(sliderError, Math.abs(k.x - x), Math.abs(k.wristY + k.x - r - g.rod));
    volumeError = Math.max(volumeError, Math.abs(k.V - g.vc - area * x));
    const before = independentX(theta - epsilon), after = independentX(theta + epsilon);
    velocityError = Math.max(velocityError, Math.abs(k.v / c.omega - (after - before) / (2 * epsilon)));
    accelerationError = Math.max(accelerationError, Math.abs(k.a / c.omega ** 2 - (after - 2 * x + before) / epsilon ** 2));
  }
  check(`${entry.id}: historical cylinder uses its own exact coordinates`, nonfinite === 0 && crankError < 1e-9
    && rodError < 1e-9 && sliderError < 1e-9 && volumeError < 1e-12 && velocityError < 1e-7 && accelerationError < 1e-6,
  { nonfiniteValues: nonfinite, maximumCrankError_m: crankError, maximumRodClosureError_m: rodError,
    maximumSliderError_m: sliderError, maximumVolumeError_m3: volumeError,
    maximumVelocityDerivativeError_m_rad: velocityError, maximumAccelerationDerivativeError_m_rad2: accelerationError,
    derivativeStep_rad: epsilon, scope: 'Numerical cylinder coordinates; actual moving mesh joints are checked separately.' },
  'The configured crank radius, finite rod, slider position, volume and derivatives agree with independently derived coordinates; the generic 86 mm rig is not substituted.');

  inspectHistoricalIdentity(entry.id, c);
}

function inspectRecordedAreas(label, result) {
  const { c, rows } = result;
  required(Number.isInteger(c.intakeValves) && c.intakeValves >= 1 && c.intakeValves <= 2
    && Number.isInteger(c.exhaustValves) && c.exhaustValves >= 1 && c.exhaustValves <= 2,
  'Named poppet hardware must expose its physical per-cylinder valve counts.');
  const cd = c.dischargeCoefficient ?? 0.7;
  const curtain = (diameter, lift) => Math.min(Math.PI * diameter * lift, 0.88 * Math.PI * diameter ** 2 / 4);
  let maximumError = 0, problems = 0, maximumIntake = 0, maximumExhaust = 0;
  for (const row of rows) {
    if (c.intakeValves === 2 && !Number.isFinite(row.hi2)) problems++;
    if (c.exhaustValves === 2 && !Number.isFinite(row.he2)) problems++;
    const ai = cd * (curtain(c.intakeDiameter, row.hi)
      + (c.intakeValves === 2 ? curtain(c.intakeDiameter, row.hi2) : 0));
    const ae = cd * (curtain(c.exhaustDiameter, row.he)
      + (c.exhaustValves === 2 ? curtain(c.exhaustDiameter, row.he2) : 0));
    if (!Number.isFinite(row.effectiveIntakeArea) || !Number.isFinite(row.effectiveExhaustArea)) problems++;
    maximumError = Math.max(maximumError, Math.abs(row.effectiveIntakeArea - ai), Math.abs(row.effectiveExhaustArea - ae));
    maximumIntake = Math.max(maximumIntake, ai); maximumExhaust = Math.max(maximumExhaust, ae);
  }
  check(`${label}: gas areas sum the actual individual valve curtains`, problems === 0 && maximumError < 1e-12,
    { missingOrNonfiniteObservables: problems, maximumAreaError_m2: maximumError,
      maximumIntakeArea_m2: maximumIntake, maximumExhaustArea_m2: maximumExhaust,
      intakeValves: c.intakeValves, exhaustValves: c.exhaustValves, dischargeCoefficient: cd },
    'Every recorded gas-exchange area is Cd·Σmin(πDh,0.88πD²/4), using each actual valve lift separately; a nearly closed VTEC-E secondary inlet is not a full second curtain.');
}

function inspectPerformanceVtec(entry) {
  const profiles = {};
  for (const lobe of ['mild', 'high']) {
    const c = P.config({ ...entry.config, omega: rpm(1800), load: 1, lobe });
    profiles[lobe] = { intake: profile(c), exhaust: profile(c, 'exhaust') };
  }
  let automaticError = 0;
  for (const [speed, load, expected] of [[1800, 1, 'mild'], [7600, 0.15, 'mild'], [7600, 1, 'high']]) {
    const c = P.config({ ...entry.config, omega: rpm(speed), load, lobe: 'auto' });
    for (const side of ['intake', 'exhaust']) {
      automaticError = Math.max(automaticError, profileError(profile(c, side), profile(P.config({ ...c, lobe: expected }), side)));
    }
  }
  const measured = {};
  for (const lobe of ['mild', 'high']) {
    let intake = 0, exhaust = 0;
    trainBench({ ...entry.config, omega: rpm(1800), load: 1, lobe, lash: 0 }, 3, row => {
      intake = Math.max(intake, row.hi); exhaust = Math.max(exhaust, row.he);
    }, 0.25 * RAD);
    measured[lobe] = { intake, exhaust };
  }
  const mild = profiles.mild, high = profiles.high;
  check(`${entry.id}: performance VTEC switches both valve trains`, automaticError < 1e-10
    && high.intake.maximum > mild.intake.maximum && high.exhaust.maximum > mild.exhaust.maximum
    && high.intake.duration > mild.intake.duration && high.exhaust.duration > mild.exhaust.duration
    && measured.high.intake > measured.mild.intake && measured.high.exhaust > measured.mild.exhaust,
  { automaticProfileError_m: automaticError, nominalMild: { intake_m: mild.intake.maximum, exhaust_m: mild.exhaust.maximum,
    intakeDuration_rad: mild.intake.duration, exhaustDuration_rad: mild.exhaust.duration },
    nominalHigh: { intake_m: high.intake.maximum, exhaust_m: high.exhaust.maximum,
      intakeDuration_rad: high.intake.duration, exhaustDuration_rad: high.exhaust.duration },
    actualPressureBenchPeakLift_m: measured, benchRPM: 1800,
    scope: 'Historical switching architecture with reconstructed smooth cam cards, not an OEM power prediction.' },
  'B16A/Type R performance VTEC changes intake AND exhaust lift/duration; low speed or low load stays mild, and real pressure-bench exhaust travel changes after locking.');
}

function inspectEconomyVtec(entry) {
  const measured = {};
  for (const lobe of ['mild', 'high']) {
    let primary = 0, secondary = 0, exhaust = 0, missing = 0;
    trainBench({ ...entry.config, omega: rpm(1500), load: 1, lobe, lash: 0 }, 3, row => {
      if (!Number.isFinite(row.hi2)) missing++;
      primary = Math.max(primary, row.hi); secondary = Math.max(secondary, row.hi2);
      exhaust = Math.max(exhaust, row.he);
    }, 0.25 * RAD);
    measured[lobe] = { primary, secondary, exhaust, missing };
  }
  const low = P.config({ ...entry.config, lobe: 'mild' }), high = P.config({ ...entry.config, lobe: 'high' });
  const primaryError = profileError(profile(low), profile(high));
  const exhaustError = profileError(profile(low, 'exhaust'), profile(high, 'exhaust'));
  const a = measured.mild, b = measured.high;
  check(`${entry.id}: VTEC-E is asymmetric economy intake, not performance VTEC`, a.missing === 0 && b.missing === 0
    && a.primary > 0.003 && a.secondary < 0.0005 && a.primary > 10 * a.secondary
    && b.secondary > 0.003 && Math.abs(b.primary - b.secondary) < 1e-6
    && primaryError < 1e-10 && exhaustError < 1e-10 && Math.abs(a.exhaust - b.exhaust) < 1e-6,
  { unlockedPeakLift_m: a, lockedPeakLift_m: b, primaryProfileChange_m: primaryError,
    exhaustProfileChange_m: exhaustError, benchRPM: 1500 },
  'Unlocked VTEC-E has a normal primary inlet and nearly closed secondary; locking makes both normal. The primary and exhaust profiles do not become performance high lobes.');
  for (const [lobe, speed] of [['mild', 1500], ['high', 3500]]) {
    const result = sim({ ...entry.config, lobe, omega: rpm(speed) });
    inspectRecordedAreas(`${entry.id} ${lobe}`, result);
    let maximumDifference = 0, maximumSecondArea = 0;
    for (const row of result.rows) {
      const cd = result.c.dischargeCoefficient ?? 0.7, d = result.c.intakeDiameter;
      const first = Math.min(Math.PI * d * row.hi, 0.88 * Math.PI * d * d / 4);
      maximumDifference = Math.max(maximumDifference, Math.abs(row.hi - row.hi2));
      maximumSecondArea = Math.max(maximumSecondArea, row.effectiveIntakeArea - cd * first);
    }
    check(`${entry.id} ${lobe}: second intake participates in the gas solve`, Number.isFinite(maximumSecondArea)
      && (lobe === 'mild' ? maximumDifference > 0.003 && maximumSecondArea >= -1e-15
        : maximumDifference < 1e-6 && maximumSecondArea > 0),
    { maximumIndividualLiftDifference_m: maximumDifference, maximumEffectiveSecondaryArea_m2: maximumSecondArea,
      integratedFreshCharge_kg: result.metrics.trappedFresh, volumetricEfficiency: result.metrics.ve },
    'The recorded physical second valve, rather than a duplicated display-only valve, contributes its own actual effective area in both modes.');
  }
}

function inspectHistoricalV8(entry) {
  const cadillac = entry.config.plate === 'cadillac-1981';
  const order = cadillac ? [1, 5, 6, 3, 4, 2, 7, 8] : [1, 8, 7, 2, 6, 5, 4, 3];
  const modes = cadillac ? ['all', 'six', 'half'] : entry.config.plate === 'gm-dfm-2019' ? ['all', 'dynamic'] : ['all', 'half'];
  for (const firing of modes) {
    const overrides = { ...entry.config, firing };
    if (firing === 'dynamic') { overrides.load = 0.39; overrides.firingFraction = 0.39; }
    const result = sim(overrides), { c, metrics } = result;
    const rest = firing === 'half' ? [1, 4, 6, 7] : firing === 'six' ? [1, 4] : [];
    const fraction = firing === 'dynamic' ? 25 / 64 : (8 - rest.length) / 8;
    const expected = opportunity => firing === 'dynamic'
      ? Math.floor((opportunity + 1) * 25 / 64) > Math.floor(opportunity * 25 / 64)
      : !rest.includes(order[((opportunity % 8) + 8) % 8]);
    let scheduleOK = true, fired = 0;
    for (let i = -8; i < 128; i++) {
      scheduleOK &&= P.fires(c, i) === expected(i);
      if (i >= 0 && i < 64) fired += Number(P.fires(c, i));
    }
    required(Array.isArray(result.events) && result.events.length === 8, 'Named V8 must expose all eight actual firing events.');
    required(Array.isArray(result.firingSchedule) && result.firingSchedule.length === 64, 'Named V8 must expose its contiguous 64-opportunity schedule.');
    const eventsOK = result.events.every((event, i) => event.cylinder === order[i] && event.opportunity === i
      && Math.abs(event.theta - i * Math.PI / 2) < 1e-10 && event.active === expected(i));
    const extendedOK = result.firingSchedule.every((event, i) => event.cylinder === order[i % 8]
      && event.opportunity === i && event.cycle === Math.floor(i / 8)
      && Math.abs(event.theta - i % 8 * Math.PI / 2) < 1e-10 && event.active === expected(i));
    check(`${entry.id} ${firing}: OEM firing order and real active cylinders`, scheduleOK && eventsOK && extendedOK
      && fired === fraction * 64 && metrics.fraction === fraction && c.intakeValves === 1 && c.exhaustValves === 1,
    { expectedFiringOrder: order, actualEvents: result.events, expectedRestingCylinders: rest,
      expectedActiveCylinders: firing === 'dynamic' ? null : order.filter(cylinder => !rest.includes(cylinder)).sort((a, b) => a - b),
      expectedFraction: fraction, reportedFraction: metrics.fraction, firedPer64Opportunities: fired,
      negativeAndExtendedOpportunitiesCorrect: scheduleOK, contiguousScheduleCorrect: extendedOK },
    'Cadillac L62 uses its own 1-5-6-3-4-2-7-8 order; GM LH6/L84 use 1-8-7-2-6-5-4-3. Six-cylinder Cadillac rests 1/4; fixed four-cylinder operation rests 1/4/6/7, not arbitrary even firing opportunities.');
    required(result.active?.rows && result.resting?.rows, 'Actual active and sealed resting states are required.');
    const rows = result.resting.rows, initialMass = rows[0].m;
    let lift = 0, flow = 0, massError = 0;
    for (const row of rows) {
      lift = Math.max(lift, Math.abs(row.hi), Math.abs(row.he), Math.abs(row.hi2 ?? 0), Math.abs(row.he2 ?? 0));
      flow = Math.max(flow, Math.abs(row.qi), Math.abs(row.qe));
      massError = Math.max(massError, rel(row.m, initialMass));
    }
    const activeWork = work(result.active.rows), restingWork = work(rows);
    const meanWork = fraction * activeWork + (1 - fraction) * restingWork;
    const torque = 8 * meanWork / CYCLE, imep = meanWork / engineGeometry(c).vd;
    check(`${entry.id} ${firing}: sealed rest and weighted physical V8 output`, lift === 0 && flow === 0 && massError < 0.001
      && rel(metrics.torque, torque, 1) < 0.01 && rel(metrics.imep, imep, 1000) < 0.01,
    { maximumRestingLift_m: lift, maximumRestingFlow_kg_s: flow, maximumRestingMassDrift: massError,
      independentlyIntegratedActiveWork_J: activeWork, independentlyIntegratedRestingWork_J: restingWork,
      independentlyWeightedIMEP_Pa: imep, reportedIMEP_Pa: metrics.imep,
      independentlyWeightedTorque_Nm: torque, reportedTorque_Nm: metrics.torque,
      scope: 'Indicated model output only; not OEM brake torque or certified fuel economy.' },
    'All resting-cylinder valves seal, trapped mass is conserved, and reported total indicated torque/IMEP agree with independently integrated active/resting work within 1%.');
  }
}

function inspectHistoricalPhaser(entry) {
  const windows = {
    'alfa-1980': [-20, 0, 0, 0, true], 'bmw-vanos-1992': [-25, 0, 0, 0, true],
    'toyota-vvti': [-40, 0, 0, 0, false], 'dual-vane': [-50, 0, 0, 40, false],
    'i-vtec-k20': [-50, 0, 0, 0, false],
  };
  const limits = windows[entry.config.plate];
  if (!limits) return;
  const [imin, imax, emin, emax, twoPosition] = limits.map((value, i) => i < 4 ? value * RAD : value);
  let error = 0, stopsOK = true;
  for (const f of [-1, 0.2, 0.8, 2]) {
    const intake = imin + f * (imax - imin), exhaust = emin + f * (emax - emin);
    const c = P.config({ ...entry.config, intakePhase: intake, exhaustPhase: exhaust });
    const expectedI = twoPosition ? (f < 0.5 ? imin : imax) : Math.max(imin, Math.min(imax, intake));
    const expectedE = Math.max(emin, Math.min(emax, exhaust));
    error = Math.max(error, Math.abs(c.intakePhase - expectedI), Math.abs(c.exhaustPhase - expectedE));
    stopsOK &&= c.phaserTwoPosition === twoPosition && Math.abs(c.phaserIntakeMin - imin) < 1e-12
      && Math.abs(c.phaserIntakeMax - imax) < 1e-12 && Math.abs(c.phaserExhaustMin - emin) < 1e-12
      && Math.abs(c.phaserExhaustMax - emax) < 1e-12;
  }
  check(`${entry.id}: historical phaser travel and operating mode`, stopsOK && error < 1e-12,
    { intakeStops_crankDegrees: [limits[0], limits[1]], exhaustStops_crankDegrees: [limits[2], limits[3]],
      twoPosition, maximumStoppedCommandError_rad: error,
      scope: entry.config.plate === 'dual-vane' ? 'Toyota 2AR-FE OEM intake/exhaust crank-angle ranges.' : 'Named hardware travel in crank degrees.' },
    'Two-position Alfa/BMW units stop at their two physical positions; continuous units retain intermediate commands. Crank-angle travel is not accidentally halved as cam-angle travel.');
  const transient = P.controlTransient({ ...entry.config, intakePhase: imin, exhaustPhase: emin },
    { intakePhase: imax + 10 * RAD, exhaustPhase: emax + 10 * RAD }, { duration: 0.35, dt: 0.0005 });
  let boundError = 0, rate = 0;
  for (let i = 0; i < transient.rows.length; i++) {
    const row = transient.rows[i];
    boundError = Math.max(boundError, imin - row.intakePhase, row.intakePhase - imax,
      emin - row.exhaustPhase, row.exhaustPhase - emax);
    if (i) {
      const previous = transient.rows[i - 1], dt = row.time - previous.time;
      rate = Math.max(rate, Math.abs(row.intakePhase - previous.intakePhase) / dt,
        Math.abs(row.exhaustPhase - previous.exhaustPhase) / dt);
    }
  }
  const last = transient.rows.at(-1), limit = transient.c.phaserFlowMax / transient.c.phaserDisplacement;
  check(`${entry.id}: actual moving phaser cannot cross a physical stop`, boundError < 1e-10
    && rate <= limit + 1e-8 && Math.abs(last.intakePhase - imax) < RAD && Math.abs(last.exhaustPhase - emax) < RAD,
  { maximumActualStopViolation_rad: boundError, maximumActualPhaseRate_rad_s: rate,
    hydraulicRateLimit_rad_s: limit, finalIntakePhase_rad: last.intakePhase, finalExhaustPhase_rad: last.exhaustPhase,
    commandedBeyondStops_rad: [imax + 10 * RAD, emax + 10 * RAD] },
  'A deliberately out-of-range command is stopped in the actual recorded shaft state, not only in the config or display; motion still obeys finite hydraulic flow.');
}

function inspectDifferentialCoordinates() {
  required(typeof P.chargeDifferentialPose === 'function' && typeof P.chargeDifferentialTable === 'function',
    'The shipped physics module must expose the actual Atkinson differential linkage.');
  const scratch = {}, before = {}, after = {}, epsilon = 1e-5;
  let lengthError = 0, beamError = 0, faceError = 0, volumeError = 0, derivativeError = 0, nonfinite = 0, minimumGap = Infinity;
  for (let degree = 0; degree <= 360; degree++) {
    const theta = degree * RAD, p = P.chargeDifferentialPose(theta, scratch);
    const a = P.chargeDifferentialPose(theta - epsilon, before), b = P.chargeDifferentialPose(theta + epsilon, after);
    nonfinite += numericProblems(p).length;
    lengthError = Math.max(lengthError, Math.abs(Math.hypot(p.crankX, p.crankY - 0.195) - 0.040));
    for (const [side, suffix] of [[-1, 'A'], [1, 'B']]) {
      const px = side * 0.055, py = 0.100;
      const ux = p[`upper${suffix}X`] - px, uy = p[`upper${suffix}Y`] - py;
      const lx = p[`lower${suffix}X`] - px, ly = p[`lower${suffix}Y`] - py;
      lengthError = Math.max(lengthError, Math.abs(Math.hypot(ux, uy) - 0.105), Math.abs(Math.hypot(lx, ly) - 0.095),
        Math.abs(Math.hypot(p[`upper${suffix}X`] - p.crankX, p[`upper${suffix}Y`] - p.crankY) - 0.060),
        Math.abs(Math.hypot(p[`lower${suffix}X`] - p[`wrist${suffix}X`], p[`lower${suffix}Y`] - 0.010) - 0.045));
      beamError = Math.max(beamError, Math.abs((ux * lx + uy * ly) / (0.105 * 0.095) + Math.cos(Math.PI / 9)),
        Math.abs((ux * ly - uy * lx) / (0.105 * 0.095) + Math.sin(side * Math.PI / 9)));
    }
    faceError = Math.max(faceError, Math.abs(p.xA - p.wristAX - 0.035), Math.abs(p.xB - p.wristBX + 0.035));
    volumeError = Math.max(volumeError, Math.abs(p.V - Math.PI * 0.044 ** 2 / 4 * (p.xB - p.xA)));
    derivativeError = Math.max(derivativeError, Math.abs(p.dxA - (b.xA - a.xA) / (2 * epsilon)),
      Math.abs(p.dxB - (b.xB - a.xB) / (2 * epsilon)),
      Math.abs(p.dV - (b.V - a.V) / (2 * epsilon)));
    minimumGap = Math.min(minimumGap, p.xB - p.xA);
  }
  const table = P.chargeDifferentialTable(720), maxima = table.events.filter(event => event.type === 'maximum');
  const minima = table.events.filter(event => event.type === 'minimum');
  const lowV = minima.length ? Math.min(...minima.map(event => event.V)) : NaN;
  const shortStroke = maxima.length ? Math.min(...maxima.map(event => event.V)) - lowV : NaN;
  const longStroke = maxima.length ? Math.max(...maxima.map(event => event.V)) - lowV : NaN;
  const ratio = longStroke / shortStroke;
  check('Atkinson 1882: actual opposed-piston closed linkages', nonfinite === 0 && lengthError < 1e-9
    && beamError < 1e-9 && faceError < 1e-10 && volumeError < 1e-12 && derivativeError < 1e-8 && minimumGap > 0,
  { maximumRigidLengthError_m: lengthError, maximumRigidBeamAngleResidual: beamError,
    maximumInnerFaceError_m: faceError, maximumVolumeError_m3: volumeError,
    maximumAnalyticDerivativeError: derivativeError, minimumInnerFaceGap_m: minimumGap,
    nonfiniteValues: nonfinite, scope: 'US336505 topology with dimensioned source-proportioned reconstruction, not measured historical dimensions.' },
  'The shipped linkage closes both 60 mm short rods, both 45 mm piston rods and both rigid bent beams about their actual fixed pivots; chamber volume comes from the two opposed faces, not a surrogate slider-crank or sinusoid.');
  check('Atkinson 1882: four unequal strokes in one original shaft revolution', table.period === TURN
    && table.thermodynamic === false && table.events.length === 4 && maxima.length === 2 && minima.length === 2
    && table.events.every(event => Number.isFinite(event.dV) && Math.abs(event.dV) < 1e-10)
    && ratio > 2.5 && ratio < 3.2,
  { originalShaftPeriod_rad: table.period, volumeExtrema: table.events.map(event => ({ theta_rad: event.theta, V_m3: event.V, type: event.type })),
    shortSweptVolume_m3: shortStroke, longSweptVolume_m3: longStroke, reconstructedSweptVolumeRatio: ratio,
    scope: 'Geometric stroke ratio only; no compression/expansion efficiency or gas output is claimed.' },
  'The actual volume derivative has four turning points per 360° original shaft turn and a genuinely larger long stroke; the approximately 2.83 ratio belongs to this reconstruction, not an OEM or measured Atkinson specimen.');
}

function inspectTorazzaCoordinates() {
  required(typeof P.torazzaPose === 'function' && typeof P.torazzaProfile === 'function',
    'The shipped physics must expose the Fiat patent four-bar and contact curve.');
  const scratch = {}, minus = {}, plus = {}, profileBefore = {}, profileAfter = {};
  const axisX = Math.sin(28 * RAD), axisY = Math.cos(28 * RAD), tipY = -Math.sqrt(0.070 ** 2 - 0.038 ** 2);
  let lengthError = 0, tipError = 0, tangentError = 0, derivativeError = 0, shaftError = 0, pivotDrift = 0, nonfinite = 0;
  const peaks = [], epsilon = 1e-4;
  for (const control of [0, 0.5, 1]) {
    let maximum = 0;
    const pivotX = 0.050 * Math.cos(2.74 - 0.32 * control), pivotY = 0.050 * Math.sin(2.74 - 0.32 * control);
    for (let degree = 0; degree <= 720; degree += 2) {
      const theta = degree * RAD, p = P.torazzaPose(theta, control, scratch);
      nonfinite += numericProblems(p).length;
      lengthError = Math.max(lengthError, Math.abs(Math.hypot(p.eccentricX - 0.040, p.eccentricY + 0.020) - 0.015),
        Math.abs(Math.hypot(p.pinX - p.eccentricX, p.pinY - p.eccentricY) - 0.043),
        Math.abs(Math.hypot(p.pinX, p.pinY) - 0.024), Math.abs(Math.hypot(p.pivotX, p.pivotY) - 0.050),
        Math.abs(Math.hypot(p.tipX - p.shoeX, p.tipY - p.shoeY) - 0.070));
      tipError = Math.max(tipError, Math.abs(p.tipX - 0.038 + axisX * p.h), Math.abs(p.tipY - tipY + axisY * p.h));
      pivotDrift = Math.max(pivotDrift, Math.abs(p.pivotX - pivotX), Math.abs(p.pivotY - pivotY));
      const normal = p.supportAngle + Math.acos(0.028 / 0.050) + p.followerDeflection;
      const normalX = Math.cos(normal), normalY = Math.sin(normal);
      tangentError = Math.max(tangentError, Math.abs((p.pivotX - p.contactX) * normalX + (p.pivotY - p.contactY) * normalY));
      const a = P.torazzaProfile(normal - p.rockerAngle - epsilon, profileBefore);
      const b = P.torazzaProfile(normal - p.rockerAngle + epsilon, profileAfter);
      const dx = (b.x - a.x) / (2 * epsilon), dy = (b.y - a.y) / (2 * epsilon);
      const tangentX = dx * Math.cos(p.rockerAngle) - dy * Math.sin(p.rockerAngle);
      const tangentY = dx * Math.sin(p.rockerAngle) + dy * Math.cos(p.rockerAngle);
      tangentError = Math.max(tangentError, Math.abs(tangentX * normalX + tangentY * normalY));
      const before = P.torazzaPose(theta - epsilon, control, minus), after = P.torazzaPose(theta + epsilon, control, plus);
      derivativeError = Math.max(derivativeError, Math.abs(p.d1 - (after.h - before.h) / (2 * epsilon)));
      const other = P.torazzaPose(theta, control === 0 ? 1 : 0, minus);
      shaftError = Math.max(shaftError, Math.abs(other.driveAngle - p.driveAngle));
      maximum = Math.max(maximum, p.h);
    }
    peaks.push(maximum);
  }
  check('Fiat 1969 patent: four-bar, tangent follower and real variable fulcrum', nonfinite === 0 && lengthError < 1e-9
    && tipError < 1e-9 && tangentError < 1e-7 && derivativeError < 2e-6 && shaftError < 1e-12 && pivotDrift < 1e-12
    && Math.max(...peaks) - Math.min(...peaks) > 0.0001,
  { maximumLinkLengthError_m: lengthError, maximumStemAxisError_m: tipError, maximumTangentResidual_m: tangentError,
    maximumLiftDerivativeError_m_rad: derivativeError, maximumControlInducedShaftPhaseError_rad: shaftError,
    maximumSteadyFulcrumDrift_m: pivotDrift, peakLiftByControl_m: peaks, nonfiniteValues: nonfinite,
    scope: 'US3641988A source-proportioned linkage reconstruction; dimensions and cam curve are not measured Fiat parts.' },
  'The actual eccentric/rod/rocker closes, the follower is tangent to the oscillating profile, and the 70 mm shoe meets the inclined valve axis. Control moves the fixed fulcrum and changes actual output, not the input shaft phase.');
}

function recordedSteamCutoff(result, rodSide) {
  const port = rodSide ? 'steamInletRod' : 'steamInlet';
  const volume = rodSide ? 'Vrod' : 'V';
  const g = result.c.geometry, area = Math.PI * g.bore ** 2 / 4
    - (rodSide ? Math.PI * g.rodDiameter ** 2 / 4 : 0);
  const start = rodSide ? Math.PI : 0, end = start + Math.PI;
  let opened = false;
  for (const row of result.rows) {
    if (row.theta < start - 1e-10 || row.theta > end + 1e-10) continue;
    if (row[port] > 1e-12) opened = true;
    else if (opened) return (row[volume] / area - g.endClearance) / g.stroke;
  }
  return NaN;
}

function inspectSteamCycle(label, result) {
  const { c, rows, metrics } = result, g = c.geometry;
  const area = Math.PI * g.bore ** 2 / 4, annulus = area - Math.PI * g.rodDiameter ** 2 / 4;
  required(annulus > 0 && annulus < area, 'A real piston rod must reduce the second steam face area.');
  const first = rows[0], initialMass = first.m + first.mrod, gamma = c.steamGamma ?? 1.3;
  let problems = 0, volumeError = 0, massError = 0, equationError = 0, forceError = 0, admittedDecrease = 0;
  let previousAdmission = first.admittedMass, maximumInlet = 0, maximumRodInlet = 0;
  let sampledPeakP = 0, sampledPeakT = 0;
  for (const row of rows) {
    for (const key of ['Vrod', 'Prod', 'Trod', 'Urod', 'mrod', 'qiRod', 'qeRod', 'uiRod', 'ueRod',
      'steamInletRod', 'steamExhaustRod', 'workLeft', 'workRight', 'massIn', 'massOut', 'admittedMass']) {
      if (!Number.isFinite(row[key])) problems++;
    }
    if (!(row.Vrod > 0 && row.Prod > 0 && row.Trod > 0 && row.mrod > 0)) problems++;
    volumeError = Math.max(volumeError, Math.abs((row.V - first.V) / area + (row.Vrod - first.Vrod) / annulus));
    massError = Math.max(massError, Math.abs(row.m + row.mrod - initialMass - row.massIn + row.massOut) / initialMass);
    equationError = Math.max(equationError, rel(row.P * row.V, row.m * 461.5 * row.T),
      rel(row.Prod * row.Vrod, row.mrod * 461.5 * row.Trod), rel(row.U, row.P * row.V / (gamma - 1)),
      rel(row.Urod, row.Prod * row.Vrod / (gamma - 1)));
    const force = area * row.P - annulus * row.Prod - (area - annulus) * c.ambientP;
    forceError = Math.max(forceError, Math.abs(row.force - force));
    maximumInlet = Math.max(maximumInlet, row.qi); maximumRodInlet = Math.max(maximumRodInlet, row.qiRod);
    admittedDecrease = Math.max(admittedDecrease, previousAdmission - row.admittedMass);
    previousAdmission = row.admittedMass;
    sampledPeakP = Math.max(sampledPeakP, row.P, row.Prod); sampledPeakT = Math.max(sampledPeakT, row.T, row.Trod);
  }
  const left = faceWork(rows, 'P', 'V'), right = faceWork(rows, 'Prod', 'Vrod'), total = left + right;
  const swept = 2 * g.stroke * (area + annulus), independentMEP = total / swept;
  const leftCutoff = recordedSteamCutoff(result, false), rightCutoff = recordedSteamCutoff(result, true);
  check(`${label}: real double-acting steam chambers and admission`, problems === 0 && volumeError < 1e-9
    && equationError < 1e-9 && massError < 1e-8 && forceError < 1e-5 && admittedDecrease < 1e-14
    && maximumInlet > 0 && maximumRodInlet > 0 && metrics.admittedMass > 0,
  { nonfiniteOrNonphysicalRodStates: problems, capArea_m2: area, rodAnnulusArea_m2: annulus,
    maximumOpposedVolumeTravelError_m: volumeError, maximumIdealVapourEquationError: equationError,
    maximumCombinedMassLedgerError: massError, reportedCombinedMassResidual_kg: metrics.massResidual,
    maximumPistonForceError_N: forceError, maximumAdmissionDecrease_kg: admittedDecrease,
    maximumCapAdmission_kg_s: maximumInlet, maximumRodAdmission_kg_s: maximumRodInlet,
    admittedMass_kg_per720deg: metrics.admittedMass },
  'Both piston faces have positive finite vapour states, opposite signed volume motion and real positive admission; the rod face uses annular area. Combined mass and both ideal-vapour/energy equations are independently conserved.');
  check(`${label}: requested admission is physically reachable`, metrics.cutoffReachable === true
    && Math.abs(metrics.cutoffActualLeft - c.cutoff) < 1e-6,
  { requestedPistonTravelCutoff: c.cutoff, actualCapCutoff: metrics.cutoffActualLeft,
    actualRodCutoff: metrics.cutoffActualRight, declaredReachable: metrics.cutoffReachable },
  'The shipped operating point and tested cutoff sweep are reachable by the finite valve gear; the requested cap-end cutoff is attained, while unequal rod-end timing is reported separately.');
  check(`${label}: two-face indicator work and honest cutoff`, left > 0 && right > 0 && total > 0
    && rel(metrics.workLeft, left) < 0.01 && rel(metrics.workRight, right) < 0.01
    && rel(metrics.work, total) < 0.01 && rel(metrics.mep, independentMEP) < 0.01
    && rel(metrics.specificWork, total / metrics.admittedMass) < 0.01
    && Math.abs(metrics.cutoffActualLeft - leftCutoff) < 0.012 && Math.abs(metrics.cutoffActualRight - rightCutoff) < 0.012
    && rel(metrics.peakP, sampledPeakP) < 0.01 && rel(metrics.peakT, sampledPeakT) < 0.01,
  { integratedCapWork_J: left, integratedRodWork_J: right, integratedTotalWork_J: total,
    reportedTotalWork_J: metrics.work, totalSweptVolume_per720deg_m3: swept,
    independentlyIntegratedMEP_Pa: independentMEP, reportedMEP_Pa: metrics.mep,
    independentlySpecificWork_J_kg: total / metrics.admittedMass,
    requestedCutoff: c.cutoff, sampledCapCutoff: leftCutoff, sampledRodCutoff: rightCutoff,
    reportedCapCutoff: metrics.cutoffActualLeft, reportedRodCutoff: metrics.cutoffActualRight,
    scope: 'Two ideal vapour control volumes with zero open-port pressure loss; no wet-steam condensation or measured historical output.' },
  'Work is ∮P dV + ∮Prod dVrod, with positive work on each face. MEP uses both swept faces over both revolutions; cutoff is actual piston travel when each real admission port closes, not crank fraction.');
}

function inspectSteamLinkageCoordinates() {
  required(typeof P.originsSteamSetup === 'function' && typeof P.originsSteamPose === 'function',
    'The shipped physics must expose the actual finite Stephenson linkage.');
  const setup = P.originsSteamSetup({ plate: 'stephenson', cutoff: 0.35, omega: rpm(180),
    geometry: { bore: 0.086, stroke: 0.086, rod: 0.143 } });
  const p = {};
  let lengthError = 0, guideError = 0, rockerError = 0, nonfinite = 0, minimumPiston = Infinity, maximumPiston = -Infinity;
  for (let degree = 0; degree <= 720; degree++) {
    P.originsSteamPose(degree * RAD, setup, p);
    nonfinite += numericProblems(p).length;
    const slotX = p.linkX + 0.120 * Math.cos(p.linkAngle), slotY = p.linkY + 0.120 * Math.sin(p.linkAngle);
    lengthError = Math.max(lengthError,
      Math.abs(Math.hypot(p.eccFX - 0.160, p.eccFY - 0.090) - 0.013),
      Math.abs(Math.hypot(p.eccRX - 0.160, p.eccRY - 0.090) - 0.013),
      Math.abs(Math.hypot(p.linkAX - p.eccFX, p.linkAY - p.eccFY) - 0.120),
      Math.abs(Math.hypot(p.linkBX - p.eccRX, p.linkBY - p.eccRY) - 0.120),
      Math.abs(Math.hypot(p.linkX - p.suspensionX, p.linkY - p.suspensionY) - 0.100),
      Math.abs(Math.hypot(p.linkAX - p.linkBX, p.linkAY - p.linkBY) - 0.056),
      Math.abs(Math.hypot(p.dieX - slotX, p.dieY - slotY) - 0.120),
      Math.abs(Math.hypot(p.dieX - p.rockerLowerX, p.dieY - p.rockerLowerY) - 0.056),
      Math.abs(Math.hypot(p.rockerLowerX + 0.016, p.rockerLowerY - 0.127) - 0.037),
      Math.abs(Math.hypot(p.rockerUpperX + 0.016, p.rockerUpperY - 0.127) - 0.043),
      Math.abs(Math.hypot(p.rockerUpperX - p.slidePinX, p.rockerUpperY - 0.170) - 0.033),
      Math.abs(Math.hypot(p.crankX - p.crossheadX, p.crankY - 0.090) - 0.143));
    guideError = Math.max(guideError, Math.abs(p.dieY - 0.090), Math.abs(p.crossheadX - p.pistonX - 0.120));
    rockerError = Math.max(rockerError, Math.abs((p.rockerLowerX + 0.016) * (p.rockerUpperX + 0.016)
      + (p.rockerLowerY - 0.127) * (p.rockerUpperY - 0.127) + 0.037 * 0.043));
    minimumPiston = Math.min(minimumPiston, p.pistonX); maximumPiston = Math.max(maximumPiston, p.pistonX);
  }
  check('Stephenson: finite eccentric rods, suspended curved link and rockshaft', nonfinite === 0 && lengthError < 1e-7
    && guideError < 1e-9 && rockerError < 1e-10 && Math.abs(maximumPiston - minimumPiston - 0.086) < 1e-9,
  { maximumRigidConstraintError_m: lengthError, maximumGuideAndPistonRodError_m: guideError,
    maximumRigidRockshaftDotResidual_m2: rockerError, actualPistonStroke_m: maximumPiston - minimumPiston,
    nonfiniteValues: nonfinite, scope: 'Dimensioned normalized reconstruction, not original locomotive dimensions.' },
  'Two actual 120 mm eccentric rods close a suspended curved link; its die remains on the 120 mm-radius slot and horizontal guide, and finite 56/33 mm transmission rods close through the rigid rockshaft.');
}

function inspectCorlissCoordinates() {
  required(typeof P.originsSteamSetup === 'function' && typeof P.originsCorlissPose === 'function',
    'The shipped physics must expose the separate Corliss wrist-plate and releasing gear.');
  const setup = P.originsSteamSetup({ plate: 'corliss', cutoff: 0.25, omega: rpm(180),
    geometry: { bore: 0.086, stroke: 0.086, rod: 0.143 } });
  const phases = [3 * Math.PI / 4, Math.PI / 4, -3 * Math.PI / 4, -Math.PI / 4];
  const levers = [-Math.PI / 4, -3 * Math.PI / 4, Math.PI / 4, 3 * Math.PI / 4];
  const carrierLength = Math.hypot(0.263, 0.026);
  const wristStops = [-0.012, 0.012].map(offset => Math.acos((0.263 ** 2 + 0.026 ** 2
    - (carrierLength + offset) ** 2) / (2 * 0.263 * 0.026)) - Math.PI / 2);
  const valveRods = phases.map((phase, i) => {
    const x = i % 2 ? -0.058 : -0.148, y = i < 2 ? 0.146 : 0.034;
    const neutral = Math.hypot(-0.103 + 0.024 * Math.cos(phase) - x - 0.020 * Math.cos(levers[i]),
      0.090 + 0.024 * Math.sin(phase) - y - 0.020 * Math.sin(levers[i]));
    const reach = Math.max(...wristStops.map(angle => Math.hypot(-0.103 + 0.024 * Math.cos(phase + angle) - x,
      0.090 + 0.024 * Math.sin(phase + angle) - y)));
    return { x, y, length: Math.max(neutral, reach - 0.020 + 0.002) };
  });
  const p = {};
  let error = 0, nonfinite = 0, releasedMoving = 0, releasedClosed = 0, maximumUncoupling = 0;
  for (let degree = 0; degree <= 720; degree++) {
    P.originsCorlissPose(degree * RAD, setup, p);
    nonfinite += numericProblems(p).length;
    error = Math.max(error, Math.abs(Math.hypot(p.eccFX - 0.160, p.eccFY - 0.090) - 0.012),
      Math.abs(Math.hypot(p.wristDriveX + 0.103, p.wristDriveY - 0.090) - 0.026),
      Math.abs(Math.hypot(p.wristDriveX - p.eccFX, p.wristDriveY - p.eccFY) - Math.hypot(0.263, 0.026)));
    for (let i = 0; i < 4; i++) {
      const { x: vx, y: vy, length } = valveRods[i];
      error = Math.max(error, Math.abs(Math.hypot(p[`wristPin${i}X`] + 0.103, p[`wristPin${i}Y`] - 0.090) - 0.024),
        Math.abs(Math.hypot(p[`valvePin${i}X`] - vx, p[`valvePin${i}Y`] - vy) - 0.020),
        Math.abs(Math.hypot(p[`wristPin${i}X`] - p[`valvePin${i}X`], p[`wristPin${i}Y`] - p[`valvePin${i}Y`]) - length));
      if (i < 2) {
        error = Math.max(error, Math.abs(Math.hypot(p[`dropTip${i}X`] - p[`dashX${i}`], p[`dropTip${i}Y`] - p[`dashY${i}`]) - 0.095));
        if (p[`released${i}`]) {
          if (p[`opening${i}`] > 1e-4) releasedMoving++;
          if (p[`opening${i}`] === 0) releasedClosed++;
          maximumUncoupling = Math.max(maximumUncoupling, Math.abs(p[`admissionAngle${i}`] - p[`drive${i}`]));
        }
      }
    }
  }
  check('Later Corliss: actual four-valve wrist plate and finite released return', nonfinite === 0 && error < 1e-8
    && releasedMoving > 0 && releasedClosed > 0 && maximumUncoupling > 0.01,
  { maximumRodLeverAndDashpotError_m: error, releasedButStillMovingSamples: releasedMoving,
    releasedAndSeatedSamples: releasedClosed, maximumAdmissionAndDriveAngleDifference_rad: maximumUncoupling,
    independentlyReconstructedValveRodLengths_m: valveRods.map(rod => rod.length),
    nonfiniteValues: nonfinite, scope: 'Later rotary wrist-plate Corliss reconstruction, not the distinct original 1849 beam patent.' },
  'The eccentric, wrist-plate and four finite valve rods close; released admission valves actually separate from their driving levers and return through a finite 95 mm dashpot rod before seating, rather than snapping closed or remaining cam-driven.');
}

function inspectOriginalCorlissCoordinates() {
  required(typeof P.originsBeamSetup === 'function' && typeof P.originsBeamPose === 'function',
    'The shipped physics must retain the distinct original 1849 beam-patent mechanism.');
  const setup = P.originsBeamSetup({ geometry: { bore: 0.086, stroke: 0.086, rod: 0.143 } });
  const p = {}, repeat = {};
  let error = 0, nonfinite = 0, minimumPiston = Infinity, maximumPiston = -Infinity;
  for (let degree = 0; degree <= 360; degree++) {
    const theta = degree * RAD;
    P.originsBeamPose(theta, setup, p); P.originsBeamPose(theta + TURN, setup, repeat);
    nonfinite += numericProblems(p).length;
    error = Math.max(error, Math.abs(Math.hypot(p.crankX - 0.160, p.crankY - 0.090) - 0.043),
      Math.abs(Math.hypot(p.beamRightX, p.beamRightY - 0.270) - 0.130),
      Math.abs(Math.hypot(p.beamLeftX, p.beamLeftY - 0.270) - 0.130),
      Math.abs(Math.hypot(p.beamRightX - p.beamLeftX, p.beamRightY - p.beamLeftY) - 0.260),
      Math.abs(Math.hypot(p.beamRightX - p.crankX, p.beamRightY - p.crankY) - 0.180),
      Math.abs(Math.hypot(p.beamLeftX - p.crossheadX, p.beamLeftY - p.crossheadY) - 0.035),
      Math.abs(p.crossheadX + 0.140), Math.abs(p.crossheadY - p.pistonY - 0.100),
      Math.abs(p.pistonY - repeat.pistonY),
      Math.abs(Math.hypot(p.eccFX - 0.160, p.eccFY - 0.090) - 0.010),
      Math.abs(Math.hypot(p.wristDriveX + 0.015, p.wristDriveY - 0.150) - 0.023),
      Math.abs(Math.hypot(p.wristDriveX - p.eccFX, p.wristDriveY - p.eccFY) - Math.hypot(0.175, 0.083)));
    for (let i = 0; i < 4; i++) {
      const gear = setup.valveGear[i];
      error = Math.max(error, Math.abs(Math.hypot(p[`wristPin${i}X`] + 0.015, p[`wristPin${i}Y`] - 0.150) - 0.020),
        Math.abs(Math.hypot(p[`rackX${i}`] - p[`wristPin${i}X`], p[`rackY${i}`] - p[`wristPin${i}Y`]) - gear.length),
        Math.abs(p[`rackX${i}`] - gear.x), Math.abs(p[`slideY${i}`] - p[`rackY${i}`]));
    }
    minimumPiston = Math.min(minimumPiston, p.pistonY); maximumPiston = Math.max(maximumPiston, p.pistonY);
  }
  check('Corliss 1849 patent: actual beam, vertical piston and sliding-valve racks', nonfinite === 0 && error < 1e-8
    && maximumPiston - minimumPiston > 0.020,
  { maximumRigidBeamRodRackAndGuideError_m: error, actualVerticalPistonTravel_m: maximumPiston - minimumPiston,
    nonfiniteValues: nonfinite, scope: 'Original beam-patent topology with reconstructed dimensions; release forces and thermodynamics are not asserted.' },
  'The 180 mm crank rod closes a rigid 260 mm beam; a 35 mm drop link and 100 mm piston rod constrain the vertical crosshead. Four actual finite rods drive vertical sliding-valve racks, not the later rotary Corliss wrist-plate assembly.');
}

function inspectOttoCoordinates() {
  required(typeof P.originsOttoSetup === 'function' && typeof P.originsOttoPose === 'function',
    'The shipped physics must expose Otto’s slide and exhaust mechanism.');
  const setup = P.originsOttoSetup({ omega: rpm(180), geometry: { bore: 0.086, stroke: 0.086, rod: 0.143, cr: 2.6 } });
  const area = Math.PI * 0.086 ** 2 / 4;
  const coneVolume = Math.PI * 0.036 * (0.043 ** 2 + 0.043 * 0.008 + 0.008 ** 2) / 3;
  const clearanceVolume = area * 0.086 / (2.6 - 1);
  const p = {}, repeat = {};
  let error = 0, timingError = 0, nonfinite = 0, maximumIntake = 0, maximumExhaust = 0, pilotSamples = 0, invalidPilot = 0;
  let volumeError = 0, minimumVolume = Infinity, maximumVolume = -Infinity, minimumFaceGap = Infinity;
  for (let degree = 0; degree <= 720; degree++) {
    const theta = degree * RAD;
    P.originsOttoPose(theta, setup, p); P.originsOttoPose(theta + CYCLE, setup, repeat);
    nonfinite += numericProblems(p).length;
    error = Math.max(error, Math.abs(Math.hypot(p.crankX - p.crossheadX, p.crankY - 0.130) - 0.143),
      Math.abs(Math.hypot(p.crankX - 0.180, p.crankY - 0.130) - 0.043),
      Math.abs(Math.hypot(p.slideCrankY - 0.130, p.slideCrankZ - 0.080) - 0.014),
      Math.abs(Math.hypot(p.slideCrankY - p.slidePinY, p.slideCrankZ - p.slidePinZ) - 0.058),
      Math.abs(p.slidePinY - 0.130), Math.abs(p.pistonX - repeat.pistonX), Math.abs(p.slide - repeat.slide),
      Math.abs(Math.hypot(p.exhaustRollerY - 0.142, p.exhaustRollerZ - 0.100) - 0.035),
      Math.abs(Math.hypot(p.exhaustLeverY - 0.142, p.exhaustLeverZ - 0.100) - 0.025),
      Math.abs(Math.hypot(p.exhaustLeverY - 0.130, p.exhaustLeverZ - p.exhaustStemZ) - 0.032));
    timingError = Math.max(timingError, Math.abs(p.timingAngle - (theta / 2 - Math.PI / 4)));
    volumeError = Math.max(volumeError, Math.abs(p.leftVolume - area * (p.pistonA - p.pistonB) - coneVolume));
    minimumVolume = Math.min(minimumVolume, p.leftVolume); maximumVolume = Math.max(maximumVolume, p.leftVolume);
    minimumFaceGap = Math.min(minimumFaceGap, p.pistonA - p.pistonB);
    maximumIntake = Math.max(maximumIntake, p.intakeOpening); maximumExhaust = Math.max(maximumExhaust, p.exhaustLift);
    if (p.pilotTransfer) {
      pilotSamples++;
      const angle = ((theta % CYCLE) + CYCLE) % CYCLE;
      if (!(p.ignitionOpening > 0 && angle > 1.9 * Math.PI && angle < 2.1 * Math.PI)) invalidPilot++;
    }
  }
  check('Otto: half-speed slide, flame passage and finite exhaust gear', nonfinite === 0 && error < 1e-9
    && timingError < 1e-12 && maximumIntake > 0 && maximumExhaust > 0 && pilotSamples > 0 && invalidPilot === 0,
  { maximumRigidLinkGuideAndReplayError_m: error, maximumHalfSpeedAngleError_rad: timingError,
    maximumIntakeWindow_m: maximumIntake, maximumExhaustTravel_m: maximumExhaust,
    actualPilotTransferSamples: pilotSamples, invalidPilotTransferSamples: invalidPilot, nonfiniteValues: nonfinite,
    scope: 'Kinematic slide/flame-passage reconstruction only; the original cam contour and gas thermodynamics are not certified.' },
  'A real 58 mm rod drives the half-speed intake/ignition slide, the 32 mm exhaust linkage closes, and flame transfer occurs only through an open passage near the compression dead centre; no generic modern poppet-pressure model is substituted.');
  check('Otto: actual back-frustum chamber contributes the right volume', Math.abs(setup.coneMouthRadius - 0.043) < 1e-12
    && Math.abs(setup.coneTipRadius - 0.008) < 1e-12 && Math.abs(setup.coneLength - 0.036) < 1e-12
    && Math.abs(setup.backChamberVolume - coneVolume) < 1e-15 && minimumFaceGap > 0 && volumeError < 1e-15
    && Math.abs(minimumVolume - clearanceVolume) < 1e-15
    && Math.abs(maximumVolume - clearanceVolume - area * 0.086) < 1e-15
    && Math.abs(setup.straightClearance - (0.086 / 1.6 - coneVolume / area)) < 1e-12,
  { independentlyIntegratedBackFrustumVolume_m3: coneVolume, reportedBackFrustumVolume_m3: setup.backChamberVolume,
    maximumFaceGapAndBackChamberVolumeError_m3: volumeError, minimumStraightFaceGap_m: minimumFaceGap,
    minimumWorkingVolume_m3: minimumVolume, maximumWorkingVolume_m3: maximumVolume,
    independentlyExpectedClearanceVolume_m3: clearanceVolume,
    scope: 'Reconstructed 43/8 mm radii and 36 mm long back frustum; kinematic working volume only, not a thermodynamic performance prediction.' },
  'Working volume is the actual straight piston-face gap plus πL(R²+Rr+r²)/3 for chamber A′. The back cone is neither omitted nor added twice, and total clearance retains the declared 2.6:1 reconstruction.');
}

function inspectTfgExhaust(entry) {
  const measured = {};
  for (const speed of [2500, 4000]) {
    let first = 0, second = 0, missing = 0;
    const bench = trainBench({ ...entry.config, omega: rpm(speed) }, 3, row => {
      if (!Number.isFinite(row.he2)) missing++;
      first = Math.max(first, row.he); second = Math.max(second, row.he2);
    }, 0.25 * RAD);
    measured[speed] = { first, second, missing, switchRPM: bench.c.exhaustStageRPM };
  }
  check(`${entry.id}: real staged second exhaust valve`, measured[2500].missing === 0 && measured[4000].missing === 0
    && measured[2500].switchRPM === 3000 && measured[2500].first > 0.001 && measured[2500].second === 0
    && measured[4000].first > 0.001 && measured[4000].second > 0.001,
  { actualPeakExhaustLiftByRPM_m: measured,
    scope: 'Original TFG sequential exhaust/turbo routing architecture, not a turbocharger performance calculation.' },
  'Below 3000 RPM only the first actual exhaust valve opens; above it the second has real actuator-driven travel. Gas area is tested from both independent exhaust lifts, not two copies of the first valve.');
}

function inspectNamedVariableLift(entry) {
  const measured = [];
  for (const lift of [0.0003, 0.0097]) {
    let peak = 0, masterPeak = 0, minimumEccentric = Infinity, maximumEccentric = -Infinity, missing = 0;
    trainBench({ ...entry.config, omega: rpm(1800), load: 1, lift, hydraulic: false, lash: 0 }, 3, row => {
      if (!Number.isFinite(row.eccentricAngle)) missing++;
      minimumEccentric = Math.min(minimumEccentric, row.eccentricAngle);
      maximumEccentric = Math.max(maximumEccentric, row.eccentricAngle);
      peak = Math.max(peak, row.hi); masterPeak = Math.max(masterPeak, row.camHi);
    }, 0.25 * RAD);
    measured.push({ requestedLift_m: lift, actualPeak_m: peak, physicalMasterPeak_m: masterPeak,
      eccentricDrift_rad: maximumEccentric - minimumEccentric, missing });
  }
  check(`${entry.id}: original N42 0.3–9.7 mm range with a stationary eccentric`, measured.every(row => row.missing === 0
    && Math.abs(row.actualPeak_m - row.requestedLift_m) < 5e-6 && row.eccentricDrift_rad < 1e-12)
    && Math.abs(measured[0].physicalMasterPeak_m - measured[1].physicalMasterPeak_m) < 1e-8,
  { actualRigidLinkageTravel: measured,
    basis: 'BMW N42 MFP-PI service training: 0.3–9.7 mm, not the later generic 0.18 mm example.',
    scope: 'Controlled hydraulic-off, zero-lash geometry calibration; real oil compliance reduces loaded travel separately.' },
  'The original N42 reaches its sourced minimum and maximum via changed linkage leverage. At steady load the eccentric is stationary, while the unchanged master lobe keeps turning.');
}

function inspectNamedMultiAir(entry) {
  const measure = step => {
    let masterPeak = 0, valvePeak = 0, positivePumpSamples = 0, loadedClosedSpillSamples = 0, missing = 0;
    let slaveFlowError = 0, volumeError = 0, minimumVolume = Infinity, independentPumpWork = 0, pumpedVolume = 0;
    let previousTheta, previousPower = 0, previousFlow = 0, initialWork;
    const bench = trainBench({ ...entry.config, omega: rpm(1800), multi: 'full', load: 0.6 }, 4, (row, theta, c) => {
      for (const key of ['masterH', 'masterV', 'slaveFlow', 'hydraulicVolume', 'hydraulicPumpWork', 'vi2']) {
        if (!Number.isFinite(row[key])) missing++;
      }
      masterPeak = Math.max(masterPeak, row.masterH); valvePeak = Math.max(valvePeak, row.hi);
      if (row.pumpFlow > 0) positivePumpSamples++;
      if (row.hi > 0.001 && row.bleed < 0.1 && row.hydraulicPressure > c.hydraulicReturn) loadedClosedSpillSamples++;
      slaveFlowError = Math.max(slaveFlowError, Math.abs(row.slaveFlow - c.slaveArea * (row.vi + row.vi2)));
      const volume = c.hydraulicVolume + c.slaveArea * (row.hi + row.hi2) - c.masterArea * row.masterH;
      volumeError = Math.max(volumeError, Math.abs(row.hydraulicVolume - volume));
      minimumVolume = Math.min(minimumVolume, row.hydraulicVolume);
      const flow = Math.max(0, row.pumpFlow), power = Math.max(0, row.hydraulicPressure - c.hydraulicReturn) * flow;
      if (previousTheta !== undefined) {
        const dt = (theta - previousTheta) / c.omega;
        independentPumpWork += 0.5 * (power + previousPower) * dt;
        pumpedVolume += 0.5 * (flow + previousFlow) * dt;
      } else initialWork = row.hydraulicPumpWork;
      previousTheta = theta; previousPower = power; previousFlow = flow;
    }, step);
    return { c: bench.c, masterPeak, valvePeak, positivePumpSamples, loadedClosedSpillSamples, missing,
      slaveFlowError, volumeError, minimumVolume, independentPumpWork, pumpedVolume,
      reportedPumpWork: bench.last.hydraulicPumpWork - initialWork };
  };
  const coarse = measure(0.05 * RAD), fine = measure(0.025 * RAD), c = fine.c;
  const ratio = c.masterArea / (2 * c.slaveArea), expectedPumpVolume = c.masterArea * 0.00381;
  check(`${entry.id}: one short-stroke master drives two real hydraulic slaves`, fine.missing === 0 && c.hydraulicSlaves === 2
    && Math.abs(fine.masterPeak - 0.00381) < 1e-6 && fine.valvePeak > 0.0085 && fine.valvePeak < 0.0095
    && fine.positivePumpSamples > 0 && fine.loadedClosedSpillSamples > 0 && Math.abs(ratio - 9.3 / 3.81) < 1e-10
    && fine.slaveFlowError < 1e-12 && fine.volumeError < 1e-15 && fine.minimumVolume > 0
    && rel(fine.pumpedVolume, expectedPumpVolume) < 0.001,
  { physicalMasterPeak_m: fine.masterPeak, actualLoadedValvePeak_m: fine.valvePeak,
    nominalFactoryValveTravel_m: 0.0093, actualMasterArea_m2: c.masterArea, eachSlaveArea_m2: c.slaveArea,
    masterToCombinedSlaveAreaRatio: ratio, positivePumpSamples: fine.positivePumpSamples,
    loadedClosedSpillSamples: fine.loadedClosedSpillSamples, maximumTwoSlaveFlowError_m3_s: fine.slaveFlowError,
    maximumCircuitVolumeError_m3: fine.volumeError, minimumCircuitVolume_m3: fine.minimumVolume,
    integratedPositiveMasterVolume_m3: fine.pumpedVolume, independentMasterSweptVolume_m3: expectedPumpVolume,
    scope: 'Sourced 3.81 mm master and 9.3 mm nominal output; one-pump/two-slave hydraulic dimensions and loaded losses are reconstructed.' },
  'One actual master pumps both slaves: Qslave=As(vi+vi2), V=Vdead+As(hi+hi2)−Amaster·hmaster, and Amaster/(2As)=9.3/3.81. Neither stroke nor oil volume is silently doubled.');
  check(`${entry.id}: aggregate hydraulic pump work is counted once`, fine.reportedPumpWork > 0 && fine.independentPumpWork > 0
    && rel(fine.reportedPumpWork, fine.independentPumpWork) < 0.0006
    && rel(fine.reportedPumpWork, coarse.reportedPumpWork) < 0.003
    && rel(fine.independentPumpWork, coarse.independentPumpWork) < 0.003,
  { fineStep_crankDegrees: 0.025, coarseStep_crankDegrees: 0.05,
    independentlyIntegratedPumpInput_J: fine.independentPumpWork, reportedOnePumpInput_J: fine.reportedPumpWork,
    coarseIndependentPumpInput_J: coarse.independentPumpWork, coarseReportedPumpInput_J: coarse.reportedPumpWork,
    scope: 'Positive pressure-volume input of the single physical pump; separate from exhaust-cam work and useful gas work.' },
  'Independent ∫(Phyd−Preturn)·max(Qpump,0)dt agrees with the dedicated one-pump ledger within 0.06%; halving the actual integration step changes input by <0.3%. Two slaves do not imply two pumps or a second energy multiplier.');
}

function inspectNamedLifterLeverage(entry) {
  let maximumTakeupError = 0, maximumGapError = 0, maximumLiftError = 0, maximumPressureError = 0, loadedSamples = 0;
  const bench = trainBench({ ...entry.config, omega: rpm(1000), hydraulic: true, thermalExpansion: false,
    metalT: 293, lash: 0 }, 5, (row, _theta, c) => {
    const ratio = 1.45, stiffness = c.oilBulk * c.plungerArea ** 2 / c.plungerVolume;
    if (row.camHi < 0.0055 || row.force <= 0) return;
    loadedSamples++;
    const compliance = row.force * ratio ** 2 / stiffness;
    maximumTakeupError = Math.max(maximumTakeupError, Math.abs(row.oilTakeupValve - ratio * row.oilTakeup));
    maximumGapError = Math.max(maximumGapError, Math.abs(row.effectiveLash - row.lashGap + ratio * row.oilTakeup - compliance));
    maximumLiftError = Math.max(maximumLiftError, Math.abs(row.hi
      - (ratio * row.camHi - row.lashGap + ratio * row.oilTakeup - compliance - ratio * row.rodFlex)));
    maximumPressureError = Math.max(maximumPressureError,
      Math.abs(row.oilPressure - c.oilSupply - row.force * ratio / c.plungerArea));
  }, 0.25 * RAD);
  check(`${entry.id}: cam-side hydraulic lash obeys displacement and force leverage`, loadedSamples > 0
    && bench.c.rockerRatio === 1.45 && maximumTakeupError < 1e-12 && maximumGapError < 2e-6
    && maximumLiftError < 3e-6 && maximumPressureError < 1e-4,
  { loadedSamples, maximumValveSideTakeupError_m: maximumTakeupError,
    maximumValveSideComplianceGapError_m: maximumGapError, maximumActualValveLiftError_m: maximumLiftError,
    maximumCamSideOilPressureError_Pa: maximumPressureError,
    scope: 'Controlled cold bench with actual reported pushrod flex; lash displacement is cam-side, forces are valve-side.' },
  'A 1.45:1 rocker multiplies plunger travel by 1.45 and oil compliance by 1.45²; cam-side oil pressure carries 1.45 times valve force. Correct reporting alone cannot conceal the wrong actual valve lift.');
}

function inspectDucatiClosingClearance(entry) {
  const c = P.config({ ...entry.config, omega: rpm(1800), lash: 0 }), state = P.makeTrain(c);
  const step = 0.1 * RAD, perCycle = 7200, dt = step / c.omega;
  let boundError = 0, gapError = 0, forceSignError = 0, maximumAssist = 0, missing = 0;
  let openingContacts = 0, closingContacts = 0, freeInteriorSamples = 0, gasSeatedSamples = 0;
  let inletCamPeak = 0, exhaustCamPeak = 0;
  const inspectContact = (h, force, spring, open, close, contact) => {
    if (!Number.isFinite(open) || !Number.isFinite(close) || !Number.isFinite(h) || !Number.isFinite(force)
      || !Number.isFinite(spring) || !(contact === 'opening' || contact === 'closing' || contact === 'free' || contact === 'seat')) missing++;
    gapError = Math.max(gapError, Math.abs(close - open - 0.0003048));
    boundError = Math.max(boundError, open - h, h - close);
    maximumAssist = Math.max(maximumAssist, Math.abs(spring));
    if (contact === 'opening') { openingContacts++; forceSignError = Math.max(forceSignError, -force); }
    if (contact === 'closing') { closingContacts++; forceSignError = Math.max(forceSignError, force); }
    if (contact === 'free') {
      forceSignError = Math.max(forceSignError, Math.abs(force));
      if (h > open + 1e-7 && h < close - 1e-7) freeInteriorSamples++;
    }
  };
  for (let i = 1; i <= 3 * perCycle; i++) {
    const theta = i * step, local = theta % CYCLE, compressed = local >= Math.PI && local <= 3 * Math.PI;
    const row = P.advanceTrain(state, theta, dt, c, compressed ? 400000 : 101325, 101325, 101325);
    if (i <= 2 * perCycle) continue;
    inletCamPeak = Math.max(inletCamPeak, row.camHi); exhaustCamPeak = Math.max(exhaustCamPeak, row.camHe);
    inspectContact(row.hi, row.force, row.springForce, row.desmoOpenLimitI, row.desmoCloseLimitI, row.desmoContactI);
    inspectContact(row.he, row.forceE, row.springForceE, row.desmoOpenLimitE, row.desmoCloseLimitE, row.desmoContactE);
    if (compressed && row.camHi < 1e-12 && row.hi < 1e-8) gasSeatedSamples++;
  }
  check(`${entry.id}: sourced early Ducati travel and finite closing clearance`, c.desmoSeatClearance === 0.0003048
    && Math.abs(inletCamPeak - 0.0081) < 1e-6 && Math.abs(exhaustCamPeak - 0.0074) < 1e-6
    && missing === 0 && gapError < 1e-12 && boundError < 1e-8,
  { nominalIntakeCamTravel_m: inletCamPeak, nominalExhaustCamTravel_m: exhaustCamPeak,
    specifiedClosingClearance_m: 0.0003048, maximumClosingGapError_m: gapError,
    maximumUnilateralBoundViolation_m: boundError, missingLimitOrContactStates: missing,
    basis: 'Cycle World, December 1966: 8.1/7.4 mm travel and closing cam stops 0.012 inch from the seat.' },
  'The early Trialbero is not a zero-clearance modern desmo: the real valve stays between the opening limit and a closing limit 0.3048 mm above it.');
  check(`${entry.id}: unilateral desmo contact and pressure-completed seating`, openingContacts > 0 && closingContacts > 0
    && freeInteriorSamples > 0 && gasSeatedSamples > 0 && forceSignError < 1e-6 && maximumAssist < 1e-12,
  { openingContactSamples: openingContacts, closingContactSamples: closingContacts,
    genuinelyFreeInteriorSamples: freeInteriorSamples, pressureSeatedBaseCircleSamples: gasSeatedSamples,
    maximumWrongSignOrFreeCamForce_N: forceSignError, maximumArtificialAssistingSpringForce_N: maximumAssist,
    benchCylinderPressures_Pa: [101325, 400000], speedRPM: 1800,
    scope: 'Controlled pressure bench of the sourced unilateral architecture; not a measured Ducati pressure trace.' },
  'Opening contact can only push, closing contact can only pull, and the gap permits real free motion. Compression pressure, not an invented closing spring or a forged exact contact, completes seating.');
}

function inspectHistoricalAirBench(entry) {
  const geometry = P.config(entry.config).geometry;
  const result = sim({ kind: 'closed', geometry, omega: rpm(3000), load: 0 });
  inspectCycle(`${entry.id} closed-air bench`, result);
  const first = result.rows[0], gamma = result.c.gamma;
  let massError = 0, pressureError = 0, temperatureError = 0, flux = 0;
  for (const row of result.rows) {
    massError = Math.max(massError, rel(row.m, first.m));
    pressureError = Math.max(pressureError, rel(row.P, first.P * (first.V / row.V) ** gamma));
    temperatureError = Math.max(temperatureError, rel(row.T, first.T * (first.V / row.V) ** (gamma - 1)));
    flux = Math.max(flux, Math.abs(row.qi), Math.abs(row.qe));
  }
  const independentWork = work(result.rows), normalizedWork = Math.abs(independentWork) / (first.P * geometry.vd);
  check(`${entry.id}: closed-cycle conservation survives the actual engine dimensions`, massError < 1e-9
    && pressureError < 1e-9 && temperatureError < 1e-9 && normalizedWork < 1e-8 && flux === 0,
  { geometry, gamma, maximumMassError: massError, maximumAdiabaticPressureError: pressureError,
    maximumAdiabaticTemperatureError: temperatureError, independentlyIntegratedClosedWork_J: independentWork,
    normalizedClosedWork: normalizedWork, maximumBoundaryMassFlux_kg_s: flux,
    scope: 'Independent sealed-air conservation bench, not a reconstruction of historical firing output.' },
  'Changing bore, stroke, rod and clearance volume must preserve trapped mass, P·V^γ, T·V^(γ−1) and reversible zero net work, not silently return to the reference rig’s volume.');
}

function inspectHistoricalMillerModes(priusEntry, mazdaEntry) {
  const prius = sim({ ...priusEntry.config, targetIMEP: null, omega: rpm(2000), load: 1 });
  const mazda = sim({ ...mazdaEntry.config, targetIMEP: null, omega: rpm(2000), load: 1 });
  const priusBoundary = prius.c.manifoldP ?? prius.c.ambientP, mazdaBoundary = mazda.c.manifoldP ?? mazda.c.ambientP;
  const reverseAfterBDC = result => reverseFlowMass(result.rows, 'qi', result.c.omega, Math.PI, 2 * Math.PI);
  const priusReverse = reverseAfterBDC(prius), mazdaReverse = reverseAfterBDC(mazda);
  check('Prius LIVC and Mazda Miller preserve their different operating modes', Math.abs(priusBoundary - 101325) < 1e-6
    && Math.abs(mazdaBoundary - 150000) < 1e-6 && mazda.metrics.manifoldP > prius.metrics.manifoldP * 1.25
    && prius.metrics.trappedAngle > Math.PI && mazda.metrics.trappedAngle > Math.PI && priusReverse > 0 && mazdaReverse > 0,
  { speedRPM: 2000, priusReservoirPressure_Pa: priusBoundary, mazdaReservoirPressure_Pa: mazdaBoundary,
    actualPriusMeanIntakePressure_Pa: prius.metrics.manifoldP, actualMazdaMeanIntakePressure_Pa: mazda.metrics.manifoldP,
    priusFinalIntakeClosing_rad: prius.metrics.trappedAngle, mazdaFinalIntakeClosing_rad: mazda.metrics.trappedAngle,
    actualPriusCompressionStrokeReturn_kg: priusReverse, actualMazdaCompressionStrokeReturn_kg: mazdaReverse,
    scope: 'Naturally aspirated versus representative boosted educational boundary; no supercharger map or measured OEM performance.' },
  'Both mechanisms actually close the intake after BDC and return charge during compression, but Prius remains naturally aspirated while the Mazda KJ-ZEM Miller example has a real boosted intake boundary.');
}

const historicalCamSides = ['intake', 'exhaust'];
const historicalFlatCamFixtures = new Map([
  ['four-stroke', { sides: historicalCamSides, base: 0.013 }],
  ['ford-model-t-1919', { sides: historicalCamSides, base: 0.0103124, footRadius: 0.0127 }],
  ['heron-sodium', { sides: ['exhaust'], base: 0.013 }],
  ['heron-solid', { sides: ['exhaust'], base: 0.013 }],
  ['buick-ohv-mechanical', { sides: historicalCamSides, base: 0.013 }],
  ['buick-ohv-hydraulic', { sides: historicalCamSides, base: 0.013 }],
  ['steel-spring-rig', { sides: historicalCamSides, base: 0.013 }],
  ['nested-spring-rig', { sides: historicalCamSides, base: 0.013 }],
  ['mercedes-w196', { sides: historicalCamSides, base: 0.013 }],
  ['renault-ef15-pneumatic', { sides: historicalCamSides, base: 0.013 }],
  ['overlap-head', { sides: historicalCamSides, base: 0.023 }],
  ['alfa-1980', { sides: ['intake'], base: 0.018 }],
  ['bmw-vanos-1992', { sides: ['intake'], base: 0.018 }],
  ['toyota-vvti', { sides: historicalCamSides, base: 0.018 }],
  ['dual-vane', { sides: historicalCamSides, base: 0.018 }],
  ['prius-1nz', { sides: historicalCamSides, base: 0.013 }],
  ['mazda-kjzem', { sides: historicalCamSides, base: 0.013 }],
  ['peugeot-l76-1912', { sides: historicalCamSides, base: 0.016 }],
  ['cadillac-1981', { sides: historicalCamSides, base: 0.013 }],
  ['fiat-mito', { sides: ['exhaust'], base: 0.013 }],
]);
const historicalNonFlatCamReferences = new Map([
  ['daimler-standuhr-1886', { sides: ['exhaust'], contact: 'roller-actuated exhaust' }],
  ['benz-velo-1894', { sides: ['exhaust'], contact: 'rounded reconstructed exhaust shoe' }],
  ['buick-model-b-1904', { sides: historicalCamSides, contact: 'roller tappets' }],
  ['ducati-125-trialbero', { sides: historicalCamSides, contact: 'oscillating desmodromic roller/fork gear' }],
  ['b16a-1989', { sides: historicalCamSides, contact: 'oscillating VTEC rocker/slipper' }],
  ['vtec-e', { sides: historicalCamSides, contact: 'oscillating economy-VTEC rockers' }],
  ['i-vtec-k20', { sides: historicalCamSides, contact: 'roller VTEC rockers' }],
  ['fiat-1969', { sides: historicalCamSides, contact: 'patent variable-fulcrum oscillating follower' }],
  ['bmw-n42', { sides: historicalCamSides, contact: 'roller/intermediate-lever and roller-finger gear' }],
  ['fiat-mito', { sides: ['intake'], contact: 'roller-driven hydraulic master' }],
  ['gm-afm-2005', { sides: historicalCamSides, contact: 'hydraulic roller lifters' }],
  ['gm-dfm-2019', { sides: historicalCamSides, contact: 'hydraulic roller lifters' }],
]);

function inspectHistoricalCamSupport(entry) {
  const fixture = historicalFlatCamFixtures.get(entry.config.plate), c = P.config(entry.config);
  const legacy = { ...c, camLaw: 's7', intakeCamLaw: 's7', exhaustCamLaw: 's7' };
  if (fixture) for (const side of fixture.sides) {
    const count = 8192, x = new Float64Array(count), y = new Float64Array(count), base = c.geometry.base;
    let nonfinite = 0, minimumCurvature = Infinity, minimumAt = 0, maximumOffset = 0, originalProfileDifference = 0;
    let previousSlope = 0, previousAcceleration = 0, previousTheta = 0, refinedExtrema = 0;
    const observe = (q, theta) => {
      if (!Number.isFinite(q.h) || !Number.isFinite(q.d1) || !Number.isFinite(q.d2) || !Number.isFinite(q.d3)) nonfinite++;
      const curvature = base + q.h + 4 * q.d2;
      if (curvature < minimumCurvature) { minimumCurvature = curvature; minimumAt = theta; }
      maximumOffset = Math.max(maximumOffset, Math.abs(2 * q.d1));
    };
    const stationary = (left, right, negativeAtLeft, curvature) => {
      for (let i = 0; i < 40; i++) {
        const middle = (left + right) / 2, q = P.cam(middle, c, side);
        const value = curvature ? q.d1 + 4 * q.d3 : q.d2;
        if ((value < 0) === negativeAtLeft) left = middle;
        else right = middle;
      }
      return (left + right) / 2;
    };
    for (let i = 0; i <= count; i++) {
      const theta = CYCLE * i / count, phi = theta / 2, q = P.cam(theta, c, side);
      observe(q, theta);
      if (i < count) {
        const co = Math.cos(phi), sn = Math.sin(phi), support = base + q.h, derivative = 2 * q.d1;
        x[i] = support * co - derivative * sn; y[i] = support * sn + derivative * co;
      }
      if (i % 32 === 0) originalProfileDifference = Math.max(originalProfileDifference, Math.abs(q.h - P.cam(theta, legacy, side).h));
      const slope = q.d1 + 4 * q.d3;
      if (i && previousSlope < 0 && slope >= 0) {
        const thetaMin = stationary(previousTheta, theta, true, true);
        observe(P.cam(thetaMin, c, side), thetaMin); refinedExtrema++;
      }
      if (i && (previousAcceleration < 0 && q.d2 >= 0 || previousAcceleration > 0 && q.d2 <= 0)) {
        const thetaMax = stationary(previousTheta, theta, previousAcceleration < 0, false);
        observe(P.cam(thetaMax, c, side), thetaMax); refinedExtrema++;
      }
      previousTheta = theta; previousSlope = slope; previousAcceleration = q.d2;
    }
    let maximumPenetration = 0, maximumContactGap = 0;
    const rotations = 72;
    for (let i = 0; i <= rotations; i++) {
      const theta = i === rotations ? minimumAt : CYCLE * (i + 0.371) / rotations;
      const normalX = Math.cos(theta / 2), normalY = Math.sin(theta / 2);
      let actualHeight = -Infinity;
      for (let j = 0; j < count; j++) actualHeight = Math.max(actualHeight, x[j] * normalX + y[j] * normalY);
      const expectedHeight = base + P.cam(theta, c, side).h;
      maximumPenetration = Math.max(maximumPenetration, actualHeight - expectedHeight);
      maximumContactGap = Math.max(maximumContactGap, expectedHeight - actualHeight);
    }
    check(`${entry.id} ${side}: convex flat-follower cam and actual contour support`, nonfinite === 0
      && Math.abs(base - fixture.base) < 1e-12 && minimumCurvature > 0
      && maximumPenetration < 1e-9 && maximumContactGap < 2e-6,
    { baseRadius_m: base, independentlyRecordedContactBaseRadius_m: fixture.base,
      camLaw: c[side + 'CamLaw'] ?? c.camLaw ?? 's7', camTransition: c.camTransition,
      sampledCamContourPoints: count, independentlyScannedCamRotations: rotations + 1, refinedStationaryPoints: refinedExtrema,
      minimumSupportCurvatureRadius_m: minimumCurvature, minimumAt_crankDegrees: minimumAt / RAD,
      maximumContourPenetrationAboveFollowerPlane_m: maximumPenetration, maximumSampledSupportHeightGap_m: maximumContactGap,
      maximumPressureLineOffset_m: maximumOffset, maximumLiftDifferenceFromLegacyProfile_m: originalProfileDifference,
      nonfiniteValues: nonfinite,
      basis: entry.config.plate === 'ford-model-t-1919' ? 'Documented 0.4060-inch cam base radius.'
        : 'Reconstructed base radius of the actual model contact plane, not a measured OEM cam.',
      scope: 'Analytical rigid cam contour, not a Three.js mesh certificate; W196 closing-knee cams are excluded from this direct-opening test.' },
    'With h differentiated per crank radian, flat-cam support curvature is Rbase+h+4h″ and must stay positive. A fixed contour built with 2h′ is rotated and globally scanned: its true support height must match Rbase+h, not merely a local contact-point identity.');
    if (fixture.footRadius !== undefined) {
      check(`${entry.id} ${side}: finite factory mushroom foot contains the pressure line`, maximumOffset <= fixture.footRadius + 1e-10,
      { maximumPressureLineOffset_m: maximumOffset, factoryFootRadius_m: fixture.footRadius,
        minimumCenterlineContactEdgeMargin_m: fixture.footRadius - maximumOffset,
        scope: 'In-plane pressure-line coverage; the actual extruded cam/foot surface is checked separately by the mesh witness.' },
      'The real translating Ford mushroom is not a roller: its documented 12.7 mm foot radius must contain the actual 2h′ pressure-line offset throughout the whole cam turn.');
    }
  }
  const unchanged = historicalNonFlatCamReferences.get(entry.config.plate);
  if (unchanged) for (const side of unchanged.sides) {
    const difference = profileError(profile(c, side), profile(legacy, side));
    check(`${entry.id} ${side}: non-flat follower retains its previous profile`, difference < 1e-12,
      { physicalContact: unchanged.contact, maximumLiftProfileChange_m: difference,
        scope: 'Roller, rounded-shoe or oscillating-follower reference; a translating-flat curvature test is not applied.' },
      'The named-only convex flat-tappet correction must not silently change a roller, rounded shoe or oscillating-follower cam law.');
  }
}

function inspectHistoricalTravel(entry) {
  const plate = entry.config.plate;
  if (plate === 'peugeot-l76-1912') {
    let inlet = 0, exhaust = 0;
    trainBench({ ...entry.config, omega: rpm(1000), lash: 0 }, 3, row => {
      inlet = Math.max(inlet, row.hi); exhaust = Math.max(exhaust, row.he);
    }, 0.25 * RAD);
    check(`${entry.id}: published 11 mm direct-valve travel`, Math.abs(inlet - 0.011) < 5e-6 && Math.abs(exhaust - 0.011) < 5e-6,
      { actualIntakePeak_m: inlet, actualExhaustPeak_m: exhaust, publishedTravel_m: 0.011,
        basis: 'The Automobile, 26 September 1912, p. 608; controlled 1000 RPM, zero-lash travel bench.' },
      'The L76 direct overhead-valve motion reaches the independently published 11 mm lift, not the generic rig’s 9 mm.');
  } else if (plate === 'buick-ohv-mechanical' || plate === 'buick-ohv-hydraulic') {
    let inlet = 0, exhaust = 0, camInlet = 0, camExhaust = 0;
    const bench = trainBench({ ...entry.config, omega: rpm(1000), hydraulic: false, thermalExpansion: false,
      metalT: 293, lash: 0, rodK: 5e9 }, 3, row => {
      inlet = Math.max(inlet, row.hi); exhaust = Math.max(exhaust, row.he);
      camInlet = Math.max(camInlet, row.camHi); camExhaust = Math.max(camExhaust, row.camHe);
    }, 0.005 * RAD);
    check(`${entry.id}: factory rocker leverage and valve travel`, bench.c.rockerRatio === 1.45
      && Math.abs(inlet - 0.0088392) < 5e-6 && Math.abs(exhaust - 0.0086868) < 5e-6
      && Math.abs(camInlet * 1.45 - 0.0088392) < 1e-6 && Math.abs(camExhaust * 1.45 - 0.0086868) < 1e-6,
    { rockerRatio: bench.c.rockerRatio, actualInletPeak_m: inlet, actualExhaustPeak_m: exhaust,
      physicalCamInletPeak_m: camInlet, physicalCamExhaustPeak_m: camExhaust,
      publishedIntakeTravel_m: 0.0088392, publishedExhaustTravel_m: 0.0086868,
      scope: '1952 Buick nominal cold geometry; controlled 5 GN/m rod, 0.005° step (0.833 µs at 1000 RPM) and zero lash; not hot production output.' },
    'The 1.45:1 Buick rocker multiplies the actual cam-side lift exactly once to reach the factory nominal valve travel; oil/pushrod compliance is tested separately.');
  }
}

sections.set('source', async () => {
  const [source, external] = await Promise.all([html(), readFile(new URL('./physics.mjs', import.meta.url))]);
  const embedded = Buffer.from(script(source, 'physics-source', 'text/plain'), 'utf8');
  let firstMismatch = -1;
  const common = Math.min(external.length, embedded.length);
  for (let i = 0; i < common; i++) if (external[i] !== embedded[i]) { firstMismatch = i; break; }
  if (firstMismatch < 0 && external.length !== embedded.length) firstMismatch = common;
  check('HTML executes the verified physics bytes', external.equals(embedded),
    { moduleBytes: external.length, embeddedBytes: embedded.length, firstMismatchByte: firstMismatch,
      moduleSHA256: createHash('sha256').update(external).digest('hex'),
      embeddedSHA256: createHash('sha256').update(embedded).digest('hex') },
    'The entire module is byte-for-byte identical to script#physics-source; no trimming or delimiter newline is allowed.');
  const list = await chapters();
  const malformed = list.flatMap((chapter, i) => !Array.isArray(chapter.presets) || chapter.presets.length === 0 ? [i] : []);
  check('HTML exposes all chapter presets as JSON', malformed.length === 0,
    { chapterCount: list.length, presetCount: list.reduce((sum, chapter) => sum + (chapter.presets?.length ?? 0), 0),
      malformedChapterIndices: malformed },
    'script#chapters is a nonempty JSON array, and every chapter has a nonempty presets array.');
});

sections.set('geometry', async () => {
  let rodError = 0, crownError = 0, volumeError = 0, velocityError = 0, crankError = 0;
  for (const theta of [...Array.from({ length: 1441 }, (_, i) => i * RAD / 2), -0.37, 100 * Math.PI + 0.29]) {
    const omega = rpm(20000), k = P.kin(theta, omega);
    const sin = Math.sin(theta), cos = Math.cos(theta);
    const height = Math.sqrt(P.E.rod ** 2 - (P.E.r * sin) ** 2);
    const x = P.E.r * (1 - cos) + P.E.rod - height;
    const velocity = omega * (P.E.r * sin + P.E.r ** 2 * sin * cos / height);
    rodError = Math.max(rodError, Math.abs(Math.hypot(k.pinX, k.wristY - k.pinY) - P.E.rod));
    crownError = Math.max(crownError, Math.abs(k.x - x), Math.abs(k.wristY + k.x - (P.E.r + P.E.rod)));
    volumeError = Math.max(volumeError, Math.abs(k.V - (P.E.vc + P.E.area * x)));
    velocityError = Math.max(velocityError, Math.abs(k.v - velocity));
    crankError = Math.max(crankError, Math.abs(k.pinX - P.E.r * sin), Math.abs(k.pinY - P.E.r * cos));
  }
  check('Exact rod and slider-crank motion', rodError < 1e-6 && crownError < 1e-6 && crankError < 1e-6
    && volumeError < 1e-12 && velocityError < 1e-6,
  { maxRodLengthError_m: rodError, maxPistonPositionError_m: crownError, maxCrankPositionError_m: crankError,
    maxVolumeError_m3: volumeError, maxVelocityError_m_s: velocityError,
    tdcPosition_m: P.kin(0, 0).x, bdcPosition_m: P.kin(Math.PI, 0).x, stroke_m: 2 * P.E.r },
  'Rod/pin/piston errors are <1 µm, and analytic velocity and cylinder volume match independently derived geometry.');

  const render = await stage();
  await example('Generic prologue reference-rig pose', () => {
    const c = P.config({ kind: 'standard', omega: rpm(4000), intakePhase: 23 * RAD, exhaustPhase: -17 * RAD });
    const row = { hi: 0.0087, he: 0.0041,
      coils: [0, 0.0010, 0.0029, 0.0053, 0.0087], coilsE: [0, 0.0008, 0.0015, 0.0029, 0.0041] };
    let error = 0, endpointError = 0, layoutOK = true, nonfinite = 0;
    for (const degrees of [0, 17, 90, 173, 180, 359, 360, 479, 540, 717, 720]) {
      const theta = degrees * RAD, pose = render.stagePose(P, c, theta, row), k = P.kin(theta, c.omega);
      required(Array.isArray(pose.valves), 'stagePose.valves must be an array.');
      nonfinite += numericProblems(pose).length;
      error = Math.max(error, Math.abs(pose.pinX - k.pinX), Math.abs(pose.pinY - k.pinY),
        Math.abs(pose.wristY - k.wristY), Math.abs(pose.rodLength - P.E.rod),
        Math.abs(pose.pistonCrownY - k.wristY - 0.020),
        Math.abs(pose.seatY - (P.E.r + P.E.rod + P.E.deck + 0.020)),
        Math.abs(pose.camRotation + theta / 2));
      layoutOK &&= pose.valves.length === 2;
      for (const side of ['intake', 'exhaust']) {
        layoutOK &&= pose.valves.filter(valve => valve.side === side).length === 1;
      }
      for (const valve of pose.valves) {
        required(valve.side === 'intake' || valve.side === 'exhaust', 'Every reference-rig valve must have its physical side.');
        const intake = valve.side === 'intake', h = intake ? row.hi : row.he;
        const nodes = intake ? row.coils : row.coilsE;
        error = Math.max(error, Math.abs(valve.x - (intake ? -0.020 : 0.020)), Math.abs(valve.z),
          Math.abs(valve.lift - h), Math.abs(valve.headY - (pose.seatY - h)),
          Math.abs(valve.stemTopY - (pose.seatY + 0.065 - h)),
          Math.abs(valve.followerY - (pose.seatY + 0.066 - h)),
          Math.abs(valve.springFixedY - (pose.seatY + 0.020)),
          Math.abs(valve.springRetainerY - (pose.seatY + 0.065 - h)));
        required(valve.springNodeY?.length === nodes.length, 'Reference spring geometry must preserve every supplied physical spring node.');
        for (let i = 0; i < nodes.length; i++) {
          error = Math.max(error, Math.abs(valve.springNodeY[i]
            - (pose.seatY + 0.020 + 0.045 * i / (nodes.length - 1) - nodes[i])));
        }
        endpointError = Math.max(endpointError,
          Math.abs(valve.springNodeY[0] - valve.springFixedY),
          Math.abs(valve.springNodeY.at(-1) - valve.springRetainerY));
      }
    }
    const fallback = render.stagePose(P, c, 0.73, { hi: row.hi, he: row.he });
    nonfinite += numericProblems(fallback).length;
    for (const valve of fallback.valves) {
      required(valve.springNodeY?.length >= 2, 'Fallback reference spring geometry must have physical endpoints.');
      endpointError = Math.max(endpointError,
        Math.abs(valve.springNodeY[0] - valve.springFixedY),
        Math.abs(valve.springNodeY.at(-1) - valve.springRetainerY));
    }
    check('Generic prologue: exact piston, two valves and spring-node coordinates', error < 1e-6
      && endpointError < 1e-6 && layoutOK && nonfinite === 0,
    { maxReferenceCoordinateError_m: error, maxSpringEndpointError_m: endpointError,
      correctIntakeExhaustLayout: layoutOK, nonfiniteValues: nonfinite,
      intakeLift_m: row.hi, exhaustLift_m: row.he, scope: 'Generic prologue pure pose only.' },
    'The generic prologue preserves its exact SI pose, fixed crown/head offset and every spring node. Historical assemblies are not certified by this unused generic pose.');
  });
  for (const side of ['intake', 'exhaust']) {
    await example(`${side}: rendered cam contact`, () => {
      const c = P.config({ plate: 'four-stroke', kind: 'standard', intakePhase: 29 * RAD, exhaustPhase: -21 * RAD });
      const points = render.stageCamOutline(P, c, side, 720);
      required(points.length >= 1440, 'stageCamOutline must sample every half cam degree.');
      let envelopeError = 0, contactError = 0, lateralError = 0, rotationError = 0;
      for (const replay of [false, true]) {
        const intakeDelta = replay ? 16 : 0, exhaustDelta = replay ? -12 : 0;
        const actual = P.config({ ...c, intakePhase: c.intakePhase + intakeDelta * RAD,
          exhaustPhase: c.exhaustPhase + exhaustDelta * RAD });
        const delta = (side === 'intake' ? intakeDelta : exhaustDelta) * RAD;
        for (let degree = 0; degree < 720; degree++) {
          const theta = degree * RAD, angle = (theta - delta) / 2;
          const row = { hi: Math.max(0, P.cam(theta, actual, 'intake').h - c.lash), he: Math.max(0, P.cam(theta, actual, 'exhaust').h - c.lash),
            intakePhase: actual.intakePhase, exhaustPhase: actual.exhaustPhase };
          const pose = render.stagePose(P, c, theta, row);
          const valve = pose.valves.find(item => item.side === side);
          const rotation = side === 'intake' ? pose.camIntakeRotation : pose.camExhaustRotation;
          required(valve && Number.isFinite(pose.camCenterY) && Number.isFinite(rotation),
            'Render pose must expose actual cam-center height and per-side replay rotation.');
          const index = ((degree - (side === 'intake' ? intakeDelta : exhaustDelta)) % 720 + 720) % 720;
          const x = points[2 * index], y = points[2 * index + 1];
          const worldX = x * Math.cos(rotation) - y * Math.sin(rotation);
          const worldY = x * Math.sin(rotation) + y * Math.cos(rotation);
          const command = P.cam(theta, actual, side), expected = c.geometry.base + command.h, derivative = 2 * command.d1;
          envelopeError = Math.max(envelopeError,
            Math.abs(x - expected * Math.sin(angle) - derivative * Math.cos(angle)),
            Math.abs(y + expected * Math.cos(angle) - derivative * Math.sin(angle)));
          rotationError = Math.max(rotationError, Math.abs(rotation - (-theta + delta) / 2));
          lateralError = Math.max(lateralError, Math.abs(worldX - derivative));
          let actualBottom = Infinity;
          for (let i = 0; i < points.length; i += 2)
            actualBottom = Math.min(actualBottom, points[i] * Math.sin(rotation) + points[i + 1] * Math.cos(rotation));
          const expectedGap = Math.max(0, c.lash - command.h);
          contactError = Math.max(contactError,
            Math.abs(pose.camCenterY + worldY - valve.followerY - expectedGap),
            Math.abs(pose.camCenterY + actualBottom - valve.followerY - expectedGap));
        }
      }
      check(`Generic prologue ${side}: actual flat-cam support, phase and lash`, envelopeError < 1e-7
        && lateralError < 1e-7 && contactError < 1e-6 && rotationError < 1e-10,
      { maxSupportEnvelopeMeshError_m: envelopeError, maxGlobalSupportHeightError_m: contactError, maxPressureLineOffsetError_m: lateralError,
        maxRecordedPhaseRotationError_rad: rotationError, replayIntakeDelta_rad: 16 * RAD, replayExhaustDelta_rad: -12 * RAD,
        intakePhase_rad: c.intakePhase, exhaustPhase_rad: c.exhaustPhase, nominalLash_m: c.lash,
        camLaw: c.camLaw, scope: 'Published four-stroke teaching rig; both rigid contours globally scanned, with quasistatic valve travel and explicit lash.' },
      'The actual support envelope includes 2h′, not a radial lift plot. Every transformed contour vertex is scanned through 720° and replayed phase changes; the follower sees the true supporting face and the configured closing lash. Unnamed numerical reference benches keep their original cam law.');
    });
  }
  await example('Rendered signed gas transport and burned-gas donor', () => {
    const area = 1e-4, base = { hi: 0.001, he: 0.001, qi: 0.001, qe: 0.001, m: 0.0002, V: 0.0001,
      intakeDensity: 1.2, exhaustDensity: 0.6, residual: 0.8, intakeResidual: 0.2, exhaustResidual: 0.9 };
    let speedError = 0, compositionError = 0;
    for (const [side, flux, expectedSpeed, expectedResidual] of [
      ['intake', 0.001, 0.001 / (1.2 * area), 0.2], ['intake', -0.001, -0.001 / (2 * area), 0.8],
      ['exhaust', 0.001, 0.001 / (2 * area), 0.8], ['exhaust', -0.001, -0.001 / (0.6 * area), 0.9],
    ]) {
      const row = { ...base, [side === 'intake' ? 'qi' : 'qe']: flux };
      speedError = Math.max(speedError, Math.abs(render.stageCurtainVelocity(row, side, area) - expectedSpeed));
      compositionError = Math.max(compositionError, Math.abs(render.stageTracerResidual(row, side, true) - expectedResidual));
    }
    const omega = 100;
    const rows = [0, Math.PI, TURN, 3 * Math.PI, CYCLE].map(theta => ({ ...base, theta, m: 0.0001,
      intakeDensity: 1, ui: 12, ue: -8 }));
    const runner = render.stageFlowTrack(rows, omega, 'ui'), curtain = render.stageCurtainTrack(rows, omega, 'intake', area);
    const closed = rows.map(row => ({ ...row, hi: 0, he: 0 }));
    const closedCurtain = render.stageCurtainTrack(closed, omega, 'intake', area);
    const theta = Math.PI / 2, cycles = 2;
    const runnerError = Math.abs(runner.at(theta, cycles) - 12 * (theta + cycles * CYCLE) / omega);
    const curtainError = Math.abs(curtain.at(theta, cycles) - 10 * (theta + cycles * CYCLE) / omega);
    const before = curtain.at(theta, cycles);
    curtain.at(3 * Math.PI, 7);
    const scrubError = Math.abs(curtain.at(theta, cycles) - before);
    check('Rendered parcels follow signed mass flow and actual upstream composition', speedError < 1e-10
      && compositionError < 1e-12 && runnerError < 1e-12 && curtainError < 1e-12 && scrubError === 0
      && closedCurtain.total === 0 && render.stageCurtainVelocity({ ...base, hi: 0 }, 'intake', area) === 0,
    { maximumCurtainVelocityError_m_s: speedError, maximumBurnedFractionError: compositionError,
      runnerIntegratedDistanceError_m: runnerError, curtainIntegratedDistanceError_m: curtainError,
      scrubRepeatError_m: scrubError, closedValveCurtainTravel_m: closedCurtain.total,
      coastingRunnerTravel_m_perCycle: runner.total },
    'Curtain motion is signed kg/s divided by actual donor density and area; gas color uses the donor burned fraction. Closed valves stop curtain parcels even while runner momentum persists, and scrub/replay never accumulates a second animation clock.');
  });
});

sections.set('cams', async () => {
  for (const kind of ['standard', 'flathead', 'pushrod', 'dohc', 'sodium', 'lash', 'float',
    'overlap', 'phaser', 'vtec', 'throttle', 'valvetronic', 'atkinson', 'multiair']) {
    await example(`${kind}: polar and phase consistency`, () => {
      const overrides = { kind, omega: rpm(6000), load: 0.8, intakePhase: 27 * RAD, exhaustPhase: -19 * RAD };
      const c = P.config(overrides), zero = P.config({ ...overrides, intakePhase: 0, exhaustPhase: 0 });
      let polarError = 0, phaseError = 0, periodicError = 0, negativeLift = 0;
      const maxima = { intake: 0, exhaust: 0 };
      for (const side of ['intake', 'exhaust']) {
        const phase = side === 'intake' ? c.intakePhase : c.exhaustPhase;
        for (let degree = 0; degree <= 720; degree++) {
          const theta = degree * RAD, value = P.cam(theta, c, side);
          const unphased = P.cam(theta - phase, zero, side);
          polarError = Math.max(polarError, Math.abs(P.camRadius(theta / 2, c, side) - P.E.base - value.h));
          phaseError = Math.max(phaseError, Math.abs(value.h - unphased.h));
          periodicError = Math.max(periodicError, Math.abs(P.cam(theta + CYCLE, c, side).h - value.h));
          negativeLift = Math.min(negativeLift, value.h);
          maxima[side] = Math.max(maxima[side], value.h);
        }
      }
      check(`${kind}: polar radius equals phased lift`, polarError < 1e-10 && phaseError < 1e-10
        && periodicError < 1e-10 && negativeLift >= -1e-12 && maxima.intake > 0 && maxima.exhaust > 0,
      { maxPolarLiftError_m: polarError, maxPhaseTranslationError_m: phaseError,
        maxPeriodicityError_m: periodicError, minimumCamLift_m: negativeLift,
        maximumIntakeLift_m: maxima.intake, maximumExhaustLift_m: maxima.exhaust,
        intakePhase_rad: c.intakePhase, exhaustPhase_rad: c.exhaustPhase },
      'r(a)=base+h(2a); positive phase delays the whole profile exactly once; crank period is 4π.');
    });
  }
  for (const kind of ['valvetronic', 'multiair']) {
    const lowConfig = P.config({ kind, load: 0.15, lift: 0.001, multi: 'early' });
    const highConfig = P.config({ kind, load: 1, lift: 0.009, multi: 'full' });
    const low = profile(lowConfig), high = profile(highConfig);
    const lowPhase = risingHalfPhase(lowConfig, low), highPhase = risingHalfPhase(highConfig, high);
    let error = 0;
    for (let degree = 0; degree <= 720; degree++) {
      const theta = degree * RAD;
      error = Math.max(error, Math.abs(P.cam(theta + lowPhase, lowConfig).h - P.cam(theta + highPhase, highConfig).h));
    }
    check(`${kind}: physical master cam is not the controlled valve trace`, error < 1e-8,
      { maxPhaseAlignedMasterProfileDifference_m: error, lowMasterLift_m: low.maximum, highMasterLift_m: high.maximum,
        lowRisingHalfLiftPhase_rad: lowPhase, highRisingHalfLiftPhase_rad: highPhase },
      'Valve-side load control does not deform the master lobe; aligning measured half-lift phase permits real compensating shaft phasing, not lift scaling.');
  }
  const c = P.config(), epsilon = 1e-4;
  let first = 0, second = 0, third = 0;
  for (const theta of [0.3, 0.8, 1.4, 2.1, 3.2]) {
    const center = P.cam(theta, c), before = P.cam(theta - epsilon, c), after = P.cam(theta + epsilon, c);
    first = Math.max(first, Math.abs(center.d1 - (after.h - before.h) / (2 * epsilon)));
    second = Math.max(second, Math.abs(center.d2 - (after.d1 - before.d1) / (2 * epsilon)));
    third = Math.max(third, Math.abs(center.d3 - (after.d2 - before.d2) / (2 * epsilon)));
  }
  check('Cam derivatives describe the same physical lobe', first < 1e-6 && second < 1e-5 && third < 1e-4,
    { finiteDifferenceStep_rad: epsilon, maxFirstDerivativeError_m_rad: first,
      maxSecondDerivativeError_m_rad2: second, maxThirdDerivativeError_m_rad3: third },
    'Independent finite differences of lift, velocity and acceleration agree with the derivatives used to drive inertia and contact.');
});

sections.set('conservation', async () => {
  for (const speed of [800, 6000, 20000]) {
    await example(`closed cylinder at ${speed} RPM`, () => {
      const result = sim({ kind: 'closed', omega: rpm(speed), load: 0 });
      inspectCycle(`closed ${speed} RPM`, result);
      const { rows, c } = result, first = rows[0];
      required(Number.isFinite(c.gamma) && c.gamma > 1 && c.gamma < 2, 'Closed-cycle config must expose gamma.');
      let pressureError = 0, temperatureError = 0, massError = 0, valveLift = 0;
      for (const row of rows) {
        pressureError = Math.max(pressureError, rel(row.P, first.P * (first.V / row.V) ** c.gamma));
        temperatureError = Math.max(temperatureError, rel(row.T, first.T * (first.V / row.V) ** (c.gamma - 1)));
        massError = Math.max(massError, rel(row.m, first.m));
        valveLift = Math.max(valveLift, Math.abs(row.hi), Math.abs(row.he));
      }
      const netWork = work(rows), normalizedWork = Math.abs(netWork) / (first.P * P.E.vd);
      check(`closed ${speed} RPM: reversible adiabatic invariant`, pressureError < 0.01 && temperatureError < 0.01
        && normalizedWork < 0.01 && valveLift === 0,
      { gamma: c.gamma, maxRelativePressureError: pressureError, maxRelativeTemperatureError: temperatureError,
        netWork_J: netWork, normalizedClosedLoopWork: normalizedWork, maximumValveLift_m: valveLift },
      'Independent P∝V^(−γ), T∝V^(1−γ) and reversible zero net work errors are each <1%; both valves stay closed.');
      check(`closed ${speed} RPM: conserved trapped mass`, massError < 0.001,
        { maxRelativeMassError: massError, initialMass_kg: first.m, finalMass_kg: rows.at(-1).m },
        'Trapped mass changes by <0.1% anywhere in the closed cycle.');
    });
  }
  await example('MultiAir double opening retains the second pulse', () => {
    const result = sim({ kind: 'multiair', multi: 'double', omega: rpm(2500), load: 0.85 });
    checkFinalCharge('MultiAir double opening', result);
    const firstBurn = result.rows.findIndex(row => row.burn > 0);
    let lastClosure = NaN, closures = 0;
    for (let i = 1; i < firstBurn; i++) {
      if (result.rows[i].theta > 20 * RAD && result.rows[i - 1].hi > 1e-6 && result.rows[i].hi <= 1e-6) {
        closures++;
        lastClosure = result.rows[i].theta;
      }
    }
    check('MultiAir charge is captured after the final hydraulic pulse', closures >= 2
      && Math.abs(result.metrics.trappedAngle - lastClosure) <= RAD + 1e-10,
    { resolvedClosuresBeforeIgnition: closures, lastSampledClosure_rad: lastClosure,
      reportedTrappedAngle_rad: result.metrics.trappedAngle, trappedFreshAir_kg: result.metrics.trappedFresh,
      volumetricEfficiency: result.metrics.ve },
    'A real double opening has at least two closures; trapped-charge sampling uses the final one, within one recorded crank degree.');
  });
});

sections.set('stability', async () => {
  for (const spring of ['steel', 'pneumatic']) {
    for (const speed of [800, 2000, 6000, 12000, 20000]) {
      for (const load of [0, 0.25, 0.5, 0.75, 1]) {
        await example(`${spring}, load ${load}, ${speed} RPM`, () => {
          inspectCycle(`${spring}, load ${load}, ${speed} RPM`, sim({ kind: 'standard', spring, omega: rpm(speed), load }),
            { allowSteelFloat: spring === 'steel' });
        });
      }
    }
  }
});

sections.set('presets', async () => {
  const [list, catalog] = await Promise.all([chapters(), museumPlates()]);
  for (let chapterIndex = 0; chapterIndex < list.length; chapterIndex++) {
    const chapter = list[chapterIndex];
    required(Array.isArray(chapter.presets) && chapter.presets.length > 0, `Chapter ${chapterIndex + 1} has no presets.`);
    for (let presetIndex = 0; presetIndex < chapter.presets.length; presetIndex++) {
      const preset = chapter.presets[presetIndex];
      await example(`chapter ${chapterIndex + 1}, preset ${presetIndex + 1}`, () => {
        required(typeof preset.name === 'string' && preset.name.length > 0, 'Every preset needs a name.');
        required(preset.c && typeof preset.c === 'object' && !Array.isArray(preset.c), 'Preset c must contain SI overrides.');
        required(numericProblems(preset.c, 'c').length === 0, 'Preset numeric overrides must be finite.');
        const label = `${chapterIndex + 1}.${presetIndex + 1} ${preset.name}`;
        const result = sim(preset.c);
        const plate = catalog.find(entry => (entry.variant || entry.id) === preset.c.plate && entry.kind === preset.c.kind);
        check(`${label}: explicit published hardware selection`, Boolean(plate) || (chapterIndex === 0 && !preset.c.plate),
          { chapter: chapterIndex, plate: preset.c.plate ?? null, kind: preset.c.kind,
            publishedCatalogId: plate?.id ?? null, config: preset.c },
          'Every historical chapter preset resolves to a published named plate with SI settings; only the generic prologue may have no historical plate.');
        inspectCycle(label, result, { nominal: true });
        if (plate && result.c.thermodynamic !== false) inspectHistoricalIdentity(label, result.c);
      });
    }
  }
});

sections.set('historical', async () => {
  const [catalog, chapterList] = await Promise.all([museumPlates(), chapters()]);
  const seen = new Set(), duplicateIds = [], malformed = [];
  for (let i = 0; i < catalog.length; i++) {
    const entry = catalog[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) { malformed.push(i); continue; }
    if (seen.has(entry.id)) duplicateIds.push(entry.id);
    seen.add(entry.id);
    if (typeof entry.id !== 'string' || entry.id.length === 0 || typeof entry.kind !== 'string'
      || !Number.isInteger(entry.chapter) || entry.chapter < 0 || entry.chapter >= chapterList.length
      || !entry.config || typeof entry.config !== 'object' || Array.isArray(entry.config)
      || numericProblems(entry.config, 'config').length !== 0 || typeof entry.kinematicsOnly !== 'boolean'
      || !Array.isArray(entry.sources) || entry.sources.length === 0
      || !entry.sources.every(source => source && typeof source.url === 'string' && typeof source.locator === 'string')) malformed.push(i);
  }
  check('Every published named plate has an exact testable SI configuration', malformed.length === 0 && duplicateIds.length === 0,
    { publishedPlates: catalog.length, malformedEntryIndices: malformed, duplicateIds },
    'script#museum-plates is application/json; every unique named entry has an integer chapter, its exact resolved config, explicit kinematics-only status and locatable source evidence.');

  const published = new Set(catalog.filter(entry => entry?.config).map(entry => entry.config.plate));
  const expected = [...new Set([...historicalDimensions.keys(), ...historicalFlatCamFixtures.keys(),
    'stephenson', 'corliss', 'corliss1849', 'otto', 'fiat-1969', 'vtec-e', 'atkinson-1882'])];
  const missing = expected.filter(plate => !published.has(plate));
  const historicalCoverage = check('Named historical hardware remains reachable in the published catalog', missing.length === 0,
    { independentlyCoveredPlateCount: expected.length, missingPlates: missing,
      physicalFlatFollowerCamScope: [...historicalFlatCamFixtures].map(([plate, fixture]) => ({ plate, sides: fixture.sides, baseRadius_m: fixture.base })),
      modifiedCamProfiles: [], legacyNonFlatFollowerReferences: [...historicalNonFlatCamReferences.keys()] },
    'The named sourced-dimension fixtures and distinct steam, flame-slide, variable-fulcrum, economy-VTEC and opposed-piston mechanisms must remain published selections.');

  for (let i = 0; i < catalog.length; i++) {
    const entry = catalog[i];
    await example(`${entry?.id ?? i}: exact published configuration`, () => {
      required(entry && entry.config && typeof entry.config === 'object', 'Each plate must supply its exact config.');
      const config = entry.config, original = JSON.stringify(config), result = sim(config);
      const modifiedSides = historicalCamSides.filter(side => (result.c[side + 'CamLaw'] ?? result.c.camLaw) === 'support-c3');
      if (modifiedSides.length) historicalCoverage.metrics.modifiedCamProfiles.push({ catalogId: entry.id, plate: config.plate,
        sides: modifiedSides, scope: config.plate === 'egr-1973' ? 'Matched gas-bench cam law; this plate shows the EGR valve, not engine cams.'
          : 'Physical follower classification and independent support tests are listed separately.' });
      const correctMode = entry.kinematicsOnly === (config.thermodynamic === false)
        && entry.kinematicsOnly === (result.c.thermodynamic === false)
        && entry.kinematicsOnly === (result.thermodynamic === false);
      const controls = Object.entries(entry.when ?? {}).every(([key, value]) => config[key] === value);
      const outcome = check(`${entry.id}: execute the exact published plate configuration`, correctMode && controls
        && config.kind === entry.kind && config.plate === (entry.variant || entry.id)
        && Number.isFinite(config.omega) && config.omega > 0 && result.c.kind === entry.kind
        && result.c.plate === config.plate && JSON.stringify(config) === original,
      { chapter: entry.chapter, catalogId: entry.id, publishedConfig: config,
        returnedPlate: result.c.plate, returnedKind: result.c.kind, kinematicsOnly: entry.kinematicsOnly,
        scope: entry.kinematicsOnly ? 'Kinematics only; no gas output.'
          : 'Reconstructed mechanism and educational gas-model consistency; not historical performance certification.',
        declaredApproximation: entry.approx },
      'The test executes the exact public config with its plate and SI operating overrides, including edition-selecting controls. Kinematics-only status must agree between catalog, config and returned data.');
      outcome.classification = entry.kinematicsOnly ? 'kinematics-only' : 'reconstructed-model-consistency';
      outcome.certifiesHistoricalPerformance = false;
      inspectCycle(entry.id, result, { nominal: true });
      if (entry.kinematicsOnly) return;
      inspectHistoricalGeometry(entry, result);
      if (result.c.kind === 'steam') inspectSteamCycle(entry.id, result);
      else inspectRecordedAreas(entry.id, result);
    });
  }

  await example('Atkinson differential coordinate witness', inspectDifferentialCoordinates);
  await example('Fiat patent coordinate witness', inspectTorazzaCoordinates);
  await example('Stephenson finite-link coordinate witness', inspectSteamLinkageCoordinates);
  await example('Later Corliss releasing-gear coordinate witness', inspectCorlissCoordinates);
  await example('Original Corliss beam-patent coordinate witness', inspectOriginalCorlissCoordinates);
  await example('Otto slide and flame-passage coordinate witness', inspectOttoCoordinates);
  const priusEntry = catalog.find(entry => entry?.config?.plate === 'prius-1nz');
  const mazdaEntry = catalog.find(entry => entry?.config?.plate === 'mazda-kjzem');
  await example('Distinct late-closing operating modes', () => {
    required(priusEntry && mazdaEntry, 'Both Prius and Mazda Miller plates must be published.');
    inspectHistoricalMillerModes(priusEntry, mazdaEntry);
  });

  for (const entry of catalog) {
    if (!entry?.config) continue;
    const plate = entry.config.plate;
    if (historicalFlatCamFixtures.has(plate) || historicalNonFlatCamReferences.has(plate)) {
      await example(`${entry.id}: physical cam support and follower classification`, () => inspectHistoricalCamSupport(entry));
    }
    if (plate === 'b16a-1989' || plate === 'i-vtec-k20') {
      await example(`${entry.id}: both-side historical VTEC`, () => inspectPerformanceVtec(entry));
    } else if (plate === 'vtec-e') {
      await example(`${entry.id}: individual economy intake valves`, () => inspectEconomyVtec(entry));
    }
    if (entry.kind === 'deactivation') await example(`${entry.id}: OEM firing schedules`, () => inspectHistoricalV8(entry));
    if (entry.kind === 'phaser' || plate === 'i-vtec-k20') await example(`${entry.id}: physical phaser limits`, () => inspectHistoricalPhaser(entry));
    if (plate === 'koenigsegg-tfg') await example(`${entry.id}: staged exhaust hardware`, () => inspectTfgExhaust(entry));
    if (plate === 'bmw-n42') await example(`${entry.id}: original variable-lift range`, () => inspectNamedVariableLift(entry));
    if (plate === 'fiat-mito') await example(`${entry.id}: actual master/slave travel`, () => inspectNamedMultiAir(entry));
    if (plate === 'buick-ohv-hydraulic') await example(`${entry.id}: physical lifter leverage`, () => inspectNamedLifterLeverage(entry));
    if (plate === 'ducati-125-trialbero') await example(`${entry.id}: sourced closing-cam clearance`, () => inspectDucatiClosingClearance(entry));
    if (plate === 'ducati-125-trialbero' || plate === 'peugeot-l76-1912') {
      await example(`${entry.id}: actual-dimension closed-air conservation`, () => inspectHistoricalAirBench(entry));
    }
    if (['peugeot-l76-1912', 'buick-ohv-mechanical', 'buick-ohv-hydraulic'].includes(plate)) {
      await example(`${entry.id}: independent nominal travel`, () => inspectHistoricalTravel(entry));
    }
    if (entry.kind === 'steam' && !entry.kinematicsOnly) {
      await example(`${entry.id}: actual cutoff work sweep`, () => {
        const cutoffs = plate === 'corliss' ? [0.15, 0.40] : [0.20, 0.70];
        const short = sim({ ...entry.config, cutoff: cutoffs[0] }), long = sim({ ...entry.config, cutoff: cutoffs[1] });
        for (const [label, result] of [['short admission', short], ['long admission', long]]) {
          inspectSteamCycle(`${entry.id} ${label}`, result);
          inspectEnergy(`${entry.id} ${label}`, result);
        }
        const shortWork = work(short.rows), longWork = work(long.rows);
        check(`${entry.id}: later actual cutoff gives different positive work`, shortWork > 0 && longWork > shortWork
          && long.metrics.admittedMass > short.metrics.admittedMass
          && long.metrics.cutoffActualLeft > short.metrics.cutoffActualLeft
          && long.metrics.cutoffActualRight > short.metrics.cutoffActualRight,
        { shortRequestedCutoff: cutoffs[0], longRequestedCutoff: cutoffs[1],
          shortActualCapCutoff: short.metrics.cutoffActualLeft, longActualCapCutoff: long.metrics.cutoffActualLeft,
          shortActualRodCutoff: short.metrics.cutoffActualRight, longActualRodCutoff: long.metrics.cutoffActualRight,
          integratedShortWork_J: shortWork, integratedLongWork_J: longWork,
          shortAdmittedMass_kg: short.metrics.admittedMass, longAdmittedMass_kg: long.metrics.admittedMass },
        'A real change in both admission-closing piston travels changes the independently integrated two-face indicator work; neither zero admission nor a decorative cutoff slider passes.');
      });
    }
  }
});

sections.set('steam', async () => {
  const short = sim({ kind: 'steam', omega: rpm(180), cutoff: 0.2 });
  const long = sim({ kind: 'steam', omega: rpm(180), cutoff: 0.7 });
  for (const [name, result] of [['short admission', short], ['long admission', long]]) {
    const measuredWork = work(result.rows), admitted = result.metrics.admittedMass;
    const g = result.c.geometry, area = Math.PI * g.bore ** 2 / 4;
    const annulus = area - Math.PI * g.rodDiameter ** 2 / 4;
    const measuredMEP = measuredWork / (2 * g.stroke * (area + annulus)), measuredSpecific = measuredWork / admitted;
    check(`${name}: integrated steam work and admission`, Number.isFinite(admitted) && admitted > 0
      && measuredWork > 0 && measuredSpecific > 0
      && rel(result.metrics.work, measuredWork) < 0.01 && rel(result.metrics.mep, measuredMEP) < 0.01
      && rel(result.metrics.specificWork, measuredSpecific) < 0.01,
    { cutoff: result.c.cutoff, integratedWork_J_per720deg: measuredWork, reportedWork_J_per720deg: result.metrics.work,
      admittedMass_kg_per720deg: admitted, integratedMEP_Pa: measuredMEP, reportedMEP_Pa: result.metrics.mep,
      integratedSpecificWork_J_kg: measuredSpecific, reportedSpecificWork_J_kg: result.metrics.specificWork },
    'The 720° trace contains two revolutions of a double-acting cylinder: W=∮P dV+∮Prod dVrod, MEP=W/[2·stroke·(cap area+rod annulus)], and specific work=W/admitted mass; agreement is <1%.');
  }
  check('Steam cutoff trades pulling work for steam economy', long.metrics.mep > short.metrics.mep
    && short.metrics.specificWork > long.metrics.specificWork
    && long.metrics.admittedMass > short.metrics.admittedMass,
  { shortCutoff: short.c.cutoff, longCutoff: long.c.cutoff, shortMEP_Pa: short.metrics.mep, longMEP_Pa: long.metrics.mep,
    shortSpecificWork_J_kg: short.metrics.specificWork, longSpecificWork_J_kg: long.metrics.specificWork,
    shortAdmission_kg: short.metrics.admittedMass, longAdmission_kg: long.metrics.admittedMass },
  'Longer admission increases MEP and admitted mass; earlier cutoff yields more indicated work per kilogram.');
});

sections.set('automatic', async () => {
  const speed = 1200, dt = 0.00002, count = 4000;
  const pressure = time => time <= 0.04 ? 80000 : 100000;
  const automatic = trainTrace(P.config({ kind: 'automatic', omega: rpm(speed), load: 1, lash: 0 }), dt, count, pressure);
  const driven = trainTrace(P.config({ kind: 'standard', omega: rpm(speed), load: 1, lash: 0 }), dt, count, pressure);
  const autoPeaks = liftPeaks(automatic, 0, CYCLE), drivenPeaks = liftPeaks(driven, 0, CYCLE);
  const maxAuto = Math.max(...automatic.map(row => row.hi));
  check('Pressure-operated valve flutters more than a cam-driven valve', autoPeaks.length >= 2
    && autoPeaks.length > drivenPeaks.length && maxAuto > 0.0001,
  { speedRPM: speed, pressureDrop_Pa: 20000, pressureRecoveryTime_s: 0.04, traceDuration_s: dt * count,
    sampleTime_s: dt, automaticLiftPeaks_m: autoPeaks, camDrivenLiftPeaks_m: drivenPeaks,
    minimumResolvedProminence_m: 0.0001, maximumAutomaticLift_m: maxAuto },
  'Under the same pressure step, a passive suction valve has at least two resolved peaks and more flutter than the cam-driven train.');
  const low = sim({ kind: 'automatic', omega: rpm(1000), load: 1 });
  const high = sim({ kind: 'automatic', omega: rpm(5000), load: 1 });
  const lowPeaks = liftPeaks(low.rows), highPeaks = liftPeaks(high.rows);
  const lowFlutter = flutterTravel(low.rows), highFlutter = flutterTravel(high.rows);
  const lowLocal = suctionRebounds(low), highLocal = suctionRebounds(high);
  check('High-RPM suction valve flutters against sustained opening demand', highLocal.amplitude > lowLocal.amplitude
    && highLocal.amplitude > 0.0001,
  { lowRPM: 1000, highRPM: 5000, fixedLoad: 1,
    lowLocalizedReboundAmplitude_m: lowLocal.amplitude, highLocalizedReboundAmplitude_m: highLocal.amplitude,
    lowResolvedRebounds: lowLocal.rebounds, highResolvedRebounds: highLocal.rebounds,
    fullOpenEquilibriumPressureDrop_Pa: highLocal.fullOpenDrop,
    lowGlobalExcessReboundTravel_m: lowFlutter.amplitude, highGlobalExcessReboundTravel_m: highFlutter.amplitude,
    lowClosedCycleTotalVariation_m: lowFlutter.variation, highClosedCycleTotalVariation_m: highFlutter.variation,
    lowCycleLiftPeaks_m: lowPeaks, highCycleLiftPeaks_m: highPeaks },
  'Same automatic mechanism/load: high RPM increases resolved peak→trough→peak rebound above 0.1 mm while quasi-static force continuously demands full opening; pressure-driven closures are not counted as flutter.');
  checkFinalCharge('automatic 1000 RPM', low);
  checkFinalCharge('automatic 5000 RPM', high);
  check('Suction valve loses volumetric efficiency at speed', Number.isFinite(low.metrics.ve) && Number.isFinite(high.metrics.ve)
    && low.metrics.ve > high.metrics.ve && high.metrics.ve > 0,
    { lowRPM: 1000, highRPM: 5000, lowVE: low.metrics.ve, highVE: high.metrics.ve,
      lowInductedMass_kg: low.metrics.inletMass, highInductedMass_kg: high.metrics.inletMass,
      lowCycleLiftPeaks_m: lowPeaks, highCycleLiftPeaks_m: highPeaks,
      lowMaxLift_m: Math.max(...low.rows.map(row => row.hi)), highMaxLift_m: Math.max(...high.rows.map(row => row.hi)) },
    'At fixed full intake supply, a lagging suction valve fills the cylinder less effectively at 5000 than at 1000 RPM.');
});

sections.set('contact', async () => {
  const speed = 23000, step = 0.5 * RAD, dt = step / rpm(speed), stepsPerCycle = 1440;
  const traces = {};
  for (const spring of ['steel', 'pneumatic']) {
    traces[spring] = trainTrace(P.config({ kind: 'float', omega: rpm(speed), load: 1, spring, lash: 0 }),
      dt, 3 * stepsPerCycle, () => 100000, 2 * stepsPerCycle);
  }
  const steelReaction = minmax(traces.steel.map(row => row.reaction));
  const airReaction = minmax(traces.pneumatic.map(row => row.reaction));
  const steelGap = Math.max(...traces.steel.map(row => row.gap));
  const airGap = Math.max(...traces.pneumatic.map(row => row.gap));
  const steelSeparatedForce = Math.max(0, ...traces.steel.filter(row => row.gap > 1e-6).map(row => Math.abs(row.force)));
  check('Steel float emerges from negative required reaction', steelReaction.min < 0 && Number.isFinite(steelGap) && steelGap > 1e-6
    && steelSeparatedForce < 1e-6,
  { speedRPM: speed, equalCylinderAndPortPressure_Pa: 100000,
    minimumRequiredReaction_N: steelReaction.min, maximumRequiredReaction_N: steelReaction.max,
    maximumSeparation_m: steelGap, maximumActualForceWhileSeparated_N: steelSeparatedForce },
  'Above 20000 RPM a steel train demands negative cam reaction and develops >1 µm separation; actual contact force then becomes zero.');
  check('Pneumatic return retains positive cam contact above 20000 RPM', airReaction.min > 0 && airGap < 1e-6,
    { speedRPM: speed, equalCylinderAndPortPressure_Pa: 100000,
      minimumRequiredReaction_N: airReaction.min, maximumRequiredReaction_N: airReaction.max,
      maximumSeparation_m: airGap },
    'At the same speed, pressure and lobe, pneumatic return keeps required reaction positive and separation <1 µm.');
});

sections.set('backflow', async () => {
  const idle = sim({ kind: 'overlap', omega: rpm(850), load: 0.22, egr: 0 });
  const fast = sim({ kind: 'overlap', omega: rpm(5000), load: 1, lambda: 1.18, egr: 0 });
  const measurements = [];
  for (const [name, result] of [['idle', idle], ['fast', fast]]) {
    const reverse = reverseFlowMass(result.rows, 'qi', result.c.omega);
    const overlapReverse = reverseFlowMass(result.rows, 'qi', result.c.omega, 0, 40 * RAD)
      + reverseFlowMass(result.rows, 'qi', result.c.omega, CYCLE - 40 * RAD, CYCLE);
    const fraction = overlapReverse / result.metrics.inletMass;
    measurements.push({ name, reverse, overlapReverse, fraction,
      residual: result.rows[270].residual, minimumIntakeFlow: Math.min(...result.rows.map(row => row.qi)) });
  }
  const low = measurements[0], high = measurements[1];
  check('Idle overlap produces measured intake backflow and trapped dilution', low.overlapReverse > 0
    && low.minimumIntakeFlow < 0 && low.fraction > high.fraction && low.residual > high.residual,
  { idleSpeedRPM: 850, fastSpeedRPM: 5000,
    idleReverseIntake_kg: low.reverse, fastReverseIntake_kg: high.reverse,
    idleOverlapReverseIntake_kg: low.overlapReverse, fastOverlapReverseIntake_kg: high.overlapReverse,
    idleOverlapReverseChargeFraction: low.fraction, fastOverlapReverseChargeFraction: high.fraction,
    idleCompressionResidualFraction: low.residual, fastCompressionResidualFraction: high.residual,
    idleMinimumIntakeFlow_kg_s: low.minimumIntakeFlow, fastMinimumIntakeFlow_kg_s: high.minimumIntakeFlow,
    reportedIdleBackflow_kg: idle.metrics.backflow, reportedFastBackflow_kg: fast.metrics.backflow },
  'Signed physical flow reverses at idle overlap; reverse charge fraction and compression dilution are higher than during fast breathing.');
  const scavenging = exchangeWindows(fast, [row => row.hi - 1e-6, row => row.he - 1e-6,
    row => row.qi, row => row.qe, row => fast.c.exhaustP - row.exhaustP]);
  check('High-speed overlap produces actual suction-assisted through-flow', scavenging.angle_rad > 0
    && scavenging.intakeMass_kg > 0 && scavenging.exhaustMass_kg > 0
    && scavenging.minExhaustP_Pa < fast.c.exhaustP && fast.metrics.scavengedFresh > 0,
  { speedRPM: 5000, load: 1, lambda: fast.c.lambda, ...scavenging,
    reportedFreshChargeScavenged_kg: fast.metrics.scavengedFresh,
    maximumExhaustPressureDeficit_Pa: fast.c.exhaustP - scavenging.minExhaustP_Pa },
  'Both valves are physically open, qi and qe are positive together, and exhaust-runner pressure is below its boundary; this is through-flow, not merely absence of intake reversion.');
  const lateFilling = exchangeWindows(fast, [row => row.theta - Math.PI, row => 2 * Math.PI - row.theta,
    row => row.hi - 1e-6, row => row.qi]);
  check('Intake momentum continues actual filling beyond BDC', lateFilling.angle_rad > 0 && lateFilling.intakeMass_kg > 0,
    { speedRPM: 5000, intakeBDC_rad: Math.PI, ...lateFilling },
    'The inertance model admits positive actual intake flux with the valve open after 180° BDC, during the compression stroke.');
});

sections.set('dilution', async () => {
  const baseline = sim({ kind: 'overlap', omega: rpm(5000), load: 1, lambda: 1.18, egr: 0 });
  const diluted = sim({ kind: 'overlap', omega: rpm(5000), load: 1, lambda: 1.18, egr: 0.09 });
  const basePeak = Math.max(...baseline.rows.map(row => row.T)), dilutePeak = Math.max(...diluted.rows.map(row => row.T));
  const baseHot = hotAngle(baseline.rows), diluteHot = hotAngle(diluted.rows);
  for (const [name, result, measured] of [['undiluted', baseline, baseHot], ['diluted', diluted, diluteHot]]) {
    check(`${name}: exposure is measured above 1300°C`, result.metrics.hotThreshold === HOT_K
      && Math.abs(result.metrics.hotAngle - measured) < 2 * RAD,
    { threshold_K: HOT_K, reportedThreshold_K: result.metrics.hotThreshold, measuredHotAngle_rad: measured,
      reportedHotAngle_rad: result.metrics.hotAngle, measuredExposure_s: measured / result.c.omega,
      maxExposureDisagreement_rad: 2 * RAD },
    'Hot exposure uses 1573.15 K; independent threshold-crossing integration agrees within two recorded crank degrees.');
  }
  check('Dilution lowers peak temperature and hot exposure', [basePeak, dilutePeak, baseline.metrics.peakT, diluted.metrics.peakT].every(Number.isFinite)
    && dilutePeak < basePeak && baseHot > 0 && diluteHot < baseHot
    && diluted.metrics.peakT < baseline.metrics.peakT && diluted.metrics.hotAngle < baseline.metrics.hotAngle
    && diluted.rows[270].residual > baseline.rows[270].residual,
  { baselinePeak_K: basePeak, dilutedPeak_K: dilutePeak, baselineHotAngle_rad: baseHot, dilutedHotAngle_rad: diluteHot,
    baselineExposure_s: baseHot / baseline.c.omega, dilutedExposure_s: diluteHot / diluted.c.omega,
    baselineCompressionDilution: baseline.rows[270].residual, dilutedCompressionDilution: diluted.rows[270].residual,
    externalEGRFraction: diluted.c.egr },
  'At identical speed, full throttle and λ=1.18, 9% recirculated exhaust increases dilution and reduces peak T and exposure above 1573.15 K.');
  const baselineC = basePeak - 273.15, dilutedC = dilutePeak - 273.15;
  check('Measured temperatures support the film comparison', Math.abs(baselineC - 2200) < 50 && Math.abs(dilutedC - 1950) < 50,
    { baselinePeak_degC: baselineC, dilutedPeak_degC: dilutedC, reduction_K: basePeak - dilutePeak,
      filmBaseline_degC: 2200, filmDiluted_degC: 1950, allowedApproximation_K: 50,
      lambda: baseline.c.lambda, baselineEGRFraction: baseline.c.egr, dilutedEGRFraction: diluted.c.egr },
    'The same UI preset pair supports the film’s approximate 2200°C versus 1950°C comparison within 50 K each.');
});

sections.set('vtec', async () => {
  const cases = [
    { name: 'idle', speed: 800, load: 0.15, expected: 'mild' },
    { name: 'low-speed WOT', speed: 1800, load: 1, expected: 'mild' },
    { name: 'high-speed unloaded', speed: 7600, load: 0.15, expected: 'mild' },
    { name: 'high-speed WOT', speed: 7600, load: 1, expected: 'high' },
  ];
  const profiles = new Map();
  for (const item of cases) {
    const c = P.config({ kind: 'vtec', omega: rpm(item.speed), load: item.load, lobe: 'auto' });
    const automatic = profile(c), expected = profile(P.config({ ...c, lobe: item.expected }));
    const error = profileError(automatic, expected);
    profiles.set(item.name, automatic);
    check(`VTEC ${item.name}: correct physical lobe`, error < 1e-10,
      { speedRPM: item.speed, load: item.load, expectedLobe: item.expected, maxProfileError_m: error,
        maxLift_m: automatic.maximum, durationAbove1um_rad: automatic.duration },
      `Automatic VTEC selects the ${item.expected} master lobe at this speed and load, not speed alone.`);
  }
  const idle = profiles.get('idle'), wot = profiles.get('high-speed WOT');
  check('VTEC WOT is higher and longer than idle', wot.maximum > idle.maximum && wot.duration > idle.duration,
    { idleLift_m: idle.maximum, wotLift_m: wot.maximum, idleDuration_rad: idle.duration, wotDuration_rad: wot.duration },
    'The locked high-speed WOT lobe provides both more lift and longer duration than the unlocked idle lobes.');
  const solved = {};
  for (const [regime, speed, load] of [['WOT', 7600, 1], ['idle', 800, 0.15]]) {
    solved[regime] = {};
    for (const lobe of ['mild', 'high']) {
      const result = sim({ kind: 'vtec', omega: rpm(speed), load, lobe });
      inspectCycle(`VTEC ${regime} forced ${lobe}`, result);
      checkFinalCharge(`VTEC ${regime} forced ${lobe}`, result);
      solved[regime][lobe] = result;
    }
  }
  const mildWOT = solved.WOT.mild, highWOT = solved.WOT.high;
  check('VTEC high lobe improves actual WOT filling at the same RPM', highWOT.metrics.ve > mildWOT.metrics.ve
    && highWOT.metrics.trappedFresh > mildWOT.metrics.trappedFresh,
  { speedRPM: 7600, fixedLoad: 1, mildVE: mildWOT.metrics.ve, highVE: highWOT.metrics.ve,
    mildTrappedFreshAir_kg: mildWOT.metrics.trappedFresh, highTrappedFreshAir_kg: highWOT.metrics.trappedFresh,
    mildInletMass_kg: mildWOT.metrics.inletMass, highInletMass_kg: highWOT.metrics.inletMass,
    mildIMEP_Pa: mildWOT.metrics.imep, highIMEP_Pa: highWOT.metrics.imep,
    mildFinalClosingAngle_rad: mildWOT.metrics.trappedAngle, highFinalClosingAngle_rad: highWOT.metrics.trappedAngle },
  'Periodic gas solves at identical 7600 RPM and full load trap more fresh air and deliver higher VE with the high lobe than with the mild lobe.');
  const mildIdle = solved.idle.mild, highIdle = solved.idle.high;
  const overlap = [row => row.hi - 1e-6, row => row.he - 1e-6];
  const mildReturn = exchangeWindows(mildIdle, [...overlap, row => -row.qi]);
  const highReturn = exchangeWindows(highIdle, [...overlap, row => -row.qi]);
  const mildExhaust = exchangeWindows(mildIdle, [...overlap, row => -row.qe]);
  const highExhaust = exchangeWindows(highIdle, [...overlap, row => -row.qe]);
  check('VTEC mild lobe reduces actual idle burned-gas backflow', highReturn.burnedIntakeReversion_kg > 0
    && mildReturn.burnedIntakeReversion_kg < highReturn.burnedIntakeReversion_kg,
  { speedRPM: 800, fixedLoad: 0.15, mildBurnedIntakeReversion: mildReturn, highBurnedIntakeReversion: highReturn,
    mildBurnedExhaustIngress: mildExhaust, highBurnedExhaustIngress: highExhaust,
    mildTrappedResidualFraction: mildIdle.metrics.residual, highTrappedResidualFraction: highIdle.metrics.residual,
    mildVE: mildIdle.metrics.ve, highVE: highIdle.metrics.ve },
  'At identical idle speed/load, the mild lobe returns less actual burned cylinder gas to the intake during overlap; exhaust-ingress quantities are reported separately without presuming the other flow direction.');
});

sections.set('load', async () => {
  const target = 250000, speed = 2000;
  const measured = [];
  for (const kind of ['throttle', 'valvetronic', 'atkinson']) {
    await example(`${kind}: matched indicated load`, () => {
      const result = sim({ kind, omega: rpm(speed), targetIMEP: target, load: 0.3 });
      const netWork = work(result.rows), pumpWork = pumpingWork(result.rows);
      const imep = netWork / P.E.vd, pmep = pumpWork / P.E.vd;
      measured.push({ kind, imep, pmep, manifoldP: result.metrics.manifoldP, result });
      check(`${kind}: independently integrated target IMEP`, rel(imep, target) <= 0.01
        && rel(result.metrics.imep, imep) < 0.01
        && rel(result.metrics.pmep, pmep, 1000) < 0.01,
      { speedRPM: speed, targetIMEP_Pa: target, integratedIMEP_Pa: imep, reportedIMEP_Pa: result.metrics.imep,
        relativeTargetError: rel(imep, target), integratedWork_J: netWork, integratedPumpingWork_J: pumpWork,
        integratedPMEP_Pa: pmep, reportedPMEP_Pa: result.metrics.pmep, manifoldP_Pa: result.metrics.manifoldP },
      'Actual ∮P dV/vd matches the light-load target within ±1%; reported net IMEP and correctly bounded PMEP agree within 1%.');
    });
  }
  required(measured.length === 3, 'All three matched-load simulations must complete.');
  const throttle = measured.find(item => item.kind === 'throttle');
  const valve = measured.find(item => item.kind === 'valvetronic');
  const atkinson = measured.find(item => item.kind === 'atkinson');
  const spread = Math.max(...measured.map(item => item.imep)) - Math.min(...measured.map(item => item.imep));
  check('Matched-load valve control reduces the pumping loop', spread / target <= 0.01
    && Math.abs(valve.pmep) < Math.abs(throttle.pmep) && Math.abs(atkinson.pmep) < Math.abs(throttle.pmep)
    && valve.manifoldP > throttle.manifoldP && atkinson.manifoldP > throttle.manifoldP,
  { relativeIMEPSpread: spread / target, throttlePMEP_Pa: throttle.pmep,
    valvetronicPMEP_Pa: valve.pmep, atkinsonPMEP_Pa: atkinson.pmep,
    throttleMAP_Pa: throttle.manifoldP, valvetronicMAP_Pa: valve.manifoldP, atkinsonMAP_Pa: atkinson.manifoldP },
  'At the same speed and IMEP (pairwise spread ≤1%), Valvetronic and Atkinson use higher MAP and PMEP closer to zero than throttling.');
});

sections.set('deactivation', async () => {
  const target = 250000, speed = 2000;
  const results = [];
  for (const firing of ['all', 'half']) {
    const result = sim({ kind: 'deactivation', firing, omega: rpm(speed), targetIMEP: target, load: 0.3 });
    required(result.active?.rows && result.resting?.rows, 'V8 results must retain actual active and trapped resting cycles.');
    const fraction = result.metrics.fraction;
    const activeWork = work(result.active.rows), restingWork = work(result.resting.rows);
    const netWork = fraction * activeWork + (1 - fraction) * restingWork;
    const pump = fraction * pumpingWork(result.active.rows) + (1 - fraction) * pumpingWork(result.resting.rows);
    const torque = 8 * netWork / CYCLE, pumpingLoss = -8 * pump;
    results.push({ firing, result, torque, pumpingLoss, map: result.active.metrics.manifoldP });
    const restingLift = Math.max(...result.resting.rows.map(row => Math.max(Math.abs(row.hi), Math.abs(row.he))));
    const restingFlow = Math.max(...result.resting.rows.map(row => Math.max(Math.abs(row.qi), Math.abs(row.qe))));
    check(`${firing}: weighted V8 indicated torque and resting state`, fraction === (firing === 'all' ? 1 : 0.5)
      && rel(netWork / P.E.vd, target) <= 0.01 && rel(result.metrics.imep, netWork / P.E.vd) < 0.01
      && rel(result.metrics.torque, torque) < 0.01 && restingLift === 0 && restingFlow === 0,
    { speedRPM: speed, firingFraction: fraction, integratedCylinderAverageIMEP_Pa: netWork / P.E.vd,
      reportedCylinderAverageIMEP_Pa: result.metrics.imep, integratedTotalTorque_Nm: torque,
      reportedTotalTorque_Nm: result.metrics.torque, activeWork_J: activeWork, restingWork_J: restingWork,
      totalPumpingLoss_J_per720deg: pumpingLoss, activeMAP_Pa: result.active.metrics.manifoldP,
      restingMaxLift_m: restingLift, restingMaxFlow_kg_s: restingFlow },
    'V8 torque is 8[f·Wactive+(1−f)·Wrest]/4π; average net IMEP is within ±1%, and resting cylinders seal both valves.');
    required(Array.isArray(result.events), 'V8 result.events must expose actual individual firing opportunities.');
    let eventError = 0, fired = 0, maskMatches = true;
    for (let i = 0; i < result.events.length; i++) {
      const event = result.events[i];
      eventError = Math.max(eventError, Math.abs(event.theta - i * CYCLE / 8));
      fired += Number(event.active);
      maskMatches &&= event.active === P.fires(result.c, i);
    }
    check(`${firing}: eight normalized firing opportunities`, result.events.length === 8 && eventError < 1e-10
      && fired === fraction * 8 && maskMatches,
    { opportunities: result.events.length, fired, expectedFired: fraction * 8, maxEventAngleError_rad: eventError,
      angles_rad: result.events.map(event => event.theta), maskMatchesPureScheduler: maskMatches },
    'Eight individual V8 opportunities occupy [0,4π), spaced by 90 crank degrees; actual masks match the deterministic scheduler.');
  }
  const all = results.find(item => item.firing === 'all'), half = results.find(item => item.firing === 'half');
  check('Four cylinders match eight with less total pumping loss', rel(half.torque, all.torque) <= 0.01
    && half.map > all.map && half.pumpingLoss < all.pumpingLoss,
  { speedRPM: speed, allTorque_Nm: all.torque, halfTorque_Nm: half.torque,
    relativeTotalTorqueDifference: rel(half.torque, all.torque), allActiveMAP_Pa: all.map, halfActiveMAP_Pa: half.map,
    allTotalPumpingLoss_J_per720deg: all.pumpingLoss, halfTotalPumpingLoss_J_per720deg: half.pumpingLoss },
  'At identical engine frequency, four and eight active cylinders match total indicated torque within ±1%; four use higher MAP and lower total net pumping loss.');
  const dynamic = sim({ kind: 'deactivation', firing: 'dynamic', omega: rpm(1800), load: 0.39 });
  let dynamicFired = 0, deterministic = true, periodic = true;
  for (let i = 0; i < 64; i++) {
    const active = P.fires(dynamic.c, i);
    dynamicFired += Number(active);
    deterministic &&= typeof active === 'boolean' && active === P.fires(dynamic.c, i);
    periodic &&= active === P.fires(dynamic.c, i + 64);
  }
  const dynamicEventsOK = Array.isArray(dynamic.events) && dynamic.events.length === 8
    && dynamic.events.every((event, i) => event.active === P.fires(dynamic.c, i)
      && Math.abs(event.theta - i * CYCLE / 8) < 1e-10);
  check('Dynamic skip firing preserves feasible density and event identity', deterministic && periodic && dynamicEventsOK
    && dynamic.metrics.fraction > 0 && dynamic.metrics.fraction < 1 && dynamicFired === 64 * dynamic.metrics.fraction,
  { requestedLoad: 0.39, selectedDensity: dynamic.metrics.fraction, activeOpportunitiesPer64: dynamicFired,
    repeatedCallsAgree: deterministic, repeatsEvery64Opportunities: periodic, normalizedEventsAgree: dynamicEventsOK },
  'The feasible 1/64 density is deterministic across contiguous individual-cylinder opportunities, and actual render events use the same active mask.');
});

sections.set('camless', async () => {
  const nominal = sim({ kind: 'freevalve', omega: rpm(6000), open: 8 * RAD, duration: 220 * RAD, lift: 0.009, load: 0.85 });
  const collision = sim({ kind: 'freevalve', omega: rpm(6000), open: -65 * RAD, duration: 310 * RAD, lift: 0.013, load: 0.85 });
  const fast = sim({ kind: 'freevalve', omega: rpm(6000), open: 0, duration: 50 * RAD, lift: 0.013, load: 0.85 });
  const limited = sim({ kind: 'freevalve', omega: rpm(6000), open: 0, duration: 20 * RAD, lift: 0.013, load: 0.85 });
  const nominalCodes = warningCodes(nominal), collisionCodes = warningCodes(collision), fastCodes = warningCodes(fast);
  const limitedCodes = warningCodes(limited);
  const geometricCollision = Math.min(...collision.rows.map(row => independentClearance(row, collision.c)));
  check('Nominal camless target has safe clearance and seating', Number.isFinite(nominal.metrics.minClearance)
    && nominal.metrics.minClearance > 0 && Number.isFinite(nominal.metrics.maxSeatSpeed)
    && Number.isFinite(nominal.c.seatSpeedLimit) && nominal.metrics.maxSeatSpeed <= nominal.c.seatSpeedLimit
    && !nominalCodes.includes('collision') && !nominalCodes.includes('seat-speed'),
  { minClearance_m: nominal.metrics.minClearance, maxSeatSpeed_m_s: nominal.metrics.maxSeatSpeed,
    seatSpeedLimit_m_s: nominal.c.seatSpeedLimit, warningCodes: nominalCodes },
  'A safe nominal target lands below the declared seating-speed limit, clears the piston and raises neither safety warning.');
  check('Camless interference is measured and warned, not clamped away', Number.isFinite(geometricCollision) && geometricCollision < 0
    && Number.isFinite(collision.metrics.minClearance) && collision.metrics.minClearance < 0 && collisionCodes.includes('collision'),
  { geometricMinClearance_m: geometricCollision, reportedMinClearance_m: collision.metrics.minClearance,
    open_rad: collision.c.open, duration_rad: collision.c.duration, lift_m: collision.c.lift, warningCodes: collisionCodes },
  'A valve held open across compression TDC produces negative physical clearance and an explicit collision warning.');
  check('Camless excessive landing speed raises a seat warning', Number.isFinite(fast.c.seatSpeedLimit)
    && Number.isFinite(fast.metrics.maxSeatSpeed) && fast.metrics.maxSeatSpeed > fast.c.seatSpeedLimit
    && Number.isFinite(fast.metrics.actuatorWork) && fast.metrics.actuatorWork > 0 && fastCodes.includes('seat-speed'),
  { speedRPM: 6000, open_rad: fast.c.open, duration_rad: fast.c.duration, lift_m: fast.c.lift,
    maxSeatSpeed_m_s: fast.metrics.maxSeatSpeed, seatSpeedLimit_m_s: fast.c.seatSpeedLimit,
    actuatorWork_J: fast.metrics.actuatorWork, warningCodes: fastCodes },
  'An aggressive event reachable with the exhibit controls exceeds the declared seat limit and raises a seat-speed warning.');
  const limitedLift = Math.max(...limited.rows.map(row => row.hi));
  check('Seat warning follows actual landing, not requested target speed', Number.isFinite(limitedLift)
    && limitedLift < limited.c.lift && Number.isFinite(limited.metrics.maxSeatSpeed)
    && limited.metrics.maxSeatSpeed <= limited.c.seatSpeedLimit && !limitedCodes.includes('seat-speed'),
  { duration_rad: limited.c.duration, requestedLift_m: limited.c.lift, actualMaximumLift_m: limitedLift,
    actualMaxSeatSpeed_m_s: limited.metrics.maxSeatSpeed, seatSpeedLimit_m_s: limited.c.seatSpeedLimit,
    warningCodes: limitedCodes },
  'The force-limited 20° target cannot reach requested lift and cushions safely; an impossible target derivative must not fabricate a hard-seat warning.');
});

sections.set('flow', async () => {
  const area = 1e-4, highP = 200000, highT = 330, gamma = 1.35, R = 287;
  const critical = (2 / (gamma + 1)) ** (gamma / (gamma - 1));
  const expected = area * highP / Math.sqrt(R * highT)
    * Math.sqrt(gamma) * (2 / (gamma + 1)) ** ((gamma + 1) / (2 * (gamma - 1)));
  const deep = P.curtainFlow(area, highP, highT, 0.1 * highP, 450, gamma, R);
  const lessDeep = P.curtainFlow(area, highP, highT, 0.3 * highP, 450, gamma, R);
  const reverse = P.curtainFlow(area, 0.1 * highP, 450, highP, highT, gamma, R);
  const subcritical = P.curtainFlow(area, highP, highT, 0.8 * highP, 450, gamma, R);
  const sealed = P.curtainFlow(0, highP, highT, 20000, 450, gamma, R);
  check('Signed curtain flow chokes at the analytic sonic limit', deep > 0 && reverse < 0
    && rel(deep, expected) < 1e-12 && rel(lessDeep, expected) < 1e-12
    && rel(-reverse, expected) < 1e-12 && subcritical > 0 && subcritical < deep && sealed === 0,
  { effectiveArea_m2: area, upstreamPressure_Pa: highP, upstreamTemperature_K: highT,
    criticalPressureRatio: critical, expectedChokedFlow_kg_s: expected,
    ratio01Flow_kg_s: deep, ratio03Flow_kg_s: lessDeep, reverseFlow_kg_s: reverse,
    ratio08Flow_kg_s: subcritical, sealedFlow_kg_s: sealed },
  'Lowering downstream pressure below the critical ratio cannot increase mass flux; reversal uses the actual upstream state and a sealed curtain passes exactly zero.');
});

sections.set('mechanisms', async () => {
  await example('Thermal lash and hydraulic compensation', () => {
    let negativeLash = Infinity, hotBaseLift = 0;
    const hot = trainBench({ kind: 'lash', metalT: 610, lash: 0, hydraulic: false, omega: rpm(3000) }, 2,
      row => { if (row.camHi < 1e-10) { negativeLash = Math.min(negativeLash, row.lashGap); hotBaseLift = Math.max(hotBaseLift, row.hi); } });
    let hotHydraulicBaseLift = 0;
    const hotHydraulic = trainBench({ kind: 'lash', metalT: 610, lash: 0, hydraulic: true, omega: rpm(3000) }, 6,
      row => { if (row.camHi < 1e-10) hotHydraulicBaseLift = Math.max(hotHydraulicBaseLift, row.hi); });
    let coldPeak = 0, hydraulicPeak = 0;
    const cold = trainBench({ kind: 'lash', metalT: 293, lash: 0.0003, hydraulic: false, omega: rpm(1200) }, 6,
      row => { coldPeak = Math.max(coldPeak, row.hi); });
    const hydraulic = trainBench({ kind: 'lash', metalT: 293, lash: 0.0003, hydraulic: true, initialPlunger: 0.0006, omega: rpm(1200) }, 6,
      row => { hydraulicPeak = Math.max(hydraulicPeak, row.hi); });
    const leakArea = Math.PI * hot.c.intakeDiameter * hotBaseLift;
    const leakage = P.curtainFlow(leakArea, 200000, 500, 101325, 330, 1.35, 287);
    check('Hot fixed lash leaves a real leaking curtain', negativeLash < 0 && hotBaseLift > 0 && leakage > 0,
      { metalTemperature_K: hot.c.metalT, minimumBaseCircleLash_m: negativeLash,
        maximumBaseCircleValveLift_m: hotBaseLift, curtainArea_m2: leakArea, idealizedLeakage_kg_s: leakage },
      'Thermal growth makes the cold zero-gap adjustment negative; the valve remains physically open on the base circle and its curtain passes gas.');
    check('Hydraulic inward reserve seats the same hot valve', hotHydraulicBaseLift < 1e-6
      && hotHydraulic.last.oilTakeup < 0 && hotHydraulic.last.oilReserve > 0 && hotHydraulic.last.oilRangeExceeded === false,
    { metalTemperature_K: hotHydraulic.c.metalT, fixedHotBaseCircleLift_m: hotBaseLift,
      hydraulicHotBaseCircleLift_m: hotHydraulicBaseLift, signedHydraulicTakeup_m: hotHydraulic.last.oilTakeup,
      remainingPlungerReserve_m: hotHydraulic.last.oilReserve, rangeExceeded: hotHydraulic.last.oilRangeExceeded },
    'At the same 610 K and zero cold lash, real inward plunger travel absorbs thermal growth and permits seating without exceeding its finite stroke.');
    const fillConfig = P.config({ kind: 'lash', metalT: 293, lash: 0.0003, hydraulic: true, initialPlunger: 0.0006, omega: rpm(1200) });
    const fillState = P.makeTrain(fillConfig), dt = 1e-5;
    const initialTakeup = P.advanceTrain(fillState, 0, 0, fillConfig, 101325, 101325, 101325).oilTakeup;
    const afterTakeup = P.advanceTrain(fillState, fillConfig.omega * dt, dt, fillConfig, 101325, 101325, 101325).oilTakeup;
    const fillBound = fillConfig.lash * (1 - Math.exp(-dt / fillConfig.plungerFillTime));
    check('Hydraulic take-up restores cold-gap lift through finite oil filling', hydraulic.last.oilTakeup > 0.0001
      && hydraulicPeak > coldPeak && afterTakeup > initialTakeup && afterTakeup - initialTakeup <= fillBound + 1e-10,
    { metalTemperature_K: hydraulic.c.metalT, initialColdGap_m: cold.c.lash,
      signedHydraulicTakeup_m: hydraulic.last.oilTakeup, absolutePlungerPosition_m: hydraulic.last.oil,
      fixedLashPeakLift_m: coldPeak, hydraulicPeakLift_m: hydraulicPeak,
      initialTakeup_m: initialTakeup, firstStepTakeup_m: afterTakeup, firstStep_s: dt, maximumFirstStepFill_m: fillBound },
    'A deliberately unfilled cold lifter moves only as fast as its oil-fill time permits, then compensates >0.1 mm and restores actual valve lift.');
  });
  await example('Sodium motion and exhaust cooling', () => {
    let minPosition = Infinity, maxPosition = -Infinity, minVelocity = Infinity, maxVelocity = -Infinity;
    const sodium = trainBench({ kind: 'sodium', sodium: true, omega: rpm(3000) }, 6, row => {
      minPosition = Math.min(minPosition, row.sodiumPos); maxPosition = Math.max(maxPosition, row.sodiumPos);
      minVelocity = Math.min(minVelocity, row.sodiumV); maxVelocity = Math.max(maxVelocity, row.sodiumV);
    });
    const solid = trainBench({ kind: 'sodium', sodium: false, omega: rpm(3000) }, 6, () => {});
    check('Moving sodium cools the actual exhaust-valve head', sodium.last.headT < solid.last.headT
      && maxPosition - minPosition > 0.0001 && minPosition >= sodium.c.sodiumMin && maxPosition <= sodium.c.sodiumMax
      && minVelocity < 0 && maxVelocity > 0,
    { speedRPM: 3000, sodiumHeadTemperature_K: sodium.last.headT, solidHeadTemperature_K: solid.last.headT,
      headTemperatureReduction_K: solid.last.headT - sodium.last.headT,
      slugMinPosition_m: minPosition, slugMaxPosition_m: maxPosition, slugTravel_m: maxPosition - minPosition,
      slugMinVelocity_m_s: minVelocity, slugMaxVelocity_m_s: maxVelocity,
      sealedStemMin_m: sodium.c.sodiumMin, sealedStemMax_m: sodium.c.sodiumMax },
    'Sodium reverses direction, travels >0.1 mm within the sealed stem and lowers head temperature under the same thermal boundary conditions.');
    const c = P.config({ kind: 'sodium', sodium: true, gasT: 1100 }), state = P.makeTrain(c, TURN), dt = 1e-5;
    const energy = s => s.headT * c.valveHeadCapacity + s.stemT * c.stemCapacity + s.sodiumT * c.sodiumCapacity;
    const before = energy(state);
    const boundary = c.gasConductance * (900 - state.headT) - c.seatConductance * (state.headT - c.metalT)
      - c.guideConductance * (state.stemT - c.metalT);
    P.advanceTrain(state, TURN + c.omega * dt, dt, c, 101325, 101325, 101325, 900);
    const actual = energy(state) - before, expected = boundary * dt;
    check('Head, stem and sodium exchange heat conservatively', Math.abs(actual - expected) < 1e-8,
      { step_s: dt, actualCombinedEnergyChange_J: actual, externalBoundaryHeat_J: expected,
        internalTransferResidual_J: actual - expected },
      'Internal sodium/head/stem transfers cancel; only the supplied gas, seat and guide boundary heat changes their combined stored energy.');
  });
  await example('Distributed dual spring and desmodromic return', () => {
    let innerNonAffine = 0, outerNonAffine = 0, independentShape = 0, endpointError = 0;
    trainBench({ spring: 'dual', omega: rpm(9000), lash: 0 }, 3, row => {
      for (const [outer, inner, lift] of [[row.coils, row.coilsInner, row.hi], [row.coilsE, row.coilsInnerE, row.he]]) {
        required(outer?.length >= 3 && inner?.length >= 3, 'Dual springs need independent distributed inner and outer nodes.');
        endpointError = Math.max(endpointError, Math.abs(outer[0]), Math.abs(inner[0]),
          Math.abs(outer.at(-1) - lift), Math.abs(inner.at(-1) - lift));
        for (let i = 1; i < outer.length - 1; i++) outerNonAffine = Math.max(outerNonAffine, Math.abs(outer[i] - lift * i / (outer.length - 1)));
        for (let i = 1; i < inner.length - 1; i++) {
          const fraction = i / (inner.length - 1), p = fraction * (outer.length - 1), j = Math.floor(p);
          const interpolatedOuter = outer[j] + (outer[j + 1] - outer[j]) * (p - j);
          innerNonAffine = Math.max(innerNonAffine, Math.abs(inner[i] - lift * fraction));
          independentShape = Math.max(independentShape, Math.abs(inner[i] - interpolatedOuter));
        }
      }
    });
    check('Dual springs carry independent non-affine internal motion', innerNonAffine > 1e-6 && outerNonAffine > 1e-6
      && independentShape > 1e-6 && endpointError < 1e-10,
    { innerMaximumNonAffineDisplacement_m: innerNonAffine, outerMaximumNonAffineDisplacement_m: outerNonAffine,
      maximumIndependentShapeDifference_m: independentShape, maximumFixedAndRetainerEndpointError_m: endpointError },
    'Both mass chains depart from uniform compression by >1 µm and have different internal shapes, while all fixed and retainer endpoints remain exact.');
    let gap = 0, tensileForce = 0, targetError = 0;
    trainBench({ kind: 'float', spring: 'desmo', omega: rpm(23000), lash: 0 }, 3, (row, theta, c) => {
      gap = Math.max(gap, row.gap); tensileForce = Math.min(tensileForce, row.force);
      targetError = Math.max(targetError, Math.abs(row.hi - P.cam(theta, c).h));
    });
    check('Conjugate desmodromic cams close without float', gap < 1e-8 && targetError < 1e-7 && tensileForce < 0,
      { speedRPM: 23000, maximumContactGap_m: gap, maximumLiftTrackingError_m: targetError,
        minimumActualClosingForce_N: tensileForce },
      'At the same high speed a closing cam transmits real negative force and keeps the valve on its geometric profile without a spring-contact gap.');
  });
  await example('Pushrod elasticity and rocker leverage', () => {
    let flex = 0;
    trainBench({ kind: 'pushrod', omega: rpm(6000), lash: 0 }, 3, row => { flex = Math.max(flex, row.rodFlex); });
    let camPeak = 0, valvePeak = 0;
    trainBench({ kind: 'pushrod', rockerRatio: 2, rodK: 5e7, omega: rpm(1000), lash: 0 }, 3, row => {
      camPeak = Math.max(camPeak, row.camHi); valvePeak = Math.max(valvePeak, row.hi);
    });
    check('Pushrod compliance and rocker ratio affect actual lift', flex > 1e-5 && Math.abs(valvePeak / camPeak - 2) < 0.02,
      { highSpeedRodFlex_m: flex, lowSpeedCamLift_m: camPeak, lowSpeedValveLift_m: valvePeak,
        measuredRockerRatio: valvePeak / camPeak, configuredRockerRatio: 2 },
      'The ordinary rod stores measurable elastic displacement; a stiff low-speed 2:1 rocker produces approximately twice the actual cam lift.');
  });
  await example('Requested 0.18 mm variable lift and oil compliance', () => {
    let exactPeak = 0, compliantPeak = 0, peakForce = 0, masterPeak = 0;
    const exact = trainBench({ kind: 'valvetronic', lift: 0.00018, load: 1, hydraulic: false, lash: 0, omega: rpm(3000) }, 3,
      row => { exactPeak = Math.max(exactPeak, row.hi); masterPeak = Math.max(masterPeak, row.camHi); });
    const compliant = trainBench({ kind: 'valvetronic', lift: 0.00018, load: 1, hydraulic: true, lash: 0, omega: rpm(3000) }, 3,
      row => { if (row.hi > compliantPeak) { compliantPeak = row.hi; peakForce = row.force; } });
    const stiffness = compliant.c.oilBulk * compliant.c.plungerArea ** 2 / compliant.c.plungerVolume;
    const expectedCompliant = compliant.c.lift - peakForce / stiffness;
    check('Variable linkage reaches the requested 0.18 mm, not a rescaled cam', Math.abs(exactPeak - exact.c.lift) < 1e-6
      && masterPeak > 10 * exactPeak && Math.abs(compliantPeak - expectedCompliant) < 1e-6 && compliantPeak < exactPeak,
    { requestedOutputLift_m: exact.c.lift, actualRigidHydraulicOffPeak_m: exactPeak, physicalMasterPeak_m: masterPeak,
      actualOilCompliantPeak_m: compliantPeak, oilStiffness_N_m: stiffness, actualPeakContactForce_N: peakForce,
      predictedOilCompliantPeak_m: expectedCompliant },
    'With zero lash the rigid linkage reaches 180±1 µm; the unchanged master is much taller. Real hydraulic stiffness explains, rather than hides, the smaller oil-compliant peak.');
  });
  await example('Physical MultiAir double pulse', () => {
    const samples = [];
    trainBench({ kind: 'multiair', multi: 'double', omega: rpm(2000), lash: 0 }, 4, (row, theta) => {
      const angle = theta % CYCLE;
      if (angle < 1.3 * Math.PI) samples.push({ angle, h: row.hi, pump: row.pumpFlow, window: row.multiWindow });
    });
    let first = -1, second = -1, firstHeight = 0, secondHeight = 0, firstPumped = false, secondPumped = false;
    for (let i = 0; i < samples.length; i++) {
      const row = samples[i];
      if (row.angle < 55 * RAD && row.h > firstHeight) { firstHeight = row.h; first = i; }
      if (row.angle > 60 * RAD && row.h > secondHeight) { secondHeight = row.h; second = i; }
      firstPumped ||= row.window === 1 && row.pump > 0;
      secondPumped ||= row.window === 2 && row.pump > 0;
    }
    let valley = Infinity;
    for (let i = first; i <= second && i >= 0; i++) valley = Math.min(valley, samples[i].h);
    check('Two hydraulic windows produce two real valve openings', firstHeight > 0.0003 && secondHeight > 0.0003
      && second > first && valley < 0.0002 && firstPumped && secondPumped,
    { firstPeakLift_m: firstHeight, secondPeakLift_m: secondHeight, intermediateMinimumLift_m: valley,
      firstPeakAngle_rad: samples[first]?.angle, secondPeakAngle_rad: samples[second]?.angle,
      firstWindowHasPositivePumpFlow: firstPumped, secondWindowHasPositivePumpFlow: secondPumped },
    'Each hydraulic window receives master-pump flow and raises the actual valve >0.3 mm; spill closes it below 0.2 mm between the two peaks.');
  });
});

sections.set('controls', async () => {
  const start = 13 * RAD;
  const phase = P.controlTransient({ kind: 'phaser', intakePhase: -20 * RAD }, { intakePhase: 20 * RAD },
    { theta: start, duration: 0.4, dt: 0.0005 });
  const short = P.controlTransient({ kind: 'phaser', intakePhase: -20 * RAD }, { intakePhase: 20 * RAD },
    { theta: start, duration: 0.00105, dt: 0.001 });
  for (const [name, result] of [['full phase change', phase], ['fractional final step', short]]) {
    let rate = 0, clockError = 0;
    for (let i = 0; i < result.rows.length; i++) {
      const row = result.rows[i];
      clockError = Math.max(clockError, Math.abs(row.theta - (start + result.c.omega * row.time)));
      if (i) rate = Math.max(rate, Math.abs(row.intakePhase - result.rows[i - 1].intakePhase) / (row.time - result.rows[i - 1].time));
    }
    const limit = result.c.phaserFlowMax / result.c.phaserDisplacement;
    check(`${name}: hydraulic phase obeys finite flow and crank time`, rate <= limit + 1e-8 && clockError < 1e-10
      && Math.abs(result.rows.at(-1).time - result.duration) < 1e-12,
    { actualMaximumPhaseRate_rad_s: rate, hydraulicRateLimit_rad_s: limit, maximumCrankClockError_rad: clockError,
      elapsedTime_s: result.duration, actualFinalAngle_rad: result.rows.at(-1).theta,
      expectedFinalAngle_rad: start + result.c.omega * result.duration },
    'Recorded phase cannot move faster than oil flow/displacement; even a fractional last sample advances the crank by exactly ωΔt.');
  }
  check('Phaser reaches its commanded final physical angle', phase.rows[0].intakePhase < 0
    && Math.abs(phase.rows.at(-1).intakePhase - 20 * RAD) < RAD,
  { initialIntakePhase_rad: phase.rows[0].intakePhase, targetIntakePhase_rad: 20 * RAD,
    actualFinalIntakePhase_rad: phase.rows.at(-1).intakePhase, elapsedTime_s: phase.duration },
  'The actual shaft phase reaches within one crank degree of the new setting; only a target change is not sufficient.');
  const from = { kind: 'vtec', omega: rpm(6000), load: 0.2, lash: 0 };
  const pin = P.controlTransient(from, { load: 1 }, { theta: start, duration: 0.12, dt: 0.0001 });
  let maxPinRate = 0, intermediate = 0;
  for (let i = 1; i < pin.rows.length; i++) {
    const row = pin.rows[i], previous = pin.rows[i - 1];
    maxPinRate = Math.max(maxPinRate, Math.abs(row.pin - previous.pin) / (row.time - previous.time));
    if (row.pin > 0 && row.pin < 1) intermediate++;
  }
  const loaded = P.controlTransient(from, { load: 1 },
    { theta: 215 * RAD, duration: 25 * RAD / rpm(6000), dt: 0.000005 });
  let loadedTravel = 0;
  for (const row of loaded.rows) loadedTravel = Math.max(loadedTravel, Math.abs(row.pin - loaded.rows[0].pin));
  check('VTEC locking pin moves in finite time only when aligned', pin.rows[0].pin < 0.01 && pin.rows.at(-1).pin > 0.99
    && intermediate > 0 && maxPinRate <= 1 / pin.c.pinTime + 1e-8 && loadedTravel < 1e-12,
  { initialPinFraction: pin.rows[0].pin, finalPinFraction: pin.rows.at(-1).pin, resolvedIntermediateSamples: intermediate,
    actualMaximumPinRate_s1: maxPinRate, rateLimit_s1: 1 / pin.c.pinTime,
    loadedRockerPinTravelFraction: loadedTravel, loadedStartAngle_rad: 215 * RAD, loadedEndAngle_rad: loaded.rows.at(-1).theta },
  'The oil-driven pin actually traverses intermediate positions, respects its time constant, and cannot lock while the high rocker remains out of alignment.');
});

sections.set('actuation', async () => {
  let previous, independentlyDelivered = 0, dwellSamples = 0, holdingSamples = 0;
  let maxMechanicalDecrease = 0, maxMassDecrease = 0, maxInputDecrease = 0;
  let maximumDwellMass = 0, maximumDwellWork = 0, maximumDwellSupply = 0, maximumForceSplitError = 0;
  let initialMechanical = 0, initialMass = 0, initialInput = 0;
  const bench = trainBench({ kind: 'freevalve', omega: rpm(6000), open: 8 * RAD, duration: 220 * RAD, lift: 0.009 }, 3,
    (row, _theta, benchConfig) => {
      for (const key of ['freeMechanicalWork', 'airSupplyMass', 'idealCompressorWork', 'compressorWork',
        'freeForce', 'freeForceE', 'freeLatchForce', 'freeLatchForceE']) required(Number.isFinite(row[key]), `Actuator ledger requires ${key}.`);
      maximumForceSplitError = Math.max(maximumForceSplitError, Math.abs(row.force - row.freeForce - row.freeLatchForce),
        Math.abs(row.forceE - row.freeForceE - row.freeLatchForceE));
      if (row.freeLatch === 2 && Math.abs(row.freeLatchForce) > 1 && row.freeForce === 0) holdingSamples++;
      if (previous) {
        independentlyDelivered += benchConfig.intakeValves * Math.max(0, 0.5 * (row.freeForce + previous.fi) * (row.hi - previous.hi))
          + benchConfig.exhaustValves * Math.max(0, 0.5 * (row.freeForceE + previous.fe) * (row.he - previous.he));
        maxMechanicalDecrease = Math.max(maxMechanicalDecrease, previous.mechanical - row.freeMechanicalWork);
        maxMassDecrease = Math.max(maxMassDecrease, previous.mass - row.airSupplyMass);
        maxInputDecrease = Math.max(maxInputDecrease, previous.input - row.compressorWork);
        if (row.freeLatch === 2 && previous.latch === 2 && row.freeAirE === 0 && previous.airE === 0
          && Math.abs(row.hi - previous.hi) < 1e-12 && Math.abs(row.he - previous.he) < 1e-12) {
          dwellSamples++;
          maximumDwellMass = Math.max(maximumDwellMass, Math.abs(row.airSupplyMass - previous.mass));
          maximumDwellWork = Math.max(maximumDwellWork, Math.abs(row.freeMechanicalWork - previous.mechanical));
          maximumDwellSupply = Math.max(maximumDwellSupply, Math.abs(row.compressorWork - previous.input));
        }
      } else {
        initialMechanical = row.freeMechanicalWork; initialMass = row.airSupplyMass; initialInput = row.compressorWork;
      }
      previous = { hi: row.hi, he: row.he, fi: row.freeForce, fe: row.freeForceE, latch: row.freeLatch, airE: row.freeAirE,
        mechanical: row.freeMechanicalWork, mass: row.airSupplyMass, input: row.compressorWork };
    }, 0.05 * RAD);
  const { c, last } = bench;
  const measured = last.freeMechanicalWork - initialMechanical;
  const expectedIdeal = last.airSupplyMass * c.airGasConstant * c.airTemperature * Math.log(c.freeSupplyPressure / c.ambientPressure);
  check('Freevalve separates delivered mechanical work from supply input', measured > 0 && independentlyDelivered > 0
    && rel(measured, independentlyDelivered) < 0.01 && last.airSupplyMass > 0
    && rel(last.idealCompressorWork, expectedIdeal) < 1e-12
    && rel(last.compressorWork, expectedIdeal / c.compressorEfficiency) < 1e-12
    && last.compressorWork >= last.freeMechanicalWork && maxMechanicalDecrease < 1e-10 && maxMassDecrease < 1e-15
    && maxInputDecrease < 1e-10 && maximumForceSplitError < 1e-8,
  { independentPositivePneumaticWork_J_per720deg: independentlyDelivered, deliveredWork_J_per720deg: measured,
    cumulativeDeliveredMechanicalWork_J: last.freeMechanicalWork, cumulativeSupplyAir_kg: last.airSupplyMass,
    cumulativeIdealCompressorWork_J: last.idealCompressorWork, independentlyExpectedIdealInput_J: expectedIdeal,
    cumulativeCompressorInput_J: last.compressorWork, compressorEfficiency: c.compressorEfficiency,
    cycleAirSupply_kg: last.airSupplyMass - initialMass, cycleCompressorInput_J: last.compressorWork - initialInput,
    maximumDeliveredWorkDecrease_J: maxMechanicalDecrease, maximumSupplyMassDecrease_kg: maxMassDecrease,
    maximumCompressorInputDecrease_J: maxInputDecrease, maximumPneumaticAndLatchForceSplitError_N: maximumForceSplitError,
    actualIntakeValves: c.intakeValves, actualExhaustValves: c.exhaustValves },
  'Actual pneumatic Σvalves∫max(F·dx,0) matches total delivered work within 1%; every physical inlet/exhaust actuator is counted. Supply mass implies isothermal compression work and explicit compressor losses, never a sum of mechanical and supply energy.');
  check('Hydraulic locked dwell does not consume moving-air energy', holdingSamples > 0 && dwellSamples > 0
    && maximumDwellMass < 1e-15 && maximumDwellWork < 1e-10 && maximumDwellSupply < 1e-9,
  { hydraulicHoldingSamples: holdingSamples, fullyStationaryDwellSamples: dwellSamples,
    maximumDwellAirMassIncrement_kg: maximumDwellMass, maximumDwellMechanicalWorkIncrement_J: maximumDwellWork,
    maximumDwellCompressorInputIncrement_J: maximumDwellSupply },
  'The hydraulic latch supports real force with opening air vented; fully stationary locked dwell adds no supplied mass, mechanical work or compressor energy.');
});

function options(argv) {
  const selected = new Set();
  let json = false, help = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') json = true;
    else if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--section' || arg.startsWith('--section=')) {
      const value = arg === '--section' ? argv[++i] : arg.slice('--section='.length);
      required(value && !value.startsWith('--'), '--section requires a name or comma-separated names.');
      for (const name of value.split(',')) {
        required(sections.has(name), `Unknown section "${name}". Available: ${[...sections.keys()].join(', ')}.`);
        selected.add(name);
      }
    } else throw new Error(`Unknown argument "${arg}". Use --help.`);
  }
  return { json, help, selected: selected.size ? selected : new Set(sections.keys()) };
}

function jsonValue(_key, value) {
  return typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;
}

const started = performance.now();
let opts;
try {
  opts = options(process.argv.slice(2));
} catch (error) {
  const result = { schemaVersion: 1, ok: false, passed: 0, failed: 1, durationMs: performance.now() - started,
    sections: [], checks: [{ section: 'arguments', name: 'Valid command-line options', ok: false,
      rule: 'Only documented arguments are accepted.', metrics: {}, error: error.message }] };
  if (process.argv.includes('--json')) console.log(JSON.stringify(result, jsonValue));
  else console.error(`FAIL arguments: ${error.message}`);
  process.exitCode = 2;
}

if (opts?.help) {
  if (opts.json) console.log(JSON.stringify({ usage: 'node verify_sim.mjs [--section NAME[,NAME]] [--json]', sections: [...sections.keys()] }));
  else console.log(`Usage: node verify_sim.mjs [--section NAME[,NAME]] [--json]\n\nSections: ${[...sections.keys()].join(', ')}\nRepeat --section to combine scopes. With no filter, every section runs.\n--json emits one machine-readable report; any failed assertion exits nonzero.`);
} else if (opts) {
  try {
    P = await import('./physics.mjs');
  } catch (error) {
    checks.push({ section: 'setup', name: 'Import independent physics module', ok: false,
      rule: 'Node must import the actual ./physics.mjs module.', metrics: {}, error: `${error.name}: ${error.message}` });
  }
  for (const [name, run] of sections) {
    if (!opts.selected.has(name)) continue;
    currentSection = name;
    const before = checks.length, begin = performance.now();
    await example(`${name}: required physical observables`, run);
    const results = checks.slice(before);
    sectionReports.push({ name, ok: results.length > 0 && results.every(result => result.ok),
      passed: results.filter(result => result.ok).length, failed: results.filter(result => !result.ok).length,
      physicalExceptions: results.filter(result => result.classification === 'expected-physical-exception').length,
      durationMs: performance.now() - begin });
  }
  const passed = checks.filter(result => result.ok).length, failed = checks.length - passed;
  const physicalExceptions = checks.filter(result => result.classification === 'expected-physical-exception');
  const periodicChecks = checks.filter(result => result.certifiesSteady !== undefined);
  const periodicCertification = physicalExceptions.length ? 'contains-unresolved-steel'
    : !periodicChecks.length ? 'not-evaluated'
      : periodicChecks.every(result => result.certifiesSteady) ? 'all-evaluated-cycles-certified' : 'failed-periodicity';
  const report = { schemaVersion: 1, ok: failed === 0 && checks.length > 0, passed, failed,
    durationMs: performance.now() - started, periodicCertification, physicalExceptions,
    verificationScope: {
      referenceRig: 'Generic prologue pure pose, cam contact and signed transport regression.',
      historical: 'Published SI configurations, sourced specifications, actual numerical linkage constraints and educational gas-model conservation.',
      renderedMeshes: 'Not certified by this numerical script; actual Three.js swept geometry and reference-image review are separate.',
      historicalPerformanceCertified: false,
      kinematicsOnlyPlates: checks.filter(result => result.section === 'historical'
        && result.classification === 'kinematics-only' && result.metrics.catalogId).map(result => result.metrics.catalogId),
    },
    sections: sectionReports, checks };
  if (opts.json) console.log(JSON.stringify(report, jsonValue));
  else {
    for (const result of checks) {
      console.log(`${result.ok ? 'PASS' : 'FAIL'} [${result.section}] ${result.name}`);
      console.log(`  ${JSON.stringify(result.metrics, jsonValue)}`);
      console.log(`  Requires: ${result.rule}`);
      if (result.error) console.log(`  ${result.error}`);
      if (result.classification === 'expected-physical-exception') {
        console.log('  PHYSICAL EXCEPTION: conservation verified; unresolved steel float is NOT certified as a steady periodic cycle.');
      }
    }
    console.log(`\n${report.ok ? 'PASS' : 'FAIL'}: ${passed} passed; ${failed} failed; ${report.durationMs.toFixed(1)} ms.`);
    if (physicalExceptions.length) console.log(`PHYSICAL CAVEAT: ${physicalExceptions.length} steel grid cases retain contact-release/nonperiodicity and an unresolved warning; none is certified steady.`);
    if (opts.selected.has('historical')) console.log('SCOPE: Historical checks certify reconstructed numerical consistency, not measured historical performance or actual Three.js mesh geometry. Declared linkage-only plates have no gas-output certification.');
  }
  if (!report.ok) process.exitCode = 1;
}
