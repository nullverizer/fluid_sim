# fluid_sim

A real-time GPU fluid simulation with up to a million particles, made to run in a browser tab or as a live desktop wallpaper. Click and drag to stir it. It can optionally stir itself when you leave it alone.

![Screenshot](docs/screenshot.jpg)

This is a rebuild of [haxiomic/GPU-Fluid-Experiments](https://github.com/haxiomic/GPU-Fluid-Experiments) by George Corney ([@haxiomic](https://github.com/haxiomic)). The original was written in Haxe with the Lime framework. That toolchain no longer builds, and the hosted demo pulled in Google Analytics and other third-party scripts. This version is plain JavaScript and WebGL with no build step and no external requests, so you can host it anywhere or run it straight from disk.

## What changed from the original

- **No toolchain.** Five small script files, loaded with plain `<script>` tags, so it also works from `file://` inside wallpaper apps.
- **Same simulation.** The solver (semi-Lagrangian advection, Jacobi pressure solve, free-slip walls), the particle step, the quality presets and the default colours are ported from the original shaders.
- **Wallpaper features.** An optional idle autopilot that draws strokes on its own (off by default), an optional "stir on mouse move" mode for desktops where click-dragging is awkward, Wallpaper Engine and Lively settings, an FPS cap, and a slow particle refresh so the particles don't clump after hours of running.
- **Frame-rate independent.** Fading and damping are scaled by frame time, so it looks the same at 30, 60 or 144 fps. Long frames (a tab returning from the background) are clamped so the fluid can't blow up.
- **WebGL 2 first,** with a WebGL 1 fallback. It uses half-float textures for the fluid and full float only where precision matters (particle positions).
- **Settings everywhere.** One settings list drives URL parameters, the on-screen menu, and the Wallpaper Engine and Lively property lists.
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
| `index.html` | The website entry point. |
| `wallpaper.html` | The entry point the Wallpaper Engine and Lively packages use. It behaves the same as `index.html`. |

Both pages have the on-screen [settings menu](#settings-menu).

## Use it as a wallpaper

Ready-made zips are attached to each [GitHub release](https://github.com/nullverizer/fluid_sim/releases) (push a `v*` tag to make one), or build them locally with `./scripts/package.sh`.

### Wallpaper Engine (Windows)

1. In Wallpaper Engine, open the **Wallpaper Editor** > **Create Wallpaper** and pick `web/wallpaper.html` (or unzip `fluid-wallpaper-engine.zip` into `steamapps/common/wallpaper_engine/projects/myprojects/`).
2. The included `project.json` gives you all the settings (quality, colours, idle animation, and so on) in Wallpaper Engine's properties panel.
3. For mouse stirring and the on-screen menu, turn on **Settings > General > Mouse input** in Wallpaper Engine (it's usually on by default). By default you click and drag on the desktop to stir; set **Mouse** to "Stir on move" if you'd rather it react to plain mouse movement.
4. To change settings from the desktop, click the faint **⌄** chevron in the top-right corner of the screen. Wallpaper Engine doesn't pass the keyboard through to wallpapers, so the `H` shortcut won't work there, but the chevron and double-click do.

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
The on-screen settings menu has a **Copy link with these settings** button that builds this for you.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `quality` (or `q`) | `ultrahigh` | `auto`, `ultralow`, `low`, `medium`, `high`, `ultrahigh`. Auto starts at medium and steps down if the frame rate stays below `minFps`. If ultra high is too slow on your GPU, try `high` or `auto`. |
| `iterations` | `0` | Pressure solver iterations, 1 to 50. 0 uses the quality preset. |
| `showParticles`, `showDye` | `1` | Show or hide each layer. |
| `interaction` | `drag` | `drag` stirs only while a button is held (the original behaviour), `hover` stirs whenever the mouse moves, `none` ignores the mouse. |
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
| `menuButton` | `1` | Show the faint ⌄ menu chevron. With it off, open the menu with a double-click or `H`. |
| `ui` | `1` | Set to `0` to remove the on-screen menu entirely. |
| `stats` | `0` | Show an FPS and grid-size readout. |

Keyboard (when the page has focus): `R` reset, `S` stop the fluid, `P` particles on/off, `D` dye on/off, `A` idle animation on/off, `H` settings menu.

### Settings menu

A faint **⌄** chevron sits in the top-right corner (top-right so the Windows taskbar never covers it). To open the menu:

- click the **⌄** chevron, or
- **double-click** (or double-tap) anywhere on the fluid, or
- press **`H`** (not in Wallpaper Engine, which doesn't pass keys through).

Close it with the **×**, a click anywhere on the fluid, the chevron again, or **`Esc`**.

The menu uses only buttons, checkboxes and sliders, with hue, saturation and brightness sliders for colours, so it works inside wallpaper hosts that can't open dropdowns or colour pickers. Changes made in the menu are saved in that browser or wallpaper host and come back after a restart. Settings you've changed in Wallpaper Engine's or Lively's own property panel take priority over saved menu settings. **Restore defaults** clears the saved settings. Turn off **Show menu button** to hide the chevron; double-click still opens the menu, and the setting is also in Wallpaper Engine's and Lively's property lists so you can bring the chevron back from there.

## Project layout

```
web/                      the whole site (serve this folder)
  index.html              website entry point
  wallpaper.html          entry point for wallpaper apps
  js/config.js            settings list, URL parsing
  js/gl.js                WebGL context, float formats, programs, render targets
  js/sim.js               fluid solver and particle shaders
  js/app.js               render loop, input, autopilot, auto quality, wallpaper hooks
  js/ui.js                on-screen settings menu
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
