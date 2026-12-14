// Exercise the delivered offline guide and renderer. No screenshot or mesh substitute.
// DECISION_CHAPTERS=2,7 limits the traversal; omit it to inspect every chapter/beat.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const file = process.env.EXHIBIT_HTML || new URL("./engine-valve-evolution.html", import.meta.url);
const html = await fs.readFile(file, "utf8");
const json = id => JSON.parse(html.match(new RegExp(`<script id="${id}"[^>]*>([\\s\\S]*?)</script>`))?.[1] || "null");
const lessons = json("decision-lessons"), plates = json("museum-plates");
assert.equal(lessons?.length, 12, "Each chapter needs its own design comparison");
const selected = process.env.DECISION_CHAPTERS
  ? process.env.DECISION_CHAPTERS.split(",").map(Number)
  : lessons.map((_, i) => i);
assert(selected.every(i => Number.isInteger(i) && lessons[i]), "Unknown comparison chapter");
const noWebGL = process.env.VERIFY_DECISIONS_NO_WEBGL === "1";
const width = Number(process.env.INSPECT_WIDTH) || 1180;
const browser = await chromium.launch({
  ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" }),
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", ...(noWebGL
    ? ["--disable-webgl"]
    : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])],
});
const failures = [], evidence = [], errors = [];
try {
  const page = await browser.newPage({ viewport: { width, height: width < 751 ? 820 : 900 }, reducedMotion: "reduce", deviceScaleFactor: 1 });
  page.on("pageerror", e => errors.push(String(e)));
  // Observe the actual stage render without changing its scene, geometry or camera.
  await page.addInitScript(() => {
    Object.defineProperty(window, "ExhibitLibraries", {
      configurable: true,
      set(libraries) {
        class WitnessRenderer extends libraries.THREE.WebGLRenderer {
          constructor(...args) {
            super(...args);
            const render = this.render;
            this.render = (scene, camera) => {
              const root = scene.children.find(o => o.name === "Mechanical assembly");
              if (root) window.__decisionWitness = { root, camera };
              return render.call(this, scene, camera);
            };
          }
        }
        Object.defineProperty(window, "ExhibitLibraries", {
          configurable: true,
          value: { ...libraries, THREE: { ...libraries.THREE, WebGLRenderer: WitnessRenderer } },
        });
      },
    });
  });
  await page.context().setOffline(true);
  await page.goto(file instanceof URL ? file.href : pathToFileURL(resolve(file)).href);
  await page.waitForFunction(() => document.body.dataset.ready === "true", undefined, { timeout: 45000 });
  const operating = () => page.locator("#operating-point").textContent().then(s => JSON.parse(s).operating);
  const settled = () => page.waitForFunction(() => document.body.dataset.pending === "false", undefined, { timeout: 45000 });
  async function chapter(i) {
    await page.locator("#open-index").click();
    await page.locator(`#index-links [data-goto="${i}"]`).click();
    await settled();
  }
  async function ready(i, step) {
    const specimen = plates.find(p => p.id === lessons[i].steps[step].plate);
    assert(specimen && specimen.chapter === i, `Chapter ${i}, beat ${step}: comparison changed chapter ownership`);
    await page.waitForFunction(({ i, step, plate }) => {
      const c = document.getElementById(`decision-card-${i}`);
      return c?.dataset.state === "ready" && c.dataset.step === String(step) &&
        document.body.dataset.pending === "false" && document.body.dataset.plate === plate;
    }, { i, step, plate: specimen.id }, { timeout: 45000 });
    return specimen;
  }
  async function inspect(i, index, angle = true) {
    const beat = lessons[i].steps[index], specimen = await ready(i, index), actual = await operating();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    assert.equal(actual.plate, specimen.config.plate, `Chapter ${i}, beat ${index}: wrong physical specimen`);
    for (const [key, want] of Object.entries(beat.settings)) {
      if (typeof want === "number") assert(Math.abs(actual[key] - want) < 1e-8 * Math.max(1, Math.abs(want)), `${specimen.id}: ${key} was not applied`);
      else assert.deepEqual(actual[key], want, `${specimen.id}: ${key} was not applied`);
    }
    if (angle) assert(Math.abs(Number(await page.locator("#scrubber").inputValue()) - beat.angle) < .51, `${specimen.id}: the recorded pose was not selected`);
    assert.equal(await page.locator(`#decision-play-${i}`).getAttribute("aria-pressed"), "false", "Reduced motion must start paused");
    const observation = await page.evaluate(({ pattern, noWebGL }) => {
      const card = document.querySelector('[data-decision-active="true"]');
      const frame = document.getElementById("stage"), box = frame.getBoundingClientRect();
      const marker = document.getElementById("decision-focus");
      if (noWebGL) return { unavailable: !window.__decisionWitness, targetHidden: !marker || marker.hidden, text: card.querySelector(".decision-target-note").textContent };
      if (!marker || marker.hidden || marker.dataset.visible !== "true") return { problem: "Focused part is missing or hidden", marker: marker?.dataset.part };
      const witness = window.__decisionWitness;
      if (!witness) return { problem: "The actual rendered assembly was not observed" };
      let part;
      witness.root.traverseVisible(o => {
        const candidate = o.userData.stagePart;
        if (candidate?.button?.dataset.decisionTarget === "true") part = candidate;
      });
      if (!part || !new RegExp(pattern, "i").test(part.name)) return { problem: "The marker does not identify a visible, pickable source part", target: part?.name };
      const projected = part.object.localToWorld(part.local.clone()).project(witness.camera);
      const x = (projected.x * .5 + .5) * frame.clientWidth, y = (-projected.y * .5 + .5) * frame.clientHeight;
      const bounds = node => { const r = node.getBoundingClientRect(); return { x: r.x - box.x, y: r.y - box.y, w: r.width, h: r.height }; };
      return {
        name: part.name, object: part.object.name, plate: witness.root.userData.plate,
        projected: { x, y, z: projected.z }, observed: { x: +marker.dataset.x, y: +marker.dataset.y, z: +marker.dataset.z },
        reticle: bounds(marker.querySelector(".decision-focus-reticle")), callout: bounds(marker.querySelector(".decision-focus-label")),
        viewport: { w: frame.clientWidth, h: frame.clientHeight }, markerName: marker.dataset.part,
        pinVisible: !part.button.hidden && getComputedStyle(part.button).opacity !== "0",
      };
    }, { pattern: beat.focus, noWebGL });
    assert(!observation.problem, `${specimen.id}, beat ${index}: ${JSON.stringify(observation)}`);
    if (noWebGL) {
      assert(observation.unavailable && observation.targetHidden, "No-WebGL mode must not pretend to show a physical target");
      assert.match(observation.text, /unavailable/i, "The guide needs an honest no-WebGL explanation");
    } else {
      assert.equal(observation.markerName, observation.name, "The callout must name the observed source part");
      assert(observation.pinVisible, `${specimen.id}: focused source part must retain its visible pickable control`);
      const { x, y, z } = observation.projected, { w, h } = observation.viewport;
      assert(x > 0 && x < w && y > 0 && y < h && z > -1 && z < 1, `${specimen.id}: actual target is outside the viewport`);
      assert(Math.abs(x - observation.observed.x) < 1 && Math.abs(y - observation.observed.y) < 1 && Math.abs(z - observation.observed.z) < .001, "Focus coordinates must follow the actual part, not echo the requested regular expression");
      for (const [name, r] of [["reticle", observation.reticle], ["callout", observation.callout]])
        assert(r.x >= -.5 && r.y >= -.5 && r.x + r.w <= w + .5 && r.y + r.h <= h + .5, `${specimen.id}: ${name} is clipped: ${JSON.stringify(r)} in ${w}×${h}`);
    }
    return { chapter: i, beat: index, specimen: specimen.id, settings: beat.settings, target: observation };
  }
  async function start(i, index = 0) {
    await chapter(i);
    await page.locator(`#decision-start-${i}`).focus();
    await page.keyboard.press("Enter");
    await ready(i, 0);
    if (index) { await page.locator(`#decision-beat-${i}-${index}`).click(); await ready(i, index); }
  }
  for (const i of selected) {
    try {
      await start(i);
      for (let j = 0; j < lessons[i].steps.length; j++) {
        if (j) await page.locator(`#decision-beat-${i}-${j}`).click();
        evidence.push(await inspect(i, j));
      }
      await page.keyboard.press("Escape");
      await settled();
      assert.equal(await page.locator(`#decision-card-${i}`).getAttribute("data-decision-active"), "false");
    } catch (error) { failures.push({ chapter: i, error: String(error) }); break; }
  }
  if (!failures.length) {
    // These are consumer-visible changes, not merely different labels in the card.
    const distinct = lessons.findIndex(l => new Set(l.steps.map(s => s.plate)).size > 1);
    assert(distinct >= 0, "A design comparison must let the reader choose different actual specimens");
    await start(distinct);
    const first = await operating(), other = lessons[distinct].steps.findIndex(s => s.plate !== lessons[distinct].steps[0].plate);
    await page.locator(`#decision-beat-${distinct}-${other}`).click();
    await ready(distinct, other);
    assert.notEqual((await operating()).plate, first.plate, "Choosing another specimen did not change the live model");
    await page.keyboard.press("Escape"); await settled();
    const pair = lessons.flatMap((l, i) => l.steps.flatMap((a, j) => l.steps.slice(j + 1).map((b, k) => ({ i, j, k: j + k + 1, a, b })))).find(p => p.a.plate === p.b.plate && Object.keys(p.b.settings).some(k => JSON.stringify(p.a.settings[k]) !== JSON.stringify(p.b.settings[k])));
    assert(pair, "A design comparison needs two operating settings of one real specimen");
    await start(pair.i, pair.j);
    const before = await operating();
    await page.locator(`#decision-beat-${pair.i}-${pair.k}`).click(); await ready(pair.i, pair.k);
    const after = await operating();
    assert.equal(before.plate, after.plate);
    assert(Object.keys(pair.b.settings).some(k => JSON.stringify(before[k]) !== JSON.stringify(after[k])), "The comparison text changed but the operating point did not");
    await page.keyboard.press("Escape"); await settled();

    const i = selected[0], end = lessons[i].steps.length - 1;
    await chapter(i);
    const saved = await operating();
    await page.locator(`#decision-start-${i}`).press("Enter"); await ready(i, 0);
    await page.locator(`#decision-beat-${i}-0`).press("End"); await ready(i, end);
    assert.equal(await page.evaluate(() => document.activeElement.id), `decision-beat-${i}-${end}`, "Keyboard beat navigation lost focus");
    await page.locator(`#decision-beat-${i}-${end}`).press("Home"); await ready(i, 0);
    const pose = +await page.locator("#scrubber").inputValue();
    await page.locator(`#decision-motion-${i}`).press("Enter");
    await page.waitForFunction(a => +document.getElementById("scrubber").value !== a, pose);
    const stepped = +await page.locator("#scrubber").inputValue();
    await inspect(i, 0, false);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(+await page.locator("#scrubber").inputValue(), stepped, "Stepping unexpectedly resumed automatic playback");
    await page.locator(`#decision-play-${i}`).press("Enter");
    await page.waitForFunction(a => +document.getElementById("scrubber").value !== a, stepped);
    await page.locator(`#decision-play-${i}`).press("Enter");
    assert.equal(await page.locator(`#decision-play-${i}`).getAttribute("aria-pressed"), "false");
    await page.locator(`#decision-play-${i}`).press("Enter");
    await ready(i, 1);
    await page.locator(`#decision-play-${i}`).press("Enter");
    assert.equal(await page.locator(`#decision-card-${i}`).getAttribute("data-step"), "1", "Resuming after a pause or step did not advance the guided comparison");
    assert.equal(await page.locator(`#decision-play-${i}`).getAttribute("aria-pressed"), "false");
    await page.keyboard.press("Escape"); await settled();
    assert.deepEqual(await operating(), saved, "Leaving the guide did not restore the regular operating point");
    assert.equal(await page.evaluate(() => document.activeElement.id), `decision-start-${i}`);

    // Same-task clicks outrun the asynchronous worker. The latest beat must win.
    await page.evaluate(({ i, end }) => {
      document.getElementById(`decision-start-${i}`).click();
      document.getElementById(`decision-beat-${i}-${end}`).click();
      document.getElementById(`decision-beat-${i}-0`).click();
    }, { i, end });
    await inspect(i, 0);
    const knob = page.locator(`#chapter-${i} [data-range]`).first();
    if (await knob.count()) {
      await knob.focus(); await page.keyboard.press("ArrowRight"); await settled();
      assert.equal(await page.locator(`#decision-card-${i}`).getAttribute("data-decision-active"), "false", "A manual bench change must leave the guide");
      if (!noWebGL) assert(await page.locator("#decision-focus").isHidden(), "Manual controls retained a stale guide target");
    } else { await page.keyboard.press("Escape"); await settled(); }
    await page.setViewportSize({ width: 360, height: 820 });
    await start(i);
    const small = await page.locator(`#decision-card-${i}`).evaluate(card => {
      const r = card.getBoundingClientRect();
      return { x: r.x, right: r.right, width: innerWidth, fits: card.scrollWidth <= card.clientWidth + 1 };
    });
    assert(small.x >= 0 && small.right <= small.width + 1 && small.fits, `Small comparison card overflows: ${JSON.stringify(small)}`);
    evidence.push(await inspect(i, 0));
    const nextChapter = (i + 1) % 12;
    await page.evaluate(({ i, end, nextChapter }) => {
      document.getElementById(`decision-beat-${i}-${end}`).click();
      document.querySelector(`#index-links [data-goto="${nextChapter}"]`).click();
    }, { i, end, nextChapter });
    await settled();
    assert.equal(await page.locator(`[data-decision-active="true"]`).count(), 0, "Leaving a chapter retained its pending comparison");
    if (!noWebGL) assert(await page.locator("#decision-focus").isHidden(), "Chapter switch retained the previous part highlight");
  }
  assert.deepEqual(errors, [], "The offline comparison produced browser errors");
} catch (error) { failures.push({ error: String(error) }); }
finally { await browser.close(); }
console.log(JSON.stringify({ chapters: selected, beats: evidence.length, width, noWebGL, evidence, failures, errors }, null, 2));
if (failures.length) process.exitCode = 1;
