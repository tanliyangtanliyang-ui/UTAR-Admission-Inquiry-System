// Interactive swirl background (WebGL2), vanilla JS port of a React shader component.
// Usage: SwirlBackground(containerElement, { color1, color2, color3, ... })
// Draws nothing if WebGL2 is unavailable, so the CSS background behind it stays visible.
(() => {
  const PIXEL_BUDGET = 2.4e6;
  const MAX_TWIRLS = 4;
  const FIELD_SCALE = 8;
  const STIR_RADIUS = 90;

  const VERTEX = `#version 300 es
const vec2 corners[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(corners[gl_VertexID], 0.0, 1.0);
}`;

  const FIELD = `#version 300 es
precision highp float;
uniform sampler2D uPrev;
uniform vec2 uSize;
uniform vec2 uCss;
uniform vec2 uFrom;
uniform vec2 uTo;
uniform vec2 uPush;
uniform float uRadius;
uniform float uDecay;
out vec4 fragColor;
void main() {
  vec2 cell = gl_FragCoord.xy / uSize;
  vec2 p = vec2(cell.x, 1.0 - cell.y) * uCss;
  vec2 seg = uTo - uFrom;
  float len2 = max(dot(seg, seg), 1e-6);
  float h = clamp(dot(p - uFrom, seg) / len2, 0.0, 1.0);
  vec2 gap = p - uFrom - seg * h;
  vec2 delta = uPush * exp(-dot(gap, gap) / (uRadius * uRadius));
  vec2 src = p - delta;
  vec2 prev = texture(uPrev, vec2(src.x / uCss.x, 1.0 - src.y / uCss.y)).xy;
  fragColor = vec4((prev + delta) * uDecay, 0.0, 1.0);
}`;

  const PAINT = `#version 300 es
precision highp float;
uniform vec2 uCss;
uniform vec2 uCanvas;
uniform float uBlock;
uniform float uFlow;
uniform float uSpin;
uniform vec2 uOffset;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform float uContrast;
uniform float uLighting;
uniform float uSwirl;
uniform float uScale;
uniform int uDetail;
uniform sampler2D uField;
uniform float uFieldOn;
uniform vec4 uTwirls[${MAX_TWIRLS}];
uniform float uReveal;
uniform float uOpacity;
out vec4 fragColor;

vec3 paint(vec2 screenSize, vec2 coords) {
  vec2 uv = (coords - 0.5 * screenSize) / length(screenSize) - uOffset;
  float radius = length(uv);
  float speed = uSpin + 302.2;
  float angle = atan(uv.y, uv.x) + speed - 20.0 * (uSwirl * radius + (1.0 - uSwirl));
  vec2 mid = (screenSize / length(screenSize)) / 2.0;
  uv = vec2(radius * cos(angle) + mid.x, radius * sin(angle) + mid.y) - mid;
  uv *= 30.0 / uScale;
  speed = uFlow;
  vec2 uv2 = vec2(uv.x + uv.y);
  for (int i = 0; i < 8; i++) {
    if (i >= uDetail) break;
    uv2 += sin(max(uv.x, uv.y)) + uv;
    uv += 0.5 * vec2(cos(5.1123314 + 0.353 * uv2.y + speed * 0.131121), sin(uv2.x - 0.113 * speed));
    uv -= cos(uv.x + uv.y) - sin(uv.x * 0.711 - uv.y);
  }
  float contrastMod = 0.25 * uContrast + 0.5 * uSwirl + 1.2;
  float amount = min(2.0, max(0.0, length(uv) * 0.035 * contrastMod));
  float c1 = max(0.0, 1.0 - contrastMod * abs(1.0 - amount));
  float c2 = max(0.0, 1.0 - contrastMod * abs(amount));
  float c3 = 1.0 - min(1.0, c1 + c2);
  float light = (uLighting - 0.2) * max(c1 * 5.0 - 4.0, 0.0) + uLighting * max(c2 * 5.0 - 4.0, 0.0);
  vec3 gap = uColor3;
  float base = 0.3 / uContrast;
  vec3 color = base * uColor1 + (1.0 - base) * (uColor1 * c1 + uColor2 * c2 + gap * c3) + light;
  return mix(gap, color, uReveal);
}

void main() {
  vec2 cell = floor(gl_FragCoord.xy) + 0.5;
  vec2 p = vec2(cell.x, uCanvas.y - cell.y) * uBlock;
  if (uFieldOn > 0.5) {
    p -= texture(uField, vec2(p.x / uCss.x, 1.0 - p.y / uCss.y)).xy;
  }
  for (int i = 0; i < ${MAX_TWIRLS}; i++) {
    vec4 twirl = uTwirls[i];
    if (twirl.w <= 0.0) continue;
    vec2 rel = p - twirl.xy;
    float turn = twirl.z * exp(-dot(rel, rel) / (twirl.w * twirl.w));
    float c = cos(turn);
    float s = sin(turn);
    p = twirl.xy + vec2(c * rel.x - s * rel.y, s * rel.x + c * rel.y);
  }
  vec3 color = paint(uCss, vec2(p.x, uCss.y - p.y));
  float grain = (fract(52.9829189 * fract(dot(cell, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  color = clamp(color + grain, 0.0, 1.0);
  fragColor = vec4(color * uOpacity, uOpacity);
}`;

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const smoother = (t) => {
    const x = clamp(t, 0, 1);
    return x * x * x * (x * (x * 6 - 15) + 10);
  };
  const parseColor = (value, fallback) => {
    const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value || '').trim());
    if (!hex) return fallback;
    const full = hex[1].length === 3 ? hex[1].replace(/./g, (d) => d + d) : hex[1];
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  };

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function link(gl, source) {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, source);
    const program = vertex && fragment ? gl.createProgram() : null;
    if (!program) {
      if (vertex) gl.deleteShader(vertex);
      if (fragment) gl.deleteShader(fragment);
      return null;
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    const uniforms = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      if (info) uniforms[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(program, info.name);
    }
    return { program, uniforms };
  }

  function SwirlBackground(container, options = {}) {
    const s = {
      color1: parseColor(options.color1, [0.871, 0.267, 0.231]),
      color2: parseColor(options.color2, [0, 0.42, 0.706]),
      color3: parseColor(options.color3, [0.086, 0.137, 0.145]),
      contrast: clamp(options.contrast ?? 3.5, 0.5, 10),
      lighting: clamp(options.lighting ?? 0.4, 0, 1.5),
      swirl: clamp(options.swirl ?? 0.25, 0, 1),
      speed: Math.max(0, options.speed ?? 1),
      rotation: clamp(options.rotationSpeed ?? 0, -10, 10),
      scale: clamp(options.scale ?? 1, 0.2, 5),
      detail: clamp(Math.round(options.detail ?? 5), 1, 8),
      offset: options.offset || [0, 0],
      pixelSize: clamp(options.pixelSize ?? 0, 0, 24),
      mouse: options.mouseInteraction ?? true,
      strength: clamp(options.mouseStrength ?? 1, 0, 3),
      clickSwirl: options.clickSwirl ?? true,
      intro: options.intro ?? true,
      opacity: clamp(options.opacity ?? 1, 0, 1),
      maxRatio: clamp(options.maxDevicePixelRatio ?? 2, 0.5, 3),
    };

    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'swirl-canvas';
    container.appendChild(canvas);

    const gl = canvas.getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
      powerPreference: 'high-performance',
    });
    const paintProgram = gl ? link(gl, PAINT) : null;
    if (!gl || !paintProgram) {
      canvas.remove();
      return { destroy() {} };
    }
    const floatTargets = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    const fieldProgram = floatTargets ? link(gl, FIELD) : null;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const vao = gl.createVertexArray();
    const view = { cssWidth: 1, cssHeight: 1, block: 1, width: 1, height: 1 };
    const field = { width: 0, height: 0, targets: [], energy: 0 };
    const pointer = { x: 0, y: 0, lastX: 0, lastY: 0, vx: 0, inside: false, ready: false };
    const steer = { value: 0 };
    const twirls = [];
    const twirlData = new Float32Array(MAX_TWIRLS * 4);
    let flow = 14;
    let spin = 0;
    let opening = s.intro && !reduced ? 0 : 1;
    let raf = 0;
    let last = 0;
    let visible = true;
    let pageVisible = document.visibilityState !== 'hidden';
    let lost = false;
    let resizePending = false;

    function makeTarget(width, height) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, width, height, 0, gl.RG, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const framebuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { texture, framebuffer };
    }

    function dropField() {
      field.targets.forEach((t) => {
        gl.deleteTexture(t.texture);
        gl.deleteFramebuffer(t.framebuffer);
      });
      field.targets = [];
      field.width = 0;
      field.height = 0;
      field.energy = 0;
    }

    function applyResize() {
      const rect = container.getBoundingClientRect();
      const cssWidth = Math.max(1, rect.width);
      const cssHeight = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, s.maxRatio);
      const budget = Math.ceil(Math.sqrt((cssWidth * cssHeight * dpr * dpr) / PIXEL_BUDGET) - 0.05);
      const device = Math.max(s.pixelSize > 0 ? Math.round(s.pixelSize * dpr) : 1, budget, 1);
      const width = Math.max(1, Math.ceil((cssWidth * dpr) / device));
      const height = Math.max(1, Math.ceil((cssHeight * dpr) / device));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      canvas.style.width = `${(width * device) / dpr}px`;
      canvas.style.height = `${(height * device) / dpr}px`;
      canvas.style.imageRendering = s.pixelSize > 0 && device >= 2 ? 'pixelated' : 'auto';
      Object.assign(view, { cssWidth, cssHeight, block: device / dpr, width, height });
      if (!fieldProgram) return;
      const fw = clamp(Math.ceil(cssWidth / FIELD_SCALE), 8, 320);
      const fh = clamp(Math.ceil(cssHeight / FIELD_SCALE), 8, 320);
      if (fw === field.width && fh === field.height) return;
      dropField();
      field.width = fw;
      field.height = fh;
      field.targets = [makeTarget(fw, fh), makeTarget(fw, fh)];
    }

    function stir(fromX, fromY, toX, toY, pushX, pushY, decay) {
      const [read, write] = field.targets;
      gl.bindFramebuffer(gl.FRAMEBUFFER, write.framebuffer);
      gl.viewport(0, 0, field.width, field.height);
      gl.useProgram(fieldProgram.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, read.texture);
      const u = fieldProgram.uniforms;
      gl.uniform1i(u.uPrev, 0);
      gl.uniform2f(u.uSize, field.width, field.height);
      gl.uniform2f(u.uCss, view.cssWidth, view.cssHeight);
      gl.uniform2f(u.uFrom, fromX, fromY);
      gl.uniform2f(u.uTo, toX, toY);
      gl.uniform2f(u.uPush, pushX, pushY);
      gl.uniform1f(u.uRadius, STIR_RADIUS);
      gl.uniform1f(u.uDecay, decay);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      field.targets = [write, read];
    }

    function frame(now) {
      raf = 0;
      if (resizePending) {
        resizePending = false;
        applyResize();
      }
      if (lost) return;
      const dt = clamp((now - last) / 1000 || 0, 0, 0.05);
      last = Math.max(last, now);
      const pace = reduced ? 0.2 : 1;
      flow += dt * s.speed * 7 * pace;
      spin += dt * s.rotation * 0.2 * pace;
      if (opening < 1) opening = Math.min(1, opening + dt / 2.2);

      const tracking = s.mouse && pointer.inside;
      const steerTarget = tracking ? (pointer.x / view.cssWidth - 0.5) * 0.35 * s.strength : 0;
      steer.value += (steerTarget - steer.value) * (1 - Math.exp(-dt / 0.8));

      gl.bindVertexArray(vao);
      if (fieldProgram && field.targets.length) {
        const dx = pointer.x - pointer.lastX;
        const dy = pointer.y - pointer.lastY;
        const moved = tracking && pointer.ready && (dx !== 0 || dy !== 0);
        const decay = Math.exp(-dt / 1.6);
        if (moved || field.energy > 0.05) {
          const amount = 0.85 * s.strength * (reduced ? 0.4 : 1);
          const travel = moved ? Math.hypot(dx, dy) * amount : 0;
          const steps = Math.max(1, Math.ceil(travel / (STIR_RADIUS * 0.3)));
          for (let step = 0; step < steps; step++) {
            const a = step / steps;
            const b = (step + 1) / steps;
            stir(pointer.lastX + dx * a, pointer.lastY + dy * a, pointer.lastX + dx * b, pointer.lastY + dy * b,
              moved ? dx * (b - a) * amount : 0, moved ? dy * (b - a) * amount : 0, step === steps - 1 ? decay : 1);
          }
          field.energy = field.energy * decay + travel;
          if (field.energy <= 0.05) {
            field.targets.forEach((t) => {
              gl.bindFramebuffer(gl.FRAMEBUFFER, t.framebuffer);
              gl.clearColor(0, 0, 0, 0);
              gl.clear(gl.COLOR_BUFFER_BIT);
            });
          }
        }
      }
      pointer.lastX = pointer.x;
      pointer.lastY = pointer.y;

      for (let i = twirls.length - 1; i >= 0; i--) {
        twirls[i].age += dt;
        if (twirls[i].age >= 3.2) twirls.splice(i, 1);
      }
      twirlData.fill(0);
      twirls.forEach((tw, i) => {
        const t = tw.age;
        twirlData[i * 4] = tw.x;
        twirlData[i * 4 + 1] = tw.y;
        twirlData[i * 4 + 2] = tw.direction * 1.9 * smoother(t / 0.25) * (1 - smoother((t - 0.25) / 2.95));
        twirlData[i * 4 + 3] = 150 * (1 + 0.6 * smoother(t / 3.2));
      });

      const eased = 1 - Math.pow(1 - opening, 3);
      const unwind = 1 - eased;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, view.width, view.height);
      gl.useProgram(paintProgram.program);
      const u = paintProgram.uniforms;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, field.targets.length ? field.targets[0].texture : null);
      gl.uniform1i(u.uField, 0);
      gl.uniform1f(u.uFieldOn, field.targets.length && field.energy > 0.05 ? 1 : 0);
      gl.uniform2f(u.uCss, view.cssWidth, view.cssHeight);
      gl.uniform2f(u.uCanvas, view.width, view.height);
      gl.uniform1f(u.uBlock, view.block);
      gl.uniform1f(u.uFlow, flow);
      gl.uniform1f(u.uSpin, -0.4 + spin + steer.value + 2.6 * unwind * unwind);
      gl.uniform2f(u.uOffset, s.offset[0], s.offset[1]);
      gl.uniform3f(u.uColor1, ...s.color1);
      gl.uniform3f(u.uColor2, ...s.color2);
      gl.uniform3f(u.uColor3, ...s.color3);
      gl.uniform1f(u.uContrast, s.contrast);
      gl.uniform1f(u.uLighting, s.lighting);
      gl.uniform1f(u.uSwirl, Math.min(1, s.swirl + 0.55 * unwind));
      gl.uniform1f(u.uScale, s.scale);
      gl.uniform1i(u.uDetail, s.detail);
      gl.uniform4fv(u.uTwirls, twirlData);
      gl.uniform1f(u.uReveal, smoother(opening / 0.45));
      gl.uniform1f(u.uOpacity, s.opacity);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      const settling = Math.abs(steerTarget - steer.value) > 0.0005 || field.energy > 0.05 || twirls.length > 0;
      const busy = s.speed > 0 || s.rotation !== 0 || opening < 1 || settling;
      if (busy && visible && pageVisible) raf = requestAnimationFrame(frame);
    }

    function wake() {
      if (raf || lost || !visible || !pageVisible) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function resize() {
      resizePending = true;
      wake();
    }

    function locate(e) {
      const r = container.getBoundingClientRect();
      return {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
        inside: e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom,
      };
    }
    function onPointerMove(e) {
      const spot = locate(e);
      if (!pointer.ready || !pointer.inside) {
        pointer.lastX = spot.x;
        pointer.lastY = spot.y;
      }
      pointer.vx = spot.x - pointer.x;
      pointer.x = spot.x;
      pointer.y = spot.y;
      pointer.inside = spot.inside;
      pointer.ready = true;
      wake();
    }
    function onPointerDown(e) {
      const spot = locate(e);
      if (!spot.inside || !s.clickSwirl || reduced) return;
      // Clicks on buttons, links and the chat widget should not trigger a swirl.
      if (e.target.closest && e.target.closest('a, button, input, select, textarea, .chat-panel')) return;
      twirls.push({ x: spot.x, y: spot.y, age: 0, direction: pointer.vx < 0 ? 1 : -1 });
      if (twirls.length > MAX_TWIRLS) twirls.shift();
      wake();
    }
    function onLeave() {
      pointer.inside = false;
      wake();
    }
    function onPointerUp(e) {
      if (e.pointerType !== 'mouse') onLeave();
    }
    function onVisibility() {
      pageVisible = document.visibilityState !== 'hidden';
      wake();
    }
    function onLost(e) {
      e.preventDefault();
      lost = true;
      cancelAnimationFrame(raf);
      raf = 0;
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', onVisibility);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', () => {
      instance.destroy();
      instance = SwirlBackground(container, options);
    });

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    const intersection = new IntersectionObserver((entries) => {
      visible = entries.some((en) => en.isIntersecting);
      wake();
    });
    intersection.observe(container);

    resize();

    let instance = {
      destroy() {
        cancelAnimationFrame(raf);
        resizeObserver.disconnect();
        intersection.disconnect();
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        document.documentElement.removeEventListener('pointerleave', onLeave);
        document.removeEventListener('visibilitychange', onVisibility);
        if (!gl.isContextLost()) {
          dropField();
          gl.deleteVertexArray(vao);
          gl.deleteProgram(paintProgram.program);
          if (fieldProgram) gl.deleteProgram(fieldProgram.program);
        }
        canvas.remove();
      },
    };
    return instance;
  }

  window.SwirlBackground = SwirlBackground;
})();
