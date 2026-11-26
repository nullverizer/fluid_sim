/*
 * fluid_sim - WebGL fluid + particles live wallpaper
 * Port of haxiomic/GPU-Fluid-Experiments (GPL-3.0). See LICENSE and README.
 *
 * App: render loop, mouse/touch input, idle autopilot, auto quality, and the
 * Wallpaper Engine / Lively property hooks.
 */
(function (FS) {
  'use strict';

  var C = FS.config;
  var MAX = FS.MAX_POINTERS;
  var USER_SLOTS = 2;           // slots 0-1: mouse / touches
  var AUTO_SLOT0 = USER_SLOTS;  // slots 2..: idle autopilot
  var CELL_SIZE = 32;

  // Colour scales that reproduce the original look from the hex defaults.
  var DYE_SLOW_SCALE = 0.1, DYE_FAST_SCALE = 3.3333;
  var PARTICLE_SLOW_SCALE = 0.1347, PARTICLE_FAST_SCALE = 1.0;
  var BASE_DYE_DECAY = [0.9797, 0.9494, 0.9696];

  function scale(rgb, s) { return [rgb[0] * s, rgb[1] * s, rgb[2] * s]; }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function now() { return performance.now() / 1000; }

  // ------------------------------------------------------------ autopilot

  // A virtual "finger" that draws curved strokes across the screen, sometimes
  // lifting off and landing somewhere else.
  function Agent() {
    this.x = rand(-0.8, 0.8); this.y = rand(-0.8, 0.8);
    this.lastX = this.x; this.lastY = this.y;
    this.strength = 0;
    this.pause = rand(0, 1.5);
    this.lifted = true;
    this.t = 1;
  }
  Agent.prototype.newStroke = function (jump) {
    if (jump) {
      this.x = rand(-0.85, 0.85); this.y = rand(-0.85, 0.85);
      this.lastX = this.x; this.lastY = this.y;
    }
    var tx, ty, len;
    do {
      tx = rand(-0.85, 0.85); ty = rand(-0.85, 0.85);
      len = Math.hypot(tx - this.x, ty - this.y);
    } while (len < 0.4);
    var mx = (this.x + tx) / 2, my = (this.y + ty) / 2;
    var nx = -(ty - this.y) / len, ny = (tx - this.x) / len;
    var bend = rand(-0.6, 0.6) * len;
    this.from = [this.x, this.y];
    this.ctrl = [clamp(mx + nx * bend, -1, 1), clamp(my + ny * bend, -1, 1)];
    this.to = [tx, ty];
    this.dur = len / rand(1.5, 6);
    this.t = 0;
    this.lifted = false;
  };
  Agent.prototype.update = function (dt, speed, enabled) {
    this.lastX = this.x; this.lastY = this.y;
    if (!enabled) {
      this.strength = Math.max(0, this.strength - dt * 4);
      if (this.strength === 0) { this.lifted = true; this.pause = rand(0.1, 0.8); this.t = 1; }
      else this._advance(dt, speed);
      return;
    }
    if (this.lifted) {
      this.strength = 0;
      this.pause -= dt * speed;
      if (this.pause <= 0) this.newStroke(true);
      return;
    }
    this.strength = Math.min(1, this.strength + dt * 6);
    this._advance(dt, speed);
    if (this.t >= 1) {
      if (Math.random() < 0.3) { this.lifted = true; this.strength = 0; this.pause = rand(0.2, 1.6); }
      else this.newStroke(false);
    }
  };
  Agent.prototype._advance = function (dt, speed) {
    if (!this.from || this.t >= 1) return;
    this.t = Math.min(1, this.t + dt * speed / this.dur);
    var t = this.t, e = t * t * t * (t * (t * 6 - 15) + 10); // smootherstep
    var a = 1 - e;
    this.x = a * a * this.from[0] + 2 * a * e * this.ctrl[0] + e * e * this.to[0];
    this.y = a * a * this.from[1] + 2 * a * e * this.ctrl[1] + e * e * this.to[1];
  };

  // ------------------------------------------------------------ app

  function App(canvas, cfg) {
    this.canvas = canvas;
    this.cfg = cfg;
    this.listeners = [];
    this.pointerData = new Float32Array(MAX * 4);
    this.pointerStrength = new Float32Array(MAX);
    this.users = [];
    for (var i = 0; i < USER_SLOTS; i++) this.users.push({ id: null, x: 0, y: 0, lastX: 0, lastY: 0, down: false, moved: -1, active: false });
    this.agents = [];
    for (var j = AUTO_SLOT0; j < MAX; j++) this.agents.push(new Agent());
    this.lastUserInput = -Infinity;
    this.lastFrame = 0;
    this.lastRender = 0;
    this.autoLevel = 'medium';
    this.fpsSamples = [];
    this.monitorStart = now() + 4;
    this.fps = 0;
    this.startTime = now();
  }

  App.prototype.init = function () {
    var ctx = FS.gl.createContext(this.canvas);
    if (!ctx) return false;
    this.ctx = ctx;
    var gl = this.gl = ctx.gl;
    this.quad = FS.gl.createQuad(gl);
    this.display = new FS.gl.Program(gl, FS.shaders.PLANE_VERT, FS.shaders.DISPLAY_FRAG);
    this._resizeCanvas();
    var q = this._quality();
    this.fluid = new FS.Fluid(ctx, this.quad, this.cssW * q.fluidScale, this.cssH * q.fluidScale, CELL_SIZE);
    this.particles = new FS.Particles(ctx, this.quad, q.particles);
    this.apply();
    this._bindInput();
    var self = this;
    window.addEventListener('resize', function () { self._scheduleResize(); });
    document.addEventListener('visibilitychange', function () { self.monitorStart = now() + 3; self.fpsSamples = []; });
    this.canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
    this.canvas.addEventListener('webglcontextrestored', function () { location.reload(); });
    requestAnimationFrame(function loop(ts) { requestAnimationFrame(loop); self._frame(ts); });
    return true;
  };

  App.prototype._quality = function () {
    var cfg = this.cfg;
    var name = cfg.quality === 'auto' ? this.autoLevel : cfg.quality;
    var p = C.QUALITY_PRESETS[name] || C.QUALITY_PRESETS.medium;
    return {
      name: name,
      particles: cfg.particles > 0 ? cfg.particles : p.particles,
      fluidScale: cfg.fluidScale > 0 ? cfg.fluidScale : p.fluidScale,
      iterations: cfg.iterations > 0 ? cfg.iterations : p.iterations
    };
  };

  // Pushes the current config into the simulation. Safe to call any time.
  App.prototype.apply = function () {
    var cfg = this.cfg, f = this.fluid, p = this.particles;
    if (!f) return;
    var q = this._quality();
    this.quality = q;
    f.solverIterations = q.iterations;
    f.resize(Math.round(this.cssW * q.fluidScale), Math.round(this.cssH * q.fluidScale));
    p.setCount(q.particles);
    p.flowScaleX = f.simToClipSpaceX(1);
    p.flowScaleY = f.simToClipSpaceY(1);
    p.respawnRate = cfg.respawn;
    f.forceRadius = 0.015 * cfg.splatSize;
    f.dyeRadius = 0.025 * cfg.splatSize;
    f.dyeDecay = BASE_DYE_DECAY.map(function (d) { return Math.pow(d, cfg.dyeFade); });
    f.dyeSlow = scale(C.parseColor(cfg.dyeSlow), DYE_SLOW_SCALE);
    f.dyeFast = scale(C.parseColor(cfg.dyeFast), DYE_FAST_SCALE);
    var pf = C.parseColor(cfg.particleFast);
    this.particleStyle = {
      pointSize: cfg.pointSize,
      speedScale: 4.0,
      slow: scale(C.parseColor(cfg.particleSlow), PARTICLE_SLOW_SCALE * cfg.particleBrightness),
      fast: scale(pf, PARTICLE_FAST_SCALE * cfg.particleBrightness),
      highlight: scale([pf[0] * 0.4 + 0.6, pf[1] * 0.4 + 0.6, pf[2] * 0.4 + 0.6], 0.1 * cfg.particleBrightness)
    };
    this.background = C.parseColor(cfg.background);
    this.listeners.forEach(function (fn) { fn(); });
  };

  // Sets one setting from any source (URL, panel, wallpaper host).
  // fromHost: the value came from Wallpaper Engine / Lively.
  App.prototype.set = function (key, raw, fromHost) {
    var k = C.canonicalKey(key);
    if (k === 'resetParticles') { this.particles.reset(); return; }
    if (k === 'clearFluid') { this.fluid.clear(); return; }
    if (!k) return;
    var v = C.coerce(k, raw);
    if (v === undefined || this.cfg[k] === v) return;
    // Wallpaper hosts send every property when the wallpaper loads. Values
    // still at their default shouldn't undo what was saved from the on-screen menu.
    if (fromHost && now() - this.startTime < 3 && v === C.defaults()[k]) return;
    this.cfg[k] = v;
    if (k === 'quality' || k === 'dpr') { this.monitorStart = now() + 4; this.fpsSamples = []; }
    if (k === 'dpr') this._resizeCanvas();
    this.apply();
  };

  App.prototype._resizeCanvas = function () {
    var cssW = Math.max(1, window.innerWidth), cssH = Math.max(1, window.innerHeight);
    var ratio = this.cfg.dpr === 'device' ? Math.min(window.devicePixelRatio || 1, 2) : clamp(+this.cfg.dpr || 1, 0.25, 2);
    this.cssW = cssW; this.cssH = cssH;
    this.canvas.width = Math.round(cssW * ratio);
    this.canvas.height = Math.round(cssH * ratio);
  };

  App.prototype._scheduleResize = function () {
    var self = this;
    this._resizeCanvas();
    clearTimeout(this._resizeTimer);
    this._resizeTimer = setTimeout(function () {
      var oldAspect = self.fluid.aspectRatio;
      self.apply();
      if (Math.abs(self.fluid.aspectRatio - oldAspect) > 1e-3) self.particles.reset();
    }, 150);
  };

  // ------------------------------------------------------------ input

  App.prototype._toClip = function (e) {
    return [(e.clientX / this.cssW) * 2 - 1, ((this.cssH - e.clientY) / this.cssH) * 2 - 1];
  };

  App.prototype._slotFor = function (e, create) {
    var id = e.pointerType === 'mouse' ? 'mouse' : e.pointerId;
    for (var i = 0; i < USER_SLOTS; i++) if (this.users[i].id === id) return this.users[i];
    if (!create) return null;
    if (id === 'mouse') { this.users[0].id = id; return this.users[0]; }
    for (var j = 0; j < USER_SLOTS; j++) if (this.users[j].id === null || !this.users[j].active) { this.users[j].id = id; return this.users[j]; }
    return null;
  };

  App.prototype._bindInput = function () {
    var self = this;
    function place(u, e, fresh) {
      var c = self._toClip(e);
      var t = now();
      if (fresh || t - u.moved > 0.25) { u.lastX = c[0]; u.lastY = c[1]; }
      u.x = c[0]; u.y = c[1];
      u.moved = t;
      u.active = true;
      self.lastUserInput = t;
    }
    function isUi(e) { return e.target && e.target.closest && e.target.closest('.fs-ui'); }
    window.addEventListener('pointermove', function (e) {
      if (isUi(e)) return;
      var u = self._slotFor(e, true);
      if (u) place(u, e, false);
    }, { passive: true });
    window.addEventListener('pointerdown', function (e) {
      if (isUi(e)) return;
      var u = self._slotFor(e, true);
      if (!u) return;
      place(u, e, true);
      u.down = true;
    });
    function up(e) {
      var u = self._slotFor(e, false);
      if (!u) return;
      u.down = false;
      if (e.pointerType !== 'mouse') { u.active = false; u.id = null; }
    }
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    document.addEventListener('mouseleave', function () { self.users[0].active = false; });
    window.addEventListener('keyup', function (e) {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      switch (e.key.toLowerCase()) {
        case 'r': self.particles.reset(); self.fluid.clear(); break;
        case 'p': self.set('showParticles', !self.cfg.showParticles); break;
        case 'd': self.set('showDye', !self.cfg.showDye); break;
        case 's': self.fluid.clear(); break;
        case 'a': self.set('autopilot', !self.cfg.autopilot); break;
      }
    });
  };

  App.prototype._updatePointers = function (dt) {
    var cfg = this.cfg, t = now(), d = this.pointerData, s = this.pointerStrength;
    for (var i = 0; i < USER_SLOTS; i++) {
      var u = this.users[i], k = i * 4;
      var st = 0;
      if (u.active && cfg.interaction !== 'none') {
        if (u.down) st = 1;
        else if (cfg.interaction === 'hover' && t - u.moved < 0.12) st = 1;
      }
      d[k] = u.x; d[k + 1] = u.y; d[k + 2] = u.lastX; d[k + 3] = u.lastY;
      s[i] = st;
      u.lastX = u.x; u.lastY = u.y;
    }
    var idle = cfg.autopilot && (t - this.lastUserInput >= cfg.idleDelay || cfg.interaction === 'none');
    for (var j = 0; j < this.agents.length; j++) {
      var a = this.agents[j], slot = AUTO_SLOT0 + j, o = slot * 4;
      a.update(dt, cfg.autopilotSpeed, idle && j < cfg.autopilotCount);
      d[o] = a.x; d[o + 1] = a.y; d[o + 2] = a.lastX; d[o + 3] = a.lastY;
      s[slot] = a.strength;
    }
  };

  // ------------------------------------------------------------ frame

  App.prototype._frame = function (ts) {
    var cfg = this.cfg;
    if (cfg.maxFps > 0 && this.lastRender && ts - this.lastRender < 1000 / cfg.maxFps - 2) return;
    var dt = this.lastFrame ? (ts - this.lastFrame) / 1000 : 1 / 60;
    this.lastFrame = ts;
    this.lastRender = ts;
    this._monitor(dt);
    dt = clamp(dt, 1 / 240, 1 / 20);

    var gl = this.gl;
    this._updatePointers(dt);
    this.fluid.step(dt, this.pointerData, this.pointerStrength);
    if (cfg.showParticles) this.particles.step(dt, this.fluid.velocity.read.texture);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    var bg = this.background;
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (cfg.showParticles) this.particles.render(this.particleStyle);
    if (cfg.showDye) {
      FS.gl.bindAttrib(gl, this.quad);
      this.display.use().f1('brightness', cfg.dyeBrightness).tex('tex', this.fluid.dye.read.texture);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
  };

  // Steps quality down if the average frame rate stays too low (quality=auto only).
  App.prototype._monitor = function (dt) {
    var t = now();
    this.fpsSamples.push(dt);
    if (this.fpsSamples.length > 120) this.fpsSamples.shift();
    var sum = 0;
    for (var i = 0; i < this.fpsSamples.length; i++) sum += this.fpsSamples[i];
    this.fps = this.fpsSamples.length / sum;
    if (this.cfg.quality !== 'auto' || document.hidden || t < this.monitorStart || this.fpsSamples.length < 90) return;
    if (this.fps < this.cfg.minFps) {
      var idx = C.QUALITY_ORDER.indexOf(this.autoLevel);
      if (idx < C.QUALITY_ORDER.length - 1) {
        idx = Math.min(C.QUALITY_ORDER.length - 1, idx + (this.fps < this.cfg.minFps * 0.6 ? 2 : 1));
        this.autoLevel = C.QUALITY_ORDER[idx];
        console.info('[fluid_sim] average ' + this.fps.toFixed(1) + ' fps, lowering quality to ' + this.autoLevel);
        this.apply();
      }
      this.monitorStart = t + 3;
      this.fpsSamples = [];
    }
  };

  App.prototype.onChange = function (fn) { this.listeners.push(fn); };

  // ------------------------------------------------------------ boot

  function showError(msg) {
    var el = document.createElement('div');
    el.className = 'fs-error';
    el.textContent = msg;
    document.body.appendChild(el);
  }

  var STORAGE_KEY = 'fluid_sim.settings';
  // Only menu settings are stored; URL-only extras (ui, stats, dpr...) are not.
  function loadSaved() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveSettings(cfg) {
    var d = C.defaults(), out = {};
    C.SCHEMA.forEach(function (s) { if (s.type !== 'button' && cfg[s.key] !== d[s.key]) out[s.key] = cfg[s.key]; });
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(out)); } catch (e) { /* storage blocked */ }
  }

  FS.start = function (overrides) {
    var cfg = C.defaults();
    if (overrides) Object.keys(overrides).forEach(function (k) { cfg[k] = overrides[k]; });
    var saved = loadSaved();
    Object.keys(saved).forEach(function (k) {
      var v = C.coerce(k, saved[k]);
      if (v !== undefined) cfg[C.canonicalKey(k)] = v;
    });
    C.fromQuery(location.search, cfg);

    var canvas = document.getElementById('fluid');
    var app = new App(canvas, cfg);
    var ok = false;
    try { ok = app.init(); } catch (err) { console.error(err); }
    if (!ok) {
      showError('This needs WebGL with floating-point textures, which this browser or GPU does not provide.');
      return null;
    }
    FS.app = app;

    // Wallpaper Engine (web wallpaper) user properties.
    window.wallpaperPropertyListener = {
      applyUserProperties: function (props) {
        Object.keys(props).forEach(function (k) {
          if (props[k] && 'value' in props[k]) app.set(k, props[k].value, true);
        });
      }
    };
    // Lively Wallpaper customisation.
    window.livelyPropertyListener = function (name, val) { app.set(name, val, true); };

    // Remember settings changed in the on-screen menu (per browser / wallpaper host).
    var saveTimer;
    app.onChange(function () {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () { saveSettings(cfg); }, 300);
    });

    if (FS.ui) FS.ui.attach(app);
    return app;
  };
})(window.FluidSim = window.FluidSim || {});
