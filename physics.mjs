// SI units throughout. The reference four-stroke crank zero is intake TDC.
// Historical linkage-only results declare their own period and cycleAngle.
export const RAD = Math.PI / 180;
const _mechCycle = 4 * Math.PI;
const _mechArea = Math.PI * .086 ** 2 / 4;
export const E = Object.freeze({
  r: .043, stroke: .086, rod: .143, bore: .086, cr: 10, area: _mechArea,
  vd: _mechArea * .086, vc: _mechArea * .086 / 9,
  deck: .004, base: .013
});
const _mechClamp = (x, a, b) => Math.max(a, Math.min(b, x));
const _mechWrap = x => ((x % _mechCycle) + _mechCycle) % _mechCycle;

// Bore and stroke are specimen dimensions where known. Unmeasured rods and
// chamber details are reconstruction inputs, not production-engine claims.
const _mechPlates = {
  'four-stroke': {kind: 'standard', camLaw: 'support-c3',
    geometryBasis: 'Normalized teaching rig with realizable convex flat-follower support cams; not historical hardware.'},
  'daimler-standuhr-1886': {kind: 'automatic', cylinders: 1, geometry: {bore: .070, stroke: .120, rod: .210, cr: 2.6},
    intakeValves: 1, exhaustValves: 1, valvesOverPiston: false,
    geometryBasis: 'Mercedes-Benz archive bore/stroke/compression ratio; inferred rod.'},
  'ford-model-t-1919': {kind: 'flathead', cylinders: 4, camLaw: 'support-c3', camTransition: .10,
    geometry: {bore: .09525, stroke: .10160, rod: .17780, cr: 3.98, base: .0103124},
    intakeValves: 1, exhaustValves: 1, valvesOverPiston: false,
    lift: .00635508, exhaustLift: .00635508, lash: .00065024,
    intakeOpen: 12.67 * RAD, intakeDuration: 218.15 * RAD,
    exhaustOpen: 502.13 * RAD, exhaustDuration: 217.87 * RAD,
    geometryBasis: 'Published bore/stroke; documented late-family 7-inch rod; approximate 1919 compression ratio.'},
  'buick-model-b-1904': {kind: 'pushrod', cylinders: 2, geometry: {bore: .1143, stroke: .127, rod: .22225, cr: 4.5},
    intakeValves: 1, exhaustValves: 1, intakeDiameter: .0508, exhaustDiameter: .0508,
    geometryBasis: 'Published bore/stroke and compiled compression ratio; inferred rod.'},
  'peugeot-l76-1912': {kind: 'dohc', cylinders: 4, camLaw: 'support-c3', geometry: {bore: .110, stroke: .200, rod: .350, cr: 5, base: .016},
    intakeValves: 2, exhaustValves: 2, intakeDiameter: .060, exhaustDiameter: .060,
    lift: .011, exhaustLift: .011, intakeValveAngle: Math.PI / 4, exhaustValveAngle: Math.PI / 4,
    geometryBasis: 'Published bore/stroke, valve diameter/lift and angle; inferred rod; reconstructed compression ratio and 16 mm cam base circle.'},
  'mercedes-w196': {kind: 'float', cylinders: 8, camLaw: 'support-c3', geometry: {bore: .076, stroke: .0688, rod: .1204, cr: 12},
    spring: 'desmo', lash: 0, intakeValves: 1, exhaustValves: 1,
    geometryBasis: 'Manufacturer bore/stroke/compression ratio; inferred rod.'},
  'ducati-125-trialbero': {kind: 'float', geometry: {bore: .05525, stroke: .052, rod: .107, cr: 10},
    spring: 'desmo', lash: 0, intakeValves: 1, exhaustValves: 1,
    desmoSeatClearance: .0003048, desmoReturnPreload: 0, desmoReturnK: 0, desmoReturnDamping: 0,
    intakeDiameter: .031, exhaustDiameter: .027, lift: .0081, exhaustLift: .0074,
    intakeValveAngle: 40 * RAD, exhaustValveAngle: 40 * RAD,
    geometryBasis: 'Published bore/stroke, 107 mm rod, early-piston compression ratio and valve dimensions.'},
  'renault-ef15-pneumatic': {kind: 'float', cylinders: 6, camLaw: 'support-c3',
    geometry: {bore: .086, stroke: .0428, rod: .0749, cr: 7.5},
    intakeValves: 2, exhaustValves: 2, spring: 'pneumatic', lash: 0,
    pneumaticArea: .00045, pneumaticStroke: .035, pneumaticPressure: 1.5e6, pneumaticExponent: 1.35,
    geometryBasis: 'EF-type bore/stroke; inferred rod and reconstructed compression ratio; pedagogical pneumatic chamber.'},
  'b16a-1989': {kind: 'vtec', cylinders: 4, geometry: {bore: .081, stroke: .0774, rod: .13545, cr: 10.5},
    intakeValves: 2, exhaustValves: 2, performanceVTEC: true,
    intakeDiameter: .033, exhaustDiameter: .028, intakeValveAngle: 28 * RAD, exhaustValveAngle: 28 * RAD,
    geometryBasis: 'Published bore/stroke/compression ratio; inferred rod.'},
  'vtec-e': {kind: 'vtec', cylinders: 4, geometry: {bore: .075, stroke: .0845, rod: .147875, cr: 9.3},
    intakeValves: 2, exhaustValves: 2, asymmetricIntake: true, performanceVTEC: false,
    vtecRPM: 2500, vtecLoad: .55, lowLift: .0075, highLift: .0075, economySecondaryLift: .00015, exhaustLift: .0075,
    geometryBasis: 'Honda D15B ETi bore/stroke/compression ratio; inferred rod.'},
  'i-vtec-k20': {kind: 'vtec', cylinders: 4, geometry: {bore: .086, stroke: .086, rod: .1505, cr: 11.5},
    intakeValves: 2, exhaustValves: 2, performanceVTEC: true, variableIntakePhase: true, vtecRPM: 6000,
    geometryBasis: 'K20A performance bore/stroke/compression ratio; inferred rod.'},
  'overlap-head': {kind: 'overlap', camLaw: 'support-c3', geometry: {base: .023}},
  'egr-1973': {kind: 'overlap', camLaw: 'support-c3', geometry: {base: .023}},
  'fiat-1969': {kind: 'overlap', fiatControl: .65,
    geometryBasis: 'Dimensioned normalized US3641988A linkage and contact reconstruction, not measured engine geometry.'},
  'alfa-1980': {kind: 'phaser', phaser: 'spline', intakeCamLaw: 'support-c3', geometry: {base: .018}},
  'toyota-vvti': {kind: 'phaser', camLaw: 'support-c3', geometry: {base: .018}},
  'dual-vane': {kind: 'phaser', camLaw: 'support-c3', geometry: {base: .018}},
  'heron-sodium': {kind: 'sodium', sodium: true, exhaustCamLaw: 'support-c3', intakeValves: 1, exhaustValves: 1,
    geometryBasis: 'Normalized isolated valve thermal benchmark, not a measured aircraft engine.'},
  'heron-solid': {kind: 'sodium', sodium: false, exhaustCamLaw: 'support-c3', intakeValves: 1, exhaustValves: 1,
    geometryBasis: 'Normalized isolated solid-stem control valve, not a measured aircraft engine.'},
  'steel-spring-rig': {kind: 'float', spring: 'steel', camLaw: 'support-c3'},
  'nested-spring-rig': {kind: 'float', spring: 'dual', camLaw: 'support-c3'},
  'bmw-vanos-1992': {kind: 'phaser', intakeCamLaw: 'support-c3', geometry: {bore: .084, stroke: .075, rod: .13125, cr: 10.5, base: .018},
    intakeValves: 2, exhaustValves: 2,
    geometryBasis: 'M50B25TU bore/stroke/compression ratio; inferred rod.'},
  'prius-1nz': {kind: 'atkinson', camLaw: 'support-c3', fixedCamShape: true, variableIntakePhase: true,
    intakeOpen: -8 * RAD, intakeDuration: 277 * RAD, lateClose: 0,
    geometry: {bore: .075, stroke: .0847, rod: .148225, cr: 13},
    intakeValves: 2, exhaustValves: 2, cylinders: 4, aspiration: 'natural',
    geometryBasis: 'Toyota 1NZ-FXE bore/stroke/compression ratio; inferred rod; reconstructed fixed cam with nominal 89-degree ABDC closing.'},
  'mazda-kjzem': {kind: 'atkinson', camLaw: 'support-c3', fixedCamShape: true,
    intakeOpen: -8 * RAD, intakeDuration: 258 * RAD, lateClose: 0,
    geometry: {bore: .0803, stroke: .0742, rod: .12985, cr: 10},
    intakeValves: 2, exhaustValves: 2, cylinders: 6, aspiration: 'supercharged', manifoldP: 150000,
    geometryBasis: 'Mazda KJ-ZEM bore/stroke/compression ratio; inferred rod; fixed reconstructed long-duration cam and illustrative 150 kPa manifold reservoir.'},
  'bmw-n42': {kind: 'valvetronic', geometry: {bore: .084, stroke: .081, rod: .14175, cr: 10.2},
    intakeValves: 2, exhaustValves: 2, cylinders: 4,
    minValveLift: .0003, masterLift: .0097, lift: .0097, lash: 0,
    eccentricSlewRate: 360 * RAD,
    geometryBasis: 'BMW N42B18 bore/stroke/compression ratio; inferred rod; reconstructed 360-degree/second eccentric slew, not measured factory actuator timing.'},
  'fiat-mito': {kind: 'multiair', exhaustCamLaw: 'support-c3', geometry: {bore: .072, stroke: .084, rod: .147, cr: 9.8},
    intakeValves: 2, exhaustValves: 2, cylinders: 4,
    masterLift: .00381, lift: .0093, hydraulicSlaves: 2,
    masterArea: 2 * 80e-6 * .0093 / .00381, slaveArea: 80e-6,
    hydraulicVolume: 3.6e-6, spillArea: 30e-6, hydraulicLeak: 2e-14,
    geometryBasis: 'MiTo 1.4 TB MultiAir bore/stroke/compression ratio; inferred rod.'},
  'koenigsegg-tfg': {kind: 'freevalve', geometry: {bore: .095, stroke: .0935, rod: .163625, cr: 9.5},
    intakeValves: 2, exhaustValves: 2, cylinders: 3, aspiration: 'turbocharged',
    stagedExhaust: true, exhaustStageRPM: 3000, manifoldP: 150000,
    geometryBasis: 'TFG bore/stroke/compression ratio; inferred rod; illustrative 150 kPa reservoir and shared aggregate exhaust state.'},
  'qoros-qamfree': {kind: 'freevalve', geometry: {bore: .080, stroke: .0004 / (Math.PI * .080 ** 2 / 4), rod: .136, cr: 10.5},
    intakeValves: 2, exhaustValves: 2, cylinders: 4, aspiration: 'turbocharged', manifoldP: 150000,
    geometryBasis: 'Published 1.6 litre four-cylinder displacement and compression ratio; normalized bore/stroke and illustrative rod/150 kPa reservoir; shared aggregate exhaust state.'},
  'buick-ohv-mechanical': {kind: 'lash', valvetrain: 'pushrod', cylinders: 8, camLaw: 'support-c3',
    geometry: {bore: .0809625, stroke: .104775, rod: .187325, cr: 6.6},
    hydraulic: false, spring: 'dual', rockerRatio: 1.45, lift: .0088392, exhaustLift: .0086868,
    intakeValves: 1, exhaustValves: 1, intakeDiameter: .03889375, exhaustDiameter: .03413125,
    headAlpha: 11e-6, headExpansionLength: .18, lash: .000381,
    geometryBasis: '1952 Buick Series 40 shop-manual dimensions; support/pushrod thermal lengths reconstructed.'},
  'buick-ohv-hydraulic': {kind: 'lash', valvetrain: 'pushrod', cylinders: 8, camLaw: 'support-c3',
    geometry: {bore: .0809625, stroke: .104775, rod: .187325, cr: 7.2},
    hydraulic: true, spring: 'dual', rockerRatio: 1.45, lift: .0088392, exhaustLift: .0086868,
    intakeValves: 1, exhaustValves: 1, intakeDiameter: .03889375, exhaustDiameter: .03413125,
    headAlpha: 11e-6, headExpansionLength: .18, lash: 0,
    geometryBasis: '1952 Buick Series 40 Dynaflow shop-manual dimensions; support/pushrod thermal lengths reconstructed.'},
  'cadillac-1981': {kind: 'deactivation', cylinders: 8, camLaw: 'support-c3', geometry: {bore: .09652, stroke: .103124, rod: .17145, cr: 8.2},
    intakeValves: 1, exhaustValves: 1, rockerRatio: 1.65,
    geometryBasis: 'L62 period-specification bore/stroke/compression ratio; inferred family rod and rocker ratio.',
    firingOrder: [1, 5, 6, 3, 4, 2, 7, 8], restHalf: [1, 4, 6, 7], restSix: [1, 4],
    supportedFiring: ['all', 'six', 'half']},
  'gm-afm-2005': {kind: 'deactivation', cylinders: 8, geometry: {bore: .096, stroke: .092, rod: .1548892, cr: 9.9},
    intakeValves: 1, exhaustValves: 1, rockerRatio: 1.7,
    geometryBasis: '2005 LH6 dimensions and rocker ratio; secondary-source connecting rod.',
    firingOrder: [1, 8, 7, 2, 6, 5, 4, 3], restHalf: [1, 4, 6, 7], supportedFiring: ['all', 'half']},
  'gm-dfm-2019': {kind: 'deactivation', cylinders: 8, geometry: {bore: .096, stroke: .092, rod: .1548892, cr: 11},
    intakeValves: 1, exhaustValves: 1, rockerRatio: 1.8,
    geometryBasis: '2019 L84 manufacturer bore/stroke/compression ratio; secondary-source connecting rod.',
    firingOrder: [1, 8, 7, 2, 6, 5, 4, 3], restHalf: [1, 4, 6, 7], supportedFiring: ['all', 'half', 'dynamic']},
  stephenson: {kind: 'steam', geometryBasis: 'Normalized exact finite-rod Stephenson reconstruction; not a measured locomotive.'},
  corliss: {kind: 'steam', geometryBasis: 'Normalized later rotary Corliss releasing-gear reconstruction; not the original 1849 sliding valves.'},
  corliss1849: {kind: 'steam', thermodynamic: false, kinematicModel: 'corliss-1849-beam', cycleAngle: 2 * Math.PI,
    geometryBasis: 'Normalized US6162 beam/rack/sliding-valve reconstruction; no unmeasured release law or indicator pressure asserted.'},
  otto: {kind: 'standard', thermodynamic: false, geometry: {bore: .086, stroke: .086, rod: .143, cr: 2.6},
    geometryBasis: 'Normalized 1876-filed Otto linkage reconstruction, not measured engine dimensions or a thermodynamic performance model.'},
  'atkinson-1882': {kind: 'atkinson', thermodynamic: false},
};

// Reconstructed single-event bench limits for the illustrated PHEA cartridge.
// A 15 mm stroke leaves 18 mm below the piston and positive volume in both
// chambers. These are not published factory command maps or a safety envelope.
export const fluidCommandLimits = Object.freeze({
  reconstructed: true,
  scope: 'Representative intake and exhaust channels; TFG retains its staged second exhaust.',
  open: Object.freeze([-180 * RAD, 540 * RAD]),
  duration: Object.freeze([20 * RAD, 360 * RAD]),
  lift: Object.freeze([0, .015]),
  freeExhaustOpen: Object.freeze([180 * RAD, 900 * RAD]),
  freeExhaustDuration: Object.freeze([20 * RAD, 360 * RAD]),
  freeExhaustLift: Object.freeze([0, .015])
});

function _mechGeometry(plate, supplied) {
  if (!plate && !supplied) return E;
  const p = plate ?? E, g = supplied ?? {};
  const bore = g.bore ?? p.bore ?? E.bore;
  const r = g.r ?? (g.stroke !== undefined ? g.stroke / 2 : p.r ?? (p.stroke !== undefined ? p.stroke / 2 : E.r));
  const rod = g.rod ?? p.rod ?? E.rod, cr = g.cr ?? p.cr ?? E.cr;
  const area = Math.PI * bore * bore / 4, vd = 2 * r * area;
  return {r, stroke: 2 * r, rod, bore, area, vd, vc: vd / (cr - 1), cr,
    deck: g.deck ?? p.deck ?? E.deck, base: g.base ?? p.base ?? E.base};
}
function _mechOHV(c) { return c.valvetrain === 'pushrod' || c.kind === 'pushrod' || c.kind === 'deactivation'; }
let _mechDifferentialDimensions;
function _mechDifferentialGeometry() {
  if (_mechDifferentialDimensions) return _mechDifferentialDimensions;
  const table = chargeDifferentialTable(180), g = table.geometry;
  let vc = Infinity, vmax = 0;
  for (const event of table.events) { vc = Math.min(vc, event.V); vmax = Math.max(vmax, event.V); }
  const area = Math.PI * g.bore ** 2 / 4;
  return _mechDifferentialDimensions = Object.freeze({mode: 'opposed-differential',
    r: g.crankRadius, rod: g.shortRod, bore: g.bore, area, vc, vd: vmax - vc,
    stroke: (vmax - vc) / area, cr: vmax / vc, deck: vc / area, base: E.base});
}

export function config(overrides = {}) {
  const plate = _mechPlates[overrides.plate];
  const kind = overrides.kind ?? plate?.kind ?? 'standard';
  const c = {
    kind, omega: 6000 * Math.PI / 30, load: .72, cutoff: .35, cycleAngle: _mechCycle,
    intakePhase: 0, exhaustPhase: 0, egr: 0, spring: 'steel',
    metalT: 380, lash: .00012,
    hydraulic: kind === 'valvetronic' || kind === 'multiair' || kind === 'deactivation',
    sodium: kind === 'sodium', _resting: false, _valveControl: undefined,
    thermalExpansion: kind === 'lash', lobe: 'auto', lift: .009,
    masterLift: .009, minValveLift: .00018,
    open: 8 * RAD, duration: 220 * RAD,
    multi: 'full', multiLock: .16, multiRelease: .65, firing: 'all', phaser: 'vane',
    intakeOpen: -8 * RAD, intakeDuration: 232 * RAD,
    exhaustOpen: 496 * RAD, exhaustDuration: 244 * RAD, exhaustLift: .0085,
    lateClose: 70 * RAD, overlap: 36 * RAD, lobeContinuity: 3,
    camLaw: 's7', camTransition: .18,
    lowLift: .0055, highLift: .011, lowDuration: 210 * RAD, highDuration: 270 * RAD,
    vtecRPM: 5500, vtecLoad: .55, pinTime: .006,
    phaserFlowMax: 20e-6, phaserDisplacement: 2.5e-6,
    phaserBand: 3 * RAD, phaserSplineLead: .12, phaserSpoolTime: .002,
    valveMass: kind === 'dohc' ? .022 : .035, retainerMass: .008,
    intakeDiameter: kind === 'dohc' ? .025 : .031,
    exhaustDiameter: kind === 'dohc' ? .022 : .027,
    springK: 55000, springPreload: 180, coilMass: .028,
    springSegments: 6, springSegmentDamping: .55, springNodeDamping: .025,
    outerK: 38000, outerPreload: 130, outerMass: .027,
    innerK: 27000, innerPreload: 100, innerMass: .014,
    innerSegments: 5, intercoilDamping: .9,
    pneumaticArea: .00045, pneumaticPressure: 9e6,
    pneumaticStroke: .035, pneumaticExponent: 1.35, pneumaticDamping: .7,
    ambientPressure: 101325, seatRestitution: .12, camRestitution: 0,
    seatCaptureSpeed: .06, seatSpeedLimit: .35,
    automaticMass: .006, automaticK: 1600, automaticPreload: .6,
    automaticDamping: .075, automaticStop: .007, automaticStopRestitution: .3,
    rockerRatio: 1.5, rodK: 850000, rodDamping: 12, rodMass: .018,
    rodLength: .2, rodAlpha: 12e-6,
    referenceT: 293, headAlpha: 23e-6, stemAlpha: 12e-6,
    headExpansionLength: kind === 'pushrod' || kind === 'deactivation' ? .18 : .04, stemExpansionLength: .10,
    oilSupply: 4e5, oilBulk: 1.2e9, oilDensity: 850,
    plungerArea: 50e-6, plungerVolume: .05e-6, plungerTravel: .0012,
    plungerPreload: .0006, initialPlunger: undefined,
    plungerFillTime: .008, plungerLeak: 2e-8,
    masterArea: 80e-6, slaveArea: 80e-6, hydraulicVolume: 1.8e-6,
    hydraulicReturn: 2e5, hydraulicRelief: 30e6,
    spillArea: 15e-6, spillCd: .7, spillTime: 20e-6, hydraulicLeak: 1e-14,
    intermediateInput: .028, eccentricRadius: .005,
    freeRise: 50 * RAD, freeFall: 50 * RAD,
    freeExhaustOpen: 490 * RAD, freeExhaustDuration: 240 * RAD, freeExhaustLift: .008,
    freeOpenForce: 1500, freeCloseForce: 1500, freeBandwidth: 7000,
    freeReturnPreload: 25, freeReturnK: 2000, freeDamping: .2,
    freePistonArea: .0003, freeLatchForce: 4000,
    freeSupplyPressure: 6e6, airGasConstant: 287.05, airTemperature: 300,
    compressorEfficiency: .70, compressorModel: 'isothermal',
    valveHeadT: 820, valveHeadCapacity: 18, stemCapacity: 12, sodiumCapacity: 6,
    gasConductance: .22, solidConductance: .055, guideConductance: .9, seatConductance: .45,
    sodiumConductance: .65, sodiumFrequency: 240, sodiumDamping: .14,
    sodiumMin: .014, sodiumMax: .054, gasT: 1120,
    ...plate, ...overrides
  };
  if (plate?.fixedCamShape) {
    // These specimens have one fixed cam, not an independently adjustable closing edge.
    c.intakeOpen = plate.intakeOpen; c.intakeDuration = plate.intakeDuration;
    c.exhaustOpen = 496 * RAD; c.exhaustDuration = 244 * RAD;
    c.lift = .009; c.exhaustLift = .0085; c.lateClose = 0; c.lobe = 'auto';
    c.camLaw = plate.camLaw; c.intakeCamLaw = c.exhaustCamLaw = undefined;
    c.camTransition = .18; c.variableIntakePhase = !!plate.variableIntakePhase;
  }
  c.geometry = _mechGeometry(plate?.geometry, overrides.geometry);
  if (c.kind === 'steam') c.geometry = originsDimensions(c);
  if (c.plate === 'atkinson-1882') {
    c.geometry = _mechDifferentialGeometry(); c.linkageGeometry = chargeDifferentialGeometry;
    c.thermodynamic = false; c.cycleAngle = 2 * Math.PI; c.kinematicModel = 'atkinson-differential';
  } else if (c.plate === 'otto') {
    c.thermodynamic = false; c.cycleAngle = _mechCycle; c.kinematicModel = 'otto-slide';
  }
  const modern = ['dohc', 'sodium', 'overlap', 'phaser', 'vtec', 'throttle', 'valvetronic', 'atkinson', 'multiair', 'deactivation', 'freevalve'].includes(c.kind);
  c.intakeValves ??= modern ? 2 : 1;
  c.exhaustValves ??= modern ? 2 : 1;
  c.intakeValveAngle ??= c.valveAngle ?? 0;
  c.exhaustValveAngle ??= c.valveAngle ?? 0;
  c.intakeValveCos = Math.cos(c.intakeValveAngle);
  c.exhaustValveCos = Math.cos(c.exhaustValveAngle);
  c.valvesOverPiston ??= c.kind !== 'flathead';
  if (c.plate) timingConfigure(c, c);
  if (c.plate === 'bmw-n42') {
    c.minValveLift = .0003; c.masterLift = .0097;
    c.lift = _mechClamp(c.lift, c.minValveLift, c.masterLift);
    c.intakeOpen = -8 * RAD; c.intakeDuration = 232 * RAD; c.lobe = 'auto';
  }
  // Fractions refer to the unchanged complete master lobe, not crank degrees.
  // Reversed endpoints collapse at lock: never silently swap the user's events.
  c.multiLock = _mechClamp(c.multiLock, 0, 1);
  c.multiRelease = Math.max(c.multiLock, _mechClamp(c.multiRelease, 0, 1));
  if (c.plate === 'koenigsegg-tfg' || c.plate === 'qoros-qamfree') {
    c.freeCommandRange = fluidCommandLimits;
    for (const key of ['open', 'freeExhaustOpen']) {
      const min = fluidCommandLimits[key][0];
      c[key] = min + _mechWrap(c[key] - min);
    }
    for (const key of ['duration', 'lift', 'freeExhaustDuration', 'freeExhaustLift']) {
      const [min, max] = fluidCommandLimits[key];
      c[key] = _mechClamp(c[key], min, max);
    }
  }
  c.firingOrder ??= [1, 8, 4, 3, 6, 5, 7, 2];
  c.restCylinders = c.firing === 'six' ? c.restSix ?? [] : c.firing === 'half' ? c.restHalf ?? [] : [];
  if (c.supportedFiring && !c.supportedFiring.includes(c.firing)) {
    c.unsupportedFiring = c.firing; c.firing = 'all'; c.restCylinders = [];
  }
  if (overrides.rpm !== undefined && overrides.omega === undefined) c.omega = overrides.rpm * Math.PI / 30;
  if (overrides.plungerPreload === undefined) c.plungerPreload = c.plungerTravel / 2;
  c.load = _mechClamp(c.load, 0, 1);
  c.egr = _mechClamp(c.egr, 0, .45);
  return c;
}

// Exact slider-crank, including the finite rod and analytic acceleration.
// engine is config() or its complete geometry; omission selects normalized E.
export function kin(theta, omega = 1, engine = E) {
  const g = engine.geometry ?? engine;
  const s = Math.sin(theta), co = Math.cos(theta), r = g.r, l = g.rod;
  const pinX = r * s, pinY = r * co, q = Math.sqrt(l * l - pinX * pinX);
  const x = r + l - pinY - q;
  const d1 = r * s + r * r * s * co / q;
  const d2 = r * co + r * r * (co * co - s * s) / q + r ** 4 * s * s * co * co / q ** 3;
  return {x, v: d1 * omega, a: d2 * omega * omega, d1, d2,
    V: g.vc + g.area * x, dV: g.area * d1 * omega,
    phi: Math.asin(pinX / l), pinX, pinY, wristY: pinY + q};
}

function _mechS7(z) { return z ** 4 * (35 + z * (-84 + z * (70 - 20 * z))); }
function _mechRamp(z, scale, lift, order, out) {
  const a = 1 - z;
  if (order === 2) {
    out.h = lift * z ** 3 * (10 + z * (-15 + 6 * z));
    out.d1 = lift * 30 * z * z * a * a * scale;
    out.d2 = lift * 60 * z * a * (1 - 2 * z) * scale * scale;
    out.d3 = lift * 60 * (1 - 6 * z + 6 * z * z) * scale ** 3;
  } else {
    out.h = lift * _mechS7(z);
    out.d1 = lift * 140 * z ** 3 * a ** 3 * scale;
    out.d2 = lift * 420 * z * z * a * a * (1 - 2 * z) * scale * scale;
    out.d3 = lift * 840 * z * a * (1 - 5 * z + 5 * z * z) * scale ** 3;
  }
}
function _mechZero(out) { out.h = out.d1 = out.d2 = out.d3 = 0; out.active = false; return out; }
function _mechPulse(theta, open, duration, lift, order, out) {
  const p = _mechWrap(theta - open);
  out.phase = p / duration;
  if (p >= duration) return _mechZero(out);
  out.active = true;
  const rising = p < duration / 2;
  _mechRamp(rising ? 2 * p / duration : 2 * (1 - p / duration),
    (rising ? 2 : -2) / duration, lift, order, out);
  return out;
}
// C3 support function for a translating flat follower. Derivatives are with
// respect to CRANK radians; cam-angle derivatives are 2*d1, 4*d2 and 8*d3.
// Its circular nose has radius base-lift*(cos(A)/(1-cos(A))+epsilon/2)/(1-epsilon/2).
// The blend adds positive curvature instead of folding a radial/S7 outline.
function _mechFlatPulse(theta, spec, epsilon, out) {
  const p = _mechWrap(theta - spec.open), duration = spec.duration;
  out.phase = p / duration;
  if (p >= duration) return _mechZero(out);
  out.active = true;
  if (spec._flatDuration !== duration) {
    spec._flatDuration = duration;
    spec._flatCos = Math.cos(duration / 4);
    spec._flatInv = 1 / (1 - spec._flatCos);
  }
  const a = (p - duration / 2) / 2, co = Math.cos(a), sn = Math.sin(a);
  const inv = spec._flatInv, t = (co - spec._flatCos) * inv, normal = 1 / (1 - epsilon / 2);
  let f, f1, f2 = 0, f3 = 0;
  if (t < epsilon) {
    const z = t / epsilon, rest = 1 - z;
    f = epsilon * z ** 4 * (2.5 + z * (-3 + z)) * normal;
    f1 = z ** 3 * (10 + z * (-15 + 6 * z)) * normal;
    f2 = 30 * z * z * rest * rest * normal / epsilon;
    f3 = 60 * z * rest * (1 - 2 * z) * normal / (epsilon * epsilon);
  } else {
    f = (t - epsilon / 2) * normal;
    f1 = normal;
  }
  const t1 = -.5 * sn * inv, t2 = -.25 * co * inv, t3 = .125 * sn * inv, lift = spec.lift;
  out.h = lift * f;
  out.d1 = lift * f1 * t1;
  out.d2 = lift * (f2 * t1 * t1 + f1 * t2);
  out.d3 = lift * (f3 * t1 ** 3 + 3 * f2 * t1 * t2 + f1 * t3);
  return out;
}
function _mechHigh(c) {
  if (c.lobe === 'high') return true;
  if (c.lobe === 'mild') return false;
  const speed = c.omega * 30 / Math.PI > c.vtecRPM;
  return c.asymmetricIntake ? speed || c.load > c.vtecLoad : speed && c.load > c.vtecLoad;
}
function _mechPinSafe(theta, c, side, out) {
  if (!c.plate) return _mechWrap(theta + 20 * RAD - c.intakePhase) >= c.highDuration
    && _mechWrap(theta - c.intakePhase) >= c.lowDuration;
  timingVtecSpec(c, side, 0, out);
  if (_mechWrap(theta - out.open) < out.duration) return false;
  timingVtecSpec(c, side, 1, out);
  return _mechWrap(theta - out.open) >= out.duration;
}
function _mechVariable(c, out) {
  const q = _mechClamp(c._valveControl ?? (c.lift - c.minValveLift) / (c.masterLift - c.minValveLift), 0, 1);
  out.control = q;
  out.duration = (90 * RAD) + (c.intakeDuration - 90 * RAD) * q;
  out.delay = (c.intakeDuration - out.duration) / 2;
  out.threshold = c.masterLift * _mechS7(2 * out.delay / c.intakeDuration);
  out.beta = (25 - 15 * q) * RAD;
  out.peak = c.minValveLift + (c.masterLift - c.minValveLift) * q;
  const peakAngle = Math.asin((c.masterLift - out.threshold) / c.intermediateInput);
  out.outputArm = out.peak / (Math.sin(peakAngle + out.beta) - Math.sin(out.beta));
  out.eccentricAngle = (-60 + 120 * q) * RAD;
  if (c.plate === 'bmw-n42') {
    // Analytic control derivatives preserve the valve velocity/acceleration
    // when the reconstructed motor moves while the master cam keeps turning.
    const u = (c.intakeDuration - 90 * RAD) / c.intakeDuration, t = u * (1 - q), rest = 1 - t;
    out.delayQ = -(c.intakeDuration - 90 * RAD) / 2; out.betaQ = -15 * RAD;
    out.thresholdQ = -c.masterLift * u * 140 * t ** 3 * rest ** 3;
    out.thresholdQQ = c.masterLift * u * u * 420 * t * t * rest * rest * (1 - 2 * t);
    const l = c.intermediateInput, z = c.masterLift - out.threshold, root = Math.sqrt(l * l - z * z);
    const co = Math.cos(out.beta), sn = Math.sin(out.beta), f = z * co / l + (root / l - 1) * sn;
    const fz = (co - z * sn / root) / l, fb = -z * sn / l + (root / l - 1) * co;
    const fzz = -l * sn / root ** 3, fzb = (-sn - z * co / root) / l;
    const fq = -fz * out.thresholdQ + fb * out.betaQ;
    const fqq = fzz * out.thresholdQ ** 2 - fz * out.thresholdQQ
      - 2 * fzb * out.thresholdQ * out.betaQ - f * out.betaQ ** 2;
    const peakQ = c.masterLift - c.minValveLift;
    out.outputArmQ = peakQ / f - out.outputArm * fq / f;
    out.outputArmQQ = -2 * peakQ * fq / (f * f) - out.outputArm * fqq / f
      + 2 * out.outputArm * (fq / f) ** 2;
  }
  return out;
}
function _mechSpec(c, side, out, pin, variable) {
  if (c.kind === 'vtec' && c.plate) return timingVtecSpec(c, side, pin ?? (_mechHigh(c) ? 1 : 0), out);
  const intake = side !== 'exhaust';
  out.open = intake ? c.intakeOpen + c.intakePhase : c.exhaustOpen + c.exhaustPhase;
  out.duration = intake ? c.intakeDuration : c.exhaustDuration;
  out.lift = intake ? (c.kind === 'valvetronic' || c.kind === 'multiair' ? c.masterLift : c.lift) : c.exhaustLift;
  if (intake && c.kind === 'vtec') {
    const high = pin !== undefined ? pin > .85 : _mechHigh(c);
    out.open = (high ? -20 * RAD : 0) + c.intakePhase;
    out.duration = high ? c.highDuration : c.lowDuration;
    out.lift = high ? c.highLift : c.lowLift;
  } else if (c.kind !== 'vtec' && c.lobe !== 'auto') {
    const high = c.lobe === 'high';
    out.duration *= high ? 1.14 : .88;
    out.open -= (out.duration - (intake ? c.intakeDuration : c.exhaustDuration)) / 2;
    out.lift *= high ? 1.18 : .68;
  }
  if (_mechOHV(c)) out.lift /= c.rockerRatio;
  if (intake && c.kind === 'atkinson') out.duration += c.lateClose;
  if (c.kind === 'overlap') {
    out.open -= c.overlap / 2;
    out.duration += c.overlap;
  }
  if (intake && c.kind === 'valvetronic') {
    // Lost motion shortens both ends. Advancing the unchanged master lobe
    // by the opening delay holds effective opening near TDC (paired phasing).
    out.open -= (variable ?? _mechVariable(c, {})).delay;
  }
  return out;
}
function _mechCam(theta, c, side, out, spec, pin, variable) {
  if (c.kind === 'closed' || (c.kind === 'automatic' && side === 'intake')) return _mechZero(out);
  if (c.plate === 'fiat-1969') return timingTorazzaCam(theta, c, side, out);
  _mechSpec(c, side, spec, pin, variable);
  const law = (side === 'exhaust' ? c.exhaustCamLaw : c.intakeCamLaw) ?? c.camLaw;
  return law === 'support-c3' ? _mechFlatPulse(theta, spec, c.camTransition, out)
    : _mechPulse(theta, spec.open, spec.duration, spec.lift, c.lobeContinuity, out);
}
export function cam(theta, c = config(), side = 'intake') {
  return _mechCam(theta, c, side, {}, {});
}
// Normal distance: a flat follower uses this SUPPORT function and its slope,
// not this value as the polar radius of the cam surface.
export function camRadius(localCamAngle, c = config(), side = 'intake') {
  return c.geometry.base + _mechCam(2 * localCamAngle, c, side, {}, {}).h;
}
function _mechFreeTarget(theta, c, side, out) {
  const intake = side === 'intake';
  const open = intake ? c.open + c.intakePhase : c.freeExhaustOpen + c.exhaustPhase;
  const duration = intake ? c.duration : c.freeExhaustDuration;
  const lift = intake ? c.lift : c.freeExhaustLift;
  const p = _mechWrap(theta - open);
  out.phase = p / duration;
  if (p >= duration) return _mechZero(out);
  out.active = true;
  const rise = Math.min(c.freeRise, duration * .38), fall = Math.min(c.freeFall, duration * .38);
  if (p < rise) _mechRamp(p / rise, 1 / rise, lift, 3, out);
  else if (p > duration - fall) _mechRamp((duration - p) / fall, -1 / fall, lift, 3, out);
  else { out.h = lift; out.d1 = out.d2 = out.d3 = 0; }
  return out;
}

// A chain is one physical helical spring: fixed node, distributed coil masses,
// and retainer boundary. Segment stiffness N*k gives the specified static k.
function _mechChain(k, preload, mass, segments, c) {
  return {k, preload, segments, segmentK: k * segments,
    nodeMass: mass / (segments - 1), damping: c.springSegmentDamping,
    u: new Float64Array(segments + 1), v: new Float64Array(segments + 1),
    f: new Float64Array(segments + 1)};
}
function _mechValve(c, side, secondary = false) {
  const automatic = c.kind === 'automatic' && side === 'intake';
  const free = c.kind === 'freevalve';
  let outer = null, inner = null;
  if (!free && c.spring !== 'pneumatic' && c.spring !== 'desmo') {
    if (automatic) outer = _mechChain(c.automaticK, c.automaticPreload, .001, 4, c);
    else if (c.spring === 'dual') {
      outer = _mechChain(c.outerK, c.outerPreload, c.outerMass, c.springSegments, c);
      inner = _mechChain(c.innerK, c.innerPreload, c.innerMass, c.innerSegments, c);
    } else outer = _mechChain(c.springK, c.springPreload, c.coilMass, c.springSegments, c);
  }
  const pairs = [];
  if (inner) for (let j = 1; j < outer.segments; j++) {
    const k = _mechClamp(Math.round(j * inner.segments / outer.segments), 1, inner.segments - 1);
    pairs.push([j, k]);
  }
  return {side, secondary, automatic, h: 0, v: 0, a: 0, contact: false,
    count: side === 'intake' ? (c.asymmetricIntake ? 1 : c.intakeValves) : (c.stagedExhaust ? 1 : c.exhaustValves),
    mass: automatic ? c.automaticMass : c.valveMass + c.retainerMass
      + (_mechOHV(c) ? c.rodMass / c.rockerRatio ** 2 : 0),
    area: Math.PI / 4 * (side === 'intake' ? c.intakeDiameter : c.exhaustDiameter) ** 2,
    outer, inner, pairs, empty: new Float64Array(0), plain: new Float64Array(2),
    force: 0, reaction: 0, springForce: 0, gap: 0, plunger: 0, lashGap: c.lash, effectiveLash: c.lash,
    pressure: c.hydraulicReturn, spill: 1, spillCommand: 1, spillFlow: 0, pumpFlow: 0, multiWindow: 0,
    driveForce: 0, latchReaction: 0, airMassFlow: 0, latch: 1, rodFlex: 0, desmoContact: 'free'};
}
function _mechEnd(q, h, velocity) {
  if (q) { q.u[q.segments] = h; q.v[q.segments] = velocity; }
}
function _mechEnds(v) {
  _mechEnd(v.outer, v.h, v.v); _mechEnd(v.inner, v.h, v.v);
  v.plain[1] = v.h;
}
function _mechChainForces(q, c) {
  if (!q) return;
  const {u, v, f, segments: n, segmentK: k, damping: d} = q;
  for (let j = 1; j < n; j++) f[j] = k * (u[j - 1] + u[j + 1] - 2 * u[j])
    + d * (v[j - 1] + v[j + 1] - 2 * v[j]) - c.springNodeDamping * v[j];
}
function _mechChainsStep(v, dt, c) {
  _mechEnds(v);
  _mechChainForces(v.outer, c); _mechChainForces(v.inner, c);
  if (v.inner) for (const pair of v.pairs) {
    const f = c.intercoilDamping * (v.outer.v[pair[0]] - v.inner.v[pair[1]]);
    v.outer.f[pair[0]] -= f; v.inner.f[pair[1]] += f;
  }
  _mechChainIntegrate(v.outer, dt); _mechChainIntegrate(v.inner, dt);
}
function _mechChainIntegrate(q, dt) {
  if (!q) return;
  for (let j = 1; j < q.segments; j++) {
    q.v[j] += q.f[j] / q.nodeMass * dt;
    q.u[j] += q.v[j] * dt;
  }
}
function _mechChainLoad(q, h, velocity) {
  const j = q.segments - 1;
  return q.preload + q.segmentK * (h - q.u[j]) + q.damping * (velocity - q.v[j]);
}
function _mechSpring(v, h, velocity, c) {
  if (c.kind === 'freevalve') return c.freeReturnPreload + c.freeReturnK * h + c.freeDamping * velocity;
  if (v.automatic) return c.automaticPreload + c.automaticK * h + c.automaticDamping * velocity;
  if (c.spring === 'pneumatic') {
    const ratio = c.pneumaticStroke / (c.pneumaticStroke - h);
    return c.pneumaticArea * (c.pneumaticPressure * ratio ** c.pneumaticExponent - c.ambientPressure)
      + c.pneumaticDamping * velocity;
  }
  if (c.spring === 'desmo') return (c.desmoReturnPreload ?? 20)
    + (c.desmoReturnK ?? 1500) * h + (c.desmoReturnDamping ?? .1) * velocity;
  return _mechChainLoad(v.outer, h, velocity) + (v.inner ? _mechChainLoad(v.inner, h, velocity) : 0);
}
function _mechThermalGap(s, v, c) {
  let gap = c.lash;
  if (c.thermalExpansion) {
    const stemT = v.side === 'intake' ? c.metalT + .3 * (s.stemT - c.metalT) : s.stemT;
    const ohv = _mechOHV(c);
    const headLength = c.headExpansionLength;
    gap += c.headAlpha * headLength * (c.metalT - c.referenceT) * (ohv ? 1 + c.rockerRatio : 1)
      - c.stemAlpha * c.stemExpansionLength * (stemT - c.referenceT);
    if (ohv) gap -= c.rodAlpha * c.rodLength * (c.metalT - c.referenceT) * c.rockerRatio;
  }
  return gap;
}
function _mechLash(s, v, dt, c) {
  let gap = _mechThermalGap(s, v, c);
  v.lashGap = gap;
  if (c.hydraulic) {
    const ratio = _mechOHV(c) ? c.rockerRatio : 1;
    if (v.h < .00002 && Math.abs(v.v) < .05 && Math.abs(v.force) < 1) {
      const target = _mechClamp(c.plungerPreload + gap / ratio, 0, c.plungerTravel);
      v.plunger += (target - v.plunger) * (1 - Math.exp(-dt / c.plungerFillTime));
    } else v.plunger = Math.max(0, v.plunger - c.plungerLeak * Math.max(v.force, 0) * ratio * dt);
    const hydraulicK = c.oilBulk * c.plungerArea ** 2 / c.plungerVolume;
    gap += ratio * (c.plungerPreload - v.plunger) + Math.max(v.force, 0) * ratio * ratio / hydraulicK;
  }
  v.effectiveLash = gap;
  return gap;
}
function _mechTarget(s, v, master, target, theta, dt, c) {
  const motorMoving = c.plate === 'bmw-n42' && (s.eccentricRate !== 0 || s.eccentricAcceleration !== 0);
  if (c.kind === 'freevalve') {
    _mechFreeTarget(theta, c, v.side, target);
    if (v.secondary && v.side === 'exhaust' && c.omega * 30 / Math.PI < c.exhaustStageRPM) _mechZero(target);
  } else {
    target.h = master.h; target.d1 = master.d1; target.d2 = master.d2; target.d3 = master.d3;
    if (c.kind === 'valvetronic' && v.side === 'intake') {
      const p = s.variable, z = master.h - p.threshold;
      if (z > 0) {
        const l = c.intermediateInput, q = Math.sqrt(l * l - z * z), a = Math.asin(z / l);
        const g1 = p.outputArm * Math.cos(a + p.beta) / q;
        const g2 = p.outputArm * (-Math.sin(a + p.beta) / (q * q) + Math.cos(a + p.beta) * z / (q ** 3));
        target.h = p.outputArm * (Math.sin(a + p.beta) - Math.sin(p.beta));
        target.d2 = g2 * master.d1 * master.d1 + g1 * master.d2;
        target.d1 = g1 * master.d1;
        if (motorMoving) {
          const qr = s.eccentricRate / (120 * RAD), qa = s.eccentricAcceleration / (120 * RAD);
          // Paired phase assistance belongs to a separate SIMULATED cam drive.
          // The eccentric changes lever geometry; it cannot rotate the camshaft.
          const relative = c.omega - s.phaseRateI + p.delayQ * qr;
          const mv = master.d1 * relative, ma = master.d2 * relative * relative
            + master.d1 * (-s.phaseAccelI + p.delayQ * qa);
          const zv = mv - p.thresholdQ * qr, za = ma - p.thresholdQQ * qr * qr - p.thresholdQ * qa;
          const bv = p.betaQ * qr, ba = p.betaQ * qa, av = p.outputArmQ * qr;
          const aa = p.outputArmQQ * qr * qr + p.outputArmQ * qa;
          const co = Math.cos(p.beta), sn = Math.sin(p.beta), f = z * co / l + (q / l - 1) * sn;
          const fz = (co - z * sn / q) / l, fb = -z * sn / l + (q / l - 1) * co;
          const fzz = -l * sn / q ** 3, fzb = (-sn - z * co / q) / l, fv = fz * zv + fb * bv;
          target.motorV = av * f + p.outputArm * fv;
          target.motorA = aa * f + 2 * av * fv + p.outputArm *
            (fzz * zv * zv + 2 * fzb * zv * bv - f * bv * bv + fz * za + fb * ba);
        }
        s.intermediateAngle = a; s.valveRatio = g1;
      } else {
        _mechZero(target); s.intermediateAngle = 0; s.valveRatio = 0;
      }
    }
    if (_mechOHV(c)) {
      target.h *= c.rockerRatio; target.d1 *= c.rockerRatio;
      target.d2 *= c.rockerRatio; target.d3 *= c.rockerRatio;
    }
    const lash = _mechLash(s, v, dt, c);
    target.h -= lash;
    if (target.h <= 0) _mechZero(target);
    else target.active = true;
  }
  if (c.kind === 'closed' || c._resting || v.automatic) _mechZero(target);
  const moving = c.kind === 'phaser' || c.variableIntakePhase;
  const phaseRate = moving ? (v.side === 'intake' ? s.phaseRateI : s.phaseRateE) : 0;
  const phaseAccel = moving ? (v.side === 'intake' ? s.phaseAccelI : s.phaseAccelE) : 0;
  const relativeOmega = c.omega - phaseRate;
  target.v = target.d1 * relativeOmega;
  target.a = target.d2 * relativeOmega * relativeOmega - target.d1 * phaseAccel;
  if (motorMoving && v.side === 'intake' && target.h > 0) {
    target.v = target.motorV; target.a = target.motorA;
  }
  return target;
}

export function makeTrain(c = config(), theta = 0) {
  const E = c.geometry;
  const s = {
    theta, time: 0, intake: _mechValve(c, 'intake'), exhaust: _mechValve(c, 'exhaust'),
    intake2: c.asymmetricIntake ? _mechValve(c, 'intake', true) : null,
    exhaust2: c.stagedExhaust ? _mechValve(c, 'exhaust', true) : null,
    command: c, effective: {...c}, intakePhase: c.intakePhase, exhaustPhase: c.exhaustPhase,
    phaserFlowI: 0, phaserFlowE: 0, phaserSpoolI: 0, phaserSpoolE: 0,
    phaseRateI: 0, phaseRateE: 0, phaseAccelI: 0, phaseAccelE: 0,
    camI: {}, camE: {}, specI: {}, specE: {}, targetI: {}, targetE: {}, variable: _mechVariable(c, {}),
    eccentricAngle: 0, eccentricRate: 0, eccentricAcceleration: 0,
    camI2: c.asymmetricIntake ? {} : null, specI2: c.asymmetricIntake ? {} : null,
    targetI2: c.asymmetricIntake ? {} : null, targetE2: c.stagedExhaust ? {} : null, pinSpec: {},
    pin: c.kind === 'vtec' && _mechHigh(c) && c.oilSupply > 2.5e5 ? 1 : 0,
    pinE: c.kind === 'vtec' && c.performanceVTEC && _mechHigh(c) && c.oilSupply > 2.5e5 ? 1 : 0,
    headT: c.valveHeadT, stemT: c.initialStemT ?? c.metalT + 40,
    sodiumT: (c.valveHeadT + (c.initialStemT ?? c.metalT + 40)) / 2,
    sodiumPos: (c.sodiumMin + c.sodiumMax) / 2, sodiumV: 0, sodiumHeat: 0,
    valveGasHeat: 0, seatHeat: 0, guideHeat: 0,
    actuatorWork: 0, hydraulicPumpWork: 0, spillEnergy: 0, seatEnergy: 0, camImpactEnergy: 0, collisionEnergy: 0,
    freeMechanicalWork: 0, airSupplyMass: 0, idealCompressorWork: 0, compressorWork: 0,
    airMassPerPV: 1 / (c.airGasConstant * c.airTemperature),
    compressorSpecificIdeal: c.airGasConstant * c.airTemperature * Math.log(c.freeSupplyPressure / c.ambientPressure),
    maxSeatSpeed: 0, minClearance: Infinity, seatSpeed: 0, impacts: 0,
    intermediateAngle: 0, valveRatio: 0, previousClearance: E.deck,
    out: {}
  };
  s.eccentricAngle = s.variable.eccentricAngle;
  if (c.hydraulic) {
    // Normal running starts with an adjuster fitted to the current geometry.
    // initialPlunger instead selects a real refill/leak-down transient.
    const ratio = _mechOHV(c) ? c.rockerRatio : 1;
    s.intake.plunger = _mechClamp(c.initialPlunger ?? c.plungerPreload + _mechThermalGap(s, s.intake, c) / ratio, 0, c.plungerTravel);
    s.exhaust.plunger = _mechClamp(c.initialPlunger ?? c.plungerPreload + _mechThermalGap(s, s.exhaust, c) / ratio, 0, c.plungerTravel);
    if (s.intake2) s.intake2.plunger = s.intake.plunger;
  }
  _mechCam(theta, c, 'intake', s.camI, s.specI, s.pin, s.variable);
  _mechCam(theta, c, 'exhaust', s.camE, s.specE, c.performanceVTEC ? s.pinE : s.pin, s.variable);
  _mechTarget(s, s.intake, s.camI, s.targetI, theta, 0, c);
  _mechTarget(s, s.exhaust, s.camE, s.targetE, theta, 0, c);
  const valves = [[s.intake, s.targetI], [s.exhaust, s.targetE]];
  if (s.intake2) {
    _mechCam(theta, c, 'intake2', s.camI2, s.specI2, s.pin, s.variable);
    _mechTarget(s, s.intake2, s.camI2, s.targetI2, theta, 0, c);
    valves.push([s.intake2, s.targetI2]);
  }
  if (s.exhaust2) {
    _mechTarget(s, s.exhaust2, s.camE, s.targetE2, theta, 0, c);
    valves.push([s.exhaust2, s.targetE2]);
  }
  for (const [v, t] of valves) {
    // The experimental circuit starts at return pressure: it cannot inherit
    // the cam's displacement as valve lift before any oil has been trapped.
    const seated = c.kind === 'multiair' && c.multi === 'custom' && v.side === 'intake';
    v.h = seated ? 0 : t.h; v.v = seated ? 0 : t.v;
    v.contact = t.active && c.kind !== 'freevalve' && c.kind !== 'multiair';
    for (const q of [v.outer, v.inner]) if (q) for (let j = 0; j <= q.segments; j++) {
      q.u[j] = v.h * j / q.segments; q.v[j] = v.v * j / q.segments;
    }
    _mechEnds(v);
  }
  return s;
}
function _mechImpactSeat(s, v, oldH, c) {
  if (v.h >= 0) return;
  const speed = Math.max(0, -v.v);
  if (oldH > 1e-10 && speed > 0) {
    s.seatSpeed = Math.max(s.seatSpeed, speed); s.maxSeatSpeed = Math.max(s.maxSeatSpeed, speed);
    s.impacts += v.count;
    s.seatEnergy += v.count * .5 * v.mass * speed * speed * (1 - c.seatRestitution ** 2);
  }
  v.h = 0;
  v.v = speed > c.seatCaptureSpeed ? speed * c.seatRestitution : 0;
}
function _mechIntegrate(s, v, force, spring, gas, dt, c) {
  const oldH = v.h;
  v.a = (force - spring - gas) / v.mass;
  if (v.h <= 0 && v.v <= 0 && v.a <= 0) { v.h = v.v = v.a = 0; return; }
  v.v += v.a * dt; v.h += v.v * dt;
  _mechImpactSeat(s, v, oldH, c);
}
function _mechSpillCommand(master, c, v) {
  const u = master.phase;
  v.multiWindow = 0;
  if (!master.active) return 1;
  if (c.multi === 'custom') {
    if (u >= c.multiLock && u < c.multiRelease) { v.multiWindow = 1; return 0; }
    return 1;
  }
  if (c.multi === 'double') {
    // Both windows start on the SAME positive pump flank. Fluid spilled in
    // between is not available for the second lift; only remaining cam rise is.
    if (u >= .025 && u < .16) { v.multiWindow = 1; return 0; }
    if (u >= .30 && u < .58) { v.multiWindow = 2; return 0; }
    return 1;
  }
  if (c.multi === 'early') return u < .58 ? 0 : 1;
  if (c.multi === 'late') return u >= .20 ? 0 : 1;
  if (c.multi === 'partial') return u >= .16 && u < .65 ? 0 : 1;
  return 0;
}
function _mechHydraulic(s, v, master, spring, gas, dt, c) {
  const command = v.spillCommand = _mechSpillCommand(master, c, v);
  v.spill += (command - v.spill) * (1 - Math.exp(-dt / c.spillTime));
  v.pumpFlow = c.masterArea * master.d1 * c.omega;
  const dp = Math.max(0, v.pressure - c.hydraulicReturn);
  const slaves = c.hydraulicSlaves ?? 1;
  const volume = c.hydraulicVolume + slaves * c.slaveArea * v.h - c.masterArea * master.h;
  const complianceStep = c.oilBulk / volume * dt;
  const source = Math.max(0, dp + complianceStep * (v.pumpFlow - slaves * c.slaveArea * v.v - c.hydraulicLeak * dp));
  const orifice = c.spillCd * c.spillArea * v.spill * Math.sqrt(2 / c.oilDensity);
  // Backward-Euler orifice flow has a closed-form positive root. Unlike an
  // explicit vent, it cannot create pressure chatter by emptying past zero.
  const b = complianceStep * orifice;
  const root = source > 0 ? 2 * source / (Math.sqrt(b * b + 4 * source) + b) : 0;
  v.pressure = Math.min(c.hydraulicRelief, c.hydraulicReturn + root * root);
  v.spillFlow = orifice * Math.sqrt(v.pressure - c.hydraulicReturn);
  const force = (v.pressure - c.hydraulicReturn) * c.slaveArea;
  v.driveForce = force; v.force = force;
  v.contact = v.spill < .2 && force > 1;
  _mechIntegrate(s, v, force, spring, gas, dt, c);
  const circuits = v.count / slaves;
  const pumpWork = circuits * dp * Math.max(0, v.pumpFlow) * dt;
  s.actuatorWork += pumpWork; s.hydraulicPumpWork += pumpWork;
  s.spillEnergy += circuits * dp * v.spillFlow * dt;
}
function _mechFree(s, v, t, spring, gas, dt, c) {
  const oldH = v.h, wn = c.freeBandwidth;
  let pneumaticTravel = false;
  v.latchReaction = v.airMassFlow = 0;
  const hold = t.h > 0 && Math.abs(t.v) < 1e-10 && Math.abs(t.a) < 1e-6;
  if (v.latch === 2 && (!hold || Math.abs(spring + gas) > c.freeLatchForce)) v.latch = 0;
  if (v.latch === 1 && t.h > 0) v.latch = 0;
  if (!v.latch && hold && Math.abs(v.h - t.h) < .00008 && Math.abs(v.v) < .15) v.latch = 2;
  if (v.latch === 2) {
    v.h = t.h; v.v = v.a = v.driveForce = 0; v.latchReaction = spring + gas;
  } else if (v.latch === 1 && t.h === 0) {
    v.h = v.v = v.a = v.driveForce = 0;
    v.latchReaction = Math.min(0, spring + gas);
  } else {
    pneumaticTravel = true;
    const request = v.mass * (t.a + wn * wn * (t.h - v.h) + 2 * wn * (t.v - v.v)) + spring + gas;
    const available = Math.max(0, c.freeSupplyPressure - c.ambientPressure) * c.freePistonArea;
    v.driveForce = _mechClamp(request, -Math.min(c.freeCloseForce, available), Math.min(c.freeOpenForce, available));
    _mechIntegrate(s, v, v.driveForce, spring, gas, dt, c);
    if (v.h === 0 && Math.abs(v.v) < c.seatCaptureSpeed && t.h === 0) { v.latch = 1; v.v = 0; }
  }
  const travelForce = v.driveForce;
  if (v.latch !== 0) v.driveForce = 0;
  if (v.latch === 1) v.latchReaction = Math.min(0, spring + gas);
  v.force = v.driveForce + v.latchReaction; v.contact = false;
  const work = travelForce * (v.h - oldH);
  if (pneumaticTravel && work > 0) {
    s.actuatorWork += v.count * work; s.freeMechanicalWork += v.count * work;
    // Ideal double-acting pneumatic chambers, regulated at required force.
    // Only the expanding, powered chamber receives supply mass. Braking,
    // expelled air and locked dwell do not buy a second charge of energy.
    const chamberP = c.ambientPressure + Math.abs(travelForce) / c.freePistonArea;
    const dm = chamberP * c.freePistonArea * Math.abs(v.h - oldH) * s.airMassPerPV;
    const ideal = dm * s.compressorSpecificIdeal;
    s.airSupplyMass += v.count * dm; s.idealCompressorWork += v.count * ideal;
    s.compressorWork += v.count * ideal / c.compressorEfficiency;
    v.airMassFlow = dt > 0 ? dm / dt : 0;
  }
}
function _mechValveStep(s, v, master, target, dt, c, pCylinder, pPort) {
  const previousVelocity = v.v;
  _mechChainsStep(v, dt, c);
  const ohv = _mechOHV(c);
  const attached = v.contact && target.active && !ohv && c.kind !== 'multiair'
    && !(c.spring === 'desmo' && c.desmoSeatClearance > 0);
  const spring = _mechSpring(v, attached ? target.h : v.h, attached ? target.v : v.v, c);
  const gas = (pCylinder - pPort) * v.area;
  v.springForce = spring; v.reaction = v.mass * target.a + spring + gas;
  v.driveForce = 0; v.rodFlex = 0;
  if (v.automatic) {
    v.force = 0; v.contact = false; v.reaction = 0;
    _mechIntegrate(s, v, 0, spring, gas, dt, c);
    if (v.h > c.automaticStop) { v.h = c.automaticStop; v.v = -Math.abs(v.v) * c.automaticStopRestitution; }
  } else if (c.kind === 'freevalve') _mechFree(s, v, target, spring, gas, dt, c);
  else if (c.kind === 'multiair' && v.side === 'intake' && !c._resting) _mechHydraulic(s, v, master, spring, gas, dt, c);
  else if (ohv && !c._resting) {
    const ratio2 = c.rockerRatio * c.rockerRatio;
    const compression = target.h - v.h;
    // The Voigt element acts only through a closed pushrod/pad contact.
    // Relative closing speed cannot transmit damping across an open gap.
    const force = target.active && compression >= 0
      ? Math.max(0, (c.rodK * compression + c.rodDamping * (target.v - v.v)) / ratio2) : 0;
    const oldH = v.h;
    _mechIntegrate(s, v, force, spring, gas, dt, c);
    v.rodFlex = Math.max(0, target.h - v.h) / c.rockerRatio;
    v.force = v.h > target.h ? 0 : force;
    v.contact = v.force > 0;
    s.actuatorWork += v.count * Math.max(0, force * (v.h - oldH));
  } else if (c.spring === 'desmo' && c.desmoSeatClearance > 0) {
    // Two unilateral contacts, not a bilateral constraint: the closing cam
    // stops above the seat, and gas pressure can close the remaining gap.
    const oldH = v.h, lower = target.h, upper = lower + c.desmoSeatClearance;
    v.force = 0; v.contact = false; v.desmoContact = 'free';
    _mechIntegrate(s, v, 0, spring, gas, dt, c);
    if (target.active && (v.h < lower || (v.h <= lower && v.reaction > 0))) {
      const relative = Math.max(0, target.v - v.v);
      s.camImpactEnergy += v.count * .5 * v.mass * relative * relative;
      v.h = lower; v.v = target.v; v.a = target.a;
      v.force = Math.max(0, v.reaction); v.contact = true; v.desmoContact = 'opening';
    } else if (v.h > upper || (v.h >= upper && v.reaction < 0)) {
      const relative = Math.max(0, v.v - target.v);
      s.camImpactEnergy += v.count * .5 * v.mass * relative * relative;
      v.h = upper; v.v = target.v; v.a = target.a;
      v.force = Math.min(0, v.reaction); v.contact = true; v.desmoContact = 'closing';
    } else if (v.h === 0 && v.v === 0) v.desmoContact = 'seat';
    s.actuatorWork += v.count * Math.max(0, v.force * (v.h - oldH));
  } else if (c.spring === 'desmo') {
    // Zero-clearance comparison rig: both conjugate surfaces remain present
    // on the base circles too. The seat, not the opening cam, supports gas
    // pressure that pushes a fully closed valve towards its seat.
    v.h = target.h; v.v = target.v; v.a = target.a;
    v.force = target.active ? v.reaction : Math.min(0, v.reaction);
    v.contact = target.active || v.force < 0;
    v.desmoContact = target.active ? (v.force < 0 ? 'closing' : 'opening') : (v.force < 0 ? 'closing' : 'seat');
    s.actuatorWork += v.count * Math.max(0, v.force * v.v) * dt;
  } else {
    if (v.contact && (!target.active || v.reaction <= 0)) v.contact = false;
    if (v.contact) {
      v.h = target.h; v.v = target.v; v.a = target.a; v.force = v.reaction;
    } else {
      v.force = 0;
      _mechIntegrate(s, v, 0, spring, gas, dt, c);
      if (target.active && v.h <= target.h) {
        const relative = Math.max(0, target.v - v.v);
        s.camImpactEnergy += v.count * .5 * v.mass * relative * relative * (1 - c.camRestitution ** 2);
        v.h = target.h; v.v = target.v + relative * c.camRestitution;
        v.contact = v.reaction > 0 && c.camRestitution === 0;
        v.force = v.contact ? v.reaction : 0;
      }
    }
    s.actuatorWork += v.count * Math.max(0, v.force * v.v) * dt;
  }
  v.gap = c.kind === 'freevalve' || c.kind === 'multiair' || v.automatic ? 0 : Math.max(0, v.h - target.h);
  if (dt > 0) v.a = (v.v - previousVelocity) / dt;
  _mechEnds(v);
}
function _mechHeat(s, dt, c, Tgas) {
  if (c.kind === 'closed') return;
  const melt = c.sodium ? _mechClamp((s.headT - 368) / 10, 0, 1) : 0;
  if (melt > 0) {
    const centre = (c.sodiumMin + c.sodiumMax) / 2, w = c.sodiumFrequency;
    const a = s.exhaust.a - 9.81 - w * w * (s.sodiumPos - centre) - 2 * c.sodiumDamping * w * s.sodiumV;
    s.sodiumV += a * dt * melt; s.sodiumPos += s.sodiumV * dt;
    if (s.sodiumPos < c.sodiumMin) { s.sodiumPos = c.sodiumMin; s.sodiumV = Math.abs(s.sodiumV) * .25; }
    if (s.sodiumPos > c.sodiumMax) { s.sodiumPos = c.sodiumMax; s.sodiumV = -Math.abs(s.sodiumV) * .25; }
  }
  // Compute every heat flux from the OLD temperatures. Each internal flux
  // appears with opposite signs in the two receiving energy balances.
  const gasHeat = c.gasConductance * ((Tgas ?? c.gasT) - s.headT);
  const solidHeat = c.solidConductance * (s.headT - s.stemT);
  const seatHeat = s.exhaust.h === 0 && s.exhaust.v === 0 ? c.seatConductance * (s.headT - c.metalT) : 0;
  const guideHeat = c.guideConductance * (s.stemT - c.metalT);
  let fromHead = 0, toStem = 0;
  if (melt > 0) {
    const f = (s.sodiumPos - c.sodiumMin) / (c.sodiumMax - c.sodiumMin);
    const g = c.sodiumConductance * melt * (1 + Math.min(Math.abs(s.sodiumV), 4));
    fromHead = g * (1.7 - 1.4 * f) * (s.headT - s.sodiumT);
    toStem = g * (.3 + 1.4 * f) * (s.sodiumT - s.stemT);
  }
  s.headT += (gasHeat - solidHeat - fromHead - seatHeat) / c.valveHeadCapacity * dt;
  s.stemT += (solidHeat + toStem - guideHeat) / c.stemCapacity * dt;
  s.sodiumT += (fromHead - toStem) / c.sodiumCapacity * dt;
  s.sodiumHeat = toStem; s.valveGasHeat = gasHeat; s.seatHeat = seatHeat; s.guideHeat = guideHeat;
}
function _mechSnapshot(s, c, x) {
  const E = c.geometry;
  const o = s.out, i = s.intake, e = s.exhaust, i2 = s.intake2 ?? i, e2 = s.exhaust2 ?? e;
  const ratio = _mechOHV(c) ? c.rockerRatio : 1;
  o.hi = i.h; o.he = e.h; o.vi = i.v; o.ve = e.v;
  o.hi2 = i2.h; o.vi2 = i2.v; o.ai2 = i2.a; o.he2 = e2.h; o.ve2 = e2.v; o.ae2 = e2.a;
  o.camHi2 = s.intake2 ? s.camI2.h : s.camI.h; o.camHe2 = s.exhaust2 ? s.targetE2.h : s.camE.h;
  o.desired2 = s.intake2 ? s.targetI2.h : s.targetI.h;
  o.coils2 = s.intake2 && i2.outer ? i2.outer.u : i.empty;
  o.coilsInner2 = s.intake2 && i2.inner ? i2.inner.u : i.empty;
  const faceI = Math.PI * c.intakeDiameter ** 2 / 4 * .88;
  const faceE = Math.PI * c.exhaustDiameter ** 2 / 4 * .88;
  const curtainI = Math.min(Math.PI * c.intakeDiameter * Math.max(0, i.h), faceI);
  const curtainI2 = Math.min(Math.PI * c.intakeDiameter * Math.max(0, i2.h), faceI);
  const cd = c.dischargeCoefficient ?? .7;
  o.effectiveIntakeArea = cd * (c.asymmetricIntake ? curtainI + curtainI2 : c.intakeValves * curtainI);
  const curtainE = Math.min(Math.PI * c.exhaustDiameter * Math.max(0, e.h), faceE);
  const curtainE2 = Math.min(Math.PI * c.exhaustDiameter * Math.max(0, e2.h), faceE);
  o.effectiveExhaustArea = cd * (c.stagedExhaust ? curtainE + curtainE2 : c.exhaustValves * curtainE);
  o.ai = i.a; o.ae = e.a; o.force = i.force; o.forceE = e.force;
  o.reaction = i.reaction; o.reactionE = e.reaction;
  o.openingForce = Math.max(0, i.force); o.closingForce = Math.max(0, -i.force);
  o.desmoOpenLimitI = s.targetI.h; o.desmoOpenLimitE = s.targetE.h;
  o.desmoCloseLimitI = s.targetI.h + (c.desmoSeatClearance ?? 0);
  o.desmoCloseLimitE = s.targetE.h + (c.desmoSeatClearance ?? 0);
  o.desmoContactI = i.desmoContact; o.desmoContactE = e.desmoContact;
  o.gap = o.contactGap = i.gap; o.contactGapE = e.gap;
  o.contact = i.contact; o.contactE = e.contact;
  o.springForce = i.springForce; o.springForceE = e.springForce;
  o.coils = o.coilsOuter = i.outer ? i.outer.u : i.plain;
  o.coilsInner = i.inner ? i.inner.u : i.empty;
  o.coilsE = e.outer ? e.outer.u : e.plain; o.coilsInnerE = e.inner ? e.inner.u : e.empty;
  o.camHi = s.camI.h; o.camHe = s.camE.h;
  o.desired = s.targetI.h; o.desiredE = s.targetE.h;
  o.desiredV = s.targetI.v; o.desiredA = s.targetI.a;
  o.seatSpeed = s.seatSpeed; o.maxSeatSpeed = s.maxSeatSpeed;
  o.seatEnergy = s.seatEnergy; o.camImpactEnergy = s.camImpactEnergy;
  o.seatImpacts = s.impacts; o.actuatorWork = s.actuatorWork; o.spillEnergy = s.spillEnergy;
  o.hydraulicPumpWork = s.hydraulicPumpWork;
  o.freeMechanicalWork = s.freeMechanicalWork; o.airSupplyMass = s.airSupplyMass;
  o.idealCompressorWork = s.idealCompressorWork; o.compressorWork = s.compressorWork;
  o.clearanceI = E.deck + x - (c.valvesOverPiston ? i.h * c.intakeValveCos : 0);
  o.clearanceI2 = E.deck + x - (c.valvesOverPiston ? i2.h * c.intakeValveCos : 0);
  o.clearanceE = E.deck + x - (c.valvesOverPiston ? e.h * c.exhaustValveCos : 0);
  o.clearanceE2 = E.deck + x - (c.valvesOverPiston ? e2.h * c.exhaustValveCos : 0);
  o.clearance = Math.min(o.clearanceI, o.clearanceI2, o.clearanceE, o.clearanceE2);
  o.minClearance = s.minClearance; o.collisionEnergy = s.collisionEnergy;
  o.seatWarning = s.maxSeatSpeed > c.seatSpeedLimit; o.collisionWarning = s.minClearance <= 0;
  o.oil = i.plunger; o.oilE = e.plunger; o.lashGap = i.lashGap; o.lashGapE = e.lashGap;
  o.effectiveLash = i.effectiveLash; o.effectiveLashE = e.effectiveLash;
  o.oilTakeup = c.hydraulic ? i.plunger - c.plungerPreload : 0;
  o.oilTakeupE = c.hydraulic ? e.plunger - c.plungerPreload : 0;
  o.oilTakeupValve = ratio * o.oilTakeup; o.oilTakeupValveE = ratio * o.oilTakeupE;
  o.oilReserve = c.hydraulic ? Math.min(i.plunger, c.plungerTravel - i.plunger) : 0;
  o.oilReserveE = c.hydraulic ? Math.min(e.plunger, c.plungerTravel - e.plunger) : 0;
  o.oilRangeExceeded = c.hydraulic && (c.plungerPreload + i.lashGap / ratio < 0 || c.plungerPreload + i.lashGap / ratio > c.plungerTravel);
  o.oilRangeExceededE = c.hydraulic && (c.plungerPreload + e.lashGap / ratio < 0 || c.plungerPreload + e.lashGap / ratio > c.plungerTravel);
  o.oilPressure = c.kind === 'multiair' ? i.pressure : c.oilSupply + Math.max(0, i.force) * ratio / c.plungerArea;
  o.pin = s.pin; o.pinE = s.pinE; o.pinTravel = .010 * s.pin;
  o.highExhaust = !!c.performanceVTEC && s.pinE > .85;
  o.bleed = i.spill; o.pump = o.masterH = s.camI.h;
  o.masterV = s.camI.d1 * (c.omega - s.phaseRateI + (c.plate === 'bmw-n42'
    ? s.variable.delayQ * s.eccentricRate / (120 * RAD) : 0));
  o.pumpFlow = i.pumpFlow; o.spillFlow = i.spillFlow;
  o.slaveFlow = (c.hydraulicSlaves ?? 1) * c.slaveArea * i.v;
  o.hydraulicVolume = c.hydraulicVolume + (c.hydraulicSlaves ?? 1) * c.slaveArea * i.h - c.masterArea * s.camI.h;
  o.hydraulicPressure = i.pressure; o.multiWindow = i.multiWindow;
  o.multiSpillCommand = i.spillCommand;
  o.multiGateCommand = 1 - i.spillCommand; o.multiGate = 1 - i.spill;
  o.multiSolenoid = i.spillCommand === 0;
  // A sealed return flank cannot recover oil already sent to the accumulator.
  o.multiRemainingRise = s.camI.active && s.camI.phase < .5 ? Math.max(0, s.specI.lift - s.camI.h) : 0;
  o.sodiumPos = s.sodiumPos; o.sodiumV = s.sodiumV; o.sodiumT = s.sodiumT;
  o.headT = s.headT; o.stemT = s.stemT; o.sodiumHeat = s.sodiumHeat;
  o.valveGasHeat = s.valveGasHeat; o.seatHeat = s.seatHeat; o.guideHeat = s.guideHeat;
  o.rodFlex = i.rodFlex; o.rodFlexE = e.rodFlex;
  o.eccentricAngle = s.variable.eccentricAngle; o.eccentricRate = s.eccentricRate;
  o.commandedLift = c.lift; o.liftSetting = s.variable.peak;
  o.intermediateAngle = s.intermediateAngle; o.valveRatio = s.valveRatio;
  o.intermediateBeta = s.variable.beta; o.intermediateOutputArm = s.variable.outputArm;
  o.intermediateThreshold = s.variable.threshold;
  o.intakePhaseAssist = c.kind === 'valvetronic' ? -s.variable.delay : 0;
  o.intakePhaseAssistRate = c.plate === 'bmw-n42' ? -s.variable.delayQ * s.eccentricRate / (120 * RAD) : 0;
  o.intakePhase = s.intakePhase + o.intakePhaseAssist;
  o.exhaustPhase = s.exhaustPhase; o.phaserAngle = o.intakePhase / 2;
  o.phaserTravel = c.phaser === 'spline' ? c.phaserSplineLead * o.phaserAngle / (2 * Math.PI) : 0;
  o.phaserFlowI = s.phaserFlowI; o.phaserFlowE = s.phaserFlowE;
  o.phaserRateI = s.phaseRateI; o.phaserRateE = s.phaseRateE;
  o.freeTarget = s.targetI.h; o.freeTargetE = s.targetE.h;
  o.freeTargetV = s.targetI.v; o.freeTargetA = s.targetI.a;
  o.freeForce = i.driveForce; o.freeForceE = e.driveForce; o.freeForceE2 = e2.driveForce;
  o.freeLatchForce = i.latchReaction; o.freeLatchForceE = e.latchReaction;
  o.freeAirI = i.latch === 0 && i.driveForce * i.v > 0
    ? _mechClamp(Math.abs(i.driveForce) / (i.driveForce > 0 ? c.freeOpenForce : c.freeCloseForce), 0, 1) : 0;
  o.freeAirE = e.latch === 0 && e.driveForce * e.v > 0
    ? _mechClamp(Math.abs(e.driveForce) / (e.driveForce > 0 ? c.freeOpenForce : c.freeCloseForce), 0, 1) : 0;
  o.freeAirE2 = e2.latch === 0 && e2.driveForce * e2.v > 0
    ? _mechClamp(Math.abs(e2.driveForce) / (e2.driveForce > 0 ? c.freeOpenForce : c.freeCloseForce), 0, 1) : 0;
  o.airMassFlowI = i.airMassFlow; o.airMassFlowE = e.airMassFlow;
  o.airMassFlowE2 = e2.airMassFlow;
  o.freeLatch = i.latch; o.freeLatchI = i.latch !== 0; o.freeLatchE = e.latch !== 0; o.freeLatchE2 = e2.latch !== 0;
  o.freeLatchStateI = i.latch; o.freeLatchStateE = e.latch; o.freeLatchStateE2 = e2.latch;
  o.airPressure = c.ambientPressure + (i.latch === 0 ? Math.abs(i.driveForce) / c.freePistonArea : 0);
  return o;
}

function _mechControls(s, c, dt) {
  if (c.kind === 'phaser' || c.variableIntakePhase) {
    const availableFlow = c.phaserFlowMax * Math.sqrt(Math.max(0, c.oilSupply) / 4e5);
    const commandI = _mechClamp((c.intakePhase - s.intakePhase) / c.phaserBand, -1, 1);
    const commandE = _mechClamp((c.exhaustPhase - s.exhaustPhase) / c.phaserBand, -1, 1);
    const response = 1 - Math.exp(-dt / c.phaserSpoolTime);
    s.phaserSpoolI += (commandI - s.phaserSpoolI) * response;
    s.phaserSpoolE += (commandE - s.phaserSpoolE) * response;
    let rateI = availableFlow * s.phaserSpoolI / c.phaserDisplacement;
    let rateE = availableFlow * s.phaserSpoolE / c.phaserDisplacement;
    if (c.plate && dt > 0) {
      rateI = (_mechClamp(s.intakePhase + rateI * dt, c.phaserIntakeMin, c.phaserIntakeMax) - s.intakePhase) / dt;
      rateE = (_mechClamp(s.exhaustPhase + rateE * dt, c.phaserExhaustMin, c.phaserExhaustMax) - s.exhaustPhase) / dt;
    }
    s.phaserFlowI = rateI * c.phaserDisplacement; s.phaserFlowE = rateE * c.phaserDisplacement;
    s.phaseAccelI = dt > 0 ? (rateI - s.phaseRateI) / dt : 0;
    s.phaseAccelE = dt > 0 ? (rateE - s.phaseRateE) / dt : 0;
    s.phaseRateI = rateI; s.phaseRateE = rateE;
    s.intakePhase += rateI * dt; s.exhaustPhase += rateE * dt;
  } else {
    s.intakePhase = c.intakePhase; s.exhaustPhase = c.exhaustPhase;
    s.phaserFlowI = s.phaserFlowE = s.phaseRateI = s.phaseRateE = s.phaseAccelI = s.phaseAccelE = 0;
  }
  s.effective.intakePhase = s.intakePhase; s.effective.exhaustPhase = s.exhaustPhase;
  if (c.plate === 'bmw-n42') {
    const command = _mechClamp(c._valveControl ?? (c.lift - c.minValveLift) / (c.masterLift - c.minValveLift), 0, 1);
    const target = (-60 + 120 * command) * RAD, previous = s.eccentricRate;
    // A rate-limited positional reconstruction, not a measured motor torque,
    // acceleration, gear-efficiency or historic BMW controller model.
    const delta = _mechClamp(target - s.eccentricAngle, -c.eccentricSlewRate * dt, c.eccentricSlewRate * dt);
    s.eccentricAngle += delta;
    s.eccentricRate = dt > 0 && Math.abs(target - s.eccentricAngle) > 1e-12 ? delta / dt : 0;
    s.eccentricAcceleration = dt > 0 ? (s.eccentricRate - previous) / dt : 0;
    s.effective._valveControl = (s.eccentricAngle / RAD + 60) / 120;
    if (s.effective._valveControl !== s.variable.control) _mechVariable(s.effective, s.variable);
  }
}
// theta is the END of this step. The returned object and coil arrays are reused;
// the recorder copies arrays only at its output cadence, not at every gas step.
export function advanceTrain(s, theta, dt, c, pCylinder = 101325, pIntake = 101325, pExhaust = 101325, Tgas) {
  const E = c.geometry;
  s.seatSpeed = 0;
  if (s.command !== c) {
    s.command = c; Object.assign(s.effective, c);
    if (c.plate === 'bmw-n42') s.effective._valveControl = (s.eccentricAngle / RAD + 60) / 120;
    _mechVariable(s.effective, s.variable);
    s.airMassPerPV = 1 / (c.airGasConstant * c.airTemperature);
    s.compressorSpecificIdeal = c.airGasConstant * c.airTemperature * Math.log(c.freeSupplyPressure / c.ambientPressure);
  }
  const maxStep = c.kind === 'multiair' || c.kind === 'freevalve' ? 8e-6 : 20e-6;
  const count = Math.max(1, Math.ceil(dt / maxStep)), h = dt / count;
  let x = 0;
  for (let j = 1; j <= count; j++) {
    const a = theta - c.omega * (dt - j * h);
    // Both the mild follower AND the otherwise-free high rocker must be on
    // their base circles before a hydraulic coupling pin can move safely.
    if (c.kind === 'vtec') {
      const target = _mechHigh(c) && c.oilSupply > 2.5e5 ? 1 : 0;
      const response = 1 - Math.exp(-h / c.pinTime);
      if (_mechPinSafe(a, s.effective, 'intake', s.pinSpec)) s.pin += (target - s.pin) * response;
      if (c.performanceVTEC && _mechPinSafe(a, s.effective, 'exhaust', s.pinSpec)) s.pinE += (target - s.pinE) * response;
    }
    _mechControls(s, c, h);
    _mechCam(a, s.effective, 'intake', s.camI, s.specI, s.pin, s.variable);
    _mechCam(a, s.effective, 'exhaust', s.camE, s.specE, c.performanceVTEC ? s.pinE : s.pin, s.variable);
    _mechTarget(s, s.intake, s.camI, s.targetI, a, h, s.effective);
    _mechTarget(s, s.exhaust, s.camE, s.targetE, a, h, s.effective);
    _mechValveStep(s, s.intake, s.camI, s.targetI, h, c, pCylinder, pIntake);
    _mechValveStep(s, s.exhaust, s.camE, s.targetE, h, c, pCylinder, pExhaust);
    if (s.intake2) {
      _mechCam(a, s.effective, 'intake2', s.camI2, s.specI2, s.pin, s.variable);
      _mechTarget(s, s.intake2, s.camI2, s.targetI2, a, h, s.effective);
      _mechValveStep(s, s.intake2, s.camI2, s.targetI2, h, c, pCylinder, pIntake);
    }
    if (s.exhaust2) {
      _mechTarget(s, s.exhaust2, s.camE, s.targetE2, a, h, s.effective);
      _mechValveStep(s, s.exhaust2, s.camE, s.targetE2, h, c, pCylinder, pExhaust);
    }
    _mechHeat(s, h, c, Tgas);
    const sn = Math.sin(a), cs = Math.cos(a), rod = Math.sqrt(E.rod ** 2 - (E.r * sn) ** 2);
    x = E.r + E.rod - E.r * cs - rod;
    const intake = s.intake2 && s.intake2.h > s.intake.h ? s.intake2 : s.intake;
    const exhaust = s.exhaust2 && s.exhaust2.h > s.exhaust.h ? s.exhaust2 : s.exhaust;
    const clearance = E.deck + x - (c.valvesOverPiston ? Math.max(intake.h * c.intakeValveCos, exhaust.h * c.exhaustValveCos) : 0);
    s.minClearance = Math.min(s.minClearance, clearance);
    if (clearance < 0 && s.previousClearance >= 0) {
      const vp = c.omega * (E.r * sn + E.r ** 2 * sn * cs / rod);
      const v = intake.h * c.intakeValveCos >= exhaust.h * c.exhaustValveCos ? intake : exhaust;
      const projection = v.side === 'intake' ? c.intakeValveCos : c.exhaustValveCos;
      s.collisionEnergy += v.count * .5 * v.mass * Math.max(0, v.v * projection - vp) ** 2;
    }
    // Negative clearance is retained: this is an interference/damage warning,
    // not a model that lets an intact valve survive a piston strike.
    s.previousClearance = clearance; s.time += h;
  }
  s.theta = theta;
  return _mechSnapshot(s, c, x);
}

const _mechControlCoilKeys = ['coils', 'coilsE'];
const _mechControlCylinderKeys = ['hi', 'he', 'camHi', 'camHe', 'effectiveLash', 'effectiveLashE',
  'contact', 'contactE', 'intakePhase', 'exhaustPhase', 'eccentricAngle', 'eccentricRate',
  'intakePhaseAssist', 'intakePhaseAssistRate', 'liftSetting'];
// Numeric channel arrays survive the exhibit's existing linear row sampler.
// All cylinders share actuator time, but retain their own cam/contact histories.
export function controlCylinder(row, index, out = {}) {
  if (!row.cylinder_hi) return null;
  for (const key of _mechControlCylinderKeys) out[key] = row['cylinder_' + key][index];
  const count = row.cylinderCoilLength;
  for (const key of _mechControlCoilKeys) {
    let dest = out[key];
    if (!dest || dest.length !== count) dest = out[key] = new Float64Array(count);
    const source = row['cylinder_' + key], offset = index * count;
    for (let j = 0; j < count; j++) dest[j] = source[offset + j];
  }
  out.controlTransient = true;
  return out;
}

// Recorded parameter-change solution. Its engine-time axis is replayed by the
// exhibit clock; the pin, hydraulic phase and motor are not visual animations.
export function controlTransient(fromOverrides, toOverrides, options = {}) {
  const from = config(fromOverrides), c = config({...from, ...toOverrides});
  const start = options.theta ?? 0, dt = options.dt ?? .0001, limit = options.duration ?? (c.plate === 'bmw-n42' ? .5 : .15);
  const s = makeTrain(from, start), rows = [], trains = [s], outputs = [];
  const phases = c.plate === 'bmw-n42' || c.plate === 'prius-1nz' ? [0, 3 * Math.PI, Math.PI, 2 * Math.PI] : [0];
  for (let i = 1; i < phases.length; i++) trains.push(makeTrain(from, start + phases[i]));
  const pc = options.pCylinder ?? 101325, pi = options.pIntake ?? 101325, pe = options.pExhaust ?? 101325;
  const tg = options.Tgas;
  const boundary = (value, theta, time) => typeof value === 'function' ? value(theta, time) : value;
  const pinTarget = c.kind === 'vtec' && _mechHigh(c) && c.oilSupply > 2.5e5 ? 1 : 0;
  const liftTarget = c.minValveLift + (c.masterLift - c.minValveLift) * _mechClamp(c._valveControl ??
    (c.lift - c.minValveLift) / (c.masterLift - c.minValveLift), 0, 1);
  let time = 0, theta = start, settled = false, step = 0, sample = 0;
  for (;;) {
    const active = time === 0 ? from : c;
    for (let i = 0; i < trains.length; i++) {
      const angle = theta + phases[i];
      outputs[i] = advanceTrain(trains[i], angle, step, active, boundary(pc, angle, time),
        boundary(pi, angle, time), boundary(pe, angle, time), boundary(tg, angle, time));
    }
    const o = outputs[0];
    const row = {...o, time, theta, coils: Array.from(o.coils), coilsE: Array.from(o.coilsE),
      coilsInner: Array.from(o.coilsInner), coilsInnerE: Array.from(o.coilsInnerE)};
    if (s.intake2) { row.coils2 = Array.from(o.coils2); row.coilsInner2 = Array.from(o.coilsInner2); }
    if (trains.length > 1) {
      row.cylinderCount = trains.length; row.cylinderCoilLength = o.coils.length;
      for (const key of _mechControlCylinderKeys) {
        const values = row['cylinder_' + key] = new Float64Array(trains.length);
        for (let i = 0; i < trains.length; i++) values[i] = +outputs[i][key];
      }
      for (const key of _mechControlCoilKeys) {
        const values = row['cylinder_' + key] = new Float64Array(trains.length * row.cylinderCoilLength);
        for (let i = 0; i < trains.length; i++) values.set(outputs[i][key], i * row.cylinderCoilLength);
      }
    }
    row.coilsOuter = row.coils; rows.push(row);
    settled = time >= _mechCycle / c.omega && Math.abs(s.pin - pinTarget) < .01
      && (!c.performanceVTEC || Math.abs(s.pinE - pinTarget) < .01)
      && Math.abs(s.intakePhase - c.intakePhase) < .25 * RAD
      && Math.abs(s.exhaustPhase - c.exhaustPhase) < .25 * RAD
      && Math.abs(s.phaseRateI) < RAD && Math.abs(s.phaseRateE) < RAD
      && (c.plate !== 'bmw-n42' || Math.abs(s.variable.peak - liftTarget) < 1e-7 && Math.abs(s.eccentricRate) < RAD);
    if (settled || time >= limit) break;
    const next = Math.min(limit, ++sample * dt);
    step = next - time; time = next; theta = start + c.omega * time;
  }
  return {c, rows, duration: time, settled};
}

// Lumped SI gas-exchange and combustion model.
// SI throughout. Cylinder and two well-mixed runner volumes carry mass, fresh-mixture
// species and internal energy. The runners store pressure AND duct momentum; this is
// a lumped inertance model, not a resolved acoustic/tuned-length prediction. Constant
// effective gamma, premixed stoichiometric gasoline, prescribed Wiebe combustion and
// Hohenberg-type wall heat transfer make this an educational, not OEM, engine model.
const TH_R = 287;
const TH_LHV = 44e6;
const TH_HOT = 1573.15; // 1300 deg C exposure proxy, not a NOx kinetics calculation.
const TH_TAU = 4 * Math.PI;
const thBound = (x, a, b) => Math.max(a, Math.min(b, x));

// Signed left-to-right, compressible, isentropic orifice flow. area includes Cd.
// The sonic branch follows from the critical pressure ratio, not a velocity clamp.
export function curtainFlow(area, pLeft, tLeft, pRight, tRight, gamma = 1.35, R = TH_R) {
  if (!(area > 0) || pLeft === pRight) return 0;
  const forward = pLeft > pRight;
  const pu = forward ? pLeft : pRight;
  const tu = forward ? tLeft : tRight;
  const ratio = (forward ? pRight : pLeft) / pu;
  const critical = Math.pow(2 / (gamma + 1), gamma / (gamma - 1));
  const factor = ratio <= critical
    ? Math.sqrt(gamma) * Math.pow(2 / (gamma + 1), (gamma + 1) / (2 * (gamma - 1)))
    : Math.sqrt(2 * gamma / (gamma - 1) * (Math.pow(ratio, 2 / gamma) - Math.pow(ratio, (gamma + 1) / gamma)));
  return (forward ? 1 : -1) * area * pu / Math.sqrt(R * tu) * factor;
}

function thFraction(c) {
  if (c.firing === 'six') return .75;
  if (c.firing === 'half') return .5;
  if (c.firing !== 'dynamic') return 1;
  // A 64-opportunity density is reproducible and has no independent animation clock.
  const requested = c.firingFraction ?? thBound(c.load ?? .5, 0, 1);
  return Math.round(thBound(requested, 0, 1) * 64) / 64;
}

export function fires(c, opportunity) {
  if ((c.firing === 'half' || c.firing === 'six') && c.restCylinders?.length) {
    const order = c.firingOrder, index = ((opportunity % order.length) + order.length) % order.length;
    return !c.restCylinders.includes(order[index]);
  }
  if (c.firing === 'six') return ((opportunity % 4) + 4) % 4 !== 0;
  if (c.firing === 'half') return ((opportunity % 2) + 2) % 2 === 0;
  const f = thFraction(c);
  return Math.floor((opportunity + 1) * f + 1e-9) > Math.floor(opportunity * f + 1e-9);
}

// Effective hot-gas gamma=1.30 gives cv=956.7 J/(kg K). The independent closed
// air bench uses 1.40. Neither is a temperature-dependent/equilibrium chemistry
// model. Reproducible near-film temperature example: 5000 rpm, full throttle,
// lambda=1.18, egr=0 versus .09; same boundary settings, NOT equal output torque.
function thConfig(overrides) {
  const c = config(overrides);
  return {
    ...c,
    gamma: overrides.gamma ?? (c.kind === 'closed' ? 1.4 : 1.30),
    ambientP: overrides.ambientP ?? 101325,
    ambientT: overrides.ambientT ?? 300,
    intakeT: overrides.intakeT ?? 315,
    exhaustP: overrides.exhaustP ?? 104000,
    wallT: overrides.wallT ?? 440,
    lambda: overrides.lambda ?? 1,
    intakeRunnerArea: overrides.intakeRunnerArea ?? (c.kind === 'steam' ? .0002 : .00115),
    exhaustRunnerArea: overrides.exhaustRunnerArea ?? (c.kind === 'steam' ? .0002 : .00095),
  };
}

function thGeometry(c) {
  const E = c.geometry;
  // At least half-degree gas integration and at most 20 us: low-speed spring
  // integration is no less resolved than high-speed integration.
  const sub = Math.max(2, Math.ceil(RAD / (c.omega * 2e-5)));
  const n = 720 * sub;
  const dtheta = TH_TAU / n;
  const V = new Float64Array(n + 1);
  const Vm = new Float64Array(n);
  const surface = new Float64Array(n);
  const a = new Float64Array(n);
  const b = new Float64Array(n);
  for (let j = 0; j <= n; j++) V[j] = kin(j * dtheta, c.omega, c).V;
  for (let j = 0; j < n; j++) {
    const k = kin((j + .5) * dtheta, c.omega, c);
    Vm[j] = k.V;
    surface[j] = 2 * E.area + Math.PI * E.bore * (E.vc / E.area + k.x);
    a[j] = Math.pow(V[j] / Vm[j], c.gamma - 1);
    b[j] = Math.pow(Vm[j] / V[j + 1], c.gamma - 1);
  }
  return { sub, n, dtheta, dt: dtheta / c.omega, V, Vm, surface, a, b };
}

function thPoint(g, V, gamma, cv) {
  return { m: g.m, U: g.U, P: (gamma - 1) * g.U / V, T: g.U / (g.m * cv), fresh: g.f, V };
}

function thExposure(a, b, threshold) {
  if (a >= threshold && b >= threshold) return 1;
  if (a < threshold && b < threshold) return 0;
  const crossing = (threshold - a) / (b - a);
  return b > a ? 1 - crossing : crossing;
}

function thRow(theta, V, gas, cv, gamma, snap, qI, qE, intake, exhaust, ledger, burn, heatRelease, afr, exhaustValves) {
  const row = {
    ...snap,
    theta, V, P: (gamma - 1) * gas.U / V, T: gas.U / (gas.m * cv),
    m: gas.m, U: gas.U, fresh: gas.f * afr / (afr + 1),
    residual: 1 - gas.f / gas.m,
    qi: qI, qe: qE, ui: intake.u, ue: exhaust.u,
    intakeP: (gamma - 1) * intake.U / intake.V,
    exhaustP: (gamma - 1) * exhaust.U / exhaust.V,
    intakeResidual: 1 - intake.f / intake.m,
    exhaustResidual: 1 - exhaust.f / exhaust.m,
    intakeDensity: intake.m / intake.V,
    exhaustDensity: exhaust.m / exhaust.V,
    burn, heatRelease, spark: heatRelease > 0 && burn < .015,
    massIn: ledger.massIn, massOut: ledger.massOut,
    work: ledger.work, pumpingWork: ledger.pumpingWork,
    heat: ledger.heat, wallHeat: ledger.wall, valveHeat: ledger.valve,
    valveGasHeatTotal: (snap.valveGasHeat ?? 0) * exhaustValves,
  };
  // advanceTrain reuses its snapshot and spring arrays. Only stored degree rows copy.
  for (const key of ['coils', 'coilsOuter', 'coilsInner', 'coilsE', 'coilsInnerE', 'coilsOuterE', 'coils2', 'coilsInner2']) {
    if (snap[key]) row[key] = new Float64Array(snap[key]);
  }
  return row;
}

function thLedger() {
  return {
    work: 0, pumpingWork: 0, heat: 0, wall: 0, valve: 0, energyIn: 0, energyOut: 0,
    massIn: 0, massOut: 0, inletMass: 0, exhaustMass: 0,
    backflow: 0, reverseExhaust: 0, overlapBackflow: 0, scavengedFresh: 0,
    exhaustEnergy: 0, exhaustTemperatureMass: 0, hotAngle: 0,
    peakT: 0, peakP: 0, manifoldIntegral: 0, minClearance: Infinity,
    maxSeatSpeed: 0, fuelMass: 0, fluxLimitedSteps: 0,
  };
}

function thBoundary(gas, factor) {
  const before = gas.U;
  gas.U *= factor;
  return before - gas.U;
}

function thClosed(c) {
  const E = c.geometry;
  const gamma = c.gamma, cv = TH_R / (gamma - 1);
  const initialP = c.initialP ?? c.ambientP, initialT = c.initialT ?? 330;
  const g = thGeometry(c);
  const gas = { m: initialP * g.V[0] / (TH_R * initialT), U: initialP * g.V[0] / (gamma - 1), f: 0 };
  gas.f = gas.m;
  const start = thPoint(gas, g.V[0], gamma, cv);
  const rows = [];
  let work = 0, pumpingWork = 0, hotAngle = 0, peakT = initialT, peakP = initialP;
  const append = (theta, V) => {
    rows.push({ theta, V, P: (gamma - 1) * gas.U / V, T: gas.U / (gas.m * cv),
      m: gas.m, U: gas.U, fresh: gas.m, residual: 0,
      hi: 0, he: 0, vi: 0, ve: 0, qi: 0, qe: 0, ui: 0, ue: 0,
      burn: 0, heatRelease: 0, spark: false, force: 0, gap: 0,
      coils: new Float64Array(0), clearance: E.deck,
      oil: 0, pin: 0, bleed: 0, sodiumPos: 0, stemT: c.metalT ?? 373,
      massIn: 0, massOut: 0, work, pumpingWork, heat: 0, wallHeat: 0 });
  };
  append(0, g.V[0]);
  for (let j = 0; j < g.n; j++) {
    const t0 = gas.U / (gas.m * cv);
    // Exactly the same substep geometry and first-law boundary work as thRun.
    const dw = thBoundary(gas, g.a[j]) + thBoundary(gas, g.b[j]);
    work += dw;
    if (j < 180 * g.sub || j >= 540 * g.sub) pumpingWork += dw;
    const T = gas.U / (gas.m * cv), P = (gamma - 1) * gas.U / g.V[j + 1];
    hotAngle += g.dtheta * thExposure(t0, T, TH_HOT);
    peakT = Math.max(peakT, T); peakP = Math.max(peakP, P);
    if ((j + 1) % g.sub === 0) append((j + 1) * g.dtheta, g.V[j + 1]);
  }
  const end = thPoint(gas, g.V[g.n], gamma, cv);
  const cycle = { peakT, peakP, trappedFresh: gas.m, trappedMass: gas.m, trappedAngle: 0, start, end };
  return { c, rows, metrics: { work, netWork: work, imep: work / E.vd,
    pmep: pumpingWork / E.vd, grossIMEP: (work - pumpingWork) / E.vd,
    cylinderTorque: work / TH_TAU, torque: (c.cylinders ?? 1) * work / TH_TAU,
    displacement: (c.cylinders ?? 1) * E.vd, peakT, peakP, hotAngle, hotThreshold: TH_HOT,
    thermalDuration: hotAngle / c.omega, hotTime: hotAngle / c.omega,
    ve: 0, residual: 0, backflow: 0, reverseExhaust: 0, overlapBackflow: 0,
    massDrift: 0, pressureDrift: Math.abs(end.P / start.P - 1),
    energyResidual: end.U - start.U + work, massResidual: 0,
    cycles: 1, converged: true, periodic: true, periodicStatus: 'periodic', periodicTolerance: .005,
    periodicDrift: Math.abs(end.P / start.P - 1),
    endpointDrift: { mass: 0, pressure: Math.abs(end.P / start.P - 1), internalEnergy: Math.abs(end.U / start.U - 1) },
    cycleDrift: { peakPressure: 0, trappedMass: 0, trappedFresh: 0 },
    manifoldP: c.ambientP, exhaustEnergy: 0,
    minClearance: E.deck, maxSeatSpeed: 0, actuatorWork: 0, fraction: 1, warnings: [],
    inletMass: 0, exhaustMass: 0, fuelMass: 0, heatReleased: 0, wallLoss: 0,
    cycleStart: start, previousStart: start, cycleEnd: end,
    previousCycle: cycle, currentCycle: cycle,
    energyBalance: { deltaU: end.U - start.U, enthalpyIn: 0, enthalpyOut: 0, heat: 0, wall: 0, work },
  } };
}

function thRun(c, geometry, record = true, seed = null) {
  const E = c.geometry;
  const gamma = c.gamma, cv = TH_R / (gamma - 1), cp = cv + TH_R;
  const afr = 14.7 * c.lambda;
  // f is unburned fresh premixed charge mass; residual products occupy m-f. Fuel
  // is already part of every incoming kilogram, so burning adds energy, not mass.
  // Public row.fresh, metrics.trappedFresh and VE use its air-only portion.
  const freshBoundary = (1 - (c.egr ?? 0));
  const pMap = c.manifoldP ?? (c.kind === 'valvetronic' ? c.ambientP : c.ambientP * (.18 + .82 * (c.load ?? 1)));
  const pBack = c.exhaustP;
  const manifoldT = c.intakeT;
  const intakeA = c.intakeRunnerArea ?? .00115;
  const exhaustA = c.exhaustRunnerArea ?? .00095;
  const flathead = c.kind === 'flathead';
  const intakeL = c.intakeRunnerLength ?? (flathead ? .46 : .32);
  const exhaustL = c.exhaustRunnerLength ?? (flathead ? .52 : .42);
  // The side-valve pocket adds a hot exposed surface and a sharp port bend.
  const pocketArea = flathead ? (c.pocketArea ?? .0036 * (E.bore / .086) ** 2) : 0;
  const intakeLoss = (c.intakeLoss ?? 1.8) + (flathead ? 4 : 0);
  const exhaustLoss = (c.exhaustLoss ?? 2.2) + (flathead ? 3 : 0);
  const intakeV = c.intakeRunnerVolume ?? intakeA * intakeL;
  const exhaustV = c.exhaustRunnerVolume ?? exhaustA * exhaustL;
  const rest = !!c._resting;
  const trainC = rest ? { ...c, kind: 'closed' } : c;
  const train = makeTrain(trainC);
  const gas = seed ? { ...seed.gas } : {
    m: pBack * E.vc / (TH_R * 760), U: pBack * E.vc / (gamma - 1), f: 0,
  };
  const inlet = seed ? { ...seed.inlet } : {
    m: pMap * intakeV / (TH_R * manifoldT), U: pMap * intakeV / (gamma - 1),
    f: pMap * intakeV / (TH_R * manifoldT) * freshBoundary, u: 0, V: intakeV,
  };
  const exhaust = seed ? { ...seed.exhaust } : {
    m: pBack * exhaustV / (TH_R * 760), U: pBack * exhaustV / (gamma - 1),
    f: 0, u: 0, V: exhaustV,
  };
  if (rest && !seed) {
    gas.m = pBack * E.vc / (TH_R * c.wallT);
    gas.U = gas.m * cv * c.wallT;
  }
  const modern = ['dohc', 'sodium', 'overlap', 'phaser', 'vtec', 'throttle', 'valvetronic', 'atkinson', 'multiair', 'deactivation', 'freevalve'].includes(c.kind);
  const countI = c.intakeValves ?? (modern ? 2 : 1);
  const countE = c.exhaustValves ?? (modern ? 2 : 1);
  const diameterE = c.exhaustDiameter ?? .027;
  const exhaustFaceArea = countE * Math.PI * diameterE * diameterE / 4;
  const { n, sub, dtheta, dt, V, Vm, surface, a, b } = geometry;
  const rpm = c.omega * 30 / Math.PI;
  const baseDuration = c.burnDuration ?? (38 + .004 * rpm) * RAD;
  const sparkAdvance = c.sparkAdvance ?? Math.max(8 * RAD, .47 * baseDuration - 10 * RAD);
  const burnStart = 2 * Math.PI - sparkAdvance;
  const meanSpeed = 4 * E.r * c.omega / (2 * Math.PI);
  const heatSpeed = Math.pow(meanSpeed + 1.4, .8);
  let snap = advanceTrain(train, 0, 0, trainC, (gamma - 1) * gas.U / V[0], pMap, pBack, gas.U / (gas.m * cv));
  let previousStart = thPoint(gas, V[0], gamma, cv);
  let finalStart = previousStart, finalLedger = thLedger(), rows = [];
  let lastDrift = Infinity, pressureDrift = Infinity, massDrift = Infinity;
  let cycles = 0, converged = false, finalActuator = 0, finalHydraulicPump = 0;
  let finalMechanical = 0, finalAirMass = 0, finalIdealCompressor = 0, finalCompressor = 0;
  let finalTrapped = gas.f, finalResidual = 1, finalFuel = 0;
  let previousCycle = null, currentCycle = null;
  let energyDrift = Infinity;
  let peakPressureDrift = Infinity, trappedMassDrift = Infinity, trappedFreshDrift = Infinity;
  const minCycles = 3;
  const maxCycles = c.maxCycles ?? (rest ? 28 : 18);
  const tolerance = c.convergenceTolerance ?? .0003;
  // Once warm-up meets the tolerance, one additional complete cycle is recorded.
  let capture = false;
  for (let cycle = 0; cycle <= maxCycles; cycle++) {
    const start = thPoint(gas, V[0], gamma, cv);
    const startPi = (gamma - 1) * inlet.U / inlet.V;
    const startPe = (gamma - 1) * exhaust.U / exhaust.V;
    const startUi = inlet.u, startUe = exhaust.u;
    const actuator0 = snap.actuatorWork ?? 0;
    const hydraulicPump0 = snap.hydraulicPumpWork ?? 0;
    const mechanical0 = snap.freeMechanicalWork ?? 0;
    const airMass0 = snap.airSupplyMass ?? 0;
    const idealCompressor0 = snap.idealCompressorWork ?? 0;
    const compressor0 = snap.compressorWork ?? 0;
    const ledger = thLedger();
    let burn = 0, burnDuration = baseDuration, burnFresh = 0, heatBudget = 0;
    let qI = 0, qE = 0, heatRelease = 0;
    let opened = snap.hi > 1e-6;
    let trapped = gas.f, trappedResidual = 1 - gas.f / gas.m;
    let trappedMass = gas.m, trappedAngle = 0;
    let haveTrapped = false;
    let previousHi = snap.hi;
    const keep = capture && record;
    if (keep) {
      rows = [thRow(0, V[0], gas, cv, gamma, snap, 0, 0, inlet, exhaust, ledger, 0, 0, afr, countE)];
    }
    for (let j = 0; j < n; j++) {
      const theta = (j + 1) * dtheta;
      const theta0 = j * dtheta;
      const tOld = gas.U / (gas.m * cv);
      let dw = thBoundary(gas, a[j]);
      let tc = gas.U / (gas.m * cv);
      let pc = (gamma - 1) * gas.U / Vm[j];
      let ti = inlet.U / (inlet.m * cv);
      let te = exhaust.U / (exhaust.m * cv);
      let pi = (gamma - 1) * inlet.U / inlet.V;
      let pe = (gamma - 1) * exhaust.U / exhaust.V;
      if (!rest) snap = advanceTrain(train, cycle * TH_TAU + theta, dt, trainC, pc, pi, pe, tc);
      const hi = rest ? 0 : Math.max(0, snap.hi, snap.hi2);
      const he = rest ? 0 : Math.max(0, snap.he, snap.he2);
      if (hi > 1e-6) opened = true;
      // A suction valve can chatter and MultiAir can open twice. Only the LAST
      // closure before ignition defines the trapped fresh charge, not the first dip.
      if (opened && previousHi > 1e-6 && hi <= 1e-6 && theta > 20 * RAD && theta < burnStart) {
        trapped = gas.f; trappedResidual = 1 - gas.f / gas.m;
        trappedMass = gas.m; trappedAngle = theta; haveTrapped = true;
      }
      previousHi = hi;
      qI = curtainFlow(rest ? 0 : snap.effectiveIntakeArea, pi, ti, pc, tc, gamma);
      qE = curtainFlow(rest ? 0 : snap.effectiveExhaustArea, pc, tc, pe, te, gamma);
      const overlap = hi > 1e-5 && he > 1e-5;
      // Duct momentum, including pressure storage in the adjoining runner volume.
      // Semi-implicit quadratic loss makes a finite timestep dissipative, not a source.
      const rhoi = (inlet.m / inlet.V + pMap / (TH_R * manifoldT)) / 2;
      const rhoe = (exhaust.m / exhaust.V + pBack / (TH_R * te)) / 2;
      inlet.u = (inlet.u + dt * (pMap - pi) / (rhoi * intakeL)) /
        (1 + dt * intakeLoss * Math.abs(inlet.u) / (2 * intakeL));
      exhaust.u = (exhaust.u + dt * (pe - pBack) / (rhoe * exhaustL)) /
        (1 + dt * exhaustLoss * Math.abs(exhaust.u) / (2 * exhaustL));
      let outerI = inlet.u * intakeA * (inlet.u >= 0 ? pMap / (TH_R * manifoldT) : inlet.m / inlet.V);
      let outerE = exhaust.u * exhaustA * (exhaust.u >= 0 ? exhaust.m / exhaust.V : pBack / (TH_R * te));
      // Conservative donor limit is a numerical positivity safeguard. It is counted;
      // normal presets resolve the flows without activating it. Never a result clamp.
      const cylOut = Math.max(-qI, 0) + Math.max(qE, 0);
      const inOut = Math.max(qI, 0) + Math.max(-outerI, 0);
      const exOut = Math.max(-qE, 0) + Math.max(outerE, 0);
      const lc = cylOut * dt > .18 * gas.m ? .18 * gas.m / (cylOut * dt) : 1;
      const li = inOut * dt > .18 * inlet.m ? .18 * inlet.m / (inOut * dt) : 1;
      const le = exOut * dt > .18 * exhaust.m ? .18 * exhaust.m / (exOut * dt) : 1;
      if (lc < 1 || li < 1 || le < 1) ledger.fluxLimitedSteps++;
      qI *= qI >= 0 ? li : lc;
      qE *= qE >= 0 ? lc : le;
      outerI *= outerI >= 0 ? 1 : li;
      outerE *= outerE >= 0 ? le : 1;
      const fi = inlet.f / inlet.m, fe = exhaust.f / exhaust.m, fc = gas.f / gas.m;
      const dmI = qI * dt, dmE = qE * dt;
      const hI = cp * (dmI >= 0 ? ti : tc);
      const hE = cp * (dmE >= 0 ? tc : te);
      const fI = dmI * (dmI >= 0 ? fi : fc);
      const fE = dmE * (dmE >= 0 ? fc : fe);
      gas.m += dmI - dmE; gas.f += fI - fE; gas.U += dmI * hI - dmE * hE;
      inlet.m -= dmI; inlet.f -= fI; inlet.U -= dmI * hI;
      exhaust.m += dmE; exhaust.f += fE; exhaust.U += dmE * hE;
      const doi = outerI * dt, doe = outerE * dt;
      inlet.m += doi; inlet.f += doi * (doi >= 0 ? freshBoundary : fi);
      inlet.U += doi * cp * (doi >= 0 ? manifoldT : ti);
      exhaust.m -= doe; exhaust.f -= doe * (doe >= 0 ? fe : 0);
      exhaust.U -= doe * cp * te;
      // Weak runner heat exchange: constant-area pipe wall, no prescribed ram bonus.
      inlet.U += (inlet.m * cv * manifoldT - inlet.U) * (-Math.expm1(-2 * dt / (inlet.m * cv)));
      exhaust.U += (exhaust.m * cv * 650 - exhaust.U) * (-Math.expm1(-4 * dt / (exhaust.m * cv)));
      ledger.massIn += dmI; ledger.massOut += dmE;
      ledger.inletMass += Math.max(dmI, 0); ledger.exhaustMass += Math.max(dmE, 0);
      ledger.backflow += Math.max(-dmI, 0); ledger.reverseExhaust += Math.max(-dmE, 0);
      if (overlap) {
        ledger.overlapBackflow += Math.max(-dmE, 0);
        ledger.scavengedFresh += Math.max(dmE, 0) * fc * afr / (afr + 1);
      }
      ledger.exhaustEnergy += dmE * cp * ((dmE >= 0 ? tc : te) - c.ambientT);
      if (dmE > 0) ledger.exhaustTemperatureMass += dmE * tc;
      if (dmI >= 0) ledger.energyIn += dmI * hI; else ledger.energyOut -= dmI * hI;
      if (dmE >= 0) ledger.energyOut += dmE * hE; else ledger.energyIn -= dmE * hE;
      heatRelease = 0;
      if (!rest && theta >= burnStart) {
        if (theta0 < burnStart) {
          if (!haveTrapped || hi > 1e-6) {
            trapped = gas.f; trappedResidual = 1 - gas.f / gas.m;
            trappedMass = gas.m; trappedAngle = theta;
          }
          burnFresh = gas.f;
          const dilution = thBound(1 - gas.f / gas.m, 0, .95);
          burnDuration = baseDuration * (1 + 1.65 * dilution / (1 - dilution));
          heatBudget = burnFresh / (afr + 1) * TH_LHV * (c.combustionEfficiency ?? .97);
          ledger.fuelMass = burnFresh / (afr + 1);
        }
        const z = thBound((theta - burnStart) / burnDuration, 0, 1);
        const nextBurn = -Math.expm1(-6.908 * z * z * z) / -Math.expm1(-6.908);
        const dx = Math.max(0, nextBurn - burn);
        // Products replace fuel+air without creating or deleting mass.
        const consumed = Math.min(gas.f, burnFresh * dx);
        const dQ = burnFresh > 0 ? heatBudget * consumed / burnFresh : 0;
        gas.f -= consumed; gas.U += dQ; ledger.heat += dQ;
        heatRelease = dQ / dt; burn = nextBurn;
      }
      // Representative valve temperatures apply to each exhaust valve. Debit the
      // identical heat from the cylinder and remove their faces from the bulk wall
      // correlation, so this path is neither free heat nor double-counted wall area.
      const valveHeat = rest ? 0 : countE * (snap.valveGasHeat ?? 0) * dt;
      gas.U -= valveHeat; ledger.wall += valveHeat; ledger.valve += valveHeat;
      tc = gas.U / (gas.m * cv);
      pc = (gamma - 1) * gas.U / Vm[j];
      const hWall = (c.heatTransfer ?? 1) * 130 * Math.pow(Vm[j], -.06) *
        Math.pow(pc / 1e5, .8) * Math.pow(tc, -.4) * heatSpeed;
      const wallDelta = (gas.m * cv * c.wallT - gas.U) *
        (-Math.expm1(-hWall * (surface[j] + pocketArea - (rest ? 0 : exhaustFaceArea)) * dt / (gas.m * cv)));
      gas.U += wallDelta; ledger.wall -= wallDelta;
      dw += thBoundary(gas, b[j]);
      ledger.work += dw;
      // Intake 0..180 deg and exhaust 540..720 deg, not compression 180..360.
      if (theta <= Math.PI + 1e-12 || theta0 >= 3 * Math.PI - 1e-12) ledger.pumpingWork += dw;
      const tNow = gas.U / (gas.m * cv);
      const pNow = (gamma - 1) * gas.U / V[j + 1];
      ledger.peakT = Math.max(ledger.peakT, tNow);
      ledger.peakP = Math.max(ledger.peakP, pNow);
      ledger.hotAngle += dtheta * thExposure(tOld, tNow, TH_HOT);
      ledger.manifoldIntegral += pi * dtheta;
      ledger.minClearance = Math.min(ledger.minClearance, snap.clearance ?? Infinity);
      ledger.maxSeatSpeed = Math.max(ledger.maxSeatSpeed, snap.seatSpeed ?? 0, snap.maxSeatSpeed ?? 0);
      if (keep && (j + 1) % sub === 0) {
        rows.push(thRow(theta, V[j + 1], gas, cv, gamma, snap, qI, qE, inlet, exhaust, ledger, burn, heatRelease, afr, countE));
      }
    }
    cycles++;
    const end = thPoint(gas, V[n], gamma, cv);
    massDrift = Math.abs(end.m - start.m) / start.m;
    pressureDrift = Math.abs(end.P - start.P) / start.P;
    energyDrift = Math.abs(end.U - start.U) / start.U;
    const dpi = Math.abs((gamma - 1) * inlet.U / inlet.V - startPi) / pMap;
    const dpe = Math.abs((gamma - 1) * exhaust.U / exhaust.V - startPe) / pBack;
    const du = Math.max(Math.abs(inlet.u - startUi), Math.abs(exhaust.u - startUe)) / 350;
    lastDrift = Math.max(massDrift, pressureDrift, energyDrift, dpi, dpe, du);
    currentCycle = { peakP: ledger.peakP, peakT: ledger.peakT,
      trappedFresh: trapped * afr / (afr + 1), trappedMass, trappedAngle, start, end };
    if (previousCycle) {
      peakPressureDrift = Math.abs(currentCycle.peakP - previousCycle.peakP) / previousCycle.peakP;
      trappedMassDrift = Math.abs(currentCycle.trappedMass - previousCycle.trappedMass) / previousCycle.trappedMass;
      trappedFreshDrift = Math.abs(currentCycle.trappedFresh - previousCycle.trappedFresh) / Math.max(previousCycle.trappedFresh, 1e-12);
      lastDrift = Math.max(lastDrift, peakPressureDrift, trappedMassDrift, trappedFreshDrift);
    }
    finalLedger = ledger; finalStart = start;
    finalActuator = (snap.actuatorWork ?? 0) - actuator0;
    finalHydraulicPump = (snap.hydraulicPumpWork ?? 0) - hydraulicPump0;
    finalMechanical = (snap.freeMechanicalWork ?? 0) - mechanical0;
    finalAirMass = (snap.airSupplyMass ?? 0) - airMass0;
    finalIdealCompressor = (snap.idealCompressorWork ?? 0) - idealCompressor0;
    finalCompressor = (snap.compressorWork ?? 0) - compressor0;
    finalTrapped = trapped; finalResidual = trappedResidual; finalFuel = ledger.fuelMass;
    if (capture) break;
    previousCycle = currentCycle;
    previousStart = start;
    if ((cycle + 1 >= minCycles && lastDrift < tolerance) || cycle + 1 >= maxCycles) {
      converged = lastDrift < tolerance;
      capture = true;
    }
  }
  const l = finalLedger;
  const end = thPoint(gas, V[n], gamma, cv);
  const energyResidual = end.U - finalStart.U - (l.energyIn - l.energyOut + l.heat - l.wall - l.work);
  const massResidual = end.m - finalStart.m - (l.massIn - l.massOut);
  const trappedAir = finalTrapped * afr / (afr + 1);
  const metrics = {
    work: l.work, netWork: l.work, imep: l.work / E.vd,
    pmep: l.pumpingWork / E.vd, grossWork: l.work - l.pumpingWork,
    grossIMEP: (l.work - l.pumpingWork) / E.vd,
    cylinderTorque: l.work / TH_TAU, torque: (c.cylinders ?? 1) * l.work / TH_TAU,
    displacement: (c.cylinders ?? 1) * E.vd,
    ve: rest ? 0 : trappedAir / (c.ambientP / (TH_R * c.ambientT) * E.vd),
    trappedFresh: trappedAir, trappedMass: currentCycle.trappedMass,
    trappedAngle: currentCycle.trappedAngle, residual: finalResidual,
    peakT: l.peakT, peakP: l.peakP, hotAngle: l.hotAngle, hotThreshold: TH_HOT,
    thermalDuration: l.hotAngle / c.omega, hotTime: l.hotAngle / c.omega,
    manifoldP: l.manifoldIntegral / TH_TAU,
    backflow: l.backflow, intakeBackflow: l.backflow, reverseExhaust: l.reverseExhaust,
    overlapBackflow: l.overlapBackflow, scavengedFresh: l.scavengedFresh,
    exhaustEnergy: l.exhaustEnergy, exhaustMass: l.exhaustMass,
    exhaustT: l.exhaustMass ? l.exhaustTemperatureMass / l.exhaustMass : c.wallT,
    inletMass: l.inletMass, fuelMass: finalFuel, heatReleased: l.heat, wallLoss: l.wall,
    valveHeat: l.valve, chamberWallHeat: l.wall - l.valve,
    indicatedEfficiency: finalFuel > 0 ? l.work / (finalFuel * TH_LHV) : 0,
    massDrift, pressureDrift, internalEnergyDrift: energyDrift, periodicDrift: lastDrift, cycles,
    converged: converged && lastDrift < tolerance, solverTolerance: tolerance,
    // The exhibit's declared physical-repeatability criterion is 0.5%. The
    // stricter internal stopping criterion remains separate and is not hidden.
    periodic: lastDrift < .005,
    periodicStatus: lastDrift < .005 ? 'periodic' : 'unresolved', periodicTolerance: .005,
    endpointDrift: { mass: massDrift, pressure: pressureDrift, internalEnergy: energyDrift },
    cycleDrift: { peakPressure: peakPressureDrift, trappedMass: trappedMassDrift, trappedFresh: trappedFreshDrift },
    energyResidual, massResidual, fluxLimitedSteps: l.fluxLimitedSteps,
    minClearance: l.minClearance, maxSeatSpeed: l.maxSeatSpeed,
    actuatorWork: finalActuator, hydraulicPumpWork: finalHydraulicPump, fraction: 1,
    freeMechanicalWork: finalMechanical, airSupplyMass: finalAirMass,
    idealCompressorWork: finalIdealCompressor, compressorWork: finalCompressor,
    compressorPower: finalCompressor * c.omega / TH_TAU,
    warnings: [
      ...(lastDrift >= .005 ? ['unresolved-cycle'] : []),
      ...(l.maxSeatSpeed > (c.seatSpeedLimit ?? .35) ? ['seat-speed'] : []),
      ...(l.minClearance < 0 ? ['collision'] : []),
    ],
    cycleStart: finalStart, previousStart, cycleEnd: end, previousCycle, currentCycle,
    energyBalance: { deltaU: end.U - finalStart.U, enthalpyIn: l.energyIn,
      enthalpyOut: l.energyOut, heat: l.heat, wall: l.wall, valveHeat: l.valve, work: l.work },
  };
  return { c: { ...c, manifoldP: pMap, intakeValves: countI, exhaustValves: countE }, rows, metrics, _state: { gas, inlet, exhaust } };
}

// Inverse load bench: solve actual NET indicated work, including gas exchange and
// wall heat. A throttled reservoir spans 9..100% ambient pressure; Valvetronic
// instead keeps ambient MAP and changes its physical eccentric/EIVC control.
// A safeguarded secant bracket is bounded to 11 probes plus one recorded solution.
// Unreachable targets are explicitly reported; no work or temperature is rescaled.
function thMatch(c, target, geometry) {
  const variable = c.kind === 'valvetronic';
  let seed = null, evaluations = 0;
  const trial = x => {
    const cc = variable ? { ...c, _valveControl: x, manifoldP: c.ambientP } :
      { ...c, manifoldP: c.ambientP * (.09 + .91 * x) };
    const r = thRun(cc, geometry, false, seed);
    seed = r._state; evaluations++;
    return { x, r, value: r.metrics.imep };
  };
  let lo = trial(0), hi = trial(1);
  let best = Math.abs(lo.value - target) < Math.abs(hi.value - target) ? lo : hi;
  const achievable = target >= lo.value && target <= hi.value;
  const tolerance = Math.max(300, Math.abs(target) * .0015);
  if (achievable) {
    for (let j = 0; j < 9 && Math.abs(best.value - target) > tolerance; j++) {
      const interpolated = lo.x + (target - lo.value) * (hi.x - lo.x) / (hi.value - lo.value);
      const x = thBound(interpolated, lo.x + .08 * (hi.x - lo.x), hi.x - .08 * (hi.x - lo.x));
      const p = trial(x);
      if (Math.abs(p.value - target) < Math.abs(best.value - target)) best = p;
      if (p.value < target) lo = p; else hi = p;
    }
  }
  const result = thRun(best.r.c, geometry, true, best.r._state);
  result.metrics.targetIMEP = target;
  result.metrics.targetError = result.metrics.imep - target;
  result.metrics.targetAchievable = achievable;
  result.metrics.targetMatched = Math.abs(result.metrics.targetError) <= Math.max(600, Math.abs(target) * .003);
  result.metrics.loadControl = best.x;
  result.metrics.solverIterations = evaluations;
  return result;
}

export function simulate(overrides = {}) {
  const c = thConfig(overrides);
  if (c.plate === 'atkinson-1882') {
    const table = chargeDifferentialTable(720);
    for (const row of table.rows) { row.pistonA = row.xA; row.pistonB = row.xB; }
    return {c, rows: table.rows, events: table.events, period: table.period,
      thermodynamic: false, kinematicsOnly: true,
      metrics: {period: table.period, minVolume: c.geometry.vc, maxVolume: c.geometry.vc + c.geometry.vd,
        minGap: c.geometry.vc / c.geometry.area, maxGap: (c.geometry.vc + c.geometry.vd) / c.geometry.area}};
  }
  if (c.plate === 'otto') return originsOttoSimulation(c);
  if (c.kind === 'steam') return steam(c);
  if (c.kind === 'closed') return thClosed(c);
  const geometry = thGeometry(c);
  let fraction = c.kind === 'deactivation' ? thFraction(c) : 1;
  // V8 uses separately periodic active and resting representatives, then averages
  // their indicated work by the 64-opportunity firing density. It does not resolve
  // reactivation transients, individual-cylinder heat histories, friction or NVH.
  let resting = null;
  if (c.kind === 'deactivation') {
    resting = thRun({ ...c, _resting: true, targetIMEP: undefined }, geometry, true);
    delete resting._state;
  }
  // A load-only V8 request is calibrated by actually solving the eight-cylinder
  // throttled engine at that load, then sharing that SAME net work among firings.
  let requestedIMEP = c.targetIMEP ?? null;
  if (resting && (fraction < 1 || c.firing === 'dynamic') && requestedIMEP == null) {
    const reference = thRun({ ...c, firing: 'all', targetIMEP: undefined }, geometry, false);
    requestedIMEP = reference.metrics.imep;
  }
  if (resting && c.firing === 'dynamic' && overrides.firingFraction == null) {
    // Select the smallest 1/64 firing density whose COMPUTED full-breath cylinder
    // can supply the requested net work, including the resting gas-spring loss.
    const full = thRun({ ...c, manifoldP: c.ambientP }, geometry, false);
    const needed = (requestedIMEP - resting.metrics.imep) / (full.metrics.imep - resting.metrics.imep);
    fraction = thBound(Math.ceil(needed * 64) / 64, 1 / 64, 1);
    c.firingFraction = fraction;
  }
  const activeTarget = requestedIMEP == null ? null :
    (requestedIMEP - (1 - fraction) * (resting?.metrics.imep ?? 0)) / (fraction || 1);
  const active = activeTarget == null ? thRun(c, geometry, true) : thMatch(c, activeTarget, geometry);
  delete active._state;
  let result = active;
  if (resting) {
    const metrics = { ...active.metrics };
    for (const key of ['work', 'netWork', 'imep', 'pmep', 'grossWork', 'grossIMEP', 've',
      'inletMass', 'exhaustMass', 'fuelMass', 'heatReleased', 'wallLoss', 'exhaustEnergy', 'actuatorWork']) {
      metrics[key] = fraction * active.metrics[key] + (1 - fraction) * resting.metrics[key];
    }
    metrics.fraction = fraction;
    metrics.torque = 8 * metrics.work / TH_TAU;
    metrics.cylinderTorque = metrics.work / TH_TAU;
    metrics.activeIMEP = active.metrics.imep;
    metrics.restingIMEP = resting.metrics.imep;
    metrics.indicatedEfficiency = metrics.fuelMass > 0 ? metrics.work / (metrics.fuelMass * TH_LHV) : 0;
    metrics.converged = active.metrics.converged && resting.metrics.converged;
    metrics.periodic = active.metrics.periodic && resting.metrics.periodic;
    metrics.periodicStatus = metrics.periodic ? 'periodic' : 'unresolved';
    metrics.periodicDrift = Math.max(active.metrics.periodicDrift, resting.metrics.periodicDrift);
    metrics.warnings = [...new Set([...active.metrics.warnings, ...resting.metrics.warnings])];
    if (requestedIMEP != null) {
      metrics.targetIMEP = requestedIMEP;
      metrics.targetError = metrics.imep - requestedIMEP;
      metrics.targetMatched = Math.abs(metrics.targetError) <= Math.max(600, Math.abs(requestedIMEP) * .003);
    }
    const order = c.firingOrder;
    const events = order.map((cylinder, opportunity) => ({
      theta: opportunity * Math.PI / 2, cylinder, opportunity,
      active: fires(c, opportunity),
    }));
    const firingSchedule = Array.from({ length: 64 }, (_, opportunity) => ({
      theta: (opportunity % 8) * Math.PI / 2, cycle: Math.floor(opportunity / 8),
      cylinder: order[opportunity % 8], opportunity,
      active: fires(c, opportunity),
    }));
    result = { c: active.c, rows: active.rows, metrics, active, resting, events, firingSchedule };
  }
  return result;
}
// --- Historical family modules (assembled) ---
// charge-physics.mjs
// Atkinson Differential engine, 1882 family; topology: US336505, sheets I-II.
// This is a dimensioned educational reconstruction, NOT measured engine data.
// SI lengths; theta is the ORIGINAL shaft angle in radians, with one cycle per 2π.
export const chargeDifferentialGeometry = Object.freeze({
  crankRadius: .040, crankY: .195, pivotHalfWidth: .055, pivotY: .100,
  upperBeam: .105, lowerBeam: .095, shortRod: .060, pistonRod: .045,
  beamBend: Math.PI / 9, cylinderY: .010, bore: .044,
  faceFromWrist: .035, pistonLength: .050, period: 2 * Math.PI,
  thermodynamic: false
});

// Circle/circle closure fixes each upper beam pin; the lower pin is a rigid,
// bent extension of that beam. A circle/line closure fixes each piston wrist.
// The two assembly branches stay fixed through a revolution. No sine surrogate,
// iterative history, clipping, or hidden slider-crank is used.
export function chargeDifferentialPose(theta, out = {}) {
  const g = chargeDifferentialGeometry;
  const cx = -g.crankRadius * Math.cos(theta);
  const cy = g.crankY + g.crankRadius * Math.sin(theta);
  const cvx = g.crankRadius * Math.sin(theta);
  const cvy = g.crankRadius * Math.cos(theta);
  out.theta = theta; out.crankX = cx; out.crankY = cy;
  for (let side = -1; side <= 1; side += 2) {
    const px = side * g.pivotHalfWidth, py = g.pivotY;
    const dx = cx - px, dy = cy - py, d = Math.hypot(dx, dy);
    const a = (g.upperBeam ** 2 - g.shortRod ** 2 + d * d) / (2 * d);
    const h = Math.sqrt(g.upperBeam ** 2 - a * a), branch = -side;
    const ux = px + (a * dx - branch * h * dy) / d;
    const uy = py + (a * dy + branch * h * dx) / d;
    const angle = Math.atan2(uy - py, ux - px);
    const angleRate = ((ux - cx) * cvx + (uy - cy) * cvy) /
      (g.upperBeam * (-(ux - cx) * Math.sin(angle) + (uy - cy) * Math.cos(angle)));
    const lowerAngle = angle + side * g.beamBend;
    const lx = px - g.lowerBeam * Math.cos(lowerAngle);
    const ly = py - g.lowerBeam * Math.sin(lowerAngle);
    const lvx = g.lowerBeam * Math.sin(lowerAngle) * angleRate;
    const lvy = -g.lowerBeam * Math.cos(lowerAngle) * angleRate;
    const dyWrist = ly - g.cylinderY;
    const reach = Math.sqrt(g.pistonRod ** 2 - dyWrist * dyWrist);
    const wrist = lx - side * reach;
    const face = wrist - side * g.faceFromWrist;
    const faceRate = lvx + side * dyWrist * lvy / reach;
    if (side < 0) {
      out.upperAX = ux; out.upperAY = uy; out.lowerAX = lx; out.lowerAY = ly;
      out.wristAX = wrist; out.xA = face; out.dxA = faceRate; out.angleA = angle;
    } else {
      out.upperBX = ux; out.upperBY = uy; out.lowerBX = lx; out.lowerBY = ly;
      out.wristBX = wrist; out.xB = face; out.dxB = faceRate; out.angleB = angle;
    }
  }
  out.gap = out.xB - out.xA;
  const area = Math.PI * g.bore * g.bore / 4;
  out.V = area * out.gap; out.dV = area * (out.dxB - out.dxA);
  return out;
}

// Chart rows use radians, metres, and cubic metres. The event roots are derived
// from the actual chamber-volume derivative, not four equally spaced labels.
export function chargeDifferentialTable(steps = 720) {
  const rows = new Array(steps + 1), period = chargeDifferentialGeometry.period;
  for (let j = 0; j <= steps; j++) {
    const row = rows[j] = chargeDifferentialPose(period * j / steps);
    row.pistonA = row.xA; row.pistonB = row.xB;
  }
  const events = [], scratch = {};
  for (let j = 1; j <= steps; j++) {
    if (rows[j - 1].dV * rows[j].dV >= 0) continue;
    let lo = rows[j - 1].theta, hi = rows[j].theta, flo = rows[j - 1].dV;
    for (let n = 0; n < 36; n++) {
      const mid = (lo + hi) / 2, fm = chargeDifferentialPose(mid, scratch).dV;
      if (flo * fm <= 0) hi = mid;
      else { lo = mid; flo = fm; }
    }
    const event = chargeDifferentialPose((lo + hi) / 2);
    event.type = rows[j - 1].dV > 0 ? 'maximum' : 'minimum';
    events.push(event);
  }
  return { period, thermodynamic: false, kinematicsOnly: true, geometry: chargeDifferentialGeometry, rows, events };
}

// timing-physics.mjs
// Patent US3641988A, Figs. 1–3: reconstructed dimensions, not measured Fiat parts.
// Shaft 12/eccentric 13 -> rod 15 -> oscillating profile 17 on fixed shaft 18.
// Oil moves follower fulcrum 24 on support 26 around 18; the input shaft is NOT phased.
const TIMING_RAD = Math.PI / 180;
const TIMING_TAU = 2 * Math.PI;
const timingBound = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const timingSigned = a => a - TIMING_TAU * Math.floor((a + Math.PI) / TIMING_TAU);
export const TORAZZA = Object.freeze({
  driveX: .040, driveY: -.020, eccentric: .015, rod: .043, inputArm: .024,
  base: .028, nose: .0042, noseHalfWidth: 1.05, noseAngle: 1.84,
  supportRadius: .050, supportLow: 2.74, supportSweep: .32,
  shoeRadius: .070, valveX: .038, stemAngle: 28 * TIMING_RAD,
  peakCrank: 110 * TIMING_RAD, referenceSupport: 2.42,
});
const timingDriveDistance = Math.hypot(TORAZZA.driveX, TORAZZA.driveY);
const timingRockerMax = Math.atan2(TORAZZA.driveY, TORAZZA.driveX) + Math.acos(
  (TORAZZA.inputArm ** 2 + timingDriveDistance ** 2 - (TORAZZA.rod + TORAZZA.eccentric) ** 2)
  / (2 * TORAZZA.inputArm * timingDriveDistance));
const timingInputOffset = Math.atan2(
  TORAZZA.inputArm * Math.sin(timingRockerMax) - TORAZZA.driveY,
  TORAZZA.inputArm * Math.cos(timingRockerMax) - TORAZZA.driveX) - TORAZZA.peakCrank / 2;
const timingFollowerTangent = Math.acos(TORAZZA.base / TORAZZA.supportRadius);
const timingValveY = -Math.sqrt(TORAZZA.shoeRadius ** 2 - TORAZZA.valveX ** 2);

// A support-function profile gives the actual tangent point, not a polar-radius shortcut.
// The compact polynomial joins the concentric base circle with three continuous derivatives.
export function torazzaProfile(angle, out = {}) {
  const t = timingSigned(angle - TORAZZA.noseAngle) / TORAZZA.noseHalfWidth;
  let s = TORAZZA.base, d1 = 0, d2 = 0, d3 = 0;
  if (Math.abs(t) < 1) {
    const v = 1 - t * t, w = TORAZZA.noseHalfWidth, h = TORAZZA.nose;
    s += h * v ** 4;
    d1 = -8 * h * t * v ** 3 / w;
    d2 = -8 * h * v * v * (1 - 7 * t * t) / (w * w);
    d3 = h * (144 * t - 480 * t ** 3 + 336 * t ** 5) / (w ** 3);
  }
  const co = Math.cos(angle), sn = Math.sin(angle);
  out.support = s; out.d1 = d1; out.d2 = d2; out.d3 = d3;
  out.x = s * co - d1 * sn; out.y = s * sn + d1 * co;
  return out;
}

// All derivatives are with respect to crank angle, in m/rad^n. Reuse out in hot paths.
// The four-bar closure and the cam/follower and shoe/stem constraints are differentiated
// analytically. Only the single monotone tangent-contact scalar needs a bounded root solve.
export function torazzaPose(theta, control = .65, out = {}) {
  const g = TORAZZA, t = theta / 2 + timingInputOffset;
  const ct = Math.cos(t), st = Math.sin(t), e = g.eccentric, a = g.inputArm;
  const ex = g.driveX + e * ct, ey = g.driveY + e * st, d = Math.hypot(ex, ey);
  const psi = Math.atan2(ey, ex) + Math.acos((a * a + d * d - g.rod * g.rod) / (2 * a * d));
  const cp = Math.cos(psi), sp = Math.sin(psi), px = a * cp, py = a * sp;
  const rx = px - ex, ry = py - ey, jx = -a * sp, jy = a * cp;
  const ex1 = -.5 * e * st, ey1 = .5 * e * ct;
  const ex2 = -.25 * e * ct, ey2 = -.25 * e * st;
  const ex3 = .125 * e * st, ey3 = -.125 * e * ct;
  const den = rx * jx + ry * jy;
  const p1 = (rx * ex1 + ry * ey1) / den;
  const r1x = jx * p1 - ex1, r1y = jy * p1 - ey1;
  const p2 = (rx * (px * p1 * p1 + ex2) + ry * (py * p1 * p1 + ey2)
    - r1x * r1x - r1y * r1y) / den;
  const r2x = jx * p2 - px * p1 * p1 - ex2;
  const r2y = jy * p2 - py * p1 * p1 - ey2;
  const p3 = (rx * (3 * px * p1 * p2 + jx * p1 ** 3 + ex3)
    + ry * (3 * py * p1 * p2 + jy * p1 ** 3 + ey3)
    - 3 * (r1x * r2x + r1y * r2y)) / den;
  const gamma = g.supportLow - g.supportSweep * timingBound(control, 0, 1);
  const bx = g.supportRadius * Math.cos(gamma), by = g.supportRadius * Math.sin(gamma);
  const normal0 = gamma + timingFollowerTangent;
  const profile = out._profile || (out._profile = {});
  torazzaProfile(normal0 - psi, profile);
  let delta = 0, v1 = 0, v2 = 0, v3 = 0;
  if (profile.support > g.base) {
    let lo = -.55, hi = 0;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      torazzaProfile(normal0 + mid - psi, profile);
      if (g.supportRadius * Math.cos(timingFollowerTangent + mid) > profile.support) lo = mid;
      else hi = mid;
    }
    delta = (lo + hi) / 2;
    torazzaProfile(normal0 + delta - psi, profile);
    const rs = g.supportRadius * Math.sin(timingFollowerTangent + delta);
    const rc = g.supportRadius * Math.cos(timingFollowerTangent + delta);
    const divisor = rs + profile.d1;
    v1 = profile.d1 * p1 / divisor;
    const u1 = v1 - p1;
    v2 = (profile.d1 * p2 - rc * v1 * v1 - profile.d2 * u1 * u1) / divisor;
    v3 = (profile.d1 * p3 + rs * v1 ** 3 - 3 * rc * v1 * v2
      - profile.d3 * u1 ** 3 - 3 * profile.d2 * u1 * (v2 - p2)) / divisor;
  }
  const cd = Math.cos(delta), sd = Math.sin(delta);
  const kx = bx * cd - by * sd, ky = bx * sd + by * cd;
  const qx = bx - kx, qy = by - ky;
  const ux = Math.sin(g.stemAngle), uy = Math.cos(g.stemAngle);
  const dx = g.valveX - qx, dy = timingValveY - qy, projection = dx * ux + dy * uy;
  const h = delta === 0 ? 0 : projection + Math.sqrt(projection * projection
    - (dx * dx + dy * dy - g.shoeRadius * g.shoeRadius));
  const tx = g.valveX - ux * h, ty = timingValveY - uy * h;
  const sx = tx - qx, sy = ty - qy, shoeDen = sx * ux + sy * uy;
  const q1x = ky * v1, q1y = -kx * v1;
  const q2x = kx * v1 * v1 + ky * v2, q2y = ky * v1 * v1 - kx * v2;
  const q3x = -ky * v1 ** 3 + 3 * kx * v1 * v2 + ky * v3;
  const q3y = kx * v1 ** 3 + 3 * ky * v1 * v2 - kx * v3;
  const h1 = -(sx * q1x + sy * q1y) / shoeDen;
  const s1x = -ux * h1 - q1x, s1y = -uy * h1 - q1y;
  const h2 = (s1x * s1x + s1y * s1y - sx * q2x - sy * q2y) / shoeDen;
  const s2x = -ux * h2 - q2x, s2y = -uy * h2 - q2y;
  const h3 = (3 * (s1x * s2x + s1y * s2y) - sx * q3x - sy * q3y) / shoeDen;
  const normal = normal0 + delta, cn = Math.cos(normal), sn = Math.sin(normal);
  out.h = h; out.d1 = h1; out.d2 = h2; out.d3 = h3; out.active = h > 0;
  out.driveAngle = t; out.rockerAngle = psi;
  out.supportAngle = gamma; out.followerAngle = gamma - g.referenceSupport + delta;
  out.followerDeflection = delta;
  out.eccentricX = ex; out.eccentricY = ey; out.pinX = px; out.pinY = py;
  out.pivotX = bx; out.pivotY = by;
  out.contactX = profile.support * cn - profile.d1 * sn;
  out.contactY = profile.support * sn + profile.d1 * cn;
  out.shoeX = qx; out.shoeY = qy; out.tipX = tx; out.tipY = ty;
  return out;
}

export function timingTorazzaCam(theta, c, side = 'intake', out = {}) {
  // The exhaust eccentric is clocked to its exhaust event; moving control 26 does not
  // change this fixed shaft clocking. Intake peak reference is 110 crank degrees.
  const clock = side === 'exhaust'
    ? (c.exhaustOpen ?? 496 * TIMING_RAD) + (c.exhaustDuration ?? 244 * TIMING_RAD) / 2
      - TORAZZA.peakCrank + (c.exhaustPhase ?? 0)
    : (c.intakePhase ?? 0);
  return torazzaPose(theta - clock, c.fiatControl ?? .65, out);
}

// These windows are crank radians, not cam radians. Zero is the model reference;
// for the legacy timing specimens that reference is the retarded intake stop.
export function timingPhaserSpec(plate, out = {}) {
  out.intakeMin = 0; out.intakeMax = 0; out.exhaustMin = 0; out.exhaustMax = 0;
  out.twoPosition = false; out.spline = false;
  if (plate === 'alfa-1980') {
    out.intakeMin = -20 * TIMING_RAD; out.twoPosition = out.spline = true;
  } else if (plate === 'bmw-vanos-1992') {
    out.intakeMin = -25 * TIMING_RAD; out.twoPosition = out.spline = true;
  } else if (plate === 'toyota-vvti') {
    out.intakeMin = -40 * TIMING_RAD;
  } else if (plate === 'dual-vane') {
    out.intakeMin = -50 * TIMING_RAD; out.exhaustMax = 40 * TIMING_RAD;
  } else if (plate === 'i-vtec-k20') {
    out.intakeMin = -50 * TIMING_RAD;
  } else if (plate === 'prius-1nz') {
    // Toyota's EG-3 closing range, expressed relative to nominal 89° ABDC.
    out.intakeMin = -17 * TIMING_RAD; out.intakeMax = 16 * TIMING_RAD;
  }
  return out;
}

export function timingConfigure(c, out = {}) {
  Object.assign(out, c);
  const plate = c.plate || (c.kind === 'phaser'
    ? (c.phaser === 'spline' ? 'alfa-1980' : 'dual-vane') : '');
  if (c.kind === 'phaser' || c.variableIntakePhase) {
    const spec = timingPhaserSpec(plate);
    const command = timingBound(c.intakePhase ?? 0, spec.intakeMin, spec.intakeMax);
    out.intakePhase = spec.twoPosition
      ? (command < (spec.intakeMin + spec.intakeMax) / 2 ? spec.intakeMin : spec.intakeMax)
      : command;
    out.exhaustPhase = timingBound(c.exhaustPhase ?? 0, spec.exhaustMin, spec.exhaustMax);
    out.phaser = spec.spline ? 'spline' : 'vane';
    out.phaserTwoPosition = spec.twoPosition;
    out.phaserIntakeMin = spec.intakeMin; out.phaserIntakeMax = spec.intakeMax;
    out.phaserExhaustMin = spec.exhaustMin; out.phaserExhaustMax = spec.exhaustMax;
  } else if (plate === 'mazda-kjzem' || plate === 'atkinson-1882') {
    out.intakePhase = out.exhaustPhase = out.lateClose = 0;
  }
  return out;
}

// Reconstructed smooth profile specifications, not digitized Honda production cam cards.
// The primary and secondary inlet valves in VTEC-E must be integrated separately.
export function timingVtecSpec(c, side = 'intake', pin, out = {}) {
  const intake = side !== 'exhaust', secondary = side === 'intake2';
  const economy = c.plate === 'vtec-e';
  const threshold = c.vtecRPM ?? (economy ? 2500 : c.plate === 'i-vtec-k20' ? 6000 : 5000);
  const loadThreshold = c.vtecLoad ?? .55;
  const fast = (c.omega ?? 0) * 30 / Math.PI > threshold;
  const loaded = (c.load ?? 1) > loadThreshold;
  const high = pin === undefined
    ? (c.lobe === 'high' || (c.lobe !== 'mild' && (economy ? fast || loaded : fast && loaded)))
    : pin > .85;
  out.high = high; out.secondary = secondary;
  if (economy) {
    out.open = intake ? (c.intakeOpen ?? -8 * TIMING_RAD) + (c.intakePhase ?? 0)
      : (c.exhaustOpen ?? 496 * TIMING_RAD) + (c.exhaustPhase ?? 0);
    out.duration = intake ? (c.lowDuration ?? 210 * TIMING_RAD) : (c.exhaustDuration ?? 244 * TIMING_RAD);
    out.lift = intake ? (secondary && !high ? (c.economySecondaryLift ?? .00015)
      : (c.lowLift ?? .0075)) : (c.exhaustLift ?? .0075);
  } else if (intake) {
    out.open = (high ? -20 * TIMING_RAD : 0) + (c.intakePhase ?? 0);
    out.duration = high ? (c.highDuration ?? 270 * TIMING_RAD) : (c.lowDuration ?? 210 * TIMING_RAD);
    out.lift = high ? (c.highLift ?? .011) : (c.lowLift ?? .0055);
  } else {
    const duration = high ? (c.highExhaustDuration ?? c.highDuration ?? 270 * TIMING_RAD)
      : (c.lowExhaustDuration ?? c.lowDuration ?? 210 * TIMING_RAD);
    out.open = (c.exhaustOpen ?? 496 * TIMING_RAD) + ((c.exhaustDuration ?? 244 * TIMING_RAD) - duration) / 2
      + (c.exhaustPhase ?? 0);
    out.duration = duration;
    out.lift = high ? (c.highExhaustLift ?? (c.highLift ?? .011) * .9)
      : (c.lowExhaustLift ?? (c.lowLift ?? .0055) * .9);
  }
  out.secondaryLift = economy && !high ? (c.economySecondaryLift ?? .00015) : out.lift;
  return out;
}

// origins-physics.mjs
// Import-free historical linkage and double-acting steam models.
// All dimensions are SI reconstruction dimensions, not measurements of a museum engine.
const ORIGINS_TAU = 2 * Math.PI;
const originsBound = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const originsWrap = (a, period = ORIGINS_TAU) => ((a % period) + period) % period;

function originsCircleAngle(px, py, qx, qy, radius, length, branch) {
  const dx = qx - px, dy = qy - py, d = Math.hypot(dx, dy);
  return Math.atan2(dy, dx) + branch * Math.acos(originsBound((d*d + radius*radius - length*length) / (2*d*radius), -1, 1));
}

function originsDimensions(overrides = {}, otto = false) {
  const g = overrides.geometry || {}, stroke = g.stroke ?? 2 * (g.r ?? .043), s = stroke / .086;
  const bore = g.bore ?? .086, rod = g.rod ?? .143 * s, area = Math.PI * bore*bore / 4;
  const clearance = otto ? (g.vc !== undefined ? g.vc / area : stroke / ((g.cr ?? 2.6) - 1)) : (g.endClearance ?? overrides.steamClearance ?? (!overrides.plate ? (g.vc !== undefined ? g.vc/area : stroke/9) : .003*s));
  return { ...g, r: stroke/2, stroke, rod, bore, area, vd: area*stroke,
    vc: area*clearance, deck: clearance, cr: 1 + stroke/clearance, s,
    endClearance: clearance, pistonRod: otto ? 0 : (g.pistonRod ?? .120*s),
    rodDiameter: otto ? 0 : (g.rodDiameter ?? .009*s), pistonThickness: (otto ? .028 : .016)*s };
}

function originsPiston(theta, setup, out) {
  const g = setup.geometry, sn = Math.sin(theta), cs = Math.cos(theta);
  const reach = Math.sqrt(g.rod*g.rod - g.r*g.r*sn*sn);
  out.crankX = setup.axleX - g.r*cs;
  out.crankY = setup.axisY - g.r*sn;
  out.crossheadX = setup.axleX - g.r*cs - reach;
  out.pistonX = out.crossheadX - g.pistonRod;
  out.pistonA = out.pistonX - g.pistonThickness/2;
  out.pistonB = setup.leftInner;
  out.xTravel = g.r + g.rod - g.r*cs - reach;
  out.leftVolume = g.area*(g.endClearance + out.xTravel);
  out.rightVolume = setup.annulusArea*(g.endClearance + g.stroke - out.xTravel);
  return out;
}

function originsStephensonRaw(theta, setup, gear, eccentricity, out) {
  const s = setup.geometry.s, OX = setup.axleX, OY = setup.axisY;
  const R = .120*s, h = .028*s, L = .120*s, H = .100*s;
  const sag = R - Math.sqrt(R*R-h*h), a = .58*gear;
  const hx = .085*s - .045*s*Math.cos(a), hy = OY + .100*s - .045*s*Math.sin(a);
  const ef = theta + Math.PI/2 + setup.eccentricAdvance;
  const er = theta + 3*Math.PI/2 - setup.eccentricAdvance;
  const fx = OX + eccentricity*Math.cos(ef), fy = OY + eccentricity*Math.sin(ef);
  const rx = OX + eccentricity*Math.cos(er), ry = OY + eccentricity*Math.sin(er);
  let beta = 0, psi = -(fx-rx)/(2*h);
  let cx = 0, cy = 0, ax = 0, ay = 0, bx = 0, by = 0;
  for (let j = 0; j < 20; j++) {
    const cb = Math.cos(beta), sb = Math.sin(beta), cp = Math.cos(psi), sp = Math.sin(psi);
    cx = hx + H*sb; cy = hy - H*cb;
    ax = cx + sag*cp - h*sp; ay = cy + sag*sp + h*cp;
    bx = cx + sag*cp + h*sp; by = cy + sag*sp - h*cp;
    const dx = ax-fx, dy = ay-fy, ex = bx-rx, ey = by-ry;
    const u = .5*(dx*dx+dy*dy-L*L), v = .5*(ex*ex+ey*ey-L*L);
    if (Math.max(Math.abs(u), Math.abs(v)) < 1e-16*s*s) break;
    const dbx = H*cb, dby = H*sb;
    const p = dx*dbx + dy*dby, q = dx*(-sag*sp-h*cp) + dy*(sag*cp-h*sp);
    const r = ex*dbx + ey*dby, t = ex*(-sag*sp+h*cp) + ey*(sag*cp+h*sp);
    const det = p*t-q*r;
    beta -= originsBound((u*t-v*q)/det, -.35, .35);
    psi -= originsBound((p*v-r*u)/det, -.35, .35);
  }
  // Re-evaluate the rigid body after the last Newton correction.
  const cp = Math.cos(psi), sp = Math.sin(psi);
  cx = hx + H*Math.sin(beta); cy = hy-H*Math.cos(beta);
  ax = cx+sag*cp-h*sp; ay = cy+sag*sp+h*cp;
  bx = cx+sag*cp+h*sp; by = cy+sag*sp-h*cp;
  const circleX = cx + R*cp, circleY = cy + R*sp;
  const dieY = OY, dieX = circleX-Math.sqrt(R*R-(dieY-circleY)*(dieY-circleY));
  const rockerX = -.016*s, rockerY = OY+.037*s;
  const rockerAngle = originsCircleAngle(rockerX, rockerY, dieX, dieY, .037*s, .056*s, -1);
  const lx = rockerX+.037*s*Math.cos(rockerAngle), ly = rockerY+.037*s*Math.sin(rockerAngle);
  const ux = rockerX-.043*s*Math.cos(rockerAngle), uy = rockerY-.043*s*Math.sin(rockerAngle);
  const slideY = OY+.080*s, dy = slideY-uy;
  out.eccFX = fx; out.eccFY = fy; out.eccRX = rx; out.eccRY = ry;
  out.eccentricForward = ef; out.eccentricReverse = er;
  out.linkX = cx; out.linkY = cy; out.linkAngle = psi;
  out.linkAX = ax; out.linkAY = ay; out.linkBX = bx; out.linkBY = by;
  out.suspensionX = hx; out.suspensionY = hy; out.suspensionAngle = beta;
  out.dieX = dieX; out.dieY = dieY;
  out.dieSlotAngle = Math.atan2(-sp*(dieX-cx)+cp*(dieY-cy), R-(cp*(dieX-cx)+sp*(dieY-cy)));
  out.rockerAngle = rockerAngle; out.rockerLowerX = lx; out.rockerLowerY = ly;
  out.rockerUpperX = ux; out.rockerUpperY = uy;
  out.slidePinX = ux-Math.sqrt((.033*s)**2-dy*dy);
  out.slide = out.slidePinX-setup.neutralPin;
  out.die = out.dieSlotAngle/Math.asin(h/R);
  return out;
}

function originsStrokeFraction(theta, setup, side = 0) {
  const g = setup.geometry, cs = Math.cos(theta), sn = Math.sin(theta);
  const x = g.r+g.rod-g.r*cs-Math.sqrt(g.rod*g.rod-g.r*g.r*sn*sn);
  return side ? 1-x/g.stroke : x/g.stroke;
}

function originsStrokeAngle(fraction, setup, side = 0) {
  let lo = side*Math.PI, hi = lo+Math.PI;
  for (let j=0;j<52;j++) {
    const mid = (lo+hi)/2;
    if (originsStrokeFraction(mid,setup,side)<fraction) lo=mid; else hi=mid;
  }
  return (lo+hi)/2;
}

function originsPortClose(setup, side, temp) {
  const start = side*Math.PI;
  let prev = 0, opened = false;
  for (let j=0;j<=240;j++) {
    const t = start+j*Math.PI/240;
    originsStephensonRaw(t,setup,setup.gear,setup.eccentricRadius,temp);
    const gap = (side ? -temp.slide : temp.slide)-setup.lap;
    if (gap>0) opened=true;
    if (opened && gap<=0) {
      let lo=prev,hi=t;
      for(let z=0;z<42;z++) {
        const mid=(lo+hi)/2;
        originsStephensonRaw(mid,setup,setup.gear,setup.eccentricRadius,temp);
        if((side?-temp.slide:temp.slide)>setup.lap) lo=mid; else hi=mid;
      }
      return (lo+hi)/2;
    }
    prev=t;
  }
  return start;
}

export function originsSteamSetup(overrides = {}) {
  const g=originsDimensions(overrides), s=g.s, axleX=.160*s, axisY=.090*s;
  const minPiston = axleX-g.r-g.rod-g.pistonRod, maxPiston=minPiston+g.stroke;
  const setup={geometry:g, variant:overrides.plate==='corliss'?'corliss':'stephenson', axleX,axisY,
    leftInner:minPiston-g.pistonThickness/2-g.endClearance,
    rightInner:maxPiston+g.pistonThickness/2+g.endClearance,
    annulusArea:g.area-Math.PI*g.rodDiameter*g.rodDiameter/4,
    omega:overrides.omega??(overrides.rpm??120)*Math.PI/30,
    lap:.0045*s, exhaustLap:.0012*s, portWidth:.006*s, portDepth:.026*s,
    eccentricRadius:.013*s, eccentricAdvance:.10, neutralPin:0, gear:0,
    requestedCutoff:overrides.cutoff??.35};
  setup.cylinderX=(setup.leftInner+setup.rightInner)/2;
  setup.portOffset=(setup.rightInner-setup.leftInner)/2-.006*s;
  if(setup.variant==='corliss') return originsCorlissConfigure(setup,overrides);
  const temp={};
  originsStephensonRaw(0,setup,0,0,temp); setup.neutralPin=temp.slidePinX;
  const close=originsStrokeAngle(setup.requestedCutoff,setup);
  let lo=0,hi=1;
  originsStephensonRaw(close,setup,lo,setup.eccentricRadius,temp); const flo=temp.slide-setup.lap;
  originsStephensonRaw(close,setup,hi,setup.eccentricRadius,temp); const fhi=temp.slide-setup.lap;
  setup.cutoffReachable=flo<=0&&fhi>=0;
  if(setup.cutoffReachable) {
    for(let j=0;j<45;j++) {
      const mid=(lo+hi)/2;
      originsStephensonRaw(close,setup,mid,setup.eccentricRadius,temp);
      if(temp.slide>setup.lap) hi=mid; else lo=mid;
    }
    setup.gear=(lo+hi)/2;
  } else setup.gear=Math.abs(flo)<Math.abs(fhi)?0:1;
  setup.closeAngleLeft=originsPortClose(setup,0,temp);
  setup.closeAngleRight=originsPortClose(setup,1,temp);
  setup.cutoffActualLeft=originsStrokeFraction(setup.closeAngleLeft,setup,0);
  setup.cutoffActualRight=originsStrokeFraction(setup.closeAngleRight,setup,1);
  return setup;
}

export function originsSteamPose(theta, setup, out = {}) {
  if(setup.variant==='corliss') return originsCorlissPose(theta,setup,out);
  originsPiston(theta,setup,out);
  originsStephensonRaw(theta,setup,setup.gear,setup.eccentricRadius,out);
  out.steamInlet=originsBound(out.slide-setup.lap,0,setup.portWidth);
  out.steamInletRod=originsBound(-out.slide-setup.lap,0,setup.portWidth);
  out.steamExhaust=originsBound(-out.slide-setup.exhaustLap,0,setup.portWidth);
  out.steamExhaustRod=originsBound(out.slide-setup.exhaustLap,0,setup.portWidth);
  return out;
}

function originsCorlissRaw(theta,setup,out) {
  const s=setup.geometry.s, a=theta+Math.PI/2+.10;
  const ex=setup.axleX+.012*s*Math.cos(a), ey=setup.axisY+.012*s*Math.sin(a);
  const radius=.026*s;
  const angle=originsCircleAngle(setup.cylinderX,setup.axisY,ex,ey,radius,setup.carrierLength,1);
  const wrist=angle-Math.PI/2;
  out.eccFX=ex;out.eccFY=ey;out.eccentricForward=a;
  out.wristAngle=wrist;
  out.wristDriveX=setup.cylinderX+radius*Math.cos(angle);
  out.wristDriveY=setup.axisY+radius*Math.sin(angle);
  for(let i=0;i<4;i++) {
    const v=setup.valveGear[i], q=v.wristPhase+wrist;
    const wx=setup.cylinderX+.024*s*Math.cos(q), wy=setup.axisY+.024*s*Math.sin(q);
    const va=originsCircleAngle(v.x,v.y,wx,wy,.020*s,v.length,v.branch);
    out['drive'+i]=va;
    out['wristPin'+i+'X']=wx;out['wristPin'+i+'Y']=wy;
    out['valvePin'+i+'X']=v.x+.020*s*Math.cos(va);
    out['valvePin'+i+'Y']=v.y+.020*s*Math.sin(va);
  }
  return out;
}

function originsCorlissOpening(theta,setup,side,temp) {
  originsCorlissRaw(theta,setup,temp);
  return side ? temp.drive1-setup.valveGear[1].closed : setup.valveGear[0].closed-temp.drive0;
}

function originsCorlissReturn(q,v,time,setup) {
  const a=setup.returnAcceleration,d=setup.returnDamping;
  return q+(v+a/d)*(-Math.expm1(-d*time))/d-a*time/d;
}

function originsCorlissConfigure(setup,overrides) {
  const s=setup.geometry.s, temp={};
  setup.carrierLength=Math.hypot(setup.axleX-setup.cylinderX,.026*s);
  setup.valveGear=[];
  const axleDistance=setup.axleX-setup.cylinderX,rockRadius=.026*s,eccentricRadius=.012*s;
  const angleAt=distance=>Math.acos((axleDistance*axleDistance+rockRadius*rockRadius-distance*distance)/(2*axleDistance*rockRadius))-Math.PI/2;
  const wristMin=angleAt(setup.carrierLength-eccentricRadius),wristMax=angleAt(setup.carrierLength+eccentricRadius);
  setup.wristMin=wristMin;setup.wristMax=wristMax;
  const phases=[3*Math.PI/4,Math.PI/4,-3*Math.PI/4,-Math.PI/4];
  const leverPhases=[-Math.PI/4,-3*Math.PI/4,Math.PI/4,3*Math.PI/4];
  for(let i=0;i<4;i++) {
    const right=i%2, upper=i<2;
    const x=(right?setup.rightInner-.009*s:setup.leftInner+.009*s),y=setup.axisY+(upper?1:-1)*.056*s;
    const wx=setup.cylinderX+.024*s*Math.cos(phases[i]),wy=setup.axisY+.024*s*Math.sin(phases[i]);
    const tx=x+.020*s*Math.cos(leverPhases[i]),ty=y+.020*s*Math.sin(leverPhases[i]);
    const neutralLength=Math.hypot(wx-tx,wy-ty);
    const first=phases[i]+wristMin,last=phases[i]+wristMax;
    const firstDistance=Math.hypot(setup.cylinderX+.024*s*Math.cos(first)-x,setup.axisY+.024*s*Math.sin(first)-y);
    const lastDistance=Math.hypot(setup.cylinderX+.024*s*Math.cos(last)-x,setup.axisY+.024*s*Math.sin(last)-y);
    // These corner rods are longest at an end of the exact rocker arc.
    // Keep a real 2 mm reach margin; do not clamp an impossible circle closure.
    const length=Math.max(neutralLength,Math.max(firstDistance,lastDistance)-.020*s+.002*s);
    const plus=originsCircleAngle(x,y,wx,wy,.020*s,length,1);
    const minus=originsCircleAngle(x,y,wx,wy,.020*s,length,-1);
    const branch=Math.abs(plus-leverPhases[i])<Math.abs(minus-leverPhases[i])?1:-1;
    setup.valveGear.push({x,y,wristPhase:phases[i],length,branch,closed:branch===1?plus:minus});
  }
  setup.admissionLead=.035;
  setup.returnAcceleration=overrides.corlissReturnAcceleration??6000;
  setup.returnDamping=overrides.corlissReturnDamping??70;
  setup.cutoffReachable=setup.requestedCutoff<=.45&&setup.requestedCutoff>=.08;
  const cutoff=originsBound(setup.requestedCutoff,.08,.45);
  for(let side=0;side<2;side++) {
    originsCorlissRaw(side*Math.PI-setup.admissionLead,setup,temp);
    setup.valveGear[side].closed=temp['drive'+side];
    const close=originsStrokeAngle(cutoff,setup,side),start=side*Math.PI;
    let lo=start,hi=close;
    for(let j=0;j<48;j++) {
      const trip=(lo+hi)/2,q=originsCorlissOpening(trip,setup,side,temp);
      const eps=1e-5;
      const q2=originsCorlissOpening(trip+eps,setup,side,temp);
      const v=(q2-q)/eps*setup.omega;
      const remaining=originsCorlissReturn(q,v,(close-trip)/setup.omega,setup);
      if(remaining>0) hi=trip; else lo=trip;
    }
    const trip=(lo+hi)/2,q=originsCorlissOpening(trip,setup,side,temp);
    const q2=originsCorlissOpening(trip+1e-5,setup,side,temp);
    setup['tripAngle'+side]=trip;
    setup['tripOpening'+side]=q;
    setup['tripVelocity'+side]=(q2-q)/1e-5*setup.omega;
    setup[side?'closeAngleRight':'closeAngleLeft']=close;
  }
  setup.cutoffActualLeft=cutoff;setup.cutoffActualRight=cutoff;
  setup.valveRadius=.014*s;
  return setup;
}

export function originsCorlissPose(theta,setup,out={}) {
  originsPiston(theta,setup,out);
  originsCorlissRaw(theta,setup,out);
  for(let side=0;side<2;side++) {
    const start=side*Math.PI;
    const local=originsWrap(theta-start+setup.admissionLead)-setup.admissionLead;
    const absolute=start+local,trip=setup['tripAngle'+side];
    let opening;
    if(absolute<=trip) opening=side?out.drive1-setup.valveGear[1].closed:setup.valveGear[0].closed-out.drive0;
    else opening=originsCorlissReturn(setup['tripOpening'+side],setup['tripVelocity'+side],(absolute-trip)/setup.omega,setup);
    opening=Math.max(0,opening);
    out['admissionAngle'+side]=setup.valveGear[side].closed+(side?1:-1)*opening;
    out['released'+side]=absolute>trip;
    out['opening'+side]=opening;
    const v=setup.valveGear[side],dashAngle=out['admissionAngle'+side]-v.closed-Math.PI/2;
    const tx=v.x+.020*setup.geometry.s*Math.cos(dashAngle),ty=v.y+.020*setup.geometry.s*Math.sin(dashAngle);
    const dashX=v.x+(side?1:-1)*.013*setup.geometry.s;
    out['dropTip'+side+'X']=tx;out['dropTip'+side+'Y']=ty;
    out['dashX'+side]=dashX;
    out['dashY'+side]=ty-Math.sqrt((.095*setup.geometry.s)**2-(dashX-tx)**2);
  }
  out.steamInlet=originsBound(setup.valveRadius*out.opening0,0,setup.portWidth);
  out.steamInletRod=originsBound(setup.valveRadius*out.opening1,0,setup.portWidth);
  out.steamExhaust=originsBound(setup.valveRadius*(out.drive2-setup.valveGear[2].closed),0,setup.portWidth);
  out.steamExhaustRod=originsBound(setup.valveRadius*(setup.valveGear[3].closed-out.drive3),0,setup.portWidth);
  out.slide=0;out.die=0;
  return out;
}

export function originsOttoSetup(overrides={}) {
  const geometry=originsDimensions(overrides,true),s=geometry.s;
  const coneOuter=geometry.bore/2,coneInner=.008*s;
  const coneArea=Math.PI*(coneOuter*coneOuter+coneOuter*coneInner+coneInner*coneInner)/3;
  const coneLength=Math.min(.036*s,geometry.vc/coneArea),backChamberVolume=coneArea*coneLength;
  const straightClearance=(geometry.vc-backChamberVolume)/geometry.area;
  const setup={geometry,variant:'otto',axleX:.180*s,axisY:.130*s,annulusArea:geometry.area,
    coneLength,coneMouthRadius:coneOuter,coneTipRadius:coneInner,backChamberVolume,straightClearance,
    omega:overrides.omega??(overrides.rpm??180)*Math.PI/30};
  setup.leftInner=setup.axleX-geometry.r-geometry.rod-geometry.pistonThickness/2-straightClearance;
  setup.rightInner=setup.axleX+geometry.r-geometry.rod+geometry.pistonThickness/2+.018*s;
  setup.cylinderX=(setup.leftInner+setup.rightInner)/2;
  setup.slideEdge=(.014/Math.sqrt(2)+.058-Math.sqrt(.058**2-.014**2/2))*s;
  setup.ignitionStation=(-.014/Math.sqrt(2)+.058-Math.sqrt(.058**2-.014**2/2))*s;
  return setup;
}

function originsIntervalOverlap(a,b,c,d) { return Math.max(0,Math.min(b,d)-Math.max(a,c)); }

export function originsOttoPose(theta,setup,out={}) {
  originsPiston(theta,setup,out);
  out.leftVolume=setup.geometry.area*(out.pistonA-setup.leftInner)+setup.backChamberVolume;
  const s=setup.geometry.s,phi=theta/2-Math.PI/4,r=.014*s,L=.058*s;
  const cp=Math.cos(phi),sp=Math.sin(phi),travel=r*cp+L-Math.sqrt(L*L-r*r*sp*sp);
  out.timingAngle=phi;
  out.slide=travel;
  out.slideCrankY=setup.axisY+r*sp;
  out.slideCrankZ=.080*s+r*cp;
  out.slidePinY=setup.axisY;
  out.slidePinZ=(.080-.058)*s+travel;
  const intakeHalf=(.014*s-setup.slideEdge)/2;
  const intakeCentre=travel-.014*s;
  out.intakeOpening=originsIntervalOverlap(-intakeHalf,intakeHalf,intakeCentre-intakeHalf,intakeCentre+intakeHalf);
  const ignCentre=travel-setup.ignitionStation;
  out.ignitionOpening=originsIntervalOverlap(-.0006*s,.0006*s,ignCentre-.0006*s,ignCentre+.0006*s);
  const t=originsWrap(theta,2*ORIGINS_TAU);
  const beta=t>=3*Math.PI?.40*Math.sin(t-3*Math.PI)**2:0;
  out.exhaustBellAngle=beta;
  out.exhaustRollerY=setup.axisY+.012*s-.035*s*Math.cos(beta);
  out.exhaustRollerZ=.100*s+.035*s*Math.sin(beta);
  out.exhaustLeverY=setup.axisY+.012*s+.025*s*Math.sin(beta);
  out.exhaustLeverZ=.100*s+.025*s*Math.cos(beta);
  const dy=out.exhaustLeverY-setup.axisY;
  out.exhaustStemZ=out.exhaustLeverZ+Math.sqrt((.032*s)**2-dy*dy);
  const closed=(.125+Math.sqrt(.032**2-.012**2))*s;
  out.exhaustLift=closed-out.exhaustStemZ;
  out.pilotTransfer=out.ignitionOpening>0&&t>1.9*Math.PI&&t<2.1*Math.PI;
  return out;
}

export function originsOttoSimulation(overrides={}) {
  const setup=originsOttoSetup(overrides),rows=[],temp={};
  const c={...overrides,kind:'standard',plate:'otto',omega:setup.omega,geometry:setup.geometry,thermodynamic:false,kinematicModel:'otto-slide',cycleAngle:2*ORIGINS_TAU};
  for(let i=0;i<=720;i++) {
    const theta=i*Math.PI/180;
    originsOttoPose(theta,setup,temp);
    rows.push({theta,V:temp.leftVolume,xTravel:temp.xTravel,pistonA:temp.pistonA,pistonB:setup.leftInner,pistonX:temp.pistonX,
      timingAngle:temp.timingAngle,slide:temp.slide,hi:temp.intakeOpening,he:temp.exhaustLift,
      ignitionOpening:temp.ignitionOpening,pilotTransfer:temp.pilotTransfer,thermodynamic:false});
  }
  return {c,rows,period:2*ORIGINS_TAU,thermodynamic:false,kinematics:setup,metrics:{thermodynamic:false,kinematicOnly:true,
    reason:'The 1876-filed Otto slide, flame passage and exhaust gear are reconstructed kinematically; original port dimensions and cam contour are not established. No generic modern-engine pressure, temperature or work trace is substituted.',
    warnings:[],cycles:1,converged:true,periodic:true,periodicStatus:'kinematic',periodicDrift:0}};
}

function originsBeamRaw(theta,setup,out) {
  const s=setup.geometry.s,r=setup.crankRadius,a=theta;
  const cx=.160*s-r*Math.cos(a),cy=.090*s-r*Math.sin(a);
  const beamAngle=originsCircleAngle(0,.270*s,cx,cy,.130*s,.180*s,1);
  const bx=.130*s*Math.cos(beamAngle),by=.270*s+.130*s*Math.sin(beamAngle);
  const lx=-bx,ly=.540*s-by,px=-.140*s;
  const headY=ly-Math.sqrt((.035*s)**2-(px-lx)**2);
  out.crankX=cx;out.crankY=cy;out.beamAngle=beamAngle;
  out.beamRightX=bx;out.beamRightY=by;out.beamLeftX=lx;out.beamLeftY=ly;
  out.crossheadX=px;out.crossheadY=headY;out.pistonX=px;out.pistonY=headY-.100*s;
  const ex=.160*s+.010*s*Math.cos(a+Math.PI/2),ey=.090*s+.010*s*Math.sin(a+Math.PI/2);
  const wa=originsCircleAngle(-.015*s,.150*s,ex,ey,.023*s,setup.eccentricRod,1);
  out.eccFX=ex;out.eccFY=ey;out.wristAngle=wa-Math.PI/2;
  out.wristDriveX=-.015*s+.023*s*Math.cos(wa);out.wristDriveY=.150*s+.023*s*Math.sin(wa);
  if(setup.valveGear) for(let i=0;i<4;i++) {
    const v=setup.valveGear[i],q=v.phase+out.wristAngle;
    const wx=-.015*s+.020*s*Math.cos(q),wy=.150*s+.020*s*Math.sin(q);
    out['wristPin'+i+'X']=wx;out['wristPin'+i+'Y']=wy;
    out['rackX'+i]=v.x;
    out['rackY'+i]=wy+v.branch*Math.sqrt(v.length*v.length-(v.x-wx)**2);
  }
  return out;
}

export function originsBeamSetup(overrides={}) {
  const input=overrides.geometry||{};
  const driveGeometry={...input,stroke:input.driveStroke??2*(input.r??.043)};
  const geometry=originsDimensions({...overrides,geometry:driveGeometry,plate:'corliss1849'}),s=geometry.s;
  geometry.driveStroke=geometry.stroke;
  const setup={geometry,variant:'corliss1849',crankRadius:geometry.r,
    omega:overrides.omega??(overrides.rpm??70)*Math.PI/30,
    eccentricRod:Math.hypot(.175*s,.083*s)};
  const temp={};let min=Infinity,max=-Infinity;
  for(let i=0;i<=720;i++) {originsBeamRaw(i*ORIGINS_TAU/720,setup,temp);min=Math.min(min,temp.pistonY);max=Math.max(max,temp.pistonY);}
  setup.bottomInner=min-geometry.pistonThickness/2-geometry.endClearance;
  setup.topInner=max+geometry.pistonThickness/2+geometry.endClearance;
  setup.pistonMin=min;setup.pistonMax=max;
  setup.annulusArea=geometry.area-Math.PI*geometry.rodDiameter**2/4;
  setup.valveGear=[];
  const phases=[0,Math.PI,Math.PI/2,3*Math.PI/2];
  for(let i=0;i<4;i++) {
    const upper=i%2===0,x=(-.140+(i<2?-.022:.022))*s;
    const y=upper?setup.topInner+.018*s:setup.bottomInner-.018*s;
    const wx=-.015*s+.020*s*Math.cos(phases[i]),wy=.150*s+.020*s*Math.sin(phases[i]);
    setup.valveGear.push({x,y,phase:phases[i],branch:upper?1:-1,length:Math.hypot(x-wx,y-wy)});
  }
  geometry.stroke=max-min;geometry.vd=geometry.area*geometry.stroke;
  geometry.cr=1+geometry.stroke/geometry.endClearance;geometry.mode='beam-rocker';
  return setup;
}

export function originsBeamPose(theta,setup,out={}) {
  originsBeamRaw(theta,setup,out);
  const g=setup.geometry;
  out.pistonA=out.pistonY-g.pistonThickness/2;out.pistonB=setup.bottomInner;
  out.xTravel=out.pistonY-setup.pistonMin;
  out.leftVolume=g.area*(out.pistonA-setup.bottomInner);
  out.rightVolume=setup.annulusArea*(setup.topInner-out.pistonY-g.pistonThickness/2);
  // The actual 1849 racks/catches/weighted air buffers are shown, but their
  // unmeasured release law is not used to invent a pressure/indicator trace.
  for(let i=0;i<4;i++) out['slideY'+i]=out['rackY'+i];
  return out;
}

export function originsBeamSimulation(overrides={}) {
  const setup=originsBeamSetup(overrides),rows=[],temp={};
  const c={...overrides,kind:'steam',plate:'corliss1849',omega:setup.omega,geometry:setup.geometry,
    thermodynamic:false,kinematicModel:'corliss-1849-beam',cycleAngle:ORIGINS_TAU};
  for(let i=0;i<=720;i++) {
    const theta=i*ORIGINS_TAU/720;originsBeamPose(theta,setup,temp);
    rows.push({theta,V:temp.leftVolume,Vrod:temp.rightVolume,pistonA:temp.pistonA,pistonB:temp.pistonB,
      pistonY:temp.pistonY,xTravel:temp.xTravel,beamAngle:temp.beamAngle,hi:0,he:0,thermodynamic:false});
  }
  return {c,rows,period:ORIGINS_TAU,thermodynamic:false,kinematics:setup,
    metrics:{thermodynamic:false,kinematicOnly:true,periodic:true,periodicStatus:'kinematic',periodicDrift:0,
      cycles:1,converged:true,warnings:[],reason:'Original 1849 beam and separate sliding valves, not later rotary Corliss valves. Reconstructed rigid lengths; original port dimensions and catch/air-buffer forces are not established, so no pressure, temperature or work is asserted.'}};
}

// Two thermodynamic control volumes separated by the actual moving piston.
// An open port is an ideal zero-pressure-drop reservoir boundary, as in the
// previous teaching model; finite aperture losses and wet-steam condensation
// are NOT represented. Fixed-volume equalisation and isobaric piston work are
// integrated by the first law with the correct donor enthalpy in both directions.
export function steam(overrides={}) {
  if(overrides.plate==='corliss1849') return originsBeamSimulation(overrides);
  const setup=originsSteamSetup(overrides),g=setup.geometry;
  const c={...overrides,kind:'steam',plate:setup.variant,omega:setup.omega,geometry:g,
    boilerP:overrides.boilerP??8e5,boilerT:overrides.boilerT??473.15,
    steamBackP:overrides.steamBackP??101325,steamBackT:overrides.steamBackT??373.15,
    ambientP:overrides.ambientP??101325,ambientT:overrides.ambientT??300,
    intakeRunnerArea:overrides.intakeRunnerArea??.0002*g.s*g.s,
    exhaustRunnerArea:overrides.exhaustRunnerArea??.0002*g.s*g.s};
  const gamma=c.steamGamma??1.3,R=461.5,cv=R/(gamma-1),cp=cv+R;
  const sub=4,n=720*sub,dtheta=2*ORIGINS_TAU/n,dt=dtheta/c.omega;
  const V=[new Float64Array(n+1),new Float64Array(n+1)];
  const factor=[new Float64Array(n),new Float64Array(n)];
  const ports=[new Uint8Array(n),new Uint8Array(n)],pose={};
  for(let j=0;j<=n;j++) {
    originsPiston(j*dtheta,setup,pose);V[0][j]=pose.leftVolume;V[1][j]=pose.rightVolume;
  }
  for(let j=0;j<n;j++) {
    originsSteamPose((j+.5)*dtheta,setup,pose);
    ports[0][j]=pose.steamInlet>0?1:pose.steamExhaust>0?2:0;
    ports[1][j]=pose.steamInletRod>0?1:pose.steamExhaustRod>0?2:0;
    factor[0][j]=Math.pow(V[0][j]/V[0][j+1],gamma-1);
    factor[1][j]=Math.pow(V[1][j]/V[1][j+1],gamma-1);
  }
  const gas=[0,1].map(side=>({m:c.steamBackP*V[side][0]/(R*c.steamBackT),U:c.steamBackP*V[side][0]/(gamma-1)}));
  const emptyCoils=new Float64Array(0);
  const ledger=[{},{}];
  let rows=[],record=false,converged=false,cycles=0,massDrift=Infinity,pressureDrift=Infinity,peakP=0,peakT=0,start,end,previousStart;
  const reset=()=>{for(const a of ledger){a.work=0;a.massIn=0;a.massOut=0;a.signedIn=0;a.signedOut=0;a.Hin=0;a.Hout=0;a.backflow=0;a.reverseExhaust=0;}};
  const point=()=>({m:gas[0].m,mrod:gas[1].m,U:gas[0].U,Urod:gas[1].U,
    P:(gamma-1)*gas[0].U/V[0][0],Prod:(gamma-1)*gas[1].U/V[1][0],
    T:gas[0].U/(gas[0].m*cv),Trod:gas[1].U/(gas[1].m*cv),V:V[0][0],Vrod:V[1][0]});
  const account=(a,dm,dH,live)=>{
    if(dH>=0)a.Hin+=dH;else a.Hout-=dH;
    if(live){a.signedIn+=dm;if(dm>=0)a.massIn+=dm;else a.backflow-=dm;}
    else {a.signedOut-=dm;if(dm<0)a.massOut-=dm;else a.reverseExhaust+=dm;}
  };
  const exchange=(side,j)=>{
    const q=gas[side],a=ledger[side],port=ports[side][j];
    if(port===0){const old=q.U;q.U*=factor[side][j];a.work+=old-q.U;return 0;}
    const live=port===1,p=live?c.boilerP:c.steamBackP,tr=live?c.boilerT:c.steamBackT;
    const v0=V[side][j],v1=V[side][j+1],target=p*v0/(gamma-1),dH=target-q.U;
    let dm=dH>=0?dH/(cp*tr):q.m*(Math.pow(target/q.U,1/gamma)-1);
    q.m+=dm;q.U=target;account(a,dm,dH,live);
    const dv=v1-v0,dh=gamma/(gamma-1)*p*dv;
    const movingMass=dv>=0?p*dv/(R*tr):q.m*dv/v0;
    dm+=movingMass;q.m+=movingMass;q.U=p*v1/(gamma-1);a.work+=p*dv;
    account(a,movingMass,dh,live);
    return dm/dt;
  };
  const append=(theta,qi,qe,qir,qer)=>{
    originsSteamPose(theta,setup,pose);
    const l=ledger[0],r=ledger[1],left=gas[0],right=gas[1],volume=pose.leftVolume,vr=pose.rightVolume;
    const p=(gamma-1)*left.U/volume,pr=(gamma-1)*right.U/vr;
    const density=left.m/volume,densityR=right.m/vr;
    rows.push({theta,V:volume,P:p,T:left.U/(left.m*cv),m:left.m,U:left.U,
      Vrod:vr,Prod:pr,Trod:right.U/(right.m*cv),mrod:right.m,Urod:right.U,
      workLeft:l.work,workRight:r.work,work:l.work+r.work,
      qi,qe,qiRod:qir,qeRod:qer,
      ui:qi/(c.intakeRunnerArea*(qi>=0?c.boilerP/(R*c.boilerT):density)),
      ue:qe/(c.exhaustRunnerArea*(qe>=0?density:c.steamBackP/(R*c.steamBackT))),
      uiRod:qir/(c.intakeRunnerArea*(qir>=0?c.boilerP/(R*c.boilerT):densityR)),
      ueRod:qer/(c.exhaustRunnerArea*(qer>=0?densityR:c.steamBackP/(R*c.steamBackT))),
      intakeP:c.boilerP,exhaustP:c.steamBackP,intakeDensity:c.boilerP/(R*c.boilerT),exhaustDensity:c.steamBackP/(R*c.steamBackT),
      hi:pose.steamInlet,he:pose.steamExhaust,vi:0,ve:0,
      slide:pose.slide,steamInlet:pose.steamInlet,steamExhaust:pose.steamExhaust,
      steamInletRod:pose.steamInletRod,steamExhaustRod:pose.steamExhaustRod,
      die:pose.die,eccentricForward:pose.eccentricForward,eccentricReverse:pose.eccentricReverse??pose.eccentricForward,
      eccentricR:setup.eccentricRadius,pistonA:pose.pistonA,pistonB:setup.leftInner,
      force:g.area*p-setup.annulusArea*pr-(g.area-setup.annulusArea)*c.ambientP,
      fresh:0,residual:0,intakeResidual:0,exhaustResidual:0,burn:0,heatRelease:0,spark:false,
      massIn:l.signedIn+r.signedIn,massOut:l.signedOut+r.signedOut,admittedMass:l.massIn+r.massIn,
      pumpingWork:0,heat:0,wallHeat:0,gap:0,coils:emptyCoils,clearance:g.endClearance,
      oil:0,pin:0,bleed:0,sodiumPos:0,stemT:c.boilerT,
      releasedLeft:pose.released0??false,releasedRight:pose.released1??false});
  };
  for(let cycle=0;cycle<25;cycle++) {
    start=point();reset();peakP=0;peakT=0;
    if(record){rows=[];append(0,0,0,0,0);}
    for(let j=0;j<n;j++) {
      const leftFlux=exchange(0,j),rightFlux=exchange(1,j);
      for(let side=0;side<2;side++) {
        peakP=Math.max(peakP,(gamma-1)*gas[side].U/V[side][j+1]);
        peakT=Math.max(peakT,gas[side].U/(gas[side].m*cv));
      }
      if(record&&(j+1)%sub===0) append((j+1)*dtheta,
        ports[0][j]===1?leftFlux:0,ports[0][j]===2?-leftFlux:0,
        ports[1][j]===1?rightFlux:0,ports[1][j]===2?-rightFlux:0);
    }
    cycles++;end=point();
    massDrift=Math.max(Math.abs(end.m/start.m-1),Math.abs(end.mrod/start.mrod-1));
    pressureDrift=Math.max(Math.abs(end.P/start.P-1),Math.abs(end.Prod/start.Prod-1));
    if(record)break;
    previousStart=start;
    if(cycle>=2&&(Math.max(massDrift,pressureDrift)<2e-7||cycle===23)) {
      record=true;converged=Math.max(massDrift,pressureDrift)<2e-7;
    }
  }
  const l=ledger[0],r=ledger[1],work=l.work+r.work,Hin=l.Hin+r.Hin,Hout=l.Hout+r.Hout;
  const signedIn=l.signedIn+r.signedIn,signedOut=l.signedOut+r.signedOut;
  const deltaU=end.U+end.Urod-start.U-start.Urod;
  const admitted=l.massIn+r.massIn,exhausted=l.massOut+r.massOut,drift=Math.max(massDrift,pressureDrift);
  const warnings=[];
  if(!setup.cutoffReachable) warnings.push(setup.variant==='corliss'?'The single-eccentric releasing gear is restricted to 8–45% cut-off; actual cut-off is reported.':'The requested cut-off lies outside this reconstructed link geometry; actual cut-off is reported.');
  return {c,rows,period:2*ORIGINS_TAU,kinematics:setup,thermodynamic:true,metrics:{work,netWork:work,workLeft:l.work,workRight:r.work,
    imep:work/(2*g.stroke*(g.area+setup.annulusArea)),mep:work/(2*g.stroke*(g.area+setup.annulusArea)),
    torque:work/(2*ORIGINS_TAU),specificWork:work/admitted,admittedMass:admitted,inletMass:admitted,exhaustMass:exhausted,
    backflow:l.backflow+r.backflow,reverseExhaust:l.reverseExhaust+r.reverseExhaust,
    pmep:0,peakP,peakT,ve:0,residual:0,hotAngle:0,hotThreshold:1573.15,hotTime:0,thermalDuration:0,
    minClearance:g.endClearance,maxSeatSpeed:0,actuatorWork:0,manifoldP:c.boilerP,fraction:1,
    massDrift,pressureDrift,periodicDrift:drift,periodic:drift<.005,periodicStatus:drift<.005?'periodic':'unresolved',periodicTolerance:.005,
    endpointDrift:{mass:massDrift,pressure:pressureDrift,internalEnergy:pressureDrift},cycles,converged,solverTolerance:2e-7,
    energyResidual:deltaU-(Hin-Hout-work),massResidual:end.m+end.mrod-start.m-start.mrod-(signedIn-signedOut),
    exhaustEnergy:Hout-exhausted*cp*c.ambientT,
    cutoffActual:setup.cutoffActualLeft,cutoffActualLeft:setup.cutoffActualLeft,cutoffActualRight:setup.cutoffActualRight,
    cutoffReachable:setup.cutoffReachable,die:setup.gear,eccentricR:setup.eccentricRadius,eccentricPhase:setup.eccentricAdvance,
    warnings,cycleStart:start,previousStart,cycleEnd:end,
    energyBalance:{deltaU,enthalpyIn:Hin,enthalpyOut:Hout,heat:0,wall:0,work},
    indicatorFaces:['V/P: closed cap face','Vrod/Prod: piston-rod annulus face'],
    model:'Double-acting ideal superheated vapour; constrained mechanical valve gear; zero open-port pressure loss; no condensation or measured historical performance.'}};
}
