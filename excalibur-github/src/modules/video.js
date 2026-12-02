/**
 * Módulo 4 – VÍDEO GEOESPACIAL
 * Com VITE_VIDEO_LAYER_URL (ArcGIS Video Server): arcgis-video-player sincronizado ao mapa,
 * com posição do sensor, trajetória e campo de visão (footprint) no mapa.
 * Sem vídeo configurado, ou em macOS/iOS/Safari (não suportados pelo VideoLayer): card explicativo.
 * Mídias georreferenciadas (geomedia.js): vídeo 360° sincronizado por GPX, imagens 360°/planas com
 * posição fixa e mídias abertas localmente (HTML5 + WebGL, qualquer navegador moderno, inclusive sem login).
 */
import VideoLayer from "@arcgis/core/layers/VideoLayer.js";
import { h, section } from "../components/ui.js";
import { state } from "../map/state.js";
import { env, LINKS } from "../config/env.js";
import { detectPlatform } from "../config/platform.js";
import { createGeoMedia } from "./geomedia.js";

const SCHEMA_VIDEO = `
<svg viewBox="0 0 200 120" role="img" aria-label="Ilustração do painel de vídeo com quadro do VANT e retícula central">
  <rect width="200" height="120" fill="#24372a"/>
  <path d="M0 90 Q50 70 100 85 T200 80 V120 H0Z" fill="#3c5a40"/>
  <rect x="120" y="40" width="30" height="22" fill="#56705a"/>
  <rect x="40" y="50" width="24" height="18" fill="#56705a"/>
  <g stroke="#9ABF1A" stroke-width="1.5" fill="none">
    <circle cx="100" cy="60" r="12"/><path d="M100 40v12M100 68v12M80 60h12M108 60h12"/>
  </g>
  <rect x="6" y="6" width="80" height="14" rx="3" fill="rgba(0,0,0,.55)"/>
  <text x="10" y="16" font-size="8" fill="#f2f2f2" font-family="Segoe UI, sans-serif">REC · 00:01:24</text>
  <rect x="6" y="104" width="188" height="4" rx="2" fill="rgba(255,255,255,.25)"/>
  <rect x="6" y="104" width="70" height="4" rx="2" fill="#9ABF1A"/>
</svg>`;

const SCHEMA_MAP = `
<svg viewBox="0 0 200 120" role="img" aria-label="Ilustração do painel de mapa com sensor, trajetória e campo de visão">
  <rect width="200" height="120" fill="#1f3023"/>
  <g stroke="#2e4532" stroke-width="1">${Array.from({ length: 9 }, (_, i) => `<path d="M${i * 25} 0V120"/>`).join("")}${Array.from({ length: 5 }, (_, i) => `<path d="M0 ${i * 30}H200"/>`).join("")}</g>
  <path d="M20 100 C60 90 70 50 110 40" stroke="#4aa3df" stroke-width="2" stroke-dasharray="4 3" fill="none"/>
  <polygon points="110,40 150,70 175,45 140,22" fill="rgba(154,191,26,.25)" stroke="#9ABF1A" stroke-width="1.5"/>
  <path d="M110 40 L157 46" stroke="#f2f2f2" stroke-width="1" stroke-dasharray="2 2"/>
  <circle cx="110" cy="40" r="5" fill="#0072BB" stroke="#fff" stroke-width="1.5"/>
  <circle cx="157" cy="46" r="2.5" fill="#9ABF1A"/>
  <text x="8" y="14" font-size="7.5" fill="#d0dad2" font-family="Segoe UI, sans-serif">● sensor  ┄ trajetória  ▱ campo de visão</text>
</svg>`;

export function createVideo(panel, app) {
  const platform = detectPlatform();
  const pane = document.getElementById("video-pane");
  let videoLayer = null;
  let player = null;
  let loadError = null;

  const fallback = (reasonText, kind = "info") =>
    h(
      "div",
      { class: "stack" },
      h("calcite-notice", { open: true, kind, scale: "s", icon: kind === "warning" ? "exclamation-mark-triangle" : "information" }, h("div", { slot: "message", text: reasonText })),
      h(
        "calcite-card",
        { label: "Como funciona o vídeo geoespacial" },
        h("span", { slot: "heading", text: "Painel de vídeo + painel de mapa" }),
        h(
          "span",
          { slot: "description", text: "No Excalibur, o vídeo de VANT ou aeronave (FMV) é exibido ao lado do mapa. Cada quadro carrega metadados (MISB) com a posição do sensor e a área filmada." }
        ),
        h(
          "div",
          { class: "video-schema" },
          h("figure", { html: `${SCHEMA_VIDEO}<figcaption>Vídeo com retícula e linha do tempo</figcaption>` }),
          h("figure", { html: `${SCHEMA_MAP}<figcaption>Mapa com sensor, trajetória e campo de visão</figcaption>` })
        ),
        h(
          "ul",
          { class: "muted" },
          h("li", { text: "Clique no vídeo para localizar o ponto no mapa (e vice-versa)." }),
          h("li", { text: "Registre observações diretamente sobre o quadro do vídeo." }),
          h("li", { text: "Requer ArcGIS Video Server e camada de vídeo publicada (VideoLayer)." })
        ),
        h(
          "calcite-button",
          { slot: "footer-start", href: LINKS.videoTutorial, target: "_blank", rel: "noopener noreferrer", "icon-end": "launch", appearance: "outline", scale: "s" },
          "Tutorial Learn ArcGIS: Video Server"
        )
      )
    );

  // Mídias georreferenciadas (vídeo/imagem, 360° ou plana; GPX ou posição fixa) – não dependem do Video Server
  const geo = createGeoMedia(app, { onItemsChanged: () => renderLayout() });
  const fmvAvailable = () => Boolean(platform.videoSupported && env.videoUrl && state.mode !== "demo");
  let source = "geo";

  const sourceCtrl = h(
    "calcite-segmented-control",
    { "label-text": "Fonte", width: "full", scale: "s" },
    h("calcite-segmented-control-item", { value: "geo", checked: true }, "Mídias georreferenciadas"),
    h("calcite-segmented-control-item", { value: "fmv" }, "Video Server (FMV)")
  );
  sourceCtrl.addEventListener("calciteSegmentedControlChange", async () => {
    stopAll();
    source = sourceCtrl.value;
    await activate();
  });

  const body = h("div", { class: "panel-body" });
  const fmvBody = h("div", { class: "stack" });
  panel.append(body);

  function renderLayout() {
    const parts = [];
    if (fmvAvailable()) parts.push(sourceCtrl);
    if (source === "geo") {
      parts.push(geo.panelSection);
      if (!fmvAvailable()) {
        parts.push(
          h("p", { class: "muted" }, "No Excalibur, vídeos aéreos com metadados MISB (VANT/aeronave) são publicados no ArcGIS Video Server e exibidos com o mesmo princípio: vídeo + mapa sincronizados.")
        );
        if (!geo.hasItems()) parts.push(fmvBody);
      }
    } else {
      parts.push(fmvBody);
    }
    body.replaceChildren(...parts);
  }

  function renderPanel() {
    if (!platform.videoSupported) {
      fmvBody.replaceChildren(
        fallback(
          `Seu ambiente (${platform.reasons.join(", ")}) não é suportado pelo VideoLayer do ArcGIS Maps SDK. Abra a demo no Chrome ou Edge em Windows, Linux ou Android para ver o vídeo ao vivo. Abaixo, o esquema explicativo.`,
          "warning"
        )
      );
      return;
    }
    if (!env.videoUrl || state.mode === "demo") {
      fmvBody.replaceChildren(
        fallback(
          state.mode === "demo" && env.videoUrl
            ? "Modo demonstração: o vídeo governado só é carregado após entrar com ArcGIS."
            : "Nenhuma camada de vídeo configurada (VITE_VIDEO_LAYER_URL). Abaixo, o esquema de funcionamento."
        )
      );
      return;
    }
    if (loadError) {
      fmvBody.replaceChildren(fallback(`Não foi possível carregar a camada de vídeo: ${loadError.message}`, "warning"));
      return;
    }
    fmvBody.replaceChildren(
      section(
        "Vídeo sincronizado",
        videoLayer?.title ?? "Camada de vídeo",
        h(
          "div",
          { class: "stack" },
          h("p", { class: "muted", text: "O painel à esquerda do mapa reproduz o vídeo. No mapa aparecem a posição do sensor, a trajetória e o campo de visão (footprint) de cada quadro." }),
          h(
            "calcite-button",
            { "icon-start": "zoom-to-object", appearance: "outline", scale: "s", onclick: () => videoLayer?.fullExtent && state.mapEl.view.goTo(videoLayer.fullExtent).catch(() => {}) },
            "Ir para a área do vídeo"
          ),
          h("p", { class: "muted", text: "Use as configurações do player para ligar/desligar trajetória, linha de visada e contorno do quadro." })
        )
      )
    );
  }

  async function ensureVideo() {
    if (videoLayer || loadError || !platform.videoSupported || !env.videoUrl || state.mode === "demo") return;
    try {
      videoLayer = new VideoLayer({ url: env.videoUrl });
      await videoLayer.load();
      state.mapEl.map.add(videoLayer);
      state.layers.video = videoLayer;
      player = h("arcgis-video-player", { label: "Player de vídeo geoespacial", "show-fullscreen-toggle": true });
      player.view = state.mapEl.view;
      player.layer = videoLayer;
    } catch (error) {
      loadError = error;
      videoLayer = null;
      console.warn("[Excalibur Explorer] Falha ao carregar VideoLayer", error);
    }
  }

  async function activate() {
    renderLayout();
    if (source === "geo") {
      await geo.activate(pane);
    } else {
      await ensureVideo();
      renderPanel();
      if (player) pane.replaceChildren(player);
      pane.hidden = !player;
    }
  }

  function stopAll() {
    geo.deactivate();
    try {
      videoLayer?.pause?.();
    } catch {
      /* sem reprodução ativa */
    }
  }

  renderPanel();
  renderLayout();

  return {
    activate,
    deactivate() {
      stopAll();
      pane.hidden = true;
    }
  };
}
