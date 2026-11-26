/*
 * fluid_sim - WebGL fluid + particles live wallpaper
 * Port of haxiomic/GPU-Fluid-Experiments (GPL-3.0). See LICENSE and README.
 *
 * The GPU fluid solver (semi-Lagrangian advection, Jacobi pressure solve,
 * free-slip walls) and the particle system that rides on it. The shader maths
 * follows the original Haxe version closely.
 */
(function (FS) {
  'use strict';

  var MAX_POINTERS = 6;

  // ---------------------------------------------------------------- shaders

  var TEXEL_SPACE_VERT = [
    'attribute vec2 vertexPosition;',
    'uniform float aspectRatio;',
    'varying vec2 texelCoord;',
    'varying vec2 p;', // simulation space: clip space with aspect kept, height fixed at 2
    'void main(){',
    '  texelCoord = vertexPosition;',
    '  vec2 clipSpace = 2.0 * texelCoord - 1.0;',
    '  p = vec2(clipSpace.x * aspectRatio, clipSpace.y);',
    '  gl_Position = vec4(clipSpace, 0.0, 1.0);',
    '}'
  ].join('\n');

  var FLUID_BASE = [
    'uniform vec2 invresolution;',
    'uniform float aspectRatio;',
    'varying vec2 texelCoord;',
    'varying vec2 p;',
    'vec2 clipToSimSpace(vec2 c){ return vec2(c.x * aspectRatio, c.y); }',
    'vec2 simToTexelSpace(vec2 s){ return vec2(s.x / aspectRatio + 1.0, s.y + 1.0) * 0.5; }',
    // pure Neumann boundary: zero pressure gradient across walls
    'float samplePressure(sampler2D pressure, vec2 coord){',
    '  vec2 off = vec2(0.0);',
    '  if(coord.x < 0.0) off.x = 1.0; else if(coord.x > 1.0) off.x = -1.0;',
    '  if(coord.y < 0.0) off.y = 1.0; else if(coord.y > 1.0) off.y = -1.0;',
    '  return texture2D(pressure, coord + off * invresolution).x;',
    '}',
    // free-slip boundary: no flow through walls
    'vec2 sampleVelocity(sampler2D velocity, vec2 coord){',
    '  vec2 off = vec2(0.0); vec2 mul = vec2(1.0);',
    '  if(coord.x < 0.0){ off.x = 1.0; mul.x = -1.0; } else if(coord.x > 1.0){ off.x = -1.0; mul.x = -1.0; }',
    '  if(coord.y < 0.0){ off.y = 1.0; mul.y = -1.0; } else if(coord.y > 1.0){ off.y = -1.0; mul.y = -1.0; }',
    '  return mul * texture2D(velocity, coord + off * invresolution).xy;',
    '}',
    'float distanceToSegment(vec2 a, vec2 b, vec2 q, out float fp){',
    '  vec2 d = q - a; vec2 x = b - a;',
    '  fp = 0.0;',
    '  float lx = length(x);',
    '  if(lx <= 0.0001) return length(d);',
    '  float projection = dot(d, x / lx);',
    '  fp = projection / lx;',
    '  if(projection < 0.0) return length(d);',
    '  else if(projection > lx) return length(q - b);',
    '  return sqrt(abs(dot(d, d) - projection * projection));',
    '}',
    ''
  ].join('\n');

  var ADVECT_FRAG = FLUID_BASE + [
    'uniform sampler2D velocity;',
    'uniform sampler2D target;',
    'uniform float dt;',
    'uniform float rdx;',
    'void main(){',
    '  vec2 tracedPos = p - dt * rdx * texture2D(velocity, texelCoord).xy;',
    '  tracedPos = simToTexelSpace(tracedPos) / invresolution;',
    '  vec4 st;',
    '  st.xy = floor(tracedPos - 0.5) + 0.5;',
    '  st.zw = st.xy + 1.0;',
    '  vec2 t = tracedPos - st.xy;',
    '  st *= invresolution.xyxy;',
    '  vec4 a = texture2D(target, st.xy);',
    '  vec4 b = texture2D(target, st.zy);',
    '  vec4 c = texture2D(target, st.xw);',
    '  vec4 d = texture2D(target, st.zw);',
    '  gl_FragColor = mix(mix(a, b, t.x), mix(c, d, t.x), t.y);',
    '}'
  ].join('\n');

  var DIVERGENCE_FRAG = FLUID_BASE + [
    'uniform sampler2D velocity;',
    'uniform float halfrdx;',
    'void main(){',
    '  vec2 L = sampleVelocity(velocity, texelCoord - vec2(invresolution.x, 0.0));',
    '  vec2 R = sampleVelocity(velocity, texelCoord + vec2(invresolution.x, 0.0));',
    '  vec2 B = sampleVelocity(velocity, texelCoord - vec2(0.0, invresolution.y));',
    '  vec2 T = sampleVelocity(velocity, texelCoord + vec2(0.0, invresolution.y));',
    '  gl_FragColor = vec4(halfrdx * ((R.x - L.x) + (T.y - B.y)), 0.0, 0.0, 1.0);',
    '}'
  ].join('\n');

  var PRESSURE_FRAG = FLUID_BASE + [
    'uniform sampler2D pressure;',
    'uniform sampler2D divergence;',
    'uniform float alpha;',
    'void main(){',
    '  float L = samplePressure(pressure, texelCoord - vec2(invresolution.x, 0.0));',
    '  float R = samplePressure(pressure, texelCoord + vec2(invresolution.x, 0.0));',
    '  float B = samplePressure(pressure, texelCoord - vec2(0.0, invresolution.y));',
    '  float T = samplePressure(pressure, texelCoord + vec2(0.0, invresolution.y));',
    '  float bC = texture2D(divergence, texelCoord).x;',
    '  gl_FragColor = vec4((L + R + B + T + alpha * bC) * 0.25, 0.0, 0.0, 1.0);',
    '}'
  ].join('\n');

  var GRADIENT_FRAG = FLUID_BASE + [
    'uniform sampler2D pressure;',
    'uniform sampler2D velocity;',
    'uniform float halfrdx;',
    'void main(){',
    '  float L = samplePressure(pressure, texelCoord - vec2(invresolution.x, 0.0));',
    '  float R = samplePressure(pressure, texelCoord + vec2(invresolution.x, 0.0));',
    '  float B = samplePressure(pressure, texelCoord - vec2(0.0, invresolution.y));',
    '  float T = samplePressure(pressure, texelCoord + vec2(0.0, invresolution.y));',
    '  vec2 v = texture2D(velocity, texelCoord).xy;',
    '  gl_FragColor = vec4(v - halfrdx * vec2(R - L, T - B), 0.0, 1.0);',
    '}'
  ].join('\n');

  // pointers[i].xy = current position (clip space), .zw = previous position.
  var POINTER_UNIFORMS = [
    'uniform vec4 pointers[MAX_POINTERS];',
    'uniform float pointerStrength[MAX_POINTERS];',
    'uniform float dt;',
    'uniform float dx;',
    ''
  ].join('\n');

  var FORCE_FRAG = FLUID_BASE + POINTER_UNIFORMS + [
    'uniform sampler2D velocity;',
    'uniform float velocityDecay;',
    'uniform float forceRadius;',
    'void main(){',
    '  vec2 v = texture2D(velocity, texelCoord).xy * velocityDecay;',
    '  for(int i = 0; i < MAX_POINTERS; i++){',
    '    float s = pointerStrength[i];',
    '    if(s > 0.0){',
    '      vec2 mouse = clipToSimSpace(pointers[i].xy);',
    '      vec2 lastMouse = clipToSimSpace(pointers[i].zw);',
    '      vec2 mouseVelocity = (mouse - lastMouse) / dt;',
    '      float fp;',
    '      float l = distanceToSegment(mouse, lastMouse, p, fp);',
    '      float pf = 1.0 - clamp(fp, 0.0, 1.0) * 0.6;',
    '      float m = exp(-l / forceRadius) * pf * pf * s;',
    '      v += (mouseVelocity * dx - v) * m;',
    '    }',
    '  }',
    '  gl_FragColor = vec4(v, 0.0, 1.0);',
    '}'
  ].join('\n');

  var DYE_FRAG = FLUID_BASE + POINTER_UNIFORMS + [
    'uniform sampler2D dye;',
    'uniform vec3 dyeDecay;',
    'uniform vec3 dyeSlow;',
    'uniform vec3 dyeFast;',
    'uniform vec3 dyeHighlight;',
    'uniform float dyeRadius;',
    'void main(){',
    '  vec3 color = texture2D(dye, texelCoord).rgb * dyeDecay;',
    '  for(int i = 0; i < MAX_POINTERS; i++){',
    '    float s = pointerStrength[i];',
    '    if(s > 0.0){',
    '      vec2 mouse = clipToSimSpace(pointers[i].xy);',
    '      vec2 lastMouse = clipToSimSpace(pointers[i].zw);',
    '      vec2 mouseVelocity = (mouse - lastMouse) / dt;',
    '      float fp;',
    '      float l = distanceToSegment(mouse, lastMouse, p, fp);',
    '      float pf = 1.0 - clamp(fp, 0.0, 1.0) * 0.6;',
    '      float m = exp(-l / dyeRadius);',
    '      float speed = length(mouseVelocity);',
    '      float x = clamp((speed * speed * 0.02 - l * 5.0) * pf, 0.0, 1.0);',
    '      color += s * m * (mix(dyeSlow, dyeFast, x) + dyeHighlight * pow(x, 9.0));',
    '    }',
    '  }',
    '  gl_FragColor = vec4(color, 1.0);',
    '}'
  ].join('\n');

  var PLANE_VERT = [
    'attribute vec2 vertexPosition;',
    'varying vec2 texelCoord;',
    'void main(){',
    '  texelCoord = vertexPosition;',
    '  gl_Position = vec4(vertexPosition * 2.0 - 1.0, 0.0, 1.0);',
    '}'
  ].join('\n');

  var HASH = [
    'float hash12(vec2 p){',
    '  vec3 p3 = fract(vec3(p.xyx) * 0.1031);',
    '  p3 += dot(p3, p3.yzx + 33.33);',
    '  return fract((p3.x + p3.y) * p3.z);',
    '}',
    ''
  ].join('\n');

  var PARTICLE_INIT_FRAG = [
    'varying vec2 texelCoord;',
    'void main(){',
    '  gl_FragColor = vec4(texelCoord * 2.0 - 1.0, 0.0, 0.0);',
    '}'
  ].join('\n');

  var PARTICLE_STEP_FRAG = HASH + [
    'varying vec2 texelCoord;',
    'uniform sampler2D particleData;',
    'uniform sampler2D flowVelocityField;',
    'uniform float dt;',
    'uniform float dragCoefficient;',
    'uniform vec2 flowScale;',
    'uniform float respawnChance;',
    'uniform float seed;',
    'uniform vec2 dataSize;',
    'void main(){',
    '  vec4 d = texture2D(particleData, texelCoord);',
    '  vec2 p = d.xy; vec2 v = d.zw;',
    '  vec2 vf = texture2D(flowVelocityField, (p + 1.0) * 0.5).xy * flowScale;',
    '  v += (vf - v) * dragCoefficient;',
    '  p += dt * v;',
    // Long-running wallpapers: occasionally re-seed particles so they never all clump up.
    '  vec2 cell = texelCoord * dataSize;',
    '  bool outside = abs(p.x) > 1.02 || abs(p.y) > 1.02;',
    '  if(outside || hash12(cell + seed) < respawnChance){',
    '    p = vec2(hash12(cell * 1.31 + seed + 17.0), hash12(cell * 0.77 + seed + 41.0)) * 2.0 - 1.0;',
    '    v = vec2(0.0);',
    '  }',
    '  gl_FragColor = vec4(p, v);',
    '}'
  ].join('\n');

  var PARTICLE_RENDER_VERT = [
    'attribute vec2 particleUV;',
    'uniform sampler2D particleData;',
    'uniform float pointSize;',
    'uniform vec3 particleSlow;',
    'uniform vec3 particleFast;',
    'uniform vec3 particleHighlight;',
    'uniform float speedScale;',
    'varying vec3 color;',
    'void main(){',
    '  vec4 d = texture2D(particleData, particleUV);',
    '  gl_PointSize = pointSize;',
    '  gl_Position = vec4(d.xy, 0.0, 1.0);',
    '  float x = clamp(length(d.zw) * speedScale, 0.0, 1.0);',
    '  color = mix(particleSlow, particleFast, x) + particleHighlight * x * x * x;',
    '}'
  ].join('\n');

  var PARTICLE_RENDER_FRAG = [
    'varying vec3 color;',
    'void main(){ gl_FragColor = vec4(color, 1.0); }'
  ].join('\n');

  var DISPLAY_FRAG = [
    'varying vec2 texelCoord;',
    'uniform sampler2D tex;',
    'uniform float brightness;',
    'void main(){ gl_FragColor = vec4(abs(texture2D(tex, texelCoord).rgb) * brightness, 1.0); }'
  ].join('\n');

  // ---------------------------------------------------------------- fluid

  function Fluid(ctx, quad, width, height, cellSize) {
    var gl = ctx.gl;
    this.gl = gl;
    this.ctx = ctx;
    this.quad = quad;
    this.cellSize = cellSize;
    this.solverIterations = 18;
    this.velocityDecay = 0.999;   // per 1/60 s
    this.dyeDecay = [0.9797, 0.9494, 0.9696]; // per 1/60 s, per channel
    this.forceRadius = 0.015;
    this.dyeRadius = 0.025;
    this.dyeSlow = [0.04, 0.0, 0.0983];
    this.dyeFast = [0.00667, 1.7267, 3.3333];
    this.dyeHighlight = [1, 1, 1];

    var defs = { MAX_POINTERS: MAX_POINTERS };
    this.advect = new FS.gl.Program(gl, TEXEL_SPACE_VERT, ADVECT_FRAG);
    this.divergence = new FS.gl.Program(gl, TEXEL_SPACE_VERT, DIVERGENCE_FRAG);
    this.pressureSolve = new FS.gl.Program(gl, TEXEL_SPACE_VERT, PRESSURE_FRAG);
    this.gradient = new FS.gl.Program(gl, TEXEL_SPACE_VERT, GRADIENT_FRAG);
    this.force = new FS.gl.Program(gl, TEXEL_SPACE_VERT, FORCE_FRAG, defs);
    this.dyeUpdate = new FS.gl.Program(gl, TEXEL_SPACE_VERT, DYE_FRAG, defs);

    this.resize(width, height);
  }

  Fluid.prototype.resize = function (width, height) {
    var gl = this.gl, f = this.ctx.formats;
    width = Math.max(8, width | 0);
    height = Math.max(8, height | 0);
    if (this.velocity) {
      if (width === this.width && height === this.height) return;
      this.velocity.dispose(); this.pressure.dispose(); this.divergenceTarget.dispose(); this.dye.dispose();
    }
    this.width = width;
    this.height = height;
    this.aspectRatio = width / height;
    this.velocity = new FS.gl.DoubleTarget(gl, width, height, f.field, gl.NEAREST);
    this.pressure = new FS.gl.DoubleTarget(gl, width, height, f.field, gl.NEAREST);
    this.divergenceTarget = new FS.gl.Target(gl, width, height, f.field, gl.NEAREST);
    this.dye = new FS.gl.DoubleTarget(gl, width, height, f.dye, f.dyeLinear ? gl.LINEAR : gl.NEAREST);
  };

  Fluid.prototype.clear = function () {
    this.velocity.clear();
    this.pressure.clear();
    this.dye.clear();
  };

  Fluid.prototype.simToClipSpaceX = function (s) { return s / (this.cellSize * this.aspectRatio); };
  Fluid.prototype.simToClipSpaceY = function (s) { return s / this.cellSize; };

  Fluid.prototype._base = function (prog) {
    prog.use()
      .f1('aspectRatio', this.aspectRatio)
      .f2('invresolution', 1 / this.width, 1 / this.height);
    return prog;
  };

  Fluid.prototype._draw = function (target) {
    target.bind();
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4);
  };

  // pointerData: Float32Array(4*MAX) of [x, y, lastX, lastY] in clip space; strength: Float32Array(MAX)
  Fluid.prototype.step = function (dt, pointerData, strength) {
    var gl = this.gl;
    var frames = dt * 60;
    FS.gl.bindAttrib(gl, this.quad);

    // advect velocity
    this._advect(this.velocity, dt);

    // apply forces
    this._base(this.force)
      .f1('dt', dt).f1('dx', this.cellSize)
      .f1('velocityDecay', Math.pow(this.velocityDecay, frames))
      .f1('forceRadius', this.forceRadius)
      .f4v('pointers', pointerData).f1v('pointerStrength', strength)
      .tex('velocity', this.velocity.read.texture);
    this._draw(this.velocity.write);
    this.velocity.swap();

    // divergence
    this._base(this.divergence)
      .f1('halfrdx', 0.5 / this.cellSize)
      .tex('velocity', this.velocity.read.texture);
    this._draw(this.divergenceTarget);

    // pressure (Jacobi), warm-started from last frame like the original
    var ps = this._base(this.pressureSolve)
      .f1('alpha', -this.cellSize * this.cellSize)
      .tex('divergence', this.divergenceTarget.texture);
    var pressureLoc = ps.uniforms.pressure;
    gl.activeTexture(gl.TEXTURE1);
    gl.uniform1i(pressureLoc, 1);
    for (var i = 0; i < this.solverIterations; i++) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.pressure.read.texture);
      this._draw(this.pressure.write);
      this.pressure.swap();
    }

    // subtract pressure gradient
    this._base(this.gradient)
      .f1('halfrdx', 0.5 / this.cellSize)
      .tex('pressure', this.pressure.read.texture)
      .tex('velocity', this.velocity.read.texture);
    this._draw(this.velocity.write);
    this.velocity.swap();

    // add dye
    var dd = this.dyeDecay;
    this._base(this.dyeUpdate)
      .f1('dt', dt).f1('dx', this.cellSize)
      .f3('dyeDecay', [Math.pow(dd[0], frames), Math.pow(dd[1], frames), Math.pow(dd[2], frames)])
      .f3('dyeSlow', this.dyeSlow).f3('dyeFast', this.dyeFast).f3('dyeHighlight', this.dyeHighlight)
      .f1('dyeRadius', this.dyeRadius)
      .f4v('pointers', pointerData).f1v('pointerStrength', strength)
      .tex('dye', this.dye.read.texture);
    this._draw(this.dye.write);
    this.dye.swap();

    // advect dye
    this._advect(this.dye, dt);
  };

  Fluid.prototype._advect = function (target, dt) {
    this._base(this.advect)
      .f1('dt', dt).f1('rdx', 1 / this.cellSize)
      .tex('velocity', this.velocity.read.texture)
      .tex('target', target.read.texture);
    this._draw(target.write);
    target.swap();
  };

  // ---------------------------------------------------------------- particles

  function Particles(ctx, quad, count) {
    var gl = ctx.gl;
    this.gl = gl;
    this.ctx = ctx;
    this.quad = quad;
    this.dragCoefficient = 1;
    this.flowScaleX = 1;
    this.flowScaleY = 1;
    this.respawnRate = 0.01; // fraction of particles re-seeded per second
    this.initProg = new FS.gl.Program(gl, PLANE_VERT, PARTICLE_INIT_FRAG);
    this.stepProg = new FS.gl.Program(gl, PLANE_VERT, PARTICLE_STEP_FRAG);
    this.renderProg = new FS.gl.Program(gl, PARTICLE_RENDER_VERT, PARTICLE_RENDER_FRAG);
    this.uvBuffer = gl.createBuffer();
    this.setCount(count);
  }

  Particles.prototype.setCount = function (count) {
    var gl = this.gl;
    var side = Math.max(1, Math.ceil(Math.sqrt(count)));
    if (this.data && this.side === side) return;
    if (this.data) this.data.dispose();
    this.side = side;
    this.count = side * side;
    this.data = new FS.gl.DoubleTarget(gl, side, side, this.ctx.formats.particle, gl.NEAREST);
    var uvs = new Float32Array(this.count * 2);
    var k = 0;
    for (var i = 0; i < side; i++) {
      for (var j = 0; j < side; j++) {
        uvs[k++] = (i + 0.5) / side;
        uvs[k++] = (j + 0.5) / side;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);
    this.reset();
  };

  Particles.prototype.reset = function () {
    var gl = this.gl;
    FS.gl.bindAttrib(gl, this.quad);
    this.initProg.use();
    this.data.write.bind();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.data.swap();
  };

  Particles.prototype.step = function (dt, velocityTexture) {
    var gl = this.gl;
    FS.gl.bindAttrib(gl, this.quad);
    this.stepProg.use()
      .f1('dt', dt)
      .f1('dragCoefficient', this.dragCoefficient)
      .f2('flowScale', this.flowScaleX, this.flowScaleY)
      .f1('respawnChance', this.respawnRate * dt)
      .f1('seed', Math.random() * 1000)
      .f2('dataSize', this.side, this.side)
      .tex('particleData', this.data.read.texture)
      .tex('flowVelocityField', velocityTexture);
    this.data.write.bind();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.data.swap();
  };

  // Draws into whatever framebuffer is currently bound.
  Particles.prototype.render = function (opts) {
    var gl = this.gl;
    FS.gl.bindAttrib(gl, this.uvBuffer);
    this.renderProg.use()
      .f1('pointSize', opts.pointSize)
      .f1('speedScale', opts.speedScale)
      .f3('particleSlow', opts.slow)
      .f3('particleFast', opts.fast)
      .f3('particleHighlight', opts.highlight)
      .tex('particleData', this.data.read.texture);
    gl.drawArrays(gl.POINTS, 0, this.count);
  };

  FS.MAX_POINTERS = MAX_POINTERS;
  FS.Fluid = Fluid;
  FS.Particles = Particles;
  FS.shaders = { PLANE_VERT: PLANE_VERT, DISPLAY_FRAG: DISPLAY_FRAG };
})(window.FluidSim = window.FluidSim || {});
