// Optional visual verification: npm install --no-save playwright-core, then
// node verify_ui.mjs. Set CHROME_BIN for a nonstandard Chromium executable.
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright-core"
);
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
const screenshotDir = process.env.VERIFY_SCREENSHOTS;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
async function snapshot(page, name) {
  if (screenshotDir)
    await page.screenshot({ path: join(screenshotDir, name + ".png") });
}
const browser = await chromium.launch({
  ...(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" }),
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
const html = new URL("./engine-valve-evolution.html", import.meta.url).href;
const errors = [];
const counts = {
  widths: 0,
  presets: 0,
  selectors: 0,
  charts: 0,
  checks: 0,
  specimenRecords: 0,
  kinematicPlots: 0,
};
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 1440 ? 900 : 844 },
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
    });
    let pageFailure;
    const fault = new Promise((_, reject) => {
      pageFailure = reject;
    });
    fault.catch(() => {});
    page.on("pageerror", (e) => {
      errors.push(e.stack || e.message);
      pageFailure(e);
    });
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.context().setOffline(true);
    await page.goto(html);
    await page.waitForFunction(
      () =>
        document.body.dataset.ready === "true" ||
        /error|unavailable|could not/i.test(
          document.querySelector("#scene-status").textContent,
        ),
      null,
      { timeout: 60000 },
    );
    assert.ok(
      await page.locator("#scene-status").isHidden(),
      await page.locator("#scene-status").textContent(),
    );
    const chapters = await page
      .locator("#chapters")
      .evaluate((e) => JSON.parse(e.textContent));
    const museum = await page
      .locator("#museum-plates")
      .evaluate((el) => JSON.parse(el.textContent));
    const visited = new Set();
    async function record(plate) {
      assert.equal(
        await page.locator("body").getAttribute("data-plate"),
        plate.id,
      );
      const el = page.locator("#record-" + plate.chapter);
      assert.equal(await el.locator(":scope > b").innerText(), plate.title);
      assert.ok((await el.locator(".archive-links a").count()) > 0);
      visited.add(plate.id);
    }
    const stage = page.locator("#stage canvas");
    async function scrubTo(deg) {
      const slider = page.locator("#scrubber"),
        box = await slider.boundingBox();
      await slider.click({
        position: { x: 8 + ((box.width - 16) * deg) / 720, y: box.height / 2 },
      });
    }
    await scrubTo(87);
    const inspect = async () => {
      const info = await stage.evaluate((e) => {
        const r = e.getBoundingClientRect(),
          gl = e.getContext("webgl2");
        return {
          r: [r.width, r.height],
          ratio: e.width / e.height,
          ok:
            gl !== null && !gl.isContextLost() && gl.getError() === gl.NO_ERROR,
          contexts: document.querySelectorAll("#stage canvas").length,
          overflow: document.documentElement.scrollWidth > innerWidth + 1,
        };
      });
      assert.ok(info.ok, JSON.stringify(info));
      assert.equal(info.contexts, 1);
      assert.ok(
        info.r[0] >= 300 && info.r[1] >= 95,
        `Collapsed viewport: ${info.r}`,
      );
      assert.ok(
        Math.abs(info.ratio / (info.r[0] / info.r[1]) - 1) < 0.025,
        `Distorted viewport: ${JSON.stringify(info)}`,
      );
      assert.ok(!info.overflow, "Page scrolls sideways");
      counts.checks++;
    };
    await inspect();
    await snapshot(page, `home-${width}`);
    const pin = page.locator(".stage-pin:visible").first();
    await pin.focus();
    await pin.press("Enter");
    await page.waitForFunction(
      () =>
        !document.querySelector("#part-tip").hidden &&
        document.querySelector("#part-tip span").textContent.length > 12,
    );
    await pin.press("Escape");
    counts.widths++;
    async function jump(i) {
      await page.locator("#open-index").click();
      await page.locator(`#index-links [data-goto="${i}"]`).click();
      await page.waitForFunction(
        (n) =>
          Number(
            document.querySelector('#index-links [aria-current="true"]').dataset
              .goto,
          ) === n,
        i,
      );
    }
    async function settled(prev) {
      await Promise.race([
        fault,
        page.waitForFunction(
          (n) =>
            document.body.dataset.model !== n &&
            document.querySelector("#scene-status").hidden,
          prev,
          { timeout: 60000 },
        ),
      ]);
    }
    for (let i = 0; i < chapters.length; i++) {
      if (i) await jump(i);
      for (let j = 0; j < chapters[i].presets.length; j++) {
        let prev = await page.locator("body").getAttribute("data-model");
        await page.locator(`[data-ch="${i}"][data-preset="${j}"]`).click();
        await settled(prev);
        assert.equal(
          await page.locator("body").getAttribute("data-kind"),
          chapters[i].presets[j].c.kind,
        );
        await inspect();
        await record(
          museum.find((e) => e.config.plate === chapters[i].presets[j].c.plate),
        );
        counts.presets++;
      }
      if (width === 1440) {
        for (const [k, values] of i === 4
          ? [["spring", ["dual", "desmo", "pneumatic"]]]
          : i === 9
            ? [["multi", ["late", "partial", "double"]]]
            : []) {
          for (const val of values) {
            const prev = await page.locator("body").getAttribute("data-model");
            await page
              .locator(`[data-option="${k}"][data-i="${i}"]`)
              .selectOption(val);
            await settled(prev);
            counts.selectors++;
            await inspect();
          }
        }
      }
      if (i === 10) {
        await page.locator("#engineering").click();
        await page.waitForFunction(() =>
          document
            .querySelector("#graph-condition")
            .textContent.includes("Cylinder 1 · resting"),
        );
        await page.locator("#close-graphs").click();
      }
      for (const plate of museum.filter(
        (e) => e.chapter === i && !visited.has(e.id),
      )) {
        const prev = await page.locator("body").getAttribute("data-model");
        await page
          .locator(`#chapter-${i} [data-specimen]`)
          .selectOption(plate.id);
        await settled(prev);
        await record(plate);
        await inspect();
        if (plate.kinematicsOnly) {
          await page.locator("#engineering").click();
          assert.equal(await page.locator(".plot:visible canvas").count(), 2);
          assert.doesNotMatch(
            await page.locator(".sample-line").innerText(),
            /NaN|Infinity| Pa/,
          );
          await page.locator("#close-graphs").click();
          counts.kinematicPlots++;
        }
      }
      if (i === 1 || i === 7 || i === 10 || i === 11) {
        await scrubTo(92);
        await snapshot(page, `mech-${i}-${width}`);
      }
    }
    assert.equal(visited.size, museum.length);
    counts.specimenRecords += visited.size;
    if (width === 1440) {
      const knobs = page.locator('[data-controls="11"]');
      await knobs.locator('[data-range="open"]').press("Home");
      await knobs.locator('[data-range="duration"]').press("End");
      await knobs.locator('[data-range="lift"]').press("End");
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-note="11"]')
            .textContent.includes("COLLISION") &&
          document.querySelector("#scene-status").hidden,
      );
      const previous = await page.locator("body").getAttribute("data-model");
      await page.locator('[data-ch="11"][data-preset="1"]').click();
      await settled(previous);
      assert.doesNotMatch(
        await knobs.locator(".live-note").innerText(),
        /COLLISION/,
      );
      counts.collisionAlerts = 1;
    }
    await page.locator("#camera").selectOption("Top Valves");
    await page.locator("#pin-toggle").click();
    await page.locator("#pin-toggle").click();
    await page.locator("#camera").selectOption("Reset Orbit");
    await scrubTo(400);
    await page.waitForFunction(
      () => document.querySelector("#cycle-name").textContent === "Power",
    );
    await page.locator("#engineering").click();
    await page.waitForFunction(
      () =>
        !document.querySelector("#graph-panel").hidden &&
        document.querySelector(".plot canvas").width > 60,
    );
    await snapshot(page, `graphs-${width}`);
    assert.equal(await page.locator(".plot:visible canvas").count(), 3);
    counts.charts += 3;
    await page.locator(".plot-focus").click();
    assert.equal(
      await page.locator(".plot-focus").getAttribute("aria-pressed"),
      "true",
    );
    await page.locator("#graph-settings > summary").click();
    const previousSetting = await page
      .locator("body")
      .getAttribute("data-model");
    await page.locator("#graph-preset").selectOption("0");
    await settled(previousSetting);
    await page.locator("#graph-settings > summary").click();
    await page.locator("#close-graphs").click();
    await jump(12);
    await page.locator("#underhood > summary").click();
    assert.match(
      await page.locator("#proof-report .proof-flag").innerText(),
      /\d+ PASS \/ 0 FAIL/,
    );
    await jump(0);
    await page.locator('[data-term="piston"]').click();
    assert.ok(await page.locator("#term-dialog").isVisible());
    await page.locator("#term-close").click();
    await page.locator("#tour").click();
    await page.waitForFunction(
      () =>
        document.querySelector("#status-text").textContent ===
        "GUIDED DISCOVERY",
    );
    await page.locator("#play").click();
    await page.locator("#speed").selectOption("0.2");
    assert.equal(await page.locator("#play").getAttribute("aria-label"), "Play mechanism", "A speed change must preserve a deliberate pause");
    await page.close();
  }
  // Do not infer the animated changeover from the reduced-motion preset checks.
  const live = await browser.newPage({
    viewport: { width: 980, height: 700 },
    reducedMotion: "no-preference",
  });
  live.on("pageerror", (e) => errors.push(e.message));
  live.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await live.context().setOffline(true);
  await live.goto(html);
  await live.waitForFunction(() => document.body.dataset.ready === 'true');
  await live.locator('#tour').click();
  await live.waitForFunction(() => document.querySelector('#status-text').textContent === 'GUIDED DISCOVERY');
  await live.locator("#open-index").click();
  await live.locator('#index-links [data-goto="7"]').click();
  await live.waitForFunction(
    () =>
      document.body.dataset.kind === "vtec" &&
      document.querySelector("#scene-status").hidden,
  );
  await live.locator('[data-ch="7"][data-preset="1"]').click();
  await live.waitForFunction(() => document.querySelector('#scrubber').dataset.domain === 'transient');
  const replay=live.locator('#scrubber');
  await replay.press('Home');assert.equal(Number(await replay.inputValue()),0);
  await live.locator('#step-size').selectOption('1');await live.locator('#step-forward').click();
  const ms=Number(await replay.inputValue());assert(ms>0&&ms<1,'One crank degree advances engine milliseconds, not a whole cycle');
  await live.locator('#step-back').click();assert.equal(Number(await replay.inputValue()),0);
  await replay.press('End');assert(await live.locator('#step-forward').isDisabled());
  assert.match(await live.locator('#play').getAttribute('aria-label'),/Replay/);
  await live.locator('#exit-replay').click();assert.equal(await replay.getAttribute('data-domain'),'cycle');
  assert.equal(await live.locator('#play').getAttribute('aria-label'),'Play mechanism');
  counts.hydraulicReplays = 1;
  await live.close();
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, offline: true, errors, ...counts }));
} catch (e) {
  console.error(JSON.stringify({ errors, counts }));
  throw e;
} finally {
  await browser.close();
}
