# fluid_sim

A real-time GPU fluid simulation with up to a million particles, made to run in a browser tab or as a live desktop wallpaper. Move the mouse to stir it. It can optionally stir itself when you leave it alone.

![Screenshot](docs/screenshot.jpg)

This is a rebuild of [haxiomic/GPU-Fluid-Experiments](https://github.com/haxiomic/GPU-Fluid-Experiments) by George Corney ([@haxiomic](https://github.com/haxiomic)). The original was written in Haxe with the Lime framework. That toolchain no longer builds, and the hosted demo pulled in Google Analytics and other third-party scripts. This version is plain JavaScript and WebGL with no build step and no external requests, so you can host it anywhere or run it straight from disk.

## What changed from the original

- **No toolchain.** Five small script files, loaded with plain `<script>` tags, so it also works from `file://` inside wallpaper apps.
- **Same simulation.** The solver (semi-Lagrangian advection, Jacobi pressure solve, free-slip walls), the particle step, the quality presets and the default colours are ported from the original shaders.
- **Wallpaper features.** An optional idle autopilot that draws strokes on its own (off by default), a "stir on mouse move" mode (you can't click-drag on most desktops), Wallpaper Engine and Lively settings, an FPS cap, and a slow particle refresh so the particles don't clump after hours of running.
- **Frame-rate independent.** Fading and damping are scaled by frame time, so it looks the same at 30, 60 or 144 fps. Long frames (a tab returning from the background) are clamped so the fluid can't blow up.
- **WebGL 2 first,** with a WebGL 1 fallback. It uses half-float textures for the fluid and full float only where precision matters (particle positions).
- **Settings everywhere.** One settings list drives URL parameters, the in-page panel, and the Wallpaper Engine and Lively property lists.
- **Removed:** analytics, social links, the iOS redirect and the dat.GUI dependency.

## Run it

Any static web server works. The site is the `web/` folder.

**Docker** (image built by CI on every push to `main`):

```sh
docker run -d --name fluid -p 8080:8080 --restart unless-stopped ghcr.io/nullverizer/fluid_sim:latest
```

Or build it yourself:

```sh
docker compose up -d --build     # http://localhost:8080
```

The container is unprivileged nginx on port 8080, with a `/healthz` endpoint. If the GHCR package is private, either make it public under the repo's Packages settings or `docker login ghcr.io` first.

**Without Docker:**

```sh
cd web && python3 -m http.server 8080
# or: npx serve web
```

**GitHub Pages:** enable Pages with "GitHub Actions" as the source (Settings > Pages), then run the "GitHub Pages" workflow from the Actions tab.

There are two entry pages:

| Page | Use |
| --- | --- |
| `index.html` | Website mode, with a settings panel (see [Settings panel](#settings-panel)). |
| `wallpaper.html` | Wallpaper mode. No settings panel. Use this one in wallpaper apps, and change settings there or with URL parameters. |

## Use it as a wallpaper

Ready-made zips are attached to each [GitHub release](https://github.com/nullverizer/fluid_sim/releases) (push a `v*` tag to make one), or build them locally with `./scripts/package.sh`.

### Wallpaper Engine (Windows)

1. In Wallpaper Engine, open the **Wallpaper Editor** > **Create Wallpaper** and pick `web/wallpaper.html` (or unzip `fluid-wallpaper-engine.zip` into `steamapps/common/wallpaper_engine/projects/myprojects/`).
2. The included `project.json` gives you all the settings (quality, colours, idle animation, and so on) in Wallpaper Engine's properties panel.
3. For mouse stirring, turn on **Settings > General > Mouse input** in Wallpaper Engine (it's usually on by default).

### Lively Wallpaper (Windows, free)

Drag `fluid-lively.zip` into Lively, or use **Add wallpaper** and pick the zip. The settings appear under **Customise**. Turn on **Settings > Wallpaper > Wallpaper input: Mouse** for stirring.

You can also point Lively at a URL (**Add wallpaper > Enter URL**) if you host it yourself, for example `http://your-server:8080/wallpaper.html?quality=high`.

### Linux and macOS

Any tool that can show a web page as the desktop background will work. Point it at your hosted `wallpaper.html` URL or the local file.

- **KDE Plasma:** a web-page wallpaper plugin from the KDE Store, or [wallpaper-engine-kde-plugin](https://github.com/catsout/wallpaper-engine-kde-plugin) with the Wallpaper Engine package (web support in that plugin is partial, so results vary).
- **macOS:** [Plash](https://github.com/sindresorhus/Plash) shows a URL as the wallpaper.

## Settings

Every setting can be set as a URL parameter, for example
`wallpaper.html?quality=high&dyeFast=ff3a00&particleFast=ffaa00&autopilotCount=3`.
The settings panel on `index.html` has a **Copy link with these settings** button that builds this for you.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `quality` (or `q`) | `ultrahigh` | `auto`, `ultralow`, `low`, `medium`, `high`, `ultrahigh`. Auto starts at medium and steps down if the frame rate stays below `minFps`. If ultra high is too slow on your GPU, try `high` or `auto`. |
| `iterations` | `0` | Pressure solver iterations, 1 to 50. 0 uses the quality preset. |
| `showParticles`, `showDye` | `1` | Show or hide each layer. |
| `interaction` | `hover` | `hover` stirs whenever the mouse moves, `drag` only while a button is held (the original behaviour), `none` ignores the mouse. |
| `autopilot` | `0` | Animate on its own when there's no input. |
| `idleDelay` | `3` | Seconds without input before the autopilot takes over. 0 means it always runs. |
| `autopilotCount` | `2` | Number of invisible stirrers, 1 to 4. |
| `autopilotSpeed` | `1` | Stirrer speed multiplier. |
| `dyeSlow`, `dyeFast` | `6600fa`, `0284ff` | Dye colour for slow and fast strokes (hex, `#` optional). |
| `particleSlow`, `particleFast` | `ff00dd`, `037aff` | Particle colour for slow and fast particles. |
| `background` | `000000` | Background colour. |
| `dyeBrightness`, `particleBrightness` | `1` | Brightness multipliers, 0 to 3. |
| `dyeFade` | `1` | How quickly the dye fades. Higher is faster. |
| `splatSize` | `1` | Size of each stir. |
| `pointSize` | `1` | Particle size in pixels. |
| `respawn` | `0.01` | Fraction of particles re-seeded per second. Keeps long-running wallpapers even. 0 turns it off. |
| `maxFps` | `0` | Frame-rate cap. 0 means no cap. Useful to save power on a self-hosted display. |
| `particles` | | Exact particle count, overriding the quality preset. |
| `fluidScale` | | Fluid grid size relative to the window (for example `0.25`), overriding the preset. |
| `dpr` | `1` | Canvas pixel ratio. `device` renders at the screen's native density (sharper, slower). |
| `minFps` | `22` | Auto quality steps down below this average. |
| `ui` | `1` on index, `0` on wallpaper | Enable the settings panel. |
| `stats` | `0` | Show an FPS and grid-size readout. |

Keyboard (when the page has focus): `R` reset, `S` stop the fluid, `P` particles on/off, `D` dye on/off, `A` idle animation on/off, `H` settings panel.

### Settings panel

On `index.html` the panel is hidden and nothing is drawn over the fluid. To open it:

- **Double-click** (or double-tap) anywhere on the fluid, or
- press **`H`**, or
- move the pointer into the **bottom-right corner**, where a small gear button appears, and click it.

Close it with a click anywhere on the fluid, **`Esc`**, **`H`**, the **×** button, or another double-click. Add `?ui=0` to the URL to turn the panel off completely.

## Project layout

```
web/                      the whole site (serve this folder)
  index.html              website mode
  wallpaper.html          wallpaper mode
  js/config.js            settings list, URL parsing
  js/gl.js                WebGL context, float formats, programs, render targets
  js/sim.js               fluid solver and particle shaders
  js/app.js               render loop, input, autopilot, auto quality, wallpaper hooks
  js/ui.js                settings panel
  project.json            Wallpaper Engine project (generated)
  LivelyInfo.json         Lively metadata (generated)
  LivelyProperties.json   Lively settings (generated)
scripts/
  gen-wallpaper-configs.js  regenerates the three JSON files from js/config.js
  package.sh                builds the wallpaper zips into dist/
Dockerfile, nginx.conf, docker-compose.yml
```

If you add or change a setting in `web/js/config.js`, run `node scripts/gen-wallpaper-configs.js` to update the Wallpaper Engine and Lively files.

## Requirements

WebGL with renderable floating-point textures, which every desktop browser and Chromium-based wallpaper host from the last several years supports. Integrated GPUs are fine at `medium` or below. `ultrahigh` wants a discrete GPU.

## License and credits

GPL-3.0, the same license as the original. See [LICENSE](LICENSE).

The simulation design, shaders and look come from [GPU-Fluid-Experiments](https://github.com/haxiomic/GPU-Fluid-Experiments) by George Corney (haxiomic), itself based on GPU Gems chapter 38, "Fast Fluid Dynamics Simulation on the GPU". This repository is a JavaScript port with wallpaper and self-hosting additions.
