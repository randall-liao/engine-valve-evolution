# Engine Valve Evolution

[Open the interactive 3D exhibit](https://randall-liao.github.io/engine-valve-evolution/). Follow engine valves from the steam cut-off lever to camless actuation. Scrub the engine cycle, change an actuator, and compare the valve motion with the simulated pressure and lift curves.

**Try it:** open Chapter 8, choose **Open valve-control bench**, then select **Prius 1NZ-FXE**. Move intake timing later and watch both ends of the lift curve shift without changing its duration. The factory-reference presets distinguish documented settings from reconstructed bench conditions.

**Offline:** download [`engine-valve-evolution.html`](https://github.com/randall-liao/engine-valve-evolution/raw/refs/heads/main/engine-valve-evolution.html) and open it in a WebGL-capable browser. The renderer, physics, and story are embedded; no server or build is required.

## Verification

Run `node verify_sim.mjs` for the numerical checks, or `node verify_sim.mjs --section source` to confirm that the embedded solver matches [`physics.mjs`](./physics.mjs). The optional `verify_ui.mjs` checks the exhibit in Chromium using `playwright-core`. The models are educational reconstructions, not factory calibration or safety data.

## Pull requests and hosting

Every PR triggers Gitleaks on the commits it introduces, including content deleted by a later commit. The scanner uses the base branch’s workflow and does not check out or execute PR code. The `security/gitleaks` status must pass before merging into `main`. GitHub secret scanning and push protection also check supported credential formats. If you expose a real credential, revoke it; deleting it from the latest file does not make it safe.

After a push to `main` passes the secret scan and embedded-source checks, GitHub Pages publishes the exhibit as `index.html`. The site does not publish test scripts or working files.

Story reference: New Mind, [*The Real Bottleneck in Every Engine*](https://www.youtube.com/watch?v=U-w8uEBRgHc). Mechanism-specific sources are linked inside the exhibit.
