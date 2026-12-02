/**
 * Visualizador 360° equiretangular em WebGL, sem dependências.
 * Arraste (mouse/toque) para olhar ao redor, roda do mouse para zoom,
 * teclado: setas giram, +/- aproximam/afastam, 0 volta para a frente.
 */
const VERT = `
attribute vec2 pos;
varying vec2 vUv;
void main(){ vUv = pos; gl_Position = vec4(pos, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
uniform sampler2D tex;
uniform float yaw, pitch, fov, aspect;
varying vec2 vUv;
const float PI = 3.141592653589793;
void main(){
  float f = tan(fov * 0.5);
  vec3 d = normalize(vec3(vUv.x * f * aspect, vUv.y * f, -1.0));
  float cp = cos(pitch), sp = sin(pitch);
  d = vec3(d.x, d.y * cp - d.z * sp, d.y * sp + d.z * cp);
  float cy = cos(yaw), sy = sin(yaw);
  d = vec3(d.x * cy - d.z * sy, d.y, d.x * sy + d.z * cy);
  float lon = atan(d.x, -d.z);
  float lat = asin(clamp(d.y, -1.0, 1.0));
  gl_FragColor = texture2D(tex, vec2(fract(lon / (2.0 * PI) + 0.5), 0.5 - lat / PI));
}`;

/**
 * @param {HTMLVideoElement|HTMLImageElement} source  vídeo (textura atualizada a cada quadro) ou imagem (enviada uma vez)
 */
export function createPano360(source, { onViewChange, onClick } = {}) {
  const isVideo = source instanceof HTMLVideoElement;
  const ready = () => (isVideo ? source.readyState >= 2 : source.complete && source.naturalWidth > 0);
  const srcWidth = () => (isVideo ? source.videoWidth : source.naturalWidth);
  const canvas = document.createElement("canvas");
  canvas.className = "pano-canvas";
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "application");
  canvas.setAttribute(
    "aria-label",
    `${isVideo ? "Vídeo" : "Imagem"} 360°. Arraste ou use as setas para olhar ao redor; + e − para zoom; 0 para olhar à frente.`
  );

  const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
  if (!gl) return null;
  const isGL2 = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
  // Limite de 4096 px: acima disso o envio por quadro (8K ≈ 88 MB) trava a página
  const maxTex = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096);

  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "pos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, isGL2 ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const u = Object.fromEntries(["yaw", "pitch", "fov", "aspect"].map((n) => [n, gl.getUniformLocation(prog, n)]));
  const view = { yaw: 0, pitch: 0, fov: (75 * Math.PI) / 180 };
  let hasFrame = false;
  let disposed = false;

  // Vídeos maiores que o limite são reduzidos via canvas intermediário (acelerado por GPU)
  let scaler = null;
  const upload = () => {
    if (!ready() || (!isVideo && hasFrame)) return;
    try {
      if (srcWidth() > maxTex) {
        scaler ??= Object.assign(document.createElement("canvas"), { width: maxTex, height: maxTex / 2 });
        scaler.getContext("2d").drawImage(source, 0, 0, scaler.width, scaler.height);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, scaler);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
      }
      hasFrame = true;
    } catch (err) {
      console.warn("[Excalibur Explorer] Falha ao enviar a mídia para a GPU", err);
    }
  };

  const draw = () => {
    if (disposed) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform1f(u.yaw, view.yaw);
    gl.uniform1f(u.pitch, view.pitch);
    gl.uniform1f(u.fov, view.fov);
    gl.uniform1f(u.aspect, w / h);
    if (hasFrame) gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  // Atualiza a textura a cada novo quadro do vídeo
  const onFrame = () => {
    if (disposed) return;
    upload();
    draw();
    schedule();
  };
  const schedule = () => {
    if (source.requestVideoFrameCallback) source.requestVideoFrameCallback(onFrame);
    else requestAnimationFrame(() => (source.paused ? setTimeout(schedule, 100) : onFrame()));
  };
  if (isVideo) {
    schedule();
    source.addEventListener("seeked", () => (upload(), draw()));
    source.addEventListener("loadeddata", () => (upload(), draw()));
  } else {
    source.addEventListener("load", () => (upload(), draw()));
  }
  // A mídia pode já estar carregada antes de o visualizador existir
  if (ready()) requestAnimationFrame(() => (upload(), draw()));

  const notify = () => {
    draw();
    onViewChange?.(api.getView());
  };

  // ---------- Interação ----------
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch, t: performance.now() };
    canvas.setPointerCapture(e.pointerId);
  });
  // Clique (sem arrastar) → direção no 360° (lon relativa à frente do vídeo, lat), em radianos
  canvas.addEventListener("pointerup", (e) => {
    if (!drag || !onClick) return;
    const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
    if (moved < 5 && performance.now() - drag.t < 600) {
      const r = canvas.getBoundingClientRect();
      const dir = api.unproject(e.clientX - r.left, e.clientY - r.top);
      if (dir) onClick({ ...dir, x: e.clientX - r.left, y: e.clientY - r.top });
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const k = view.fov / canvas.clientHeight;
    view.yaw = drag.yaw - (e.clientX - drag.x) * k;
    view.pitch = clamp(drag.pitch + (e.clientY - drag.y) * k, -1.45, 1.45);
    notify();
  });
  const endDrag = () => (drag = null);
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom(e.deltaY > 0 ? 1.08 : 1 / 1.08);
    },
    { passive: false }
  );
  canvas.addEventListener("keydown", (e) => {
    const step = 0.12;
    const map = {
      ArrowLeft: () => (view.yaw -= step),
      ArrowRight: () => (view.yaw += step),
      ArrowUp: () => (view.pitch = clamp(view.pitch + step, -1.45, 1.45)),
      ArrowDown: () => (view.pitch = clamp(view.pitch - step, -1.45, 1.45)),
      "+": () => zoom(1 / 1.1),
      "=": () => zoom(1 / 1.1),
      "-": () => zoom(1.1),
      0: () => Object.assign(view, { yaw: 0, pitch: 0 })
    };
    if (map[e.key]) {
      e.preventDefault();
      map[e.key]();
      notify();
    }
  });
  const zoom = (factor) => {
    view.fov = clamp(view.fov * factor, (30 * Math.PI) / 180, (110 * Math.PI) / 180);
    notify();
  };
  new ResizeObserver(() => canvas.clientWidth > 0 && notify()).observe(canvas);

  const api = {
    canvas,
    /** yaw/pitch/fov em graus; hfov = campo de visão horizontal efetivo */
    getView() {
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      const hfov = 2 * Math.atan(Math.tan(view.fov / 2) * aspect);
      return { yaw: (((view.yaw * 180) / Math.PI) % 360 + 360) % 360, pitch: (view.pitch * 180) / Math.PI, fov: (view.fov * 180) / Math.PI, hfov: (hfov * 180) / Math.PI };
    },
    /** Pixel (CSS) → direção {lon, lat} em radianos; lon relativa à frente do vídeo. */
    unproject(px, py) {
      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      if (!W || !H) return null;
      const f = Math.tan(view.fov / 2);
      const vx = (2 * px) / W - 1;
      const vy = 1 - (2 * py) / H;
      let [x, y, z] = normalize([vx * f * (W / H), vy * f, -1]);
      const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
      [y, z] = [y * cp - z * sp, y * sp + z * cp];
      const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw);
      [x, z] = [x * cy - z * sy, x * sy + z * cy];
      return { lon: Math.atan2(x, -z), lat: Math.asin(clamp(y, -1, 1)) };
    },
    /** Direção {lon, lat} (rad) → pixel (CSS) no canvas, ou null se fora da vista. */
    project(lon, lat) {
      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      if (!W || !H) return null;
      let x = Math.cos(lat) * Math.sin(lon);
      let y = Math.sin(lat);
      let z = -Math.cos(lat) * Math.cos(lon);
      const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw);
      [x, z] = [x * cy + z * sy, -x * sy + z * cy];
      const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
      [y, z] = [y * cp + z * sp, -y * sp + z * cp];
      if (z >= -1e-3) return null; // atrás da câmera
      const f = Math.tan(view.fov / 2);
      const vx = x / -z / (f * (W / H));
      const vy = y / -z / f;
      if (Math.abs(vx) > 1.05 || Math.abs(vy) > 1.05) return null;
      return { x: ((vx + 1) / 2) * W, y: ((1 - vy) / 2) * H };
    },
    lookForward() {
      Object.assign(view, { yaw: 0, pitch: 0 });
      notify();
    },
    /** Centraliza a vista na direção {lon, lat} (rad), relativa à frente da mídia. */
    lookAt(lon, lat) {
      Object.assign(view, { yaw: lon, pitch: clamp(lat, -1.45, 1.45) });
      notify();
    },
    dispose() {
      disposed = true;
    }
  };
  return api;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const normalize = ([x, y, z]) => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
