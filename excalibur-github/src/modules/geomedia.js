/**
 * Mídias georreferenciadas (sem Video Server): vídeos e imagens, 360° ou comuns, ligados ao mapa.
 *
 * Fontes:
 * - configuradas no .env (VITE_GEOVIDEO_* = vídeo + trilha GPX; VITE_GEOIMAGE_* = imagem com posição fixa);
 * - abertas localmente pelo usuário (“Adicionar mídia”): o arquivo é lido no navegador por URL de objeto
 *   e NUNCA é enviado a servidor algum.
 *
 * Posição da câmera:
 * - vídeo com GPX: posição/rumo interpolados pelo tempo do vídeo (trajetória, cone de visão, busca pelo mapa);
 * - imagem ou vídeo sem GPX: posição fixa vinda do EXIF/XMP (GPS de drone/câmera 360°), do .env ou
 *   definida pelo usuário no mapa (“Posicionar no mapa” + “Alinhar rumo”). Ajustes ficam no localStorage.
 *
 * Anotação (monorrestituição): clique no 360° → direção (azimute + elevação). Com a posição/rumo e a altura
 * da câmera, a interseção com o solo (terreno plano) gera o ponto no mapa. O inverso também é feito:
 * observações próximas aparecem ancoradas dentro do 360°.
 */
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import Graphic from "@arcgis/core/Graphic.js";
import Polyline from "@arcgis/core/geometry/Polyline.js";
import Polygon from "@arcgis/core/geometry/Polygon.js";
import Point from "@arcgis/core/geometry/Point.js";
import * as webMercatorUtils from "@arcgis/core/geometry/support/webMercatorUtils.js";
import { h, section, showAlert, fmtDate } from "../components/ui.js";
import { createPano360 } from "../components/pano360.js";
import { parseGpx, positionAt, nearestPoint, offset, fmtClock, distance, bearing } from "../map/gpx.js";
import { readImageMeta } from "../map/imagemeta.js";
import { state, on, analystName } from "../map/state.js";
import { env, geovideoConfigured, geovideo2Configured, geoimageConfigured } from "../config/env.js";
import { addObservation, queryObservationLocations } from "../map/observations.js";
import { CATEGORIAS, PRIORIDADES, categoryColor } from "../data/categorias.js";
import { currentTheme } from "../styles/theme.js";

const RAD = Math.PI / 180;
const POSE_KEY = "excalibur-explorer-pose:";
const VIDEO_EXT = /\.(mp4|m4v|webm|mov)$/i;
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

// Distâncias dependem da altura da câmera (veículo ≈ 2,5 m; drone ≈ 30–120 m)
const fovRadius = (hgt) => Math.max(35, hgt * 2.5);
const maxGroundDist = (hgt) => Math.max(60, hgt * 20); // além disso a estimativa por terreno plano fica pouco confiável
const defaultDist = (hgt) => Math.max(20, hgt * 2); // cliques acima do horizonte
const overlayRadius = (hgt) => Math.max(80, hgt * 25);

const toMap = (lon, lat) => webMercatorUtils.geographicToWebMercator(new Point({ longitude: lon, latitude: lat }));
const lineToMap = (coords) => webMercatorUtils.geographicToWebMercator(new Polyline({ paths: [coords], spatialReference: { wkid: 4326 } }));
const fileNameOf = (url) => {
  try {
    return decodeURIComponent(url.split(/[?#]/)[0].split("/").pop()) || url;
  } catch {
    return url;
  }
};
const shortName = (name, max = 42) => (name.length > max ? `${name.slice(0, max - 12)}…${name.slice(-10)}` : name);

export function createGeoMedia(app, { onItemsChanged } = {}) {
  const view = state.mapEl.view;
  /** @type {any[]} */
  const items = [];
  let cur = null;
  let paneEl = null;
  let active = false;
  let follow = true;
  let lastFollow = 0;
  let clickHandle = null;
  let mapMode = null; // "place" | "aim" | null
  let annotating = false;
  let draft = null; // { lon, lat, dist, azimuth, estimated, t, time }
  let nearby = []; // observações (WGS84) sobrepostas no 360°
  let seq = 0;

  // ---------- Gráficos no mapa ----------
  const layer = new GraphicsLayer({ title: "Mídia georreferenciada – sensor e campo de visão", listMode: "show" });
  const gPath = new Graphic({ symbol: { type: "simple-line", color: [0, 114, 187, 0.9], width: 3, style: "dash" } });
  const gDone = new Graphic({ symbol: { type: "simple-line", color: [154, 191, 26, 1], width: 4 } });
  const gFov = new Graphic({ symbol: { type: "simple-fill", color: [154, 191, 26, 0.28], outline: { color: [154, 191, 26, 1], width: 1.5 } } });
  const gSensor = new Graphic({
    symbol: { type: "simple-marker", style: "circle", size: 14, color: [0, 114, 187, 1], outline: { color: [255, 255, 255, 1], width: 2.5 } }
  });
  const gDraftRay = new Graphic({ symbol: { type: "simple-line", color: [242, 166, 0, 1], width: 2, style: "short-dot" } });
  const gDraft = new Graphic({
    symbol: { type: "simple-marker", style: "diamond", size: 16, color: [242, 166, 0, 1], outline: { color: [25, 39, 28, 1], width: 1.5 } }
  });
  layer.addMany([gPath, gDone, gFov, gDraftRay, gSensor, gDraft]);

  // ---------- Itens de mídia ----------
  function loadSaved(fileName) {
    try {
      return JSON.parse(localStorage.getItem(POSE_KEY + fileName) || "null");
    } catch {
      return null;
    }
  }
  function savePose(item) {
    try {
      localStorage.setItem(
        POSE_KEY + item.fileName,
        JSON.stringify({ pose: item.track ? null : item.pose, cameraHeight: item.cameraHeight, envHeading: item.headingOverride ?? null })
      );
    } catch {
      /* armazenamento indisponível */
    }
  }

  function makeItem(cfg) {
    const item = {
      id: `m${++seq}`,
      origin: "config",
      kind: "video",
      projection: "auto",
      offset: 0,
      yawOffset: 0,
      cameraHeight: 2.5,
      pose: null,
      time: null,
      track: null,
      trackError: null,
      flat: false,
      ...cfg
    };
    const saved = loadSaved(item.fileName);
    if (saved?.pose && !item.trackUrl && !item.trackText) {
      item.pose = saved.pose;
      // Rumo do .env mudou desde o ajuste salvo: o .env prevalece
      if (Number.isFinite(item.headingOverride) && saved.envHeading !== item.headingOverride) item.pose.heading = item.headingOverride;
    }
    if (Number.isFinite(saved?.cameraHeight)) item.cameraHeight = saved.cameraHeight;

    if (item.kind === "video") {
      item.el = h("video", {
        class: "geovideo-source",
        src: item.src,
        preload: "auto",
        muted: true,
        playsinline: true,
        crossorigin: item.origin === "config" ? "anonymous" : undefined,
        "aria-label": item.title
      });
      item.el.muted = true;
      item.el.addEventListener("loadedmetadata", () => item === cur && onMeta());
      item.el.addEventListener("timeupdate", () => item === cur && onTime());
      item.el.addEventListener("seeked", () => item === cur && onTime());
      item.el.addEventListener("play", () => item === cur && setPlayUi(true));
      item.el.addEventListener("pause", () => item === cur && setPlayUi(false));
    } else {
      item.el = h("img", {
        class: "geovideo-source",
        src: item.src,
        alt: item.title,
        decoding: "async",
        crossorigin: item.origin === "config" ? "anonymous" : undefined
      });
    }
    item.el.addEventListener("error", () => {
      item.loadError = true;
      if (item === cur)
        showAlert({
          title: `Não foi possível carregar ${item.kind === "video" ? "o vídeo" : "a imagem"}`,
          message:
            item.origin === "config"
              ? "Verifique a URL no .env, o formato (MP4 H.264 / JPEG) e o CORS do servidor."
              : "Formato não suportado pelo navegador. Use MP4 (H.264) ou JPEG/PNG.",
          kind: "danger",
          autoClose: false
        });
    });
    items.push(item);
    return item;
  }

  if (geovideoConfigured) {
    makeItem({
      kind: "video",
      title: env.geovideoTitle,
      src: env.geovideoUrl,
      fileName: fileNameOf(env.geovideoUrl),
      trackUrl: env.geovideoTrackUrl,
      projection: env.geovideoProjection === "flat" ? "flat" : "equirectangular",
      offset: env.geovideoOffset,
      yawOffset: env.geovideoYawOffset,
      cameraHeight: env.geovideoCameraHeight
    });
  }
  if (geovideo2Configured) {
    makeItem({
      kind: "video",
      title: env.geovideo2Title,
      src: env.geovideo2Url,
      fileName: fileNameOf(env.geovideo2Url),
      trackUrl: env.geovideo2TrackUrl,
      projection: env.geovideo2Projection === "equirectangular" ? "equirectangular" : "flat",
      offset: env.geovideo2Offset,
      yawOffset: env.geovideo2YawOffset,
      cameraHeight: env.geovideo2CameraHeight
    });
  }
  if (geoimageConfigured) {
    const hasPos = env.geoimageLat !== null && env.geoimageLon !== null;
    makeItem({
      kind: "image",
      title: env.geoimageTitle,
      src: env.geoimageUrl,
      fileName: fileNameOf(env.geoimageUrl),
      projection: env.geoimageProjection === "flat" ? "flat" : "equirectangular",
      cameraHeight: env.geoimageCameraHeight,
      headingOverride: env.geoimageHeading, // null = usa o rumo dos metadados
      pose: hasPos ? { lon: env.geoimageLon, lat: env.geoimageLat, heading: env.geoimageHeading ?? 0 } : null,
      time: env.geoimageDate ? Date.parse(env.geoimageDate) || null : null,
      readMeta: true // posição do EXIF/XMP, se houver e o .env não definir
    });
  }

  /** Aguarda metadados, define 360° x plano, monta o visualizador e carrega a trilha. */
  async function prepare(item) {
    if (item.prepared) return;
    const el = item.el;
    if (item.kind === "video") {
      if (el.readyState < 1) await waitFor(el, "loadedmetadata");
    } else if (!(el.complete && el.naturalWidth)) {
      await waitFor(el, "load");
    }
    const w = item.kind === "video" ? el.videoWidth : el.naturalWidth;
    const hh = item.kind === "video" ? el.videoHeight : el.naturalHeight;
    if (item.projection === "auto") item.projection = w && Math.abs(w / hh - 2) < 0.05 ? "equirectangular" : "flat";
    item.is360 = item.projection === "equirectangular";
    item.size = w && hh ? `${w}×${hh}` : "—";

    if (item.readMeta && !item.pose) {
      try {
        const blob = await (await fetch(item.src)).blob();
        applyMeta(item, await readImageMeta(blob));
      } catch {
        /* sem metadados */
      }
    }
    if (item.trackUrl || item.trackText) await loadTrack(item);

    // Visualizador
    item.overlay = h("div", { class: "pano-overlay", "aria-hidden": "true" });
    item.hint = h("div", { class: "pano-hint", hidden: true, text: "Clique sobre o ponto a anotar (de preferência na base do objeto, no chão)." });
    item.stage = h("div", { class: "geovideo-stage" }, el, item.overlay, item.hint);
    if (item.is360) {
      try {
        item.pano = createPano360(el, { onViewChange: () => item === cur && updateMap(), onClick: (dir) => item === cur && onPanoClick(dir) });
      } catch (err) {
        console.warn("[Excalibur Explorer] WebGL indisponível para o 360°", err);
      }
      if (item.pano) {
        el.classList.add("pano-hidden");
        item.stage.insertBefore(item.pano.canvas, item.overlay);
      } else item.is360 = false;
    }
    item.prepared = true;
  }

  function applyMeta(item, meta) {
    if (Number.isFinite(meta.lat) && Number.isFinite(meta.lon) && !(meta.lat === 0 && meta.lon === 0) && !item.pose) {
      const override = Number.isFinite(item.headingOverride);
      item.pose = { lon: meta.lon, lat: meta.lat, heading: override ? item.headingOverride : Number.isFinite(meta.heading) ? meta.heading : 0 };
      item.poseSource = override ? "metadados (GPS) + rumo do .env" : "metadados do arquivo (GPS)";
    }
    if (Number.isFinite(meta.height) && meta.height > 0 && !loadSaved(item.fileName)) item.cameraHeight = Math.round(meta.height * 10) / 10;
    if (meta.date && !item.time) item.time = meta.date;
    if (meta.projection && item.projection === "auto") item.projection = meta.projection;
  }

  async function loadTrack(item) {
    try {
      let text = item.trackText;
      if (!text) {
        const res = await fetch(item.trackUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        text = await res.text();
      }
      item.track = parseGpx(text);
      item.trackError = null;
    } catch (err) {
      item.trackError = err;
      console.warn("[Excalibur Explorer] Falha ao carregar a trilha GPX", err);
    }
  }

  // ---------- Controles do painel de mídia ----------
  const titleText = h("strong");
  const typeChip = h("calcite-chip", { scale: "s", kind: "brand", appearance: "outline-fill", label: "Tipo" });
  const playBtn = h("calcite-button", { "icon-start": "play", scale: "s", label: "Reproduzir", onclick: () => togglePlay() }, "Reproduzir");
  const timeSlider = h("calcite-slider", { min: 0, max: 1, step: 0.1, value: 0, "label-text": "Posição no vídeo", scale: "s", class: "geovideo-slider" });
  const clock = h("span", { class: "geovideo-clock", "aria-live": "off", text: "00:00 / 00:00" });
  const speed = h(
    "calcite-select",
    { label: "Velocidade de reprodução", scale: "s", class: "geovideo-speed" },
    ...[0.25, 0.5, 1, 2].map((s) => h("calcite-option", { value: String(s), selected: s === 1 || undefined }, `${s}×`))
  );
  const forwardBtn = h("calcite-action", { icon: "compass-north-circle", text: "Olhar para a frente (centro da mídia)", scale: "s", onclick: () => cur?.pano?.lookForward() });
  const annotateBtn = h("calcite-button", { "icon-start": "pin", appearance: "outline", scale: "s", onclick: () => setAnnotating(!annotating) }, "Anotar na mídia");
  const annotateMapBtn = h(
    "calcite-button",
    { "icon-start": "map-pin", appearance: "outline", scale: "s", onclick: () => setMapMode(mapMode === "annotate" ? null : "annotate") },
    "Anotar no mapa"
  );
  const flatSwitch = h("calcite-switch", { label: "Ver quadro equiretangular (sem 360°)" });
  const flatLabel = h("calcite-label", { layout: "inline", scale: "s" }, flatSwitch, "Quadro plano");
  const videoCtrls = [playBtn, timeSlider, clock, speed];
  const telemetry = h("div", { class: "geovideo-telemetry", "aria-live": "polite" });
  const stageSlot = h("div", { class: "geomedia-stage-slot" });
  const paneContent = h(
    "div",
    { class: "geovideo" },
    h("div", { class: "geovideo-title" }, titleText, typeChip),
    stageSlot,
    h("div", { class: "geovideo-controls" }, ...videoCtrls, forwardBtn, annotateBtn, annotateMapBtn, flatLabel),
    telemetry
  );

  // Busca só quando o usuário solta o controle (vídeos 8K são caros para buscar) e ignora
  // eventos gerados pela atualização programática do valor (evita laço de buscas).
  let syncingSlider = false;
  const seekTo = (t) => {
    const v = cur?.el;
    if (cur?.kind !== "video" || !Number.isFinite(t) || Math.abs(t - v.currentTime) < 0.25) return;
    v.currentTime = t;
  };
  timeSlider.addEventListener("calciteSliderChange", () => {
    if (!syncingSlider) seekTo(Number(timeSlider.value));
  });
  speed.addEventListener("calciteSelectChange", () => cur?.kind === "video" && (cur.el.playbackRate = Number(speed.value)));
  flatSwitch.addEventListener("calciteSwitchChange", () => {
    if (!cur?.pano) return;
    cur.flat = flatSwitch.checked;
    applyFlat();
    if (cur.flat) setAnnotating(false);
    updateMap();
  });
  function applyFlat() {
    const flat = Boolean(cur.flat);
    cur.el.classList.toggle("pano-hidden", !flat);
    cur.pano.canvas.hidden = flat;
    cur.overlay.hidden = flat;
    annotateBtn.disabled = flat;
  }

  function onMeta() {
    timeSlider.max = Math.max(0.1, cur.el.duration || 0.1);
    updateClock();
  }
  function onTime() {
    syncingSlider = true;
    timeSlider.value = Math.round(cur.el.currentTime * 10) / 10;
    queueMicrotask(() => setTimeout(() => (syncingSlider = false), 0));
    updateClock();
    updateMap();
  }
  function togglePlay() {
    if (cur?.kind !== "video") return;
    if (cur.el.paused) cur.el.play().catch((e) => showAlert({ title: "Reprodução bloqueada", message: e.message, kind: "warning" }));
    else cur.el.pause();
  }
  function setPlayUi(playing) {
    playBtn.textContent = playing ? "Pausar" : "Reproduzir";
    playBtn.setAttribute("icon-start", playing ? "pause" : "play");
    playBtn.label = playing ? "Pausar" : "Reproduzir";
  }
  function updateClock() {
    clock.textContent = `${fmtClock(cur.el.currentTime)} / ${fmtClock(cur.el.duration || 0)}`;
  }

  // ---------- Posição atual da câmera ----------
  const mediaTime = (item = cur) => (item?.kind === "video" ? item.el.currentTime : 0);
  function poseNow(item = cur) {
    if (!item) return null;
    if (item.track) {
      const p = positionAt(item.track, mediaTime(item) + item.offset);
      return { ...p, heading: (p.heading + item.yawOffset + 360) % 360 };
    }
    if (item.pose) return { lon: item.pose.lon, lat: item.pose.lat, heading: item.pose.heading ?? 0, time: item.time, dist: 0, t: mediaTime(item) };
    return null;
  }

  /** Altura da câmera: da trilha (<height>), quando houver; senão a configurada. */
  const camHeight = (p) => (cur?.track?.hasHeight && Number.isFinite(p?.height) ? Math.max(0.5, p.height) : cur?.cameraHeight ?? 2.5);
  /** Alcance do cone: encurta quando o gimbal aponta para baixo (o quadro mostra o chão perto do drone). */
  function coneRadius(p) {
    const hgt = camHeight(p);
    const r = fovRadius(hgt);
    return cur?.track?.hasPitch && p.pitch < -10 ? Math.max(15, Math.min(r, (2 * hgt) / Math.tan(-p.pitch * RAD))) : r;
  }

  // ---------- Sincronização com o mapa ----------
  function updateMap() {
    if (!cur) {
      for (const g of [gPath, gDone, gFov, gSensor, gDraft, gDraftRay]) g.geometry = null;
      return;
    }
    gPath.geometry = cur.track ? lineToMap(cur.track.points.map((q) => [q.lon, q.lat])) : null;
    const p = poseNow();
    if (!p) {
      gSensor.geometry = gFov.geometry = gDone.geometry = null;
      telemetry.replaceChildren(h("span", { text: "Sem posição: use “Posicionar no mapa” no painel lateral." }));
      cur.overlay?.replaceChildren();
      return;
    }
    gSensor.geometry = toMap(p.lon, p.lat);

    if (cur.track) {
      const done = cur.track.points.filter((q) => q.t <= p.t).map((q) => [q.lon, q.lat]);
      done.push([p.lon, p.lat]);
      gDone.geometry = done.length > 1 ? lineToMap(done) : null;
    } else gDone.geometry = null;

    // Campo de visão: rumo da câmera + yaw do visualizador 360°
    const flat = cur.flat || !cur.pano;
    const v = !flat ? cur.pano.getView() : { yaw: 0, hfov: cur.is360 ? 360 : 90 };
    const dir = (p.heading + v.yaw) % 360;
    // hfov pode ser 0/NaN quando o painel está oculto (canvas sem largura): usa limites seguros
    const half = Math.min(Math.max(Number.isFinite(v.hfov) ? v.hfov : 90, 10), 170) / 2;
    const radius = coneRadius(p);
    const ring = [[p.lon, p.lat]];
    for (let i = 0; i <= 12; i++) ring.push(offset(p.lon, p.lat, radius, dir - half + (i * 2 * half) / 12));
    ring.push([p.lon, p.lat]);
    gFov.geometry = webMercatorUtils.geographicToWebMercator(new Polygon({ rings: [ring], spatialReference: { wkid: 4326 } }));

    const parts = [];
    if (p.time) parts.push(`${cur.track ? "Hora (GPX)" : "Data"}: ${new Date(p.time).toLocaleString("pt-BR")}`);
    parts.push(`Lat/Lon: ${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`);
    parts.push(`Rumo${cur.track?.hasCourse ? " da câmera" : ""}: ${Math.round(p.heading)}°`);
    if (cur.track?.hasPitch) parts.push(`Inclinação: ${Math.round(p.pitch)}°`);
    parts.push(`Altura da câmera${cur.track?.hasHeight ? " (GPX)" : ""}: ${Math.round(camHeight(p) * 10) / 10} m`);
    if (cur.track) parts.push(`Percorrido: ${Math.round(p.dist)} m de ${Math.round(cur.track.length)} m`);
    telemetry.replaceChildren(...parts.map((t) => h("span", { text: t })));

    renderOverlay(p);

    if (follow && cur.kind === "video" && !cur.el.paused && Date.now() - lastFollow > 1000) {
      lastFollow = Date.now();
      const inner = view.extent?.clone().expand(0.6);
      if (inner && !inner.contains(gSensor.geometry)) view.goTo(gSensor.geometry, { duration: 600 }).catch(() => {});
    }
  }

  // ---------- Anotação na mídia → mapa ----------
  function setAnnotating(activeNow) {
    if (activeNow && (!cur?.pano || cur.flat)) return;
    if (activeNow && !poseNow()) {
      showAlert({ title: "Defina a posição primeiro", message: "Use “Posicionar no mapa” no painel lateral para indicar onde a câmera estava.", kind: "warning" });
      return;
    }
    if (activeNow && mapMode) setMapMode(null);
    annotating = activeNow;
    cur?.stage?.classList.toggle("annotating", activeNow);
    if (cur?.hint) cur.hint.hidden = !activeNow;
    annotateBtn.setAttribute("appearance", activeNow ? "solid" : "outline");
    annotateBtn.textContent = activeNow ? "Cancelar anotação" : "Anotar na mídia";
    if (activeNow && cur.kind === "video") cur.el.pause();
  }

  /** Converte a direção clicada no 360° em ponto no solo. */
  function directionToGround(p, dir) {
    const hgt = camHeight(p);
    const maxD = maxGroundDist(hgt);
    const azimuth = (p.heading + dir.lon / RAD + 720) % 360;
    const below = -dir.lat; // rad abaixo do horizonte
    let dist = Math.min(defaultDist(hgt), maxD);
    let estimated = true;
    if (below > 1 * RAD) {
      dist = hgt / Math.tan(below);
      estimated = dist > maxD;
      dist = Math.min(dist, maxD);
    }
    const [lon, lat] = offset(p.lon, p.lat, dist, azimuth);
    return { lon, lat, dist, azimuth, estimated };
  }

  /** Direção (para o visualizador) de um ponto no solo visto da posição p. */
  function groundToDirection(p, target) {
    const d = Math.max(distance(p, target), 0.5);
    const b = bearing(p, target);
    return { lon: (((b - p.heading + 540) % 360) - 180) * RAD, lat: -Math.atan(camHeight(p) / d), d };
  }

  function onPanoClick(dir) {
    if (!annotating) return;
    const p = poseNow();
    if (!p) return;
    const g = directionToGround(p, dir);
    draft = { ...g, t: mediaTime(), time: p.time ?? null };
    gDraft.geometry = toMap(g.lon, g.lat);
    gDraftRay.geometry = lineToMap([[p.lon, p.lat], [g.lon, g.lat]]);
    setAnnotating(false);
    openAnnotationForm();
    renderOverlay(p);
  }

  // Formulário inline (a mídia continua visível)
  const aCat = h("calcite-select", { label: "Categoria", scale: "s" }, ...CATEGORIAS.map((c) => h("calcite-option", { value: c.value }, c.value)));
  const aPri = h(
    "calcite-segmented-control",
    { "label-text": "Prioridade", width: "full", scale: "s" },
    ...PRIORIDADES.map((p, i) => h("calcite-segmented-control-item", { value: p, checked: i === 1 || undefined }, p))
  );
  const aDesc = h("calcite-text-area", { label: "Descrição", placeholder: "O que foi observado na mídia", "max-length": 500, rows: 2, scale: "s" });
  const aInfo = h("div", { class: "traceability", "aria-live": "polite" });
  const aSave = h("calcite-button", { "icon-start": "save", scale: "s", onclick: () => saveAnnotation() }, "Salvar anotação");
  const aCancel = h("calcite-button", { appearance: "outline", kind: "neutral", scale: "s", onclick: () => clearDraft() }, "Cancelar");
  const annotationForm = h(
    "div",
    { class: "stack", hidden: true, "aria-label": "Anotação na mídia" },
    h("strong", { text: "Nova anotação" }),
    aInfo,
    h("calcite-label", { scale: "s" }, "Categoria", aCat),
    aPri,
    h("calcite-label", { scale: "s" }, "Descrição", aDesc),
    h("div", { class: "row" }, aSave, aCancel)
  );

  const sourceLabel = (item, t) =>
    `${item.kind === "video" ? "Vídeo" : "Imagem"}${item.is360 ? " 360°" : ""} ${item.fileName}${item.kind === "video" ? ` @ ${fmtClock(t)}` : ""}`;

  function openAnnotationForm() {
    const fromCam = Number.isFinite(draft.dist) ? `A ${draft.dist.toFixed(1)} m da câmera, rumo ${Math.round(draft.azimuth)}°` : "Câmera sem posição definida";
    aInfo.replaceChildren(
      h("strong", { text: draft.fromMap ? "Posição clicada no mapa" : "Posição calculada a partir da mídia" }),
      h("div", { text: fromCam }),
      h("div", { text: `Lat/Lon: ${draft.lat.toFixed(6)}, ${draft.lon.toFixed(6)}` }),
      h("div", { text: `fonte_imagem: ${sourceLabel(cur, draft.t)}` }),
      h("div", { text: `data_imagem: ${draft.time ? new Date(draft.time).toLocaleString("pt-BR") : "—"}` }),
      h("div", {
        class: "muted",
        text: draft.fromMap
          ? "Ponto exato no mapa, com a mídia como fonte. Clique de novo no mapa para ajustar; o losango laranja mostra onde ele cai na mídia."
          : draft.estimated
            ? "Posição estimada: o ponto clicado está acima do horizonte ou muito distante. Para maior precisão, clique na base do objeto (no chão)."
            : `Interseção com o solo (terreno plano, câmera a ${Math.round(camHeight(poseNow()) * 10) / 10} m). Precisão depende da posição, do rumo e do relevo.`
      })
    );
    annotationForm.hidden = false;
    requestAnimationFrame(() => aCat.setFocus?.());
  }

  function clearDraft() {
    if (mapMode === "annotate") setMapMode(null);
    draft = null;
    gDraft.geometry = null;
    gDraftRay.geometry = null;
    annotationForm.hidden = true;
    aDesc.value = "";
    updateMap();
  }

  async function saveAnnotation() {
    if (!draft) return;
    aSave.loading = true;
    try {
      const values = {
        categoria: aCat.value,
        prioridade: aPri.value,
        descricao: `${(aDesc.value ?? "").slice(0, 440)}${draft.estimated ? " [posição estimada]" : ""}`.trim(),
        fonte_imagem: `${sourceLabel(cur, draft.t)} (${draft.fromMap ? "anotação no mapa" : "anotação na mídia"}${
          Number.isFinite(draft.dist) ? `, ~${Math.round(draft.dist)} m da câmera` : ""
        })`.slice(0, 250),
        data_imagem: draft.time ? Math.round(draft.time) : null,
        analista: analystName(),
        criado_em: Date.now()
      };
      await addObservation(toMap(draft.lon, draft.lat), values);
      showAlert({
        title: "Anotação registrada no mapa",
        message: `${values.categoria} · ${values.fonte_imagem}${state.mode === "demo" ? " (salva apenas nesta sessão)" : ""}`,
        kind: "success"
      });
      clearDraft();
    } catch (error) {
      showAlert({ title: "Não foi possível salvar a anotação", message: error.message, kind: "danger", autoClose: false });
    } finally {
      aSave.loading = false;
    }
  }

  // ---------- Observações dentro do 360° (mapa → mídia) ----------
  async function refreshNearby() {
    nearby = await queryObservationLocations();
    const p = poseNow();
    if (p) renderOverlay(p);
  }

  function renderOverlay(p) {
    if (!cur?.pano || cur.overlay.hidden) return;
    const mode = currentTheme();
    const radius = overlayRadius(camHeight(p));
    const marks = [];
    const pin = (dir, color, label, cls = "") => {
      const s = cur.pano.project(dir.lon, dir.lat);
      if (!s) return;
      marks.push(h("div", { class: `pano-pin ${cls}`, style: `left:${s.x}px;top:${s.y}px;--pin:${color}`, title: label }, h("span", { class: "pano-pin-label", text: label })));
    };
    for (const o of nearby) {
      const d = distance(p, o);
      if (d > radius) continue;
      pin(groundToDirection(p, o), categoryColor(o.categoria, mode), `${o.categoria} · ${Math.round(d)} m`);
    }
    if (draft) pin(groundToDirection(p, draft), "#f2a600", "Nova anotação", "draft");
    cur.overlay.replaceChildren(...marks);
  }

  on("observations-changed", refreshNearby);
  on("theme", () => {
    const p = poseNow();
    if (p) renderOverlay(p);
  });

  // ---------- Posicionamento manual (imagens e vídeos sem GPX) ----------
  const mapHint = h("calcite-notice", { open: true, kind: "warning", scale: "s", icon: "cursor-click", hidden: true }, h("div", { slot: "message" }));
  function setMapMode(mode) {
    mapMode = mode;
    const msg = {
      place: "Clique no mapa no local onde a câmera estava.",
      aim: "Gire a vista para deixar um elemento reconhecível (esquina, prédio, praça) no CENTRO da tela e clique nesse elemento no mapa.",
      annotate: "Clique no mapa sobre o objeto que você vê na mídia. Pode clicar de novo para ajustar a posição antes de salvar."
    }[mode];
    if (mode && annotating) setAnnotating(false);
    mapHint.hidden = !msg;
    mapHint.querySelector("[slot=message]").textContent = msg ?? "";
    state.mapEl.style.cursor = mode ? "crosshair" : "";
    placeBtn.setAttribute("appearance", mode === "place" ? "solid" : "outline");
    aimBtn.setAttribute("appearance", mode === "aim" ? "solid" : "outline");
    for (const b of [annotateMapBtn, annotateMapPanelBtn]) {
      b.setAttribute("appearance", mode === "annotate" ? "solid" : "outline");
      b.textContent = mode === "annotate" ? "Cancelar anotação no mapa" : b === annotateMapBtn ? "Anotar no mapa" : "Anotar clicando no mapa";
    }
    if (mode === "annotate" && cur?.kind === "video") cur.el.pause();
  }
  const annotateMapPanelBtn = h(
    "calcite-button",
    { "icon-start": "map-pin", appearance: "outline", scale: "s", onclick: () => setMapMode(mapMode === "annotate" ? null : "annotate") },
    "Anotar clicando no mapa"
  );
  const placeBtn = h("calcite-button", { "icon-start": "pin-plus", appearance: "outline", scale: "s", onclick: () => setMapMode(mapMode === "place" ? null : "place") }, "Posicionar no mapa");
  const aimBtn = h("calcite-button", { "icon-start": "compass", appearance: "outline", scale: "s", onclick: () => setMapMode(mapMode === "aim" ? null : "aim") }, "Alinhar rumo pelo mapa");
  const headingSlider = h("calcite-slider", { min: 0, max: 359, step: 1, value: 0, "label-text": "Rumo do centro da mídia (graus)", "label-handles": true, scale: "s" });
  headingSlider.addEventListener("calciteSliderInput", () => {
    if (!cur?.pose) return;
    cur.pose.heading = Number(headingSlider.value);
    updateMap();
  });
  headingSlider.addEventListener("calciteSliderChange", () => cur?.pose && savePose(cur));
  const heightInput = h("calcite-input-number", { min: 0.5, max: 1000, step: 0.5, scale: "s", suffix: "m", label: "Altura da câmera em relação ao solo" });
  heightInput.addEventListener("calciteInputNumberChange", () => {
    const v = Number(heightInput.value);
    if (!cur || !(v > 0)) return;
    cur.cameraHeight = v;
    savePose(cur);
    updateMap();
  });
  const poseEditor = h(
    "div",
    { class: "stack" },
    h("div", { class: "row" }, placeBtn, aimBtn),
    headingSlider
  );
  const heightField = h("calcite-label", { scale: "s" }, "Altura da câmera (m) – veículo ≈ 2,5; drone = altura de voo", heightInput);

  // ---------- Adição local de mídias ----------
  const fileInput = h("input", { type: "file", multiple: true, accept: "video/*,image/*,.gpx", hidden: true });
  fileInput.addEventListener("change", async () => {
    const files = [...fileInput.files];
    fileInput.value = "";
    await addLocalFiles(files);
  });
  const addBtn = h("calcite-button", { "icon-start": "plus", appearance: "outline", scale: "s", width: "full", onclick: () => fileInput.click() }, "Adicionar mídia (vídeo, imagem, GPX)…");

  async function addLocalFiles(files) {
    const gpx = files.filter((f) => /\.gpx$/i.test(f.name));
    const media = files.filter((f) => f.type.startsWith("video/") || f.type.startsWith("image/") || VIDEO_EXT.test(f.name) || IMAGE_EXT.test(f.name));
    if (!media.length) {
      if (gpx.length && cur?.kind === "video") {
        cur.trackText = await gpx[0].text();
        cur.trackUrl = null;
        await loadTrack(cur);
        if (cur.trackError) showAlert({ title: "GPX inválido", message: cur.trackError.message, kind: "danger" });
        else showAlert({ title: "Trilha GPX associada", message: `${gpx[0].name} → ${cur.title}`, kind: "success" });
        renderPanel();
        updateMap();
        zoomToCurrent();
      } else showAlert({ title: "Nenhuma mídia reconhecida", message: "Selecione um vídeo (MP4/WebM), uma imagem (JPEG/PNG) e, opcionalmente, um GPX.", kind: "warning" });
      return;
    }
    const videos = media.filter((f) => f.type.startsWith("video/") || VIDEO_EXT.test(f.name));
    let last = null;
    for (const f of media) {
      const kind = videos.includes(f) ? "video" : "image";
      const meta = kind === "image" ? await readImageMeta(f).catch(() => ({})) : {};
      const item = makeItem({
        origin: "local",
        kind,
        title: f.name,
        fileName: f.name,
        src: URL.createObjectURL(f),
        cameraHeight: kind === "video" ? env.geovideoCameraHeight : 2.5,
        time: f.lastModified || null,
        // GPX vale para o vídeo quando há exatamente um vídeo na seleção
        trackText: kind === "video" && videos.length === 1 && gpx.length ? await gpx[0].text() : undefined
      });
      if (kind === "image") {
        item.time = null;
        applyMeta(item, meta);
        item.time ??= f.lastModified || null;
      }
      last = item;
    }
    renderPicker();
    onItemsChanged?.();
    await select(last);
    if (!poseNow()) setMapMode("place");
  }

  function removeCurrent() {
    if (cur?.origin !== "local") return;
    const item = cur;
    stopCurrent();
    items.splice(items.indexOf(item), 1);
    item.pano?.dispose();
    item.el.removeAttribute("src");
    URL.revokeObjectURL(item.src);
    cur = null;
    renderPicker();
    onItemsChanged?.();
    select(items[0] ?? null);
  }

  // ---------- Painel lateral ----------
  const picker = h("calcite-select", { label: "Mídia exibida", scale: "s" });
  picker.addEventListener("calciteSelectChange", () => select(items.find((i) => i.id === picker.value)));
  function renderPicker() {
    picker.replaceChildren(
      ...items.map((i) =>
        h(
          "calcite-option",
          { value: i.id, selected: i === cur || undefined },
          `${i.kind === "video" ? "▶" : "▣"} ${shortName(i.title)}${i.origin === "local" ? " (local)" : ""}`
        )
      )
    );
  }

  const followSwitch = h("calcite-switch", { checked: true, label: "Seguir o sensor no mapa" });
  followSwitch.addEventListener("calciteSwitchChange", () => (follow = followSwitch.checked));
  const detail = h("div", { class: "stack" });

  const panelSection = h(
    "div",
    { class: "stack" },
    section(
      "Mídias georreferenciadas",
      "Vídeos e imagens (360° ou comuns) ligados ao mapa",
      h(
        "div",
        { class: "stack" },
        h("calcite-label", { scale: "s" }, "Mídia exibida", picker),
        addBtn,
        fileInput,
        h("p", { class: "muted", text: "Arquivos adicionados aqui são abertos só neste navegador: não são enviados a nenhum servidor e somem ao recarregar a página." })
      )
    ),
    detail
  );

  function renderPanel() {
    if (!cur) {
      detail.replaceChildren(
        h(
          "calcite-notice",
          { open: true, kind: "info", scale: "s", icon: "information" },
          h("div", { slot: "message", text: "Nenhuma mídia carregada. Adicione um vídeo (com ou sem GPX) ou uma imagem, 360° ou comum." })
        )
      );
      return;
    }
    const rows = [
      ["Tipo", `${cur.kind === "video" ? "Vídeo" : "Imagem"} ${cur.is360 ? "360° equiretangular" : "plana"}`],
      ["Arquivo", shortName(cur.fileName, 34)],
      ["Resolução", cur.size],
      ["Origem", cur.origin === "local" ? "Local (não enviada)" : "Configurada (.env)"],
      ["Posição", cur.track ? "Trilha GPX" : cur.pose ? cur.poseSource ?? "Fixa (definida no mapa / .env)" : "Não definida"]
    ];
    if (cur.track) {
      rows.push(["Data", fmtDate(cur.track.start, true)], ["Duração (GPX)", fmtClock(cur.track.duration)], ["Extensão", `${Math.round(cur.track.length)} m`]);
    } else if (cur.time) rows.push(["Data", fmtDate(cur.time, true)]);

    const notices = [];
    if (cur.trackError)
      notices.push(h("calcite-notice", { open: true, kind: "danger", scale: "s", icon: "exclamation-mark-triangle" }, h("div", { slot: "message", text: `Falha ao ler a trilha GPX: ${cur.trackError.message}` })));
    if (!cur.track && !cur.pose)
      notices.push(
        h(
          "calcite-notice",
          { open: true, kind: "warning", scale: "s", icon: "pin-plus" },
          h("div", { slot: "message", text: "Esta mídia não tem posição (sem GPS nos metadados). Clique em “Posicionar no mapa” e depois no local da câmera." })
        )
      );
    if (cur.origin === "local")
      notices.push(h("calcite-notice", { open: true, kind: "brand", scale: "s", icon: "lock" }, h("div", { slot: "message", text: "Lembre-se da LGPD: use mídias sem rostos ou placas identificáveis (ou com desfoque) em apresentações." })));

    headingSlider.value = Math.round(cur.pose?.heading ?? 0);
    aimBtn.disabled = !cur.pose || !cur.pano;
    heightInput.value = String(cur.cameraHeight);

    detail.replaceChildren(
      section(
        shortName(cur.title, 40),
        cur.track ? "Sincronizada por trilha GPX" : "Posição fixa da câmera",
        h(
          "div",
          { class: "stack" },
          ...notices,
          h("dl", { class: "meta-list" }, ...rows.flatMap(([k, v]) => [h("dt", { text: k }), h("dd", { text: v })])),
          cur.track ? null : poseEditor,
          mapHint,
          cur.track?.hasHeight ? null : heightField, // altura vem da trilha
          cur.kind === "video" && cur.track ? h("calcite-label", { layout: "inline", scale: "s" }, followSwitch, "Seguir o sensor no mapa") : null,
          h("calcite-button", { "icon-start": "zoom-to-object", appearance: "outline", scale: "s", onclick: () => zoomToCurrent() }, cur.track ? "Ir para a trajetória" : "Ir para a posição"),
          annotationForm,
          cur.pano ? h("calcite-button", { "icon-start": "pin", scale: "s", onclick: () => setAnnotating(true) }, "Anotar um ponto na mídia") : null,
          annotateMapPanelBtn,
          h("calcite-button", { "icon-start": "map-pin", appearance: "outline", scale: "s", onclick: () => recordHere() }, "Registrar na posição da câmera"),
          cur.origin === "local" ? h("calcite-button", { "icon-start": "trash", appearance: "transparent", kind: "danger", scale: "s", onclick: () => removeCurrent() }, "Remover esta mídia da lista") : null,
          h(
            "p",
            { class: "muted" },
            cur.pano
              ? "Arraste a mídia para olhar ao redor: o cone verde no mapa mostra para onde você está olhando. Em “Anotar na mídia”, clique na mídia e o ponto é calculado no mapa; em “Anotar no mapa”, clique no objeto direto no mapa (mais preciso quando o georreferenciamento da mídia não é exato) e a mídia gira até ele. Observações próximas aparecem dentro do 360°."
              : "Mídia plana: o cone mostra a direção da câmera. Use “Anotar no mapa” para marcar o objeto direto no mapa, ou “Registrar na posição da câmera”, ambos com rastreabilidade da mídia."
          )
        )
      )
    );
  }

  function zoomToCurrent() {
    if (cur?.track) {
      // Trilha curta (drone quase parado): inclui o cone para não aproximar demais
      let ext = gPath.geometry?.extent?.clone();
      if (ext) {
        const maxH = cur.track.hasHeight ? Math.max(...cur.track.points.map((q) => q.height)) : cur.cameraHeight;
        const min = 2.4 * fovRadius(maxH); // metros (Web Mercator ≈ metros perto do equador)
        const c = ext.center;
        if (ext.width < min) Object.assign(ext, { xmin: c.x - min / 2, xmax: c.x + min / 2 });
        if (ext.height < min) Object.assign(ext, { ymin: c.y - min / 2, ymax: c.y + min / 2 });
        ext = ext.expand(1.6);
      }
      view.goTo(ext ?? gSensor.geometry).catch(() => {});
    }
    else if (gFov.geometry) view.goTo(gFov.geometry.extent.clone().expand(2.2)).catch(() => {});
  }

  /** Registra uma observação na posição atual da câmera, com rastreabilidade da mídia. */
  function recordHere() {
    const p = poseNow();
    if (!p) return setMapMode("place");
    if (cur.kind === "video") cur.el.pause();
    app.recordObservationAt?.(toMap(p.lon, p.lat), {
      label: sourceLabel(cur, mediaTime()),
      date: p.time ? new Date(p.time) : null,
      dateLabel: p.time ? new Date(p.time).toLocaleString("pt-BR") : "—"
    });
  }

  // ---------- Seleção e montagem ----------
  function stopCurrent() {
    if (!cur) return;
    if (cur.kind === "video") cur.el.pause();
    setAnnotating(false);
    setMapMode(null);
    if (draft) clearDraft();
  }

  async function select(item) {
    if (item === cur && item?.prepared) return;
    stopCurrent();
    cur = item ?? null;
    renderPicker();
    if (!cur) {
      renderPanel();
      updateMap();
      if (paneEl && active) paneEl.hidden = true;
      return;
    }
    detail.replaceChildren(h("p", { class: "muted", text: "Carregando mídia…" }));
    await prepare(cur);
    if (item !== cur) return; // trocou durante o carregamento
    mountPane();
    renderPanel();
    updateMap();
    zoomToCurrent();
  }

  function mountPane() {
    if (!paneEl || !active || !cur) return;
    titleText.textContent = cur.title;
    typeChip.textContent = `${cur.is360 ? "360°" : "Plana"} · ${cur.kind === "video" ? "vídeo" : "imagem"}${cur.track ? " · GPX" : ""}`;
    stageSlot.replaceChildren(cur.stage);
    const isVideo = cur.kind === "video";
    for (const c of videoCtrls) c.hidden = !isVideo;
    forwardBtn.hidden = annotateBtn.hidden = flatLabel.hidden = !cur.pano;
    if (cur.pano) {
      flatSwitch.checked = Boolean(cur.flat);
      applyFlat();
    }
    if (isVideo) {
      setPlayUi(!cur.el.paused);
      onMeta();
      onTime();
      speed.value = String(cur.el.playbackRate);
    }
    paneEl.replaceChildren(paneContent);
    paneEl.hidden = false;
  }

  function onMapClick(event) {
    if (!active || !cur) return;
    const [lon, lat] = webMercatorUtils.xyToLngLat(event.mapPoint.x, event.mapPoint.y);
    if (mapMode === "annotate") {
      event.stopPropagation();
      const p = poseNow();
      const target = { lon, lat };
      draft = {
        lon,
        lat,
        dist: p ? distance(p, target) : NaN,
        azimuth: p ? bearing(p, target) : NaN,
        estimated: false,
        fromMap: true,
        t: mediaTime(),
        time: p?.time ?? cur.time ?? null
      };
      gDraft.geometry = toMap(lon, lat);
      gDraftRay.geometry = p ? lineToMap([[p.lon, p.lat], [lon, lat]]) : null;
      // Gira o 360° para mostrar onde o ponto do mapa cai na mídia
      if (p && cur.pano && !cur.flat) {
        const dir = groundToDirection(p, target);
        cur.pano.lookAt(dir.lon, dir.lat);
      }
      openAnnotationForm();
      if (p) renderOverlay(p);
      return;
    }
    if (mapMode === "place") {
      event.stopPropagation();
      cur.pose = { lon, lat, heading: cur.pose?.heading ?? 0 };
      cur.poseSource = "Fixa (definida no mapa)";
      savePose(cur);
      setMapMode(null);
      renderPanel();
      updateMap();
      showAlert({ title: "Posição definida", message: "Agora ajuste o rumo: use “Alinhar rumo pelo mapa” ou o controle deslizante.", kind: "success" });
      return;
    }
    if (mapMode === "aim" && cur.pose) {
      event.stopPropagation();
      const yaw = cur.pano && !cur.flat ? cur.pano.getView().yaw : 0;
      cur.pose.heading = Math.round((bearing(cur.pose, { lon, lat }) - yaw + 720) % 360);
      savePose(cur);
      setMapMode(null);
      headingSlider.value = cur.pose.heading;
      updateMap();
      showAlert({ title: "Rumo alinhado", message: `Centro da mídia apontando para ${cur.pose.heading}°.`, kind: "success" });
      return;
    }
    if (cur.track && cur.kind === "video") {
      const { point, distance: d } = nearestPoint(cur.track, lon, lat);
      // tolerância de ~12 px na escala atual
      if (d <= Math.max(10, view.resolution * 12)) {
        event.stopPropagation();
        seekTo(Math.max(0, point.t - cur.offset));
      }
    }
  }

  renderPicker();
  renderPanel();

  return {
    panelSection,
    hasItems: () => items.length > 0,
    async activate(pane) {
      paneEl = pane;
      active = true;
      document.getElementById("map-badges").hidden = true;
      if (!state.mapEl.map.layers.includes(layer)) state.mapEl.map.add(layer);
      layer.visible = true;
      clickHandle ??= view.on("click", onMapClick);
      if (!cur && items.length) await select(items[0]);
      else if (cur) {
        mountPane();
        updateMap();
        zoomToCurrent();
      } else pane.hidden = true;
      await refreshNearby();
    },
    deactivate() {
      stopCurrent();
      active = false;
      layer.visible = false;
      document.getElementById("map-badges").hidden = false;
      clickHandle?.remove();
      clickHandle = null;
    }
  };
}

function waitFor(el, event) {
  return new Promise((resolve) => {
    const done = () => {
      el.removeEventListener(event, done);
      el.removeEventListener("error", done);
      resolve();
    };
    el.addEventListener(event, done);
    el.addEventListener("error", done);
  });
}
