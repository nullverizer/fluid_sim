/*
 * fluid_sim - WebGL fluid + particles live wallpaper
 * Port of haxiomic/GPU-Fluid-Experiments (GPL-3.0). See LICENSE and README.
 *
 * Settings schema. This one list drives the URL parameters, the in-page
 * settings panel, and (via scripts/gen-wallpaper-configs.js) the Wallpaper
 * Engine project.json and Lively LivelyProperties.json files.
 */
(function (root) {
  'use strict';

  var QUALITY_PRESETS = {
    ultralow:  { particles: 1 << 14, fluidScale: 1 / 6, iterations: 12 },
    low:       { particles: 1 << 16, fluidScale: 1 / 5, iterations: 14 },
    medium:    { particles: 1 << 18, fluidScale: 1 / 4, iterations: 18 },
    high:      { particles: 1 << 20, fluidScale: 1 / 4, iterations: 20 },
    ultrahigh: { particles: 1 << 20, fluidScale: 1 / 2, iterations: 30 }
  };
  var QUALITY_ORDER = ['ultrahigh', 'high', 'medium', 'low', 'ultralow'];

  // type: select | bool | range | color | button
  // host: false keeps a setting out of the wallpaper-host property lists.
  var SCHEMA = [
    { key: 'quality', label: 'Quality', type: 'select', default: 'ultrahigh',
      options: [['auto', 'Auto'], ['ultralow', 'Ultra low'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultrahigh', 'Ultra high']] },
    { key: 'iterations', label: 'Solver iterations (0 = quality default)', type: 'range', min: 0, max: 50, step: 1, default: 0 },
    { key: 'showParticles', label: 'Show particles', type: 'bool', default: true },
    { key: 'showDye', label: 'Show dye', type: 'bool', default: true },
    { key: 'interaction', label: 'Mouse', type: 'select', default: 'drag',
      options: [['hover', 'Stir on move'], ['drag', 'Stir on click-drag'], ['none', 'Ignore mouse']] },
    { key: 'autopilot', label: 'Animate when idle', type: 'bool', default: false },
    { key: 'idleDelay', label: 'Idle delay (seconds)', type: 'range', min: 0, max: 60, step: 1, default: 3 },
    { key: 'autopilotCount', label: 'Idle stirrers', type: 'range', min: 1, max: 4, step: 1, default: 2 },
    { key: 'autopilotSpeed', label: 'Idle stir speed', type: 'range', min: 0.2, max: 3, step: 0.05, default: 1 },
    { key: 'dyeSlow', label: 'Dye colour (slow)', type: 'color', default: '#6600fa' },
    { key: 'dyeFast', label: 'Dye colour (fast)', type: 'color', default: '#0284ff' },
    { key: 'particleSlow', label: 'Particle colour (slow)', type: 'color', default: '#ff00dd' },
    { key: 'particleFast', label: 'Particle colour (fast)', type: 'color', default: '#037aff' },
    { key: 'background', label: 'Background', type: 'color', default: '#000000' },
    { key: 'dyeBrightness', label: 'Dye brightness', type: 'range', min: 0, max: 3, step: 0.05, default: 1 },
    { key: 'particleBrightness', label: 'Particle brightness', type: 'range', min: 0, max: 3, step: 0.05, default: 1 },
    { key: 'dyeFade', label: 'Dye fade speed', type: 'range', min: 0.1, max: 3, step: 0.05, default: 1 },
    { key: 'splatSize', label: 'Stir size', type: 'range', min: 0.25, max: 4, step: 0.05, default: 1 },
    { key: 'pointSize', label: 'Particle size (px)', type: 'range', min: 1, max: 4, step: 1, default: 1 },
    { key: 'respawn', label: 'Particle refresh rate', type: 'range', min: 0, max: 0.1, step: 0.005, default: 0.01 },
    { key: 'maxFps', label: 'FPS limit (0 = none)', type: 'range', min: 0, max: 144, step: 1, default: 0 },
    { key: 'menuButton', label: 'Show menu button (⌄)', type: 'bool', default: true },
    { key: 'resetParticles', label: 'Reset particles', type: 'button' },
    { key: 'clearFluid', label: 'Stop fluid', type: 'button' }
  ];

  // URL-only extras (not shown in the panel or wallpaper hosts).
  var EXTRA_DEFAULTS = {
    particles: 0,       // explicit particle count, overrides quality preset
    fluidScale: 0,      // explicit fluid grid scale (e.g. 0.25), overrides preset
    dpr: 1,             // canvas pixel ratio: a number, or "device"
    minFps: 22,         // auto quality steps down below this average
    ui: true,           // show the settings button
    stats: false        // show an FPS counter
  };

  function defaults() {
    var d = {};
    SCHEMA.forEach(function (s) { if (s.type !== 'button') d[s.key] = s.default; });
    Object.keys(EXTRA_DEFAULTS).forEach(function (k) { d[k] = EXTRA_DEFAULTS[k]; });
    return d;
  }

  function findSchema(key) {
    var lk = String(key).toLowerCase();
    for (var i = 0; i < SCHEMA.length; i++) if (SCHEMA[i].key.toLowerCase() === lk) return SCHEMA[i];
    return null;
  }

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  // Accepts "#rgb", "#rrggbb", "rrggbb", "r g b" (0-1 floats, Wallpaper Engine) or [r,g,b].
  function parseColor(v) {
    if (Array.isArray(v)) return v.slice(0, 3).map(Number);
    var s = String(v).trim();
    if (/^[\d.]+\s+[\d.]+\s+[\d.]+$/.test(s)) return s.split(/\s+/).map(function (x) { return clamp(parseFloat(x), 0, 1); });
    s = s.replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) {
      return [0, 2, 4].map(function (i) { return parseInt(s.substr(i, 2), 16) / 255; });
    }
    return null;
  }

  function toHex(rgb) {
    return '#' + rgb.map(function (c) {
      var h = Math.round(clamp(c, 0, 1) * 255).toString(16);
      return h.length < 2 ? '0' + h : h;
    }).join('');
  }

  function parseBool(v) {
    if (typeof v === 'boolean') return v;
    var s = String(v).toLowerCase();
    return !(s === '0' || s === 'false' || s === 'off' || s === 'no');
  }

  // Coerces a raw value for `key`. Returns undefined if it is not usable.
  function coerce(key, raw) {
    var s = findSchema(key);
    if (s) {
      switch (s.type) {
        case 'bool': return parseBool(raw);
        case 'range': {
          var n = parseFloat(raw);
          return isFinite(n) ? clamp(n, s.min, s.max) : undefined;
        }
        case 'color': {
          var c = parseColor(raw);
          return c ? toHex(c) : undefined;
        }
        case 'select': {
          var str = String(raw).toLowerCase();
          for (var i = 0; i < s.options.length; i++) {
            if (s.options[i][0] === str) return s.options[i][0];
          }
          // Lively dropdowns send an index
          var idx = parseInt(raw, 10);
          if (String(idx) === String(raw).trim() && s.options[idx]) return s.options[idx][0];
          return undefined;
        }
      }
      return undefined;
    }
    var ek = Object.keys(EXTRA_DEFAULTS).filter(function (k) { return k.toLowerCase() === String(key).toLowerCase(); })[0];
    if (!ek) return undefined;
    if (typeof EXTRA_DEFAULTS[ek] === 'boolean') return parseBool(raw);
    if (ek === 'dpr' && String(raw).toLowerCase() === 'device') return 'device';
    var num = parseFloat(raw);
    return isFinite(num) ? num : undefined;
  }

  function canonicalKey(key) {
    var s = findSchema(key);
    if (s) return s.key;
    var lk = String(key).toLowerCase();
    if (lk === 'q') return 'quality'; // the original used ?q=
    return Object.keys(EXTRA_DEFAULTS).filter(function (k) { return k.toLowerCase() === lk; })[0];
  }

  function fromQuery(search, base) {
    var cfg = base || defaults();
    var params = new URLSearchParams(search || '');
    params.forEach(function (value, key) {
      var k = canonicalKey(key);
      if (!k) return;
      var v = coerce(k, value);
      if (v !== undefined) cfg[k] = v;
    });
    return cfg;
  }

  // Builds a query string with only the settings that differ from the defaults.
  function toQuery(cfg) {
    var d = defaults();
    var params = new URLSearchParams();
    Object.keys(cfg).forEach(function (k) {
      if (!(k in d) || cfg[k] === d[k]) return;
      var v = cfg[k];
      if (typeof v === 'string' && v.charAt(0) === '#') v = v.slice(1);
      params.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
    });
    var s = params.toString();
    return s ? '?' + s : '';
  }

  var api = {
    SCHEMA: SCHEMA,
    QUALITY_PRESETS: QUALITY_PRESETS,
    QUALITY_ORDER: QUALITY_ORDER,
    EXTRA_DEFAULTS: EXTRA_DEFAULTS,
    defaults: defaults,
    findSchema: findSchema,
    canonicalKey: canonicalKey,
    coerce: coerce,
    parseColor: parseColor,
    toHex: toHex,
    fromQuery: fromQuery,
    toQuery: toQuery
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.FluidSim = root.FluidSim || {}).config = api;
})(typeof window !== 'undefined' ? window : this);
