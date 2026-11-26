/*
 * fluid_sim - WebGL fluid + particles live wallpaper
 * Port of haxiomic/GPU-Fluid-Experiments (GPL-3.0). See LICENSE and README.
 *
 * On-screen settings menu (built from the config schema) and FPS counter.
 *
 * The menu only uses buttons, checkboxes and sliders. Wallpaper hosts such as
 * Wallpaper Engine forward mouse clicks but not the keyboard, and their
 * embedded browsers often can't open native <select> or colour-picker popups.
 */
(function (FS) {
  'use strict';

  var C = FS.config;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function fmt(step, v) {
    if (step >= 1) return String(Math.round(v));
    return Number(v).toFixed(step < 0.01 ? 3 : 2);
  }

  function isUi(e) { return e.target && e.target.closest && e.target.closest('.fs-ui'); }

  // ---- colour helpers (HSV, all 0-1)
  function rgbToHsv(rgb) {
    var r = rgb[0], g = rgb[1], b = rgb[2];
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6; if (h < 0) h += 1;
    }
    return [h, max ? d / max : 0, max];
  }
  function hsvToRgb(h, s, v) {
    var i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    switch (((i % 6) + 6) % 6) {
      case 0: return [v, t, p];
      case 1: return [q, v, p];
      case 2: return [p, v, t];
      case 3: return [p, q, v];
      case 4: return [t, p, v];
      default: return [v, p, q];
    }
  }

  function slider(min, max, step, onInput) {
    var input = el('input');
    input.type = 'range';
    input.min = min; input.max = max; input.step = step;
    input.addEventListener('input', function () { onInput(parseFloat(input.value)); });
    return input;
  }

  function attach(app) {
    var cfg = app.cfg;

    if (cfg.stats) {
      var stats = el('div', 'fs-stats fs-ui');
      document.body.appendChild(stats);
      setInterval(function () {
        stats.textContent = app.fps.toFixed(0) + ' fps · ' + app.quality.name + ' · ' +
          app.particles.count.toLocaleString() + ' particles · ' + app.fluid.width + '×' + app.fluid.height + ' grid';
      }, 500);
    }

    if (!cfg.ui) return;

    // Faint, always-visible chevron in the top-right corner (away from the
    // Windows taskbar). One click opens the menu.
    var button = el('button', 'fs-toggle fs-ui');
    button.type = 'button';
    button.title = 'Settings';
    button.setAttribute('aria-label', 'Settings');
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6"/></svg>';

    var panel = el('div', 'fs-panel fs-ui');
    panel.hidden = true;
    var head = el('div', 'fs-head');
    head.appendChild(el('strong', null, 'Fluid settings'));
    var close = el('button', 'fs-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    head.appendChild(close);
    panel.appendChild(head);

    var body = el('div', 'fs-body');
    panel.appendChild(body);
    var rows = {};

    C.SCHEMA.forEach(function (s) {
      if (s.type === 'button') {
        var b = el('button', 'fs-btn', s.label);
        b.type = 'button';
        b.addEventListener('click', function () { app.set(s.key, true); });
        var br = el('div', 'fs-row fs-button');
        br.appendChild(b);
        body.appendChild(br);
        return;
      }

      var row = el('div', 'fs-row fs-' + s.type);
      var name = el('span', 'fs-label', s.label);
      row.appendChild(name);
      var r = { schema: s };

      if (s.type === 'select') {
        var group = el('div', 'fs-seg');
        r.buttons = {};
        s.options.forEach(function (o) {
          var ob = el('button', 'fs-seg-btn', o[1]);
          ob.type = 'button';
          ob.addEventListener('click', function () { app.set(s.key, o[0]); });
          group.appendChild(ob);
          r.buttons[o[0]] = ob;
        });
        row.appendChild(group);
      } else if (s.type === 'bool') {
        var lab = el('label', 'fs-check');
        var cb = el('input');
        cb.type = 'checkbox';
        cb.addEventListener('change', function () { app.set(s.key, cb.checked); });
        lab.appendChild(cb);
        row.insertBefore(lab, name);
        lab.appendChild(name);
        r.input = cb;
      } else if (s.type === 'range') {
        r.value = el('span', 'fs-value');
        row.appendChild(r.value);
        r.input = slider(s.min, s.max, s.step, function (v) { app.set(s.key, v); r.value.textContent = fmt(s.step, v); });
        row.appendChild(r.input);
      } else if (s.type === 'color') {
        // Swatch that expands into hue / saturation / brightness sliders.
        var sw = el('button', 'fs-swatch');
        sw.type = 'button';
        sw.setAttribute('aria-label', 'Edit ' + s.label);
        row.appendChild(sw);
        var picker = el('div', 'fs-picker');
        picker.hidden = true;
        var hsv = [0, 0, 0];
        function push() { app.set(s.key, C.toHex(hsvToRgb(hsv[0], hsv[1], hsv[2]))); }
        var hs = slider(0, 1, 0.002, function (v) { hsv[0] = v; push(); });
        var ss = slider(0, 1, 0.01, function (v) { hsv[1] = v; push(); });
        var vs = slider(0, 1, 0.01, function (v) { hsv[2] = v; push(); });
        hs.className = 'fs-hue';
        [['Hue', hs], ['Saturation', ss], ['Brightness', vs]].forEach(function (p) {
          var line = el('label', 'fs-pick-line');
          line.appendChild(el('span', null, p[0]));
          line.appendChild(p[1]);
          picker.appendChild(line);
        });
        sw.addEventListener('click', function () { picker.hidden = !picker.hidden; row.classList.toggle('fs-open', !picker.hidden); });
        row.appendChild(picker);
        r.swatch = sw;
        r.setColor = function (hex) {
          sw.style.background = hex;
          // Keep the hue when the colour goes grey/black so the slider doesn't jump.
          var n = rgbToHsv(C.parseColor(hex));
          if (C.toHex(hsvToRgb(hsv[0], hsv[1], hsv[2])) !== hex) {
            if (n[1] === 0 || n[2] === 0) n[0] = hsv[0];
            if (n[2] === 0) n[1] = hsv[1];
            hsv = n;
          }
          hs.value = hsv[0]; ss.value = hsv[1]; vs.value = hsv[2];
          ss.style.background = 'linear-gradient(to right, ' + C.toHex(hsvToRgb(hsv[0], 0, Math.max(hsv[2], 0.3))) + ', ' + C.toHex(hsvToRgb(hsv[0], 1, Math.max(hsv[2], 0.3))) + ')';
          vs.style.background = 'linear-gradient(to right, #000, ' + C.toHex(hsvToRgb(hsv[0], hsv[1], 1)) + ')';
        };
      }
      body.appendChild(row);
      rows[s.key] = r;
    });

    var footer = el('div', 'fs-footer');
    var copy = el('button', 'fs-btn', 'Copy link with these settings');
    copy.type = 'button';
    copy.addEventListener('click', function () {
      var url = location.origin + location.pathname + C.toQuery(cfg);
      var label = copy.textContent;
      var done = function (msg) { copy.textContent = msg; setTimeout(function () { copy.textContent = label; }, 1500); };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { done('Copied'); }, function () { done('Copy failed'); });
      else done('Copy not available here');
    });
    var defaultsBtn = el('button', 'fs-btn', 'Restore defaults');
    defaultsBtn.type = 'button';
    defaultsBtn.addEventListener('click', function () {
      var d = C.defaults();
      C.SCHEMA.forEach(function (s) { if (s.type !== 'button') app.set(s.key, d[s.key]); });
    });
    footer.appendChild(copy);
    footer.appendChild(defaultsBtn);
    var credit = el('p', 'fs-credit');
    credit.innerHTML = 'Open with the ⌄ button, a double-click, or H. Close with ×, a click on the fluid, or Esc.<br>' +
      'Keys: R reset · S stop fluid · P particles · D dye · A idle animation.<br>' +
      'Based on <a href="https://github.com/haxiomic/GPU-Fluid-Experiments" target="_blank" rel="noopener">GPU-Fluid-Experiments</a> by haxiomic (GPL-3.0).';
    footer.appendChild(credit);
    panel.appendChild(footer);

    document.body.appendChild(button);
    document.body.appendChild(panel);

    function sync() {
      Object.keys(rows).forEach(function (k) {
        var r = rows[k], v = cfg[k], s = r.schema;
        if (s.type === 'bool') r.input.checked = !!v;
        else if (s.type === 'range') {
          if (document.activeElement !== r.input) r.input.value = v;
          r.value.textContent = fmt(s.step, v);
        } else if (s.type === 'select') {
          Object.keys(r.buttons).forEach(function (o) { r.buttons[o].classList.toggle('fs-on', o === v); });
        } else if (s.type === 'color') r.setColor(v);
      });
      button.hidden = !cfg.menuButton;
      if (history.replaceState && location.protocol !== 'file:') {
        try { history.replaceState(null, '', location.pathname + C.toQuery(cfg) + location.hash); } catch (e) { /* ignore */ }
      }
    }
    sync();
    app.onChange(sync);

    function toggle(open) {
      panel.hidden = open === undefined ? !panel.hidden : !open;
      button.classList.toggle('fs-active', !panel.hidden);
      button.setAttribute('aria-expanded', String(!panel.hidden));
    }
    button.addEventListener('click', function () { toggle(); });
    close.addEventListener('click', function () { toggle(false); });
    window.addEventListener('keyup', function (e) {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key.toLowerCase() === 'h') toggle();
      if (e.key === 'Escape') toggle(false);
    });

    // Double-click (or double-tap) anywhere on the fluid toggles the menu.
    // Only quick, still presses count as taps, so the end of a drag never
    // combines with a following click into a "double-click".
    var down = null, lastTap = null, closedAt = -1e9;
    window.addEventListener('pointerup', function (e) {
      if (isUi(e)) return;
      var t = performance.now();
      var d = down; down = null;
      if (t - closedAt < 500) { lastTap = null; return; } // that click just closed the menu
      var isTap = d && t - d.t < 300 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8;
      if (!isTap) { lastTap = null; return; }
      if (lastTap && t - lastTap.t < 400 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24) {
        toggle();
        lastTap = null;
      } else {
        lastTap = { t: t, x: e.clientX, y: e.clientY };
      }
    });
    window.addEventListener('pointerdown', function (e) {
      if (isUi(e)) return;
      down = { t: performance.now(), x: e.clientX, y: e.clientY };
      // Clicking on the fluid while the menu is open closes it.
      if (!panel.hidden) { toggle(false); closedAt = down.t; }
    });
  }

  FS.ui = { attach: attach };
})(window.FluidSim = window.FluidSim || {});
