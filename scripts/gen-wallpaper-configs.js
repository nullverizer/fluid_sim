#!/usr/bin/env node
/*
 * Regenerates the wallpaper-host config files from web/js/config.js:
 *   web/project.json            (Wallpaper Engine)
 *   web/LivelyInfo.json         (Lively Wallpaper)
 *   web/LivelyProperties.json   (Lively Wallpaper)
 * Run after changing the settings schema:  node scripts/gen-wallpaper-configs.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('../web/js/config.js');

const WEB = path.join(__dirname, '..', 'web');
const TITLE = 'Fluid';
const DESCRIPTION = 'GPU fluid simulation with up to a million particles. Stir it with the mouse; it animates itself when idle. ' +
  'Rebuilt from haxiomic/GPU-Fluid-Experiments (GPL-3.0).';

function weColor(hex) {
  return C.parseColor(hex).map((c) => +c.toFixed(4)).join(' ');
}

// ---- Wallpaper Engine
const weProps = {
  schemecolor: { order: 0, text: 'ui_browse_properties_scheme_color', type: 'color', value: '0.0078 0.5176 1' }
};
let order = 1;
C.SCHEMA.forEach((s) => {
  if (s.type === 'button') return;
  const key = s.key.toLowerCase();
  const base = { order: order++, text: s.label };
  if (s.type === 'select') {
    weProps[key] = Object.assign(base, { type: 'combo', value: s.default,
      options: s.options.map(([value, label]) => ({ label, value })) });
  } else if (s.type === 'bool') {
    weProps[key] = Object.assign(base, { type: 'bool', value: s.default });
  } else if (s.type === 'range') {
    const fraction = s.step < 1;
    weProps[key] = Object.assign(base, { type: 'slider', min: s.min, max: s.max, value: s.default,
      fraction, precision: fraction ? (s.step < 0.01 ? 3 : 2) : 0, step: s.step });
  } else if (s.type === 'color') {
    weProps[key] = Object.assign(base, { type: 'color', value: weColor(s.default) });
  }
});
const project = {
  title: TITLE,
  description: DESCRIPTION,
  file: 'wallpaper.html',
  preview: 'preview.jpg',
  type: 'web',
  tags: ['Abstract'],
  general: { supportsaudioprocessing: false, properties: weProps }
};

// ---- Lively
const livelyInfo = {
  AppVersion: '1.0.0.0',
  Title: TITLE,
  Thumbnail: 'thumbnail.jpg',
  Preview: 'preview.jpg',
  Desc: DESCRIPTION,
  Author: 'fluid_sim contributors, based on work by haxiomic',
  License: 'GPL-3.0',
  Contact: 'https://github.com/nullverizer/fluid_sim',
  Type: 1,
  FileName: 'wallpaper.html'
};
const livelyProps = {};
C.SCHEMA.forEach((s) => {
  if (s.type === 'select') {
    livelyProps[s.key] = { type: 'dropdown', text: s.label,
      value: s.options.findIndex(([v]) => v === s.default), items: s.options.map(([, label]) => label) };
  } else if (s.type === 'bool') {
    livelyProps[s.key] = { type: 'checkbox', text: s.label, value: s.default };
  } else if (s.type === 'range') {
    livelyProps[s.key] = { type: 'slider', text: s.label, min: s.min, max: s.max, step: s.step, value: s.default };
  } else if (s.type === 'color') {
    livelyProps[s.key] = { type: 'color', text: s.label, value: s.default.toUpperCase() };
  } else if (s.type === 'button') {
    livelyProps[s.key] = { type: 'button', text: s.label, value: s.label };
  }
});

const write = (name, obj) => {
  fs.writeFileSync(path.join(WEB, name), JSON.stringify(obj, null, 2) + '\n');
  console.log('wrote web/' + name);
};
write('project.json', project);
write('LivelyInfo.json', livelyInfo);
write('LivelyProperties.json', livelyProps);
