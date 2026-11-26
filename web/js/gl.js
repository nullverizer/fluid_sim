/*
 * fluid_sim - WebGL fluid + particles live wallpaper
 * Port of haxiomic/GPU-Fluid-Experiments (GPL-3.0). See LICENSE and README.
 *
 * Small WebGL helpers: context creation, float texture format detection,
 * shader programs and ping-pong render targets.
 */
(function (FS) {
  'use strict';

  function createContext(canvas) {
    var attrs = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance'
    };
    var gl = canvas.getContext('webgl2', attrs);
    var isWebGL2 = !!gl;
    if (!gl) gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
    if (!gl) return null;

    var formats = detectFormats(gl, isWebGL2);
    if (!formats) return null;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DITHER);

    return { gl: gl, isWebGL2: isWebGL2, formats: formats };
  }

  // Works out which float texture formats can be rendered to.
  // Returns { full, half, halfLinear } where each format is {internal, format, type}.
  function detectFormats(gl, isWebGL2) {
    var full = null, half = null, halfLinear = false, fullLinear = false;

    if (isWebGL2) {
      var cbf = gl.getExtension('EXT_color_buffer_float');
      if (!cbf) gl.getExtension('EXT_color_buffer_half_float');
      fullLinear = !!gl.getExtension('OES_texture_float_linear');
      var f32 = { internal: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT };
      var f16 = { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT };
      if (canRenderTo(gl, f32)) full = f32;
      if (canRenderTo(gl, f16)) { half = f16; halfLinear = true; }
    } else {
      var tf = gl.getExtension('OES_texture_float');
      var thf = gl.getExtension('OES_texture_half_float');
      gl.getExtension('WEBGL_color_buffer_float');
      gl.getExtension('EXT_color_buffer_half_float');
      fullLinear = !!gl.getExtension('OES_texture_float_linear');
      halfLinear = !!gl.getExtension('OES_texture_half_float_linear');
      if (tf) {
        var w1f = { internal: gl.RGBA, format: gl.RGBA, type: gl.FLOAT };
        if (canRenderTo(gl, w1f)) full = w1f;
      }
      if (thf) {
        var w1h = { internal: gl.RGBA, format: gl.RGBA, type: thf.HALF_FLOAT_OES };
        if (canRenderTo(gl, w1h)) half = w1h; else halfLinear = false;
      } else {
        halfLinear = false;
      }
    }

    if (!full && !half) return null;
    // Particle positions need 32-bit precision to look right; fluid fields are fine at 16-bit.
    return {
      particle: full || half,
      field: half || full,
      dye: half && halfLinear ? half : (full && fullLinear ? full : (half || full)),
      dyeLinear: (half && halfLinear) || (full && fullLinear) || false
    };
  }

  function canRenderTo(gl, fmt) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt.internal, 4, 4, 0, fmt.format, fmt.type, null);
    var fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(tex);
    return ok;
  }

  var HEADER = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';

  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(s);
      var numbered = src.split('\n').map(function (l, i) { return (i + 1) + ': ' + l; }).join('\n');
      throw new Error('Shader compile error: ' + log + '\n' + numbered);
    }
    return s;
  }

  function Program(gl, vertSrc, fragSrc, defines) {
    var defs = '';
    if (defines) Object.keys(defines).forEach(function (k) { defs += '#define ' + k + ' ' + defines[k] + '\n'; });
    this.gl = gl;
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, HEADER + defs + vertSrc));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, HEADER + defs + fragSrc));
    gl.bindAttribLocation(p, 0, 'vertexPosition');
    gl.bindAttribLocation(p, 0, 'particleUV');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Program link error: ' + gl.getProgramInfoLog(p));
    this.program = p;
    this.uniforms = {};
    var n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) {
      var info = gl.getActiveUniform(p, i);
      var name = info.name.replace(/\[0\]$/, '');
      this.uniforms[name] = gl.getUniformLocation(p, info.name);
    }
    this._unit = 0;
  }
  Program.prototype.use = function () { this.gl.useProgram(this.program); this._unit = 0; return this; };
  Program.prototype.f1 = function (n, v) { var l = this.uniforms[n]; if (l) this.gl.uniform1f(l, v); return this; };
  Program.prototype.f2 = function (n, x, y) { var l = this.uniforms[n]; if (l) this.gl.uniform2f(l, x, y); return this; };
  Program.prototype.f3 = function (n, v) { var l = this.uniforms[n]; if (l) this.gl.uniform3f(l, v[0], v[1], v[2]); return this; };
  Program.prototype.f1v = function (n, arr) { var l = this.uniforms[n]; if (l) this.gl.uniform1fv(l, arr); return this; };
  Program.prototype.f4v = function (n, arr) { var l = this.uniforms[n]; if (l) this.gl.uniform4fv(l, arr); return this; };
  Program.prototype.tex = function (n, texture) {
    var gl = this.gl, l = this.uniforms[n];
    if (!l) return this;
    var unit = this._unit++;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(l, unit);
    return this;
  };

  function Target(gl, w, h, fmt, filter) {
    this.gl = gl;
    this.width = w;
    this.height = h;
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt.internal, w, h, 0, fmt.format, fmt.type, null);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  Target.prototype.bind = function () {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.fbo);
    this.gl.viewport(0, 0, this.width, this.height);
  };
  Target.prototype.clear = function () {
    this.bind();
    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  };
  Target.prototype.dispose = function () {
    this.gl.deleteFramebuffer(this.fbo);
    this.gl.deleteTexture(this.texture);
  };

  // Two targets that swap roles each pass (read from one, write into the other).
  function DoubleTarget(gl, w, h, fmt, filter) {
    this.read = new Target(gl, w, h, fmt, filter);
    this.write = new Target(gl, w, h, fmt, filter);
    this.width = w;
    this.height = h;
  }
  DoubleTarget.prototype.swap = function () { var t = this.read; this.read = this.write; this.write = t; };
  DoubleTarget.prototype.clear = function () { this.read.clear(); this.write.clear(); };
  DoubleTarget.prototype.dispose = function () { this.read.dispose(); this.write.dispose(); };

  // Unit quad (0..1) drawn as a triangle strip; attribute location 0.
  function createQuad(gl) {
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    return buf;
  }

  function bindAttrib(gl, buffer) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  FS.gl = {
    createContext: createContext,
    Program: Program,
    Target: Target,
    DoubleTarget: DoubleTarget,
    createQuad: createQuad,
    bindAttrib: bindAttrib
  };
})(window.FluidSim = window.FluidSim || {});
