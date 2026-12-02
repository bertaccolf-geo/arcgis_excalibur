/**
 * Módulo 1 – PESQUISAR
 * Lista as camadas de imagem com metadados do serviço, filtra por área de interesse
 * (retângulo desenhado no mapa) e por data, e monta a fila de imagens do projeto.
 */
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import Graphic from "@arcgis/core/Graphic.js";
import Extent from "@arcgis/core/geometry/Extent.js";
import * as webMercatorUtils from "@arcgis/core/geometry/support/webMercatorUtils.js";
import { h, section, showAlert } from "../components/ui.js";
import { state, emit, on } from "../map/state.js";

export function createPesquisar(panel, app) {
  const view = state.mapEl.view;
  const aoiLayer = new GraphicsLayer({ title: "Área de interesse", listMode: "hide" });
  state.mapEl.map.add(aoiLayer);

  let aoi = null;
  let drawing = false;
  let startPoint = null;
  let dateStart = null;
  let dateEnd = null;

  // ---------- Filtros ----------
  const drawBtn = h("calcite-button", { "icon-start": "rectangle", appearance: "outline", scale: "s", onclick: () => toggleDrawing() }, "Desenhar retângulo");
  const extentBtn = h(
    "calcite-button",
    { "icon-start": "extent", appearance: "outline", scale: "s", onclick: () => setAoi(view.extent.clone()) },
    "Usar extensão atual"
  );
  const clearBtn = h("calcite-button", { "icon-start": "x", appearance: "transparent", kind: "neutral", scale: "s", onclick: () => setAoi(null) }, "Limpar área");
  const aoiStatus = h("p", { class: "muted", role: "status", text: "Nenhuma área de interesse definida." });

  const dpStart = h("calcite-input-date-picker", { label: "Data inicial", placeholder: "Início", scale: "s", clearable: true });
  const dpEnd = h("calcite-input-date-picker", { label: "Data final", placeholder: "Fim", scale: "s", clearable: true });
  dpStart.addEventListener("calciteInputDatePickerChange", () => {
    dateStart = dpStart.valueAsDate ?? null;
    render();
  });
  dpEnd.addEventListener("calciteInputDatePickerChange", () => {
    dateEnd = dpEnd.valueAsDate ?? null;
    render();
  });

  const filterSummary = h("p", { class: "muted", role: "status" });
  const imageList = h("div", { class: "stack" });
  const queueList = h("div", { class: "stack" });

  panel.append(
    h(
      "div",
      { class: "panel-body" },
      h(
        "p",
        { class: "muted" },
        "No Excalibur, a pesquisa começa pela área e pelo período de interesse. Os metadados abaixo são lidos diretamente dos serviços de imagem."
      )
    ),
    section(
      "Filtros",
      "Área de interesse e período",
      h(
        "div",
        { class: "stack" },
        h("calcite-label", { scale: "s" }, "Área de interesse", h("div", { class: "row" }, drawBtn, extentBtn, clearBtn)),
        aoiStatus,
        h("div", { class: "row" }, h("calcite-label", { scale: "s" }, "De", dpStart), h("calcite-label", { scale: "s" }, "Até", dpEnd))
      )
    ),
    section("Imagens disponíveis", "Título, data, sensor e resolução", filterSummary, imageList),
    section("Fila do projeto", "Imagens selecionadas para análise", queueList)
  );

  // ---------- Desenho do retângulo ----------
  function toggleDrawing(force) {
    drawing = force ?? !drawing;
    document.body.classList.toggle("drawing-aoi", drawing);
    drawBtn.textContent = drawing ? "Arraste no mapa…" : "Desenhar retângulo";
    drawBtn.setAttribute("appearance", drawing ? "solid" : "outline");
    if (drawing) showAlert({ title: "Desenhe a área de interesse", message: "Clique e arraste no mapa para desenhar o retângulo. Esc cancela.", kind: "info" });
  }

  view.on("drag", (event) => {
    if (!drawing) return;
    event.stopPropagation();
    const p = view.toMap({ x: event.x, y: event.y });
    if (!p) return;
    if (event.action === "start") startPoint = p;
    if (!startPoint) return;
    const ext = new Extent({
      xmin: Math.min(startPoint.x, p.x),
      ymin: Math.min(startPoint.y, p.y),
      xmax: Math.max(startPoint.x, p.x),
      ymax: Math.max(startPoint.y, p.y),
      spatialReference: view.spatialReference
    });
    drawAoi(ext);
    if (event.action === "end") {
      startPoint = null;
      toggleDrawing(false);
      setAoi(ext);
    }
  });
  view.on("key-down", (event) => {
    if (drawing && event.key === "Escape") toggleDrawing(false);
  });

  function drawAoi(ext) {
    aoiLayer.removeAll();
    if (!ext) return;
    aoiLayer.add(
      new Graphic({
        geometry: ext,
        symbol: { type: "simple-fill", color: [154, 191, 26, 0.12], outline: { color: [154, 191, 26, 1], width: 2, style: "dash" } }
      })
    );
  }

  function setAoi(ext) {
    aoi = ext;
    drawAoi(ext);
    aoiStatus.textContent = ext
      ? `Área definida: ${(ext.width / 1000).toFixed(1)} × ${(ext.height / 1000).toFixed(1)} km (aprox.).`
      : "Nenhuma área de interesse definida.";
    render();
  }

  // ---------- Filtro ----------
  const toViewSR = (extent) => {
    if (!extent) return null;
    if (extent.spatialReference?.equals?.(view.spatialReference)) return extent;
    if (webMercatorUtils.canProject(extent.spatialReference, view.spatialReference)) {
      return webMercatorUtils.project(extent, view.spatialReference);
    }
    return null; // sem projeção local: não filtra espacialmente
  };

  function matches(meta) {
    if (aoi) {
      const ext = toViewSR(meta.extent);
      if (ext && !aoi.intersects(ext)) return false;
    }
    if (dateStart && meta.date && meta.date < dateStart) return false;
    if (dateEnd && meta.date) {
      const end = new Date(dateEnd);
      end.setHours(23, 59, 59, 999);
      if (meta.date > end) return false;
    }
    return true;
  }

  // ---------- Renderização ----------
  function render() {
    const metas = ["A", "B"].map((k) => state.imageMeta[k]).filter(Boolean);
    const ok = metas.filter(matches);
    filterSummary.textContent = `${ok.length} de ${metas.length} imagens atendem aos filtros.`;
    imageList.replaceChildren(...metas.map((m) => imageCard(m, matches(m))));
    renderQueue();
  }

  function imageCard(meta, visible) {
    const inQueue = state.queue.includes(meta.key);
    return h(
      "article",
      { class: `image-card${visible ? "" : " filtered-out"}`, "aria-label": meta.label },
      h(
        "div",
        { class: "row" },
        h("h3", { text: meta.label }),
        h("calcite-chip", { scale: "s", appearance: "outline", kind: meta.source === "enterprise" ? "brand" : "neutral", label: "Origem" }, meta.source === "enterprise" ? "Enterprise" : "Demonstração")
      ),
      h(
        "dl",
        { class: "meta-list" },
        h("dt", { text: "Data" }),
        h("dd", { text: meta.dateLabel }),
        h("dt", { text: "Sensor" }),
        h("dd", { text: meta.sensor }),
        h("dt", { text: "Resolução" }),
        h("dd", { text: meta.resolution }),
        h("dt", { text: "Serviço" }),
        h("dd", { text: meta.serviceName || "—" })
      ),
      visible ? null : h("p", { class: "muted", text: "Fora dos filtros atuais." }),
      h(
        "div",
        { class: "row" },
        h(
          "calcite-button",
          {
            scale: "s",
            "icon-start": inQueue ? "check" : "plus",
            disabled: inQueue || !visible,
            onclick: () => addToQueue(meta.key)
          },
          inQueue ? "No projeto" : "Adicionar ao projeto"
        ),
        h(
          "calcite-button",
          { scale: "s", appearance: "transparent", "icon-start": "zoom-to-object", onclick: () => meta.extent && view.goTo(meta.extent).catch(() => {}) },
          "Ver extensão"
        )
      )
    );
  }

  function addToQueue(key) {
    if (!state.queue.includes(key)) state.queue.push(key);
    emit("queue", state.queue);
    showAlert({ title: "Imagem adicionada ao projeto", message: state.imageMeta[key].label, kind: "success" });
  }

  function renderQueue() {
    if (!state.queue.length) {
      queueList.replaceChildren(h("p", { class: "queue-empty", text: "Nenhuma imagem no projeto. Use “Adicionar ao projeto”." }));
      return;
    }
    const items = state.queue.map((key) => {
      const meta = state.imageMeta[key];
      return h(
        "calcite-list-item",
        { label: meta.label, description: `${meta.dateLabel} · ${meta.sensor}` },
        h("calcite-action", {
          slot: "actions-end",
          icon: "trash",
          text: `Remover ${meta.label} do projeto`,
          onclick: () => {
            state.queue = state.queue.filter((k) => k !== key);
            emit("queue", state.queue);
          }
        })
      );
    });
    queueList.replaceChildren(
      h("calcite-list", { label: "Fila de imagens do projeto" }, ...items),
      h(
        "calcite-button",
        { "icon-end": "arrow-right", width: "full", disabled: state.queue.length < 1, onclick: () => app.openModule("explorar") },
        "Explorar imagens do projeto"
      )
    );
  }

  on("queue", render);
  on("metadata", render);
  render();

  return {
    deactivate: () => toggleDrawing(false)
  };
}
