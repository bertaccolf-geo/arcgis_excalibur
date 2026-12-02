/**
 * Módulo 6 – COMPARTILHAR
 * Indicadores (total, por categoria, por data da imagem), exportação da vista (PNG),
 * relatório HTML imprimível, botão "Abrir no ArcGIS Excalibur", "Saiba mais" e feedback (Supabase opcional).
 */
import { Chart, BarController, BarElement, CategoryScale, LinearScale, Tooltip } from "chart.js";
import { h, section, showAlert, escapeHtml, fmtDate, downloadDataUrl } from "../components/ui.js";
import { state, on } from "../map/state.js";
import { queryAllObservations } from "../map/layers.js";
import { CATEGORIAS, categoryColor } from "../data/categorias.js";
import { excaliburUrl, supabaseConfigured, LINKS } from "../config/env.js";
import { currentTheme } from "../styles/theme.js";
import { createFeedbackForm } from "../components/feedback.js";

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip);

/** Rótulos de valor sobre as barras (rótulo direto, cor de texto, nunca a cor da série). */
const valueLabels = {
  id: "valueLabels",
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const ink = getComputedStyle(document.body).getPropertyValue("--chart-ink").trim() || "#333";
    ctx.save();
    ctx.fillStyle = ink;
    ctx.font = "600 11px 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "center";
    chart.getDatasetMeta(0).data.forEach((bar, i) => {
      const v = chart.data.datasets[0].data[i];
      if (v > 0) ctx.fillText(String(v), bar.x, bar.y - 6);
    });
    ctx.restore();
  }
};

export function createCompartilhar(panel, app) {
  let rows = [];
  let charts = [];
  let showTable = false;

  const totalTile = h("div", { class: "stat-tile" }, h("div", { class: "value", text: "0" }), h("div", { class: "label", text: "observações registradas" }));
  const catBox = h("div", { class: "chart-box" }, h("canvas", { role: "img", "aria-label": "Gráfico de barras: observações por categoria" }));
  const dateBox = h("div", { class: "chart-box" }, h("canvas", { role: "img", "aria-label": "Gráfico de barras: observações por data da imagem" }));
  const tableHost = h("div", { hidden: true });
  const tableSwitch = h("calcite-switch", { label: "Ver indicadores como tabela" });
  tableSwitch.addEventListener("calciteSwitchChange", () => {
    showTable = tableSwitch.checked;
    render();
  });

  // ---------- Exportação ----------
  const shotBtn = h("calcite-button", { "icon-start": "camera", appearance: "outline", scale: "s", onclick: () => exportScreenshot() }, "Exportar vista (PNG)");
  const reportBtn = h("calcite-button", { "icon-start": "file-report", appearance: "outline", scale: "s", onclick: () => exportReport() }, "Relatório imprimível");

  const excaliburBtn = excaliburUrl
    ? h("calcite-button", { href: excaliburUrl, target: "_blank", rel: "noopener noreferrer", "icon-end": "launch", width: "full", scale: "l" }, "Abrir no ArcGIS Excalibur")
    : h("calcite-button", { disabled: true, "icon-end": "launch", width: "full", scale: "l" }, "Abrir no ArcGIS Excalibur");
  const excaliburNote = excaliburUrl
    ? h("p", { class: "muted", text: "Abre o Excalibur do portal do cliente em nova aba (requer login e licença)." })
    : h("p", { class: "muted", text: "Configure VITE_EXCALIBUR_URL (ou VITE_PORTAL_URL) para habilitar o link para o Excalibur do portal." });

  const link = (href, text, desc) =>
    h("calcite-list-item", { label: text, description: desc, onclick: () => window.open(href, "_blank", "noopener,noreferrer") }, h("calcite-icon", { slot: "content-end", icon: "launch", scale: "s" }));

  panel.append(
    section(
      "Indicadores",
      "Resumo das observações",
      h("div", { class: "stack" }, totalTile, h("calcite-label", { layout: "inline", scale: "s" }, tableSwitch, "Ver como tabela"), h("strong", { text: "Observações por categoria" }), catBox, h("strong", { text: "Observações por data da imagem" }), dateBox, tableHost)
    ),
    section("Exportar", "Vista atual e relatório", h("div", { class: "row" }, shotBtn, reportBtn)),
    section("ArcGIS Excalibur", "Continue no aplicativo oficial", h("div", { class: "stack" }, excaliburBtn, excaliburNote)),
    section(
      "Saiba mais",
      "Links públicos",
      h(
        "calcite-list",
        { label: "Saiba mais sobre o ArcGIS Excalibur" },
        link(LINKS.oficial, "Página oficial do ArcGIS Excalibur", "esri.com (pt-br)"),
        link(LINKS.storymap, "StoryMap em português", "storymaps.arcgis.com"),
        link(LINKS.tutorial, "Tutorial: Get started with ArcGIS Excalibur", "learn.arcgis.com"),
        link(LINKS.novidades, "Novidades do Excalibur", "ArcGIS Blog")
      )
    ),
    supabaseConfigured ? section("Feedback", "Conte o que achou da demo", createFeedbackForm()) : null
  );

  // ---------- Indicadores ----------
  async function refresh() {
    rows = await queryAllObservations(state.layers.observations);
    render();
  }

  function aggregate() {
    const byCat = CATEGORIAS.map((c) => ({ label: c.value, value: rows.filter((r) => r.categoria === c.value).length }));
    const dateMap = new Map();
    rows.forEach((r) => {
      const key = r.data_imagem ? fmtDate(r.data_imagem) : "Sem data";
      const sortKey = r.data_imagem ? Number(r.data_imagem) : Number.MAX_SAFE_INTEGER;
      const cur = dateMap.get(key) ?? { label: key, value: 0, sortKey };
      cur.value += 1;
      dateMap.set(key, cur);
    });
    const byDate = [...dateMap.values()].sort((a, b) => a.sortKey - b.sortKey);
    return { byCat, byDate };
  }

  function render() {
    const { byCat, byDate } = aggregate();
    totalTile.querySelector(".value").textContent = String(rows.length);
    const filtered = state.layers.observations.some((l) => l.definitionExpression);
    totalTile.querySelector(".label").textContent = filtered
      ? "observações visíveis (filtro de cenário ativo – limpe em Registrar)"
      : "observações registradas";
    charts.forEach((c) => c.destroy());
    charts = [];
    catBox.hidden = dateBox.hidden = showTable;
    tableHost.hidden = !showTable;
    if (showTable) {
      tableHost.replaceChildren(table("Categoria", byCat), table("Data da imagem", byDate));
      return;
    }
    const mode = currentTheme();
    charts.push(barChart(catBox.querySelector("canvas"), byCat, byCat.map((d) => categoryColor(d.label, mode))));
    const single = mode === "dark" ? "#338ced" : "#257de0";
    charts.push(barChart(dateBox.querySelector("canvas"), byDate, byDate.map(() => single)));
  }

  function table(title, data) {
    return h(
      "table",
      { class: "data-table" },
      h("caption", { class: "muted", text: title }),
      h("thead", {}, h("tr", {}, h("th", { scope: "col", text: title }), h("th", { scope: "col", text: "Observações" }))),
      h("tbody", {}, ...data.map((d) => h("tr", {}, h("td", { text: d.label }), h("td", { class: "num", text: String(d.value) }))))
    );
  }

  function barChart(canvas, data, colors) {
    const css = getComputedStyle(document.body);
    const ink2 = css.getPropertyValue("--chart-ink-2").trim();
    const grid = css.getPropertyValue("--chart-grid").trim();
    const max = Math.max(1, ...data.map((d) => d.value));
    return new Chart(canvas, {
      type: "bar",
      data: {
        labels: data.map((d) => d.label),
        datasets: [{ data: data.map((d) => d.value), backgroundColor: colors, borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: "bottom", maxBarThickness: 32, categoryPercentage: 0.8, barPercentage: 0.9 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        layout: { padding: { top: 18 } },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (ctx) => ` ${ctx.parsed.y} observação(ões)` } }
        },
        scales: {
          x: { ticks: { color: ink2, font: { size: 10 }, maxRotation: 0, autoSkip: false, callback(v) { const l = this.getLabelForValue(v); return l.length > 12 ? l.split(" ") : l; } }, grid: { display: false }, border: { color: grid } },
          y: { beginAtZero: true, suggestedMax: max + 1, ticks: { color: ink2, precision: 0, font: { size: 10 } }, grid: { color: grid }, border: { display: false } }
        }
      },
      plugins: [valueLabels]
    });
  }

  // ---------- Exportação ----------
  async function takeShot() {
    return state.mapEl.view.takeScreenshot({ format: "png", width: 1600 });
  }

  async function exportScreenshot() {
    shotBtn.loading = true;
    try {
      const shot = await takeShot();
      downloadDataUrl(shot.dataUrl, `excalibur-explorer-vista-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.png`);
    } catch (err) {
      showAlert({ title: "Falha ao exportar a vista", message: err.message, kind: "danger" });
    } finally {
      shotBtn.loading = false;
    }
  }

  async function exportReport() {
    reportBtn.loading = true;
    try {
      const [shot] = await Promise.all([takeShot(), refresh()]);
      const html = buildReport(shot.dataUrl);
      const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      // Blob gerado pela própria aplicação (conteúdo escapado); sem "noopener" para detectar bloqueio de pop-up
      const win = window.open(url, "_blank");
      if (!win) downloadDataUrl(url, "relatorio-excalibur-explorer.html");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      showAlert({ title: "Falha ao gerar o relatório", message: err.message, kind: "danger" });
    } finally {
      reportBtn.loading = false;
    }
  }

  function buildReport(imageDataUrl) {
    const e = escapeHtml;
    const metaRows = ["A", "B"]
      .map((k) => state.imageMeta[k])
      .filter(Boolean)
      .map((m) => `<tr><td>${e(m.label)}</td><td>${e(m.dateLabel)}</td><td>${e(m.sensor)}</td><td>${e(m.resolution)}</td><td>${m.source === "enterprise" ? "ArcGIS Enterprise" : "Demonstração (público)"}</td></tr>`)
      .join("");
    const obsRows = rows
      .map((r) => `<tr><td>${e(r.categoria)}</td><td>${e(r.prioridade)}</td><td>${e(r.descricao)}</td><td>${e(r.fonte_imagem)}</td><td>${e(fmtDate(r.data_imagem))}</td><td>${e(r.analista)}</td><td>${e(fmtDate(r.criado_em, true))}</td></tr>`)
      .join("");
    const { byCat } = aggregate();
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório – Excalibur Explorer</title>
<style>
body{font-family:"Segoe UI",system-ui,sans-serif;color:#19271c;margin:24px;}
header{border-bottom:4px solid #9abf1a;margin-bottom:16px;padding-bottom:8px}
h1{font-size:20px;margin:0}h2{font-size:15px;margin:20px 0 6px;color:#0072bb}
.seal{display:inline-block;border:1px solid #0072bb;color:#0072bb;border-radius:999px;padding:2px 10px;font-size:12px}
img{max-width:100%;border:1px solid #ccc}table{border-collapse:collapse;width:100%;font-size:12px}
th,td{border:1px solid #d6ddd4;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f2f2f2}
footer{margin-top:24px;font-size:11px;color:#5b6b5e}.no-print{margin:12px 0}
@media print{.no-print{display:none}}
</style></head><body>
<header><h1>Excalibur Explorer – Segurança Pública</h1>
<p>Relatório gerado em ${e(new Date().toLocaleString("pt-BR"))} · ${state.mode === "enterprise" ? "Conectado ao Enterprise" : "Modo demonstração"} · Analista: ${e(state.session?.fullName ?? "Demonstração")}</p>
<span class="seal">Cenário ilustrativo – dados fictícios</span></header>
<div class="no-print"><button onclick="window.print()">Imprimir / salvar em PDF</button></div>
<h2>Vista do mapa</h2><img src="${imageDataUrl}" alt="Vista atual do mapa">
<h2>Metadados das imagens</h2><table><thead><tr><th>Imagem</th><th>Data</th><th>Sensor</th><th>Resolução</th><th>Origem</th></tr></thead><tbody>${metaRows}</tbody></table>
<h2>Resumo por categoria</h2><table><thead><tr><th>Categoria</th><th>Observações</th></tr></thead><tbody>${byCat.map((d) => `<tr><td>${e(d.label)}</td><td>${d.value}</td></tr>`).join("")}<tr><th>Total</th><th>${rows.length}</th></tr></tbody></table>
<h2>Observações</h2><table><thead><tr><th>Categoria</th><th>Prioridade</th><th>Descrição</th><th>Fonte da imagem</th><th>Data da imagem</th><th>Analista</th><th>Criado em</th></tr></thead><tbody>${obsRows || '<tr><td colspan="7">Nenhuma observação.</td></tr>'}</tbody></table>
<footer>Demo ilustrativa – IMAGEM | Esri Official Distributor. Este relatório não substitui produtos oficiais do ArcGIS Excalibur.</footer>
</body></html>`;
  }

  on("observations-changed", refresh);
  on("theme", render);

  return {
    activate: refresh,
    deactivate: () => {}
  };
}
