/**
 * Módulo 5 – CENÁRIOS DE SEGURANÇA PÚBLICA
 * Seis cards ilustrativos; "Ver no mapa" aplica zoom, camadas e a ferramenta adequada.
 */
import { h, illustrativeChip } from "../components/ui.js";
import { state } from "../map/state.js";
import { CENARIOS } from "../data/cenarios.js";

export function createCenarios(panel, app) {
  const body = h(
    "div",
    { class: "panel-body" },
    h("p", { class: "muted", text: "Situações típicas da Segurança Pública. Todas usam dados fictícios e servem apenas para ilustrar o potencial do Excalibur." })
  );

  CENARIOS.forEach((c) => {
    body.append(
      h(
        "calcite-card",
        { class: "scenario-card", label: c.titulo },
        h("div", { slot: "heading", class: "row" }, h("calcite-icon", { icon: c.icon, scale: "m", "aria-hidden": "true" }), h("h3", { text: c.titulo })),
        h("div", { slot: "description" }, illustrativeChip()),
        h("p", {}, h("strong", { text: "Situação: " }), c.situacao),
        h("p", {}, h("strong", { text: "Como o Excalibur ajuda: " }), c.ajuda),
        h(
          "calcite-button",
          { slot: "footer-end", "icon-start": "map", scale: "s", onclick: () => run(c) },
          "Ver no mapa"
        )
      )
    );
  });
  panel.append(body);

  async function run(c) {
    const view = state.mapEl.view;
    const target =
      state.mode === "enterprise" && state.imageMeta.A?.source === "enterprise" && state.imageMeta.A.extent
        ? state.imageMeta.A.extent
        : { center: c.centro, zoom: c.zoom };
    view.goTo(target, { duration: 1200 }).catch(() => {});

    // Estado padrão antes de aplicar o cenário
    app.setObservationFilter?.(c.acao.filtro ?? null);
    const { modulo, modo, ferramenta, categoria } = c.acao;
    if (modulo === "explorar") {
      await app.setExploreMode(modo ?? "single");
      app.openModule("explorar");
    } else if (modulo === "registrar") {
      if (state.exploreMode !== "single") await app.setExploreMode("single");
      app.openModule("registrar");
      if (categoria) app.setDefaultCategory(categoria);
      if (ferramenta) app.startMeasurement(ferramenta);
    } else {
      app.openModule(modulo);
    }
  }

  return {};
}
