/* ziyun/notes — WebGL1 field (dynamic shibori tie-dye & dithered modes)
   Supports smooth full-res organic tie-dye diffusion (data-tiedye) as well as
   Bayer-dithered typography fields on subpages. Mouse stirs the dye; clicks bloom. */
(function () {
  'use strict';

  var VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FRAG = [
    'precision highp float;',
    'uniform vec2 uRes;uniform float uTime;uniform vec2 uMouse;uniform float uMouseA;',
    'uniform float uIntro;uniform float uScroll;uniform float uFade;uniform float uBg;uniform float uHasText;uniform float uEclipse;uniform float uTieDye;',
    'uniform vec3 uC0;uniform vec3 uC1;uniform vec3 uC2;uniform vec3 uC3;',
    'uniform vec4 uClick;uniform sampler2D uText;',
    'float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
    'float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);',
    ' return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}',
    'float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*noise(p);p=p*2.03+vec2(17.1,9.2);a*=.5;}return v;}',
    'float fbm4(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.07+vec2(11.3,7.7);a*=.5;}return v;}',
    'float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}',
    'float b4(vec2 a){return b2(.5*a)*.25+b2(a);}',
    'float b8(vec2 a){return b4(.5*a)*.25+b2(a);}',
    'void main(){',
    ' vec2 frag=gl_FragCoord.xy;vec2 uv=frag/uRes;float asp=uRes.x/uRes.y;',
    ' vec2 p=vec2((uv.x-.5)*asp,uv.y-.5);float t=uTime;',
    ' vec2 m=vec2((uMouse.x-.5)*asp,uMouse.y-.5);',
    ' float dm=length(p-m);float g=exp(-dm*dm*8.)*uMouseA;',
    ' float rip=0.;',
    ' if(uClick.w>.5){vec2 c=vec2((uClick.x-.5)*asp,uClick.y-.5);float age=t-uClick.z;float r=age*.65;',
    '   rip=exp(-pow((length(p-c)-r)*9.,2.))*exp(-age*1.35);}',
    ' vec2 q=p*2.3+(p-m)*g*.9;q.y+=uScroll*.5;',
    ' float w1=fbm(q+vec2(t*.05,-t*.035));',
    ' float w2=fbm(q*1.45+w1*2.4+vec2(-t*.038,t*.055));',
    ' if(uTieDye>.5){',
    '   vec2 ep=asp>1.?vec2(p.x*.72,p.y*1.04):vec2(p.x/max(.42,asp*1.12),p.y*1.04);',
    '   float r0=length(ep);',
    '   float ang=atan(ep.y,ep.x);',
    '   float fib=fbm4(q*4.4+vec2(w2*2.2,-w1*1.9));',
    '   float pleat=.5+.5*sin(ang*7.+w1*3.4+t*.09);',
    '   float fineP=.5+.5*sin(ang*17.-w2*4.2-t*.06);',
    '   float rd=r0+(w1-.5)*.14+(w2-.5)*.095+(pleat-.5)*.048+(fib-.5)*.036;',
    '   float core=smoothstep(.41,.62,rd);',
    '   float vein=exp(-pow((rd-.63)*24.,2.))*(.30+.45*fineP);',
    '   float wash=clamp(core*(.78+.32*w2+.14*pleat)-vein*.36+g*.18*smoothstep(.18,.36,r0)+rip*.42,0.,1.);',
    '   float bloom=smoothstep(.56,.78,rd)*smoothstep(.28,.76,w2*.72+pleat*.22+fib*.16)*(1.-vein*.50);',
    '   bloom=clamp(bloom+g*.16*core+rip*.38,0.,.88);',
    '   float introM=smoothstep(0.,.7,uIntro*1.22-(.72-min(r0,.72))*.50);',
    '   wash*=introM;bloom*=introM;',
    '   if(uFade>.5){float fm=smoothstep(.0,.42,uv.y);wash*=fm;bloom*=fm;}',
    '   vec3 midDye=mix(uC1,uC2,clamp(w1*.65+fineP*.35,0.,1.));',
    '   vec3 col=mix(uC0,midDye,wash);',
    '   col=mix(col,uC3,bloom);',
    '   float weave=(sin(frag.x*.9)*sin(frag.y*.9))*.005+(hash(frag*.5)-.5)*.009;',
    '   gl_FragColor=vec4(clamp(col+weave,0.,1.),1.);',
    '   return;',
    ' }',
    ' float f=smoothstep(.12,.92,w2);',
    ' float v=0.;',
    ' if(uEclipse>.5){',
    '   vec2 ep=asp>1.?vec2(p.x*.74,p.y*1.04):vec2(p.x/max(.52,asp*1.38),p.y*1.18);',
    '   float rad=length(ep+(vec2(w1,w2)-.5)*.085);',
    '   float ring=exp(-pow((rad-.38-.012*sin(t*.48))*6.6,2.));',
    '   float mist=f*.26*smoothstep(.28,.45,rad)*(1.-smoothstep(.54,.94,rad));',
    '   float coreMask=smoothstep(.25,.37,rad);',
    '   float edgeSafe=smoothstep(.05,.16,uv.y)*(1.-smoothstep(.84,.95,uv.y));',
    '   v=(ring*(.66+f*.46)+mist+g*.26*smoothstep(.16,.3,rad)+rip*.52)*coreMask*edgeSafe;',
    '   v*=smoothstep(0.,.65,uIntro*1.25-rad*.35);',
    ' }else{',
    '   float txt=0.;if(uHasText>.5){txt=texture2D(uText,uv).r;}',
    '   float sweep=uIntro*1.7-uv.y*.95-w1*.45;txt*=smoothstep(0.,.22,sweep);',
    '   float pulse=.035*sin(t*.9+w1*6.);',
    '   float topDim=uHasText>.5?1.-.7*smoothstep(.5,.78,uv.y):1.;',
    '   float bg=f*(.26+.2*uBg)*topDim+g*.34+rip*.55;bg*=smoothstep(0.,.5,uIntro*1.4-uv.y*.5);',
    '   float fg=.46+f*.5+g*.28+rip*.5+pulse;',
    '   v=mix(bg,fg,txt);',
    '   if(uFade>.5){v*=smoothstep(.0,.78,uv.y);}',
    ' }',
    ' float x=clamp(v,0.,1.)*3.;float base=floor(x);float fr=x-base;',
    ' float th=(b8(frag)*63.+.5)/64.;',
    ' float idx=v<=.004?0.:min(base+step(th,fr),3.);',
    ' vec3 c=idx<.5?uC0:(idx<1.5?uC1:(idx<2.5?uC2:uC3));',
    ' gl_FragColor=vec4(c,1.);}'
  ].join('\n');

  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var instances = [];
  var mouse = { x: -1, y: -1, active: false };
  var ticking = false;

  function hexToRgb(str) {
    str = String(str || '').trim();
    var m = str.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (m) {
      var h = m[1];
      if (h.length === 3) h = h.replace(/./g, '$&$&');
      return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
    }
    var r = str.match(/rgba?\(([^)]+)\)/);
    if (r) {
      var n = r[1].split(',').map(parseFloat);
      return [n[0] / 255, n[1] / 255, n[2] / 255];
    }
    return [0, 0, 0];
  }

  function palette() {
    var cs = getComputedStyle(document.documentElement);
    return [0, 1, 2, 3].map(function (i) { return hexToRgb(cs.getPropertyValue('--gl' + i)); });
  }

  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.warn(gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  }

  function Field(canvas) {
    var self = this;
    this.canvas = canvas;
    this.host = canvas.parentElement;
    this.lines = (canvas.getAttribute('data-text') || '').split('|').filter(Boolean);
    this.linesPortrait = (canvas.getAttribute('data-text-portrait') || '').split('|').filter(Boolean);
    this.maxH = parseFloat(canvas.getAttribute('data-maxh')) || 0.62;
    this.fade = canvas.hasAttribute('data-fade') ? 1 : 0;
    this.eclipse = canvas.hasAttribute('data-eclipse') ? 1 : 0;
    this.tiedye = canvas.hasAttribute('data-tiedye') ? 1 : 0;
    this.bgLevel = parseFloat(canvas.getAttribute('data-bg') || '1');
    this.cell = parseFloat(canvas.getAttribute('data-cell')) || 0;
    this.align = canvas.getAttribute('data-align') || 'bottom';
    this.visible = true;
    this.intro = reduced ? 1 : 0;
    this.introStart = null;
    this.started = false;
    this.mx = 0.5; this.my = 0.5; this.ma = 0;
    this.click = [0, 0, -100, 0];
    this.scroll = 0;
    this.textCanvas = this.lines.length ? document.createElement('canvas') : null;

    var gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' }) ||
             canvas.getContext('experimental-webgl');
    if (!gl) return this.fail();
    this.gl = gl;

    var vs = compile(gl, gl.VERTEX_SHADER, VERT);
    var fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return this.fail();
    var prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return this.fail();
    gl.useProgram(prog);
    this.prog = prog;

    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.u = {};
    ['uRes', 'uTime', 'uMouse', 'uMouseA', 'uIntro', 'uScroll', 'uFade', 'uBg', 'uHasText', 'uEclipse', 'uTieDye', 'uC0', 'uC1', 'uC2', 'uC3', 'uClick', 'uText']
      .forEach(function (n) { self.u[n] = gl.getUniformLocation(prog, n); });

    if (this.textCanvas) {
      this.tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(this.u.uText, 0);
    }

    this.resize();
    this.applyPalette();
    this.bind();
    this.host.classList.add('gl-on');
    document.documentElement.classList.add('gl-ready');
    instances.push(this);
  }

  Field.prototype.fail = function () {
    this.failed = true;
    this.host.classList.add('gl-fallback');
    return this;
  };

  Field.prototype.applyPalette = function () {
    if (this.failed) return;
    var p = palette(), gl = this.gl;
    gl.uniform3fv(this.u.uC0, p[0]); gl.uniform3fv(this.u.uC1, p[1]);
    gl.uniform3fv(this.u.uC2, p[2]); gl.uniform3fv(this.u.uC3, p[3]);
    this.dirty = true;
  };

  Field.prototype.drawText = function (w, h) {
    var c = this.textCanvas, ctx = c.getContext('2d');
    c.width = w; c.height = h;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    var portrait = w / h < 0.85 && this.linesPortrait.length;
    var lines = portrait ? this.linesPortrait : this.lines;
    var family = '"Bricolage Grotesque","Arial Black",Impact,sans-serif';
    var weight = 800;
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    var ref = 100;
    ctx.font = weight + ' ' + ref + 'px ' + family;
    var spacing = -0.045;
    var sizes = lines.map(function (line) {
      var wd = 0, mt = ctx.measureText(line);
      wd = mt.width + spacing * ref * (line.length - 1);
      return (w * 0.945) / wd * ref;
    });
    var capRef = ctx.measureText('Z').actualBoundingBoxAscent || ref * 0.7;
    var capRatio = capRef / ref;
    var gapRatio = 0.1;
    var totalCap = function (s) {
      var sum = 0;
      for (var i = 0; i < lines.length; i++) sum += sizes[i] * capRatio;
      return sum + (lines.length - 1) * sizes[0] * capRatio * gapRatio;
    };
    var maxTotal = h * this.maxH;
    var tc = totalCap();
    if (tc > maxTotal) {
      var k = maxTotal / tc;
      sizes = sizes.map(function (s) { return s * k; });
    }
    var pad = h * 0.035;
    var y = this.align === 'center' ? (h + totalCap()) / 2 : h - pad;
    for (var i = lines.length - 1; i >= 0; i--) {
      var s = sizes[i];
      ctx.font = weight + ' ' + s + 'px ' + family;
      var lw = ctx.measureText(lines[i]).width + spacing * s * (lines[i].length - 1);
      var x = (w - lw) / 2;
      for (var j = 0; j < lines[i].length; j++) {
        var ch = lines[i][j];
        ctx.fillText(ch, x, y);
        x += ctx.measureText(ch).width + spacing * s;
      }
      y -= s * capRatio * (1 + gapRatio);
    }
    var gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  };

  Field.prototype.resize = function () {
    if (this.failed) return;
    var rect = this.host.getBoundingClientRect();
    var cw = Math.max(1, rect.width), ch = Math.max(1, rect.height);
    var w, h;
    if (this.tiedye) {
      var scale = Math.min(1.5, window.devicePixelRatio || 1);
      w = Math.max(2, Math.ceil(cw * scale));
      h = Math.max(2, Math.ceil(ch * scale));
    } else {
      var cell = this.cell || (cw < 700 ? 3 : 4);
      w = Math.max(2, Math.ceil(cw / cell));
      h = Math.max(2, Math.ceil(ch / cell));
    }
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.canvas.width = w; this.canvas.height = h;
    this.gl.viewport(0, 0, w, h);
    this.gl.uniform2f(this.u.uRes, w, h);
    this.gl.uniform1f(this.u.uFade, this.fade);
    this.gl.uniform1f(this.u.uBg, this.bgLevel);
    this.gl.uniform1f(this.u.uEclipse, this.eclipse);
    this.gl.uniform1f(this.u.uTieDye, this.tiedye);
    if (this.textCanvas) {
      this.drawText(w, h);
      this.gl.uniform1f(this.u.uHasText, 1);
    } else {
      this.gl.uniform1f(this.u.uHasText, 0);
    }
    this.dirty = true;
  };

  Field.prototype.bind = function () {
    var self = this;
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        self.visible = entries[0].isIntersecting;
        if (self.visible) { self.dirty = true; kick(); }
      }, { rootMargin: '80px' }).observe(this.host);
    }
    if ('ResizeObserver' in window) {
      new ResizeObserver(function () { self.resize(); }).observe(this.host);
    } else {
      window.addEventListener('resize', function () { self.resize(); });
    }
    this.host.addEventListener('pointerdown', function (e) {
      if (e.target.closest('a,button,input')) return;
      var r = self.host.getBoundingClientRect();
      self.click = [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height, self.time || 0, 1];
      self.dirty = true;
      kick();
    });
  };

  Field.prototype.start = function () {
    if (this.started) return;
    this.started = true;
    this.introStart = performance.now();
  };

  Field.prototype.frame = function (now, dt) {
    if (this.failed || !this.started) return;
    var gl = this.gl;
    this.time = now / 1000;
    if (this.intro < 1) {
      var k = Math.min(1, (now - this.introStart) / 2600);
      this.intro = 1 - Math.pow(1 - k, 3);
    }
    var r = this.host.getBoundingClientRect();
    var inside = mouse.active && mouse.x >= r.left && mouse.x <= r.right && mouse.y >= r.top && mouse.y <= r.bottom;
    var tx = inside ? (mouse.x - r.left) / r.width : this.mx;
    var ty = inside ? 1 - (mouse.y - r.top) / r.height : this.my;
    var ease = 1 - Math.pow(0.001, dt / 1000);
    this.mx += (tx - this.mx) * Math.min(1, ease * 2.2);
    this.my += (ty - this.my) * Math.min(1, ease * 2.2);
    this.ma += ((inside ? 1 : 0) - this.ma) * Math.min(1, ease * 1.4);
    this.scroll = Math.max(-1, Math.min(3, -r.top / Math.max(1, window.innerHeight)));

    gl.uniform1f(this.u.uTime, reduced ? 6 : this.time);
    gl.uniform2f(this.u.uMouse, this.mx, this.my);
    gl.uniform1f(this.u.uMouseA, this.ma);
    gl.uniform1f(this.u.uIntro, this.intro);
    gl.uniform1f(this.u.uScroll, this.scroll);
    gl.uniform4fv(this.u.uClick, this.click);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  Field.prototype.needsFrame = function () {
    if (!this.started || this.failed) return false;
    if (reduced) return this.dirty;
    return this.visible;
  };

  var last = performance.now();
  function loop(now) {
    var dt = Math.min(64, now - last); last = now;
    var any = false;
    for (var i = 0; i < instances.length; i++) {
      var f = instances[i];
      if (!f.needsFrame()) continue;
      f.frame(now, dt);
      f.dirty = false;
      if (!reduced) any = true;
    }
    if (any && !document.hidden) requestAnimationFrame(loop);
    else ticking = false;
  }
  function kick() {
    if (ticking) return;
    ticking = true;
    last = performance.now();
    requestAnimationFrame(loop);
  }

  document.addEventListener('visibilitychange', function () { if (!document.hidden) kick(); });
  window.addEventListener('pointermove', function (e) {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true;
  }, { passive: true });
  document.documentElement.addEventListener('mouseleave', function () { mouse.active = false; });
  new MutationObserver(function () {
    instances.forEach(function (f) { f.applyPalette(); });
    kick();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  function fontsReady() {
    var load = document.fonts && document.fonts.load ? document.fonts.load('800 100px "Bricolage Grotesque"', 'ZIYUNZ') : Promise.resolve();
    var timeout = new Promise(function (res) { setTimeout(res, 1800); });
    return Promise.race([load.catch(function () {}), timeout]);
  }

  function init() {
    var canvases = Array.prototype.slice.call(document.querySelectorAll('canvas.gl'));
    if (!canvases.length) return;
    fontsReady().then(function () {
      var fields = canvases.map(function (c) { return new Field(c); });
      var ready = window.ZiyunReady || Promise.resolve();
      ready.then(function () {
        fields.forEach(function (f) { f.start(); });
        kick();
      });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
