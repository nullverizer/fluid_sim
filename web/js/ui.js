/*
 * fluid_sim - WebGL fluid + particles live wallpaper
 * Port of haxiomic/GPU-Fluid-Experiments (GPL-3.0). See LICENSE and README.
 *
 * Settings panel (built from the config schema) and FPS counter.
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

  function fmt(s, v) {
    if (s.step >= 1) return String(Math.round(v));
    return Number(v).toFixed(s.step < 0.01 ? 3 : 2);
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

    var button = el('button', 'fs-toggle fs-ui');
    button.type = 'button';
    button.title = 'Settings (H)';
    button.setAttribute('aria-label', 'Settings');
    button.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.7 7.7 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.3 2.9a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.7 7.7 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.6 7.6 0 0 0 1.7 1L11 21h4l.3-2.9a7.6 7.6 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>';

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
    var inputs = {};

    C.SCHEMA.forEach(function (s) {
      var row = el('label', 'fs-row fs-' + s.type);
      var input;
      if (s.type === 'button') {
        input = el('button', 'fs-btn', s.label);
        input.type = 'button';
        input.addEventListener('click', function () { app.set(s.key, true); });
        row = el('div', 'fs-row fs-button');
        row.appendChild(input);
        body.appendChild(row);
        return;
      }
      var name = el('span', 'fs-label', s.label);
      var value = el('span', 'fs-value');
      if (s.type === 'select') {
        input = el('select');
        s.options.forEach(function (o) {
          var opt = el('option', null, o[1]);
          opt.value = o[0];
          input.appendChild(opt);
        });
        input.addEventListener('change', function () { app.set(s.key, input.value); });
      } else if (s.type === 'bool') {
        input = el('input');
        input.type = 'checkbox';
        input.addEventListener('change', function () { app.set(s.key, input.checked); });
      } else if (s.type === 'range') {
        input = el('input');
        input.type = 'range';
        input.min = s.min; input.max = s.max; input.step = s.step;
        input.addEventListener('input', function () { app.set(s.key, input.value); value.textContent = fmt(s, input.value); });
      } else if (s.type === 'color') {
        input = el('input');
        input.type = 'color';
        input.addEventListener('input', function () { app.set(s.key, input.value); });
      }
      row.appendChild(name);
      if (s.type === 'range') row.appendChild(value);
      row.appendChild(input);
      body.appendChild(row);
      inputs[s.key] = { input: input, value: value, schema: s };
    });

    var footer = el('div', 'fs-footer');
    var copy = el('button', 'fs-btn', 'Copy link with these settings');
    copy.type = 'button';
    copy.addEventListener('click', function () {
      var url = location.origin + location.pathname + C.toQuery(cfg);
      var done = function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy link with these settings'; }, 1500); };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { prompt('Link', url); });
      else prompt('Link', url);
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
    credit.innerHTML = 'Double-click or H to show/hide this panel.<br>Keys: R reset · S stop fluid · P particles · D dye · A idle animation.<br>' +
      'Based on <a href="https://github.com/haxiomic/GPU-Fluid-Experiments" target="_blank" rel="noopener">GPU-Fluid-Experiments</a> by haxiomic (GPL-3.0).';
    footer.appendChild(credit);
    panel.appendChild(footer);

    document.body.appendChild(button);
    document.body.appendChild(panel);

    function sync() {
      Object.keys(inputs).forEach(function (k) {
        var r = inputs[k], v = cfg[k];
        if (r.schema.type === 'bool') r.input.checked = !!v;
        else r.input.value = v;
        if (r.schema.type === 'range') r.value.textContent = fmt(r.schema, v);
      });
      if (history.replaceState) {
        try { history.replaceState(null, '', location.pathname + C.toQuery(cfg) + location.hash); } catch (e) { /* file:// etc */ }
      }
    }
    sync();
    app.onChange(sync);

    function toggle(open) {
      panel.hidden = open === undefined ? !panel.hidden : !open;
      button.classList.toggle('fs-active', !panel.hidden);
    }
    button.addEventListener('click', function () { toggle(); });
    close.addEventListener('click', function () { toggle(false); });
    window.addEventListener('keyup', function (e) {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key.toLowerCase() === 'h') toggle();
      if (e.key === 'Escape') toggle(false);
    });

    // Double-click (or double-tap) anywhere on the fluid toggles the panel.
    var lastTap = 0, closedAt = -1e9;
    window.addEventListener('pointerup', function (e) {
      if (e.target && e.target.closest && e.target.closest('.fs-ui')) return;
      var t = performance.now();
      if (t - closedAt < 500) { lastTap = 0; return; } // that click just closed the panel
      if (t - lastTap < 350) { toggle(); lastTap = 0; } else lastTap = t;
    });

    // Clicking on the fluid while the panel is open closes it.
    window.addEventListener('pointerdown', function (e) {
      if (panel.hidden || (e.target && e.target.closest && e.target.closest('.fs-ui'))) return;
      toggle(false);
      closedAt = performance.now();
    });

    // The settings button stays hidden until the pointer reaches the
    // bottom-right corner, so it never shows up while you're stirring.
    var CORNER = 96, hideTimer;
    function inCorner(e) { return e.clientX > window.innerWidth - CORNER && e.clientY > window.innerHeight - CORNER; }
    function corner(e) {
      if (inCorner(e)) {
        clearTimeout(hideTimer);
        hideTimer = null;
        button.classList.add('fs-visible');
      } else if (button.classList.contains('fs-visible') && !hideTimer) {
        hideTimer = setTimeout(function () { button.classList.remove('fs-visible'); hideTimer = null; }, 1200);
      }
    }
    window.addEventListener('pointermove', corner, { passive: true });
    window.addEventListener('pointerdown', corner, { passive: true });
  }

  FS.ui = { attach: attach };
})(window.FluidSim = window.FluidSim || {});
