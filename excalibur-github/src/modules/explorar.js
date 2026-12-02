/**
 * Módulo 2 – EXPLORAR
 * Imagem única, cortina (swipe), lado a lado sincronizado e oscilação (1,5 s),
 * além de ajustes de brilho, contraste, gama e presets de raster function.
 */
import Map from "@arcgis/core/Map.js";
import RasterFunction from "@arcgis/core/layers/support/RasterFunction.js";
import { h, section, showAlert } from "../components/ui.js";
import { state, emit, on } from "../map/state.js";
import { cloneImageryLayer, createBasemap } from "../map/layers.js";
import { syncViews } from "../map/sync.js";
import { currentTheme } from "../styles/theme.js";
import { prefersReducedMotion } from "../config/platform.js";

const MODES = [
  { value: "single", label: "Imagem única", help: "Mostra uma imagem por vez. Escolha a imagem ativa abaixo." },
  { value: "swipe", label: "Cortina", help: "Arraste a cortina para comparar Antes (A, à esquerda) e Depois (B, à direita)." },
  { value: "side", label: "Lado a lado", help: "Dois mapas sincronizados em extensão e zoom: A à esquerda, B à direita." },
  { value: "flicker", label: "Oscilação", help: "Alterna automaticamente entre A e B a cada 1,5 s para destacar mudanças." }
];

const FRIENDLY_RFT = [
  [/true\s*color|natural/i, "Cor natural"],
  [/false\s*color|infrared|nir/i, "Falsa cor"],
  [/ndvi/i, "NDVI (vegetação)"],
  [/stretch/i, "Realce (stretch)"],
  [/hillshade/i, "Sombreamento"]
];

export function createExplorar(panel, app) {
  const mapEl = state.mapEl;
  const { imageryA: A, imageryB: B } = state.layers;
  let flickerTimer = null;
  let flickerPaused = false;
  let syncHandle = null;
  let compareLayer = null;

  // ajustes por camada
  const adjust = { A: defaults(), B: defaults() };
  let target = "A";

  // ---------- UI: modo ----------
  const modeCtrl = h(
    "calcite-segmented-control",
    { "label-text": "Modo de comparação", width: "full", scale: "s", layout: "vertical" },
    ...MODES.map((m) => h("calcite-segmented-control-item", { value: m.value, checked: m.value === state.exploreMode || undefined }, m.label))
  );
  const modeHelp = h("p", { class: "muted", role: "status" });

  const activeCtrl = h(
    "calcite-segmented-control",
    { "label-text": "Imagem ativa", width: "full", scale: "s" },
    h("calcite-segmented-control-item", { value: "A", checked: true }, "A – Antes"),
    h("calcite-segmented-control-item", { value: "B" }, "B – Depois")
  );
  const activeWrap = h("div", { class: "stack" }, activeCtrl);

  const pauseBtn = h("calcite-button", { "icon-start": "pause", appearance: "outline", scale: "s", onclick: () => toggleFlickerPause() }, "Pausar");
  const flickerStatus = h("span", { class: "muted", role: "status", "aria-live": "polite" });
  const flickerWrap = h("div", { class: "row" }, pauseBtn, flickerStatus);

  modeCtrl.addEventListener("calciteSegmentedControlChange", () => setMode(modeCtrl.value));
  activeCtrl.addEventListener("calciteSegmentedControlChange", () => {
    state.activeImage = activeCtrl.value;
    applyMode();
  });

  // ---------- UI: ajustes ----------
  const targetCtrl = h(
    "calcite-segmented-control",
    { "label-text": "Aplicar ajustes em", width: "full", scale: "s" },
    h("calcite-segmented-control-item", { value: "A", checked: true }, "Imagem A"),
    h("calcite-segmented-control-item", { value: "B" }, "Imagem B")
  );
  const slider = (label, min, max, step, value) =>
    h("calcite-slider", { "label-text": label, min, max, step, value, "label-handles": true, scale: "s" });
  const sBright = slider("Brilho (%)", 0, 200, 5, 100);
  const sContrast = slider("Contraste (%)", 0, 200, 5, 100);
  const sGamma = slider("Gama", 0.2, 3, 0.1, 1);
  const presetSelect = h("calcite-select", { label: "Preset de raster function", scale: "s" });
  const draSwitch = h("calcite-switch", { label: "Ajuste dinâmico de faixa (DRA)" });
  const draLabel = h("calcite-label", { layout: "inline", scale: "s" }, draSwitch, "DRA – ajuste dinâmico de faixa");
  const serverNote = h("p", { class: "muted" });
  const resetBtn = h("calcite-button", { appearance: "outline", kind: "neutral", "icon-start": "reset", scale: "s", onclick: () => resetAdjust() }, "Restaurar original");

  targetCtrl.addEventListener("calciteSegmentedControlChange", () => {
    target = targetCtrl.value;
    syncAdjustUI();
  });
  [sBright, sContrast].forEach((s) => s.addEventListener("calciteSliderInput", () => readAdjust("effect")));
  sGamma.addEventListener("calciteSliderChange", () => readAdjust("server"));
  presetSelect.addEventListener("calciteSelectChange", () => readAdjust("server"));
  draSwitch.addEventListener("calciteSwitchChange", () => readAdjust("server"));

  panel.append(
    section("Modo de comparação", "Antes × depois", h("div", { class: "stack" }, modeCtrl, modeHelp, activeWrap, flickerWrap)),
    section(
      "Ajustes de visualização",
      "Brilho, contraste, gama e presets",
      h("div", { class: "stack" }, targetCtrl, sBright, sContrast, sGamma, h("calcite-label", { scale: "s" }, "Preset (raster function)", presetSelect), draLabel, serverNote, resetBtn)
    )
  );

  // ---------- Modos ----------
  async function setMode(mode) {
    await cleanup();
    state.exploreMode = mode;
    if (modeCtrl.value !== mode) modeCtrl.value = mode;
    applyMode();
    if (mode === "swipe") startSwipe();
    if (mode === "side") await startSideBySide();
    if (mode === "flicker") startFlicker();
    emit("explore-mode", mode);
  }

  function applyMode() {
    const mode = state.exploreMode;
    modeHelp.textContent = MODES.find((m) => m.value === mode)?.help ?? "";
    activeWrap.hidden = mode !== "single";
    flickerWrap.hidden = mode !== "flicker";
    if (mode === "single") {
      A.visible = state.activeImage === "A";
      B.visible = true;
    } else if (mode === "side") {
      A.visible = true;
      B.visible = false;
    } else {
      A.visible = true;
      B.visible = true;
    }
    renderBadges();
  }

  async function cleanup() {
    if (state.swipeEl) {
      state.swipeEl.remove();
      state.swipeEl = null;
    }
    stopFlicker();
    if (syncHandle) {
      syncHandle.remove();
      syncHandle = null;
    }
    if (state.compareEl && !state.compareEl.hidden) {
      state.compareEl.hidden = true;
      document.getElementById("maps").classList.remove("side-by-side");
    }
  }

  function startSwipe() {
    const swipe = h("arcgis-swipe", { "reference-element": "map-main", direction: "horizontal", props: { position: 50 } });
    swipe.startLayers = [A];
    swipe.endLayers = [B];
    swipe.addEventListener("arcgisSwipeChange", renderBadges);
    mapEl.append(swipe);
    state.swipeEl = swipe;
  }

  async function startSideBySide() {
    const compare = state.compareEl;
    if (!compareLayer) {
      try {
        compareLayer = await cloneImageryLayer(B);
      } catch (err) {
        showAlert({ title: "Não foi possível abrir o modo lado a lado", message: err.message, kind: "danger" });
        return setMode("single");
      }
    }
    // O <arcgis-map> cria um Map vazio por padrão: atribuímos o nosso uma única vez
    if (!compare.dataset.ready) {
      compare.map = new Map({ basemap: createBasemap(currentTheme()), layers: [compareLayer] });
      compare.dataset.ready = "1";
    }
    applyAdjustTo(compareLayer, adjust.B);
    compare.hidden = false;
    document.getElementById("maps").classList.add("side-by-side");
    await compare.viewOnReady();
    syncHandle = syncViews(mapEl.view, compare.view);
  }

  function startFlicker() {
    flickerPaused = false;
    pauseBtn.textContent = "Pausar";
    pauseBtn.setAttribute("icon-start", "pause");
    state.flickerVisible = "A";
    tickFlicker(true);
    flickerTimer = setInterval(() => tickFlicker(), 1500);
    if (prefersReducedMotion()) {
      showAlert({
        title: "Animação automática",
        message: "Seu sistema prefere movimento reduzido. Use “Pausar” a qualquer momento.",
        kind: "warning"
      });
    }
  }

  function tickFlicker(initial = false) {
    if (flickerPaused) return;
    if (!initial) state.flickerVisible = state.flickerVisible === "A" ? "B" : "A";
    A.visible = state.flickerVisible === "A";
    flickerStatus.textContent = `Exibindo: Imagem ${state.flickerVisible}`;
    renderBadges();
  }

  function toggleFlickerPause() {
    flickerPaused = !flickerPaused;
    pauseBtn.textContent = flickerPaused ? "Retomar" : "Pausar";
    pauseBtn.setAttribute("icon-start", flickerPaused ? "play" : "pause");
    flickerStatus.textContent = `${flickerPaused ? "Pausado em" : "Exibindo"}: Imagem ${state.flickerVisible}`;
  }

  function stopFlicker() {
    if (flickerTimer) clearInterval(flickerTimer);
    flickerTimer = null;
  }

  function renderBadges() {
    const el = document.getElementById("map-badges");
    const a = state.imageMeta.A;
    const b = state.imageMeta.B;
    const badge = (text, cls = "") => h("span", { class: `map-badge ${cls}`, text });
    const mode = state.exploreMode;
    const list = [];
    if (mode === "swipe") list.push(badge(`◀ Antes: ${a?.label ?? "A"}`), badge(`Depois: ${b?.label ?? "B"} ▶`, "b"));
    else if (mode === "side") list.push(badge(`Esquerda: ${a?.label ?? "A"}`), badge(`Direita: ${b?.label ?? "B"}`, "b"));
    else if (mode === "flicker") list.push(badge(`Oscilação – exibindo ${state.flickerVisible === "A" ? a?.label : b?.label}`, state.flickerVisible === "B" ? "b" : ""));
    else list.push(badge(`Imagem ativa: ${state.activeImage === "A" ? a?.label : b?.label}`, state.activeImage === "B" ? "b" : ""));
    el.replaceChildren(...list);
  }

  // ---------- Ajustes ----------
  function defaults() {
    return { brightness: 100, contrast: 100, gamma: 1, preset: "", dra: false };
  }

  const layerOf = (key) => (key === "A" ? A : B);
  const supportsServerRendering = (layer) => layer.type === "imagery";

  function buildPresetOptions(layer) {
    const infos = (layer.rasterFunctionInfos ?? []).filter((i) => i.name && i.name !== "None");
    const opts = [h("calcite-option", { value: "" }, "Original do serviço")];
    infos.forEach((i) => {
      const friendly = FRIENDLY_RFT.find(([re]) => re.test(i.name))?.[1];
      opts.push(h("calcite-option", { value: i.name }, friendly ? `${friendly} (${i.name})` : i.name));
    });
    return opts;
  }

  function syncAdjustUI() {
    const layer = layerOf(target);
    const a = adjust[target];
    sBright.value = a.brightness;
    sContrast.value = a.contrast;
    sGamma.value = a.gamma;
    draSwitch.checked = a.dra;
    const server = supportsServerRendering(layer);
    presetSelect.replaceChildren(...buildPresetOptions(layer));
    presetSelect.value = a.preset;
    sGamma.disabled = !server;
    draSwitch.disabled = !server;
    presetSelect.disabled = !server || presetSelect.childElementCount <= 1;
    serverNote.textContent = server
      ? "Gama, DRA e presets são processados pelo Image Server (raster functions dinâmicas)."
      : "Esta camada é cache (tiles): apenas brilho e contraste estão disponíveis. Gama, DRA e presets exigem ImageryLayer dinâmica.";
  }

  function readAdjust(kind) {
    const a = adjust[target];
    a.brightness = Number(sBright.value);
    a.contrast = Number(sContrast.value);
    a.gamma = Number(sGamma.value);
    a.preset = presetSelect.value ?? "";
    a.dra = Boolean(draSwitch.checked);
    applyAdjustTo(layerOf(target), a, kind);
    if (target === "B" && compareLayer) applyAdjustTo(compareLayer, a, kind);
  }

  function applyAdjustTo(layer, a, kind = "all") {
    if (kind !== "server") {
      layer.effect = a.brightness === 100 && a.contrast === 100 ? null : `brightness(${a.brightness}%) contrast(${a.contrast}%)`;
    }
    if (kind !== "effect" && supportsServerRendering(layer)) {
      const preset = a.preset ? new RasterFunction({ functionName: a.preset }) : null;
      if (a.gamma !== 1 || a.dra) {
        const bands = Math.min(layer.serviceRasterInfo?.bandCount ?? 3, 3);
        layer.rasterFunction = new RasterFunction({
          functionName: "Stretch",
          functionArguments: {
            StretchType: 6, // percent clip
            MinPercent: 0.25,
            MaxPercent: 0.25,
            UseGamma: a.gamma !== 1,
            Gamma: Array(bands).fill(a.gamma),
            DRA: a.dra,
            ...(preset ? { Raster: preset } : {})
          },
          outputPixelType: "u8"
        });
      } else {
        layer.rasterFunction = preset;
      }
    }
  }

  function resetAdjust() {
    adjust[target] = defaults();
    applyAdjustTo(layerOf(target), adjust[target]);
    if (target === "B" && compareLayer) applyAdjustTo(compareLayer, adjust.B);
    syncAdjustUI();
  }

  on("theme", (t) => {
    if (state.compareEl?.dataset.ready) state.compareEl.map.basemap = createBasemap(t);
  });

  syncAdjustUI();
  applyMode();

  // API para outros módulos
  app.setExploreMode = setMode;

  /** Qual imagem está visível no ponto da geometria (rastreabilidade das observações). */
  app.activeImageFor = (geometry) => {
    const mode = state.exploreMode;
    if (mode === "flicker") return state.flickerVisible;
    if (mode === "side") return "A";
    if (mode === "swipe" && state.swipeEl) {
      const point = geometry.type === "point" ? geometry : geometry.extent?.center;
      const screen = point ? mapEl.view.toScreen(point) : null;
      const pos = state.swipeEl.position ?? 50;
      if (screen) return screen.x <= (mapEl.view.width * pos) / 100 ? "A" : "B";
    }
    return state.activeImage;
  };

  return {};
}
