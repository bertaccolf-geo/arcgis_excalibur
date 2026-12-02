/**
 * Módulo 3 – REGISTRAR (o coração da demo)
 * Medição de distância e área, coleta de observações com formulário Calcite e
 * rastreabilidade automática (fonte_imagem e data_imagem da imagem ativa).
 */
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import Graphic from "@arcgis/core/Graphic.js";
import { h, section, showAlert } from "../components/ui.js";
import { state, emit, on, analystName } from "../map/state.js";
import { queryAllObservations } from "../map/layers.js";
import { addObservation } from "../map/observations.js";
import { CATEGORIAS, PRIORIDADES, categoryColor } from "../data/categorias.js";
import { currentTheme } from "../styles/theme.js";

export function createRegistrar(panel, app) {
  const mapEl = state.mapEl;
  const sketchLayer = new GraphicsLayer({ title: "Rascunho de observação", listMode: "hide" });
  mapEl.map.add(sketchLayer);
  let pending = null; // gráfico aguardando formulário
  let measureEl = null;

  // ---------- Medição ----------
  const measureCtrl = h(
    "calcite-segmented-control",
    { "label-text": "Ferramenta de medição", width: "full", scale: "s" },
    h("calcite-segmented-control-item", { value: "none", checked: true }, "Nenhuma"),
    h("calcite-segmented-control-item", { value: "distance", "icon-start": "measure-line" }, "Distância"),
    h("calcite-segmented-control-item", { value: "area", "icon-start": "measure-area" }, "Área")
  );
  const measureHost = h("div");
  measureCtrl.addEventListener("calciteSegmentedControlChange", () => setMeasurement(measureCtrl.value));

  async function setMeasurement(tool) {
    if (measureCtrl.value !== tool) measureCtrl.value = tool;
    if (measureEl) {
      measureEl.remove();
      measureEl = null;
    }
    if (tool === "none") return;
    await sketch.cancel?.();
    measureEl = h(tool === "distance" ? "arcgis-distance-measurement-2d" : "arcgis-area-measurement-2d", {
      "reference-element": "map-main"
    });
    measureEl.unit = "metric";
    measureHost.replaceChildren(measureEl);
    await measureEl.componentOnReady?.();
    measureEl.start?.();
  }

  // ---------- Coleta ----------
  const sketch = h("arcgis-sketch", {
    "reference-element": "map-main",
    layout: "horizontal",
    "creation-mode": "single",
    "hide-selection-tools-lasso-selection": true,
    "hide-selection-tools-rectangle-selection": true,
    "hide-create-tools-circle": true,
    "hide-create-tools-polyline": true,
    "hide-settings-menu": true,
    "hide-snapping-controls": true,
    "hide-labels-toggle": true,
    "hide-duplicate-button": true,
    label: "Ferramentas de desenho de observação"
  });
  sketch.layer = sketchLayer;
  sketch.addEventListener("arcgisCreate", (event) => {
    const { state: st, graphic } = event.detail;
    if (st === "start" && measureEl) setMeasurement("none");
    if (st === "complete" && graphic) openForm(graphic);
  });

  const catSelect = h(
    "calcite-select",
    { label: "Categoria", scale: "s" },
    ...CATEGORIAS.map((c) => h("calcite-option", { value: c.value }, c.value))
  );
  const priCtrl = h(
    "calcite-segmented-control",
    { "label-text": "Prioridade", width: "full", scale: "s" },
    ...PRIORIDADES.map((p, i) => h("calcite-segmented-control-item", { value: p, checked: i === 1 || undefined }, p))
  );
  const descInput = h("calcite-text-area", { label: "Descrição", placeholder: "Descreva o que foi observado (use dados fictícios)", "max-length": 500, rows: 3, scale: "s" });
  const analystInput = h("calcite-input-text", { label: "Analista", scale: "s" });
  const geomNotice = h("calcite-notice", { open: true, kind: "brand", scale: "s", icon: "pin" }, h("div", { slot: "message" }));
  const traceBox = h("div", { class: "traceability", "aria-live": "polite" });
  const saveBtn = h("calcite-button", { "icon-start": "save", onclick: () => save() }, "Salvar observação");
  const cancelBtn = h("calcite-button", { appearance: "outline", kind: "neutral", onclick: () => closeForm(true) }, "Cancelar");

  const form = h(
    "form",
    { class: "stack", hidden: true, "aria-label": "Formulário de observação", onsubmit: (e) => (e.preventDefault(), save()) },
    geomNotice,
    h("calcite-label", { scale: "s" }, "Categoria", catSelect),
    priCtrl,
    h("calcite-label", { scale: "s" }, "Descrição", descInput),
    h("calcite-label", { scale: "s" }, "Analista", analystInput),
    traceBox,
    h("div", { class: "row" }, saveBtn, cancelBtn)
  );

  /** @param {object} [source] fonte explícita (ex.: quadro do vídeo 360°) em vez da imagem ativa */
  function openForm(graphic, source) {
    pending = graphic;
    const meta = source ?? state.imageMeta[app.activeImageFor(graphic.geometry)];
    pending._meta = meta;
    geomNotice.querySelector('[slot="message"]').textContent =
      graphic.geometry.type === "point" ? "Ponto capturado no mapa." : "Área capturada no mapa.";
    traceBox.replaceChildren(
      h("strong", { text: "Rastreabilidade automática" }),
      h("div", { text: `fonte_imagem: ${meta?.label ?? "—"}` }),
      h("div", { text: `data_imagem: ${meta?.dateLabel ?? "—"}` }),
      h("div", {
        class: "muted",
        text: source
          ? "Preenchidos a partir da mídia georreferenciada (vídeo/imagem) e do instante em que a observação foi registrada."
          : "Preenchidos a partir da imagem ativa no momento do registro, como no Excalibur."
      })
    );
    analystInput.value = analystName();
    form.hidden = false;
    requestAnimationFrame(() => catSelect.setFocus?.());
  }

  function closeForm(discard) {
    if (discard && pending) sketchLayer.remove(pending);
    pending = null;
    form.hidden = true;
    descInput.value = "";
  }

  async function save() {
    if (!pending) return;
    const meta = pending._meta;
    const values = {
      categoria: catSelect.value,
      descricao: (descInput.value ?? "").slice(0, 500),
      prioridade: priCtrl.value,
      fonte_imagem: meta?.label ?? "",
      data_imagem: meta?.date?.getTime() ?? null,
      analista: (analystInput.value || analystName()).slice(0, 100),
      criado_em: Date.now()
    };
    saveBtn.loading = true;
    try {
      await addObservation(pending.geometry, values);
      sketchLayer.remove(pending);
      closeForm(false);
      showAlert({
        title: "Observação registrada",
        message: `${values.categoria} · ${values.fonte_imagem}${state.mode === "demo" ? " (salva apenas nesta sessão)" : ""}`,
        kind: "success"
      });
    } catch (error) {
      showAlert({ title: "Não foi possível salvar a observação", message: `${error.message} Verifique as permissões de edição da camada.`, kind: "danger", autoClose: false });
    } finally {
      saveBtn.loading = false;
    }
  }

  // ---------- Contador ----------
  const counter = h("ul", { class: "counter-list", "aria-label": "Observações por categoria" });
  const totalEl = h("p", { class: "muted", role: "status" });
  const filterNotice = h(
    "calcite-notice",
    { kind: "warning", scale: "s", icon: "filter", closable: false },
    h("div", { slot: "message" }),
    h("calcite-link", { slot: "link", onclick: () => setFilter(null) }, "Limpar filtro")
  );

  async function refreshCounter() {
    const rows = await queryAllObservations(state.layers.observations);
    const mode = currentTheme();
    totalEl.textContent = `Total: ${rows.length} observação(ões).`;
    counter.replaceChildren(
      ...CATEGORIAS.map((c) => {
        const n = rows.filter((r) => r.categoria === c.value).length;
        return h(
          "li",
          {},
          h("span", { class: "swatch", style: `background:${categoryColor(c.value, mode)}`, "aria-hidden": "true" }),
          h("calcite-icon", { icon: c.icon, scale: "s", "aria-hidden": "true" }),
          h("span", { text: c.value }),
          h("span", { class: "count", text: String(n) })
        );
      })
    );
  }

  /** Filtra as camadas de observação por categorias (null remove o filtro). */
  function setFilter(categories) {
    const expr = categories?.length ? `categoria IN (${categories.map((c) => `'${c.replaceAll("'", "''")}'`).join(", ")})` : null;
    state.layers.observations.forEach((l) => (l.definitionExpression = expr));
    filterNotice.open = Boolean(expr);
    filterNotice.querySelector('[slot="message"]').textContent = expr ? `Exibindo apenas: ${categories.join(", ")}.` : "";
    emit("observations-changed");
  }

  panel.append(
    section("Medição", "Rotas, perímetros e áreas", h("div", { class: "stack" }, measureCtrl, measureHost)),
    section(
      "Nova observação",
      "Ponto ou área sobre a imagem",
      h(
        "div",
        { class: "stack" },
        h("p", { class: "muted" }, "Escolha ponto, polígono ou retângulo, desenhe no mapa e complete o formulário."),
        sketch,
        form
      )
    ),
    section("Observações por categoria", "Contador em tempo real", h("div", { class: "stack" }, filterNotice, totalEl, counter))
  );
  filterNotice.open = false;

  on("observations-changed", refreshCounter);
  on("theme", refreshCounter);
  refreshCounter();

  app.startMeasurement = setMeasurement;
  app.setObservationFilter = setFilter;
  app.setDefaultCategory = (cat) => (catSelect.value = cat);
  /** Abre o formulário com um ponto já definido (ex.: posição do sensor no vídeo 360°). */
  app.recordObservationAt = async (geometry, source) => {
    if (pending) closeForm(true);
    const graphic = new Graphic({
      geometry,
      symbol: { type: "simple-marker", style: "diamond", size: 14, color: [154, 191, 26, 1], outline: { color: [25, 39, 28, 1], width: 1.5 } }
    });
    sketchLayer.add(graphic);
    await app.openModule("registrar");
    openForm(graphic, source);
  };

  return {
    deactivate: () => {
      setMeasurement("none");
      sketch.cancel?.();
    }
  };
}
