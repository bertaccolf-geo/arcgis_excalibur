/**
 * Excalibur Explorer – Segurança Pública
 * Ponto de entrada: tema, autenticação, mapa, camadas e módulos.
 */
import "@esri/calcite-components/main.css";
import "@arcgis/map-components/main.css";
import "./styles/tokens.css";
import "./styles/app.css";

import "./components/register-components.js";

import esriConfig from "@arcgis/core/config.js";
import { setLocale } from "@arcgis/core/intl.js";
import Map from "@arcgis/core/Map.js";

import { env, authConfigured, DEMO } from "./config/env.js";
import { checkSession, signIn, signOut, watchSessionExpiry } from "./auth/auth.js";
import { state, emit, on } from "./map/state.js";
import { createBasemap, createImageryLayer, createObservationLayers, readImageMetadata } from "./map/layers.js";
import { initTheme, toggleTheme, currentTheme } from "./styles/theme.js";
import { showAlert } from "./components/ui.js";
import { setupOnboarding } from "./components/onboarding.js";
import { createPesquisar } from "./modules/pesquisar.js";
import { createExplorar } from "./modules/explorar.js";
import { createRegistrar } from "./modules/registrar.js";
import { createVideo } from "./modules/video.js";
import { createCenarios } from "./modules/cenarios.js";
import { createCompartilhar } from "./modules/compartilhar.js";

esriConfig.applicationName = "ExcaliburExplorer-SegurancaPublica";
setLocale("pt-BR");
initTheme();

const $ = (sel) => document.querySelector(sel);

// ---------------------------------------------------------------------------
// Tela inicial
// ---------------------------------------------------------------------------
async function boot() {
  const loginBtn = $("#btn-login");
  const demoBtn = $("#btn-demo");
  const note = $("#login-note");

  if (!authConfigured) {
    loginBtn.disabled = true;
    note.textContent =
      "Login com ArcGIS não configurado (VITE_PORTAL_URL e VITE_ARCGIS_CLIENT_ID). Use o modo demonstração, que funciona sem login.";
  }

  demoBtn.addEventListener("click", () => startApp("demo"));
  loginBtn.addEventListener("click", async () => {
    loginBtn.loading = true;
    try {
      const session = await signIn(); // redireciona para o portal; retorna aqui após o login
      if (session) startApp("enterprise", session);
    } catch (err) {
      loginBtn.loading = false;
      note.textContent = `Não foi possível entrar: ${err.message}`;
    }
  });

  if (authConfigured) {
    loginBtn.loading = true;
    const session = await checkSession(); // conclui o retorno do redirect (?code=) se houver
    loginBtn.loading = false;
    if (session) return startApp("enterprise", session);
  }
}

// ---------------------------------------------------------------------------
// Aplicação
// ---------------------------------------------------------------------------
async function startApp(mode, session = null) {
  state.mode = mode;
  state.session = session;
  if (mode === "enterprise") esriConfig.portalUrl = env.portalUrl;

  $("#login").hidden = true;
  $("#shell").hidden = false;
  renderHeader();

  const mapEl = $("#map-main");
  state.mapEl = mapEl;
  state.compareEl = $("#map-compare");

  // Imagens A e B
  const [a, b] = await Promise.all([createImageryLayer("A", mode), createImageryLayer("B", mode)]);
  [a, b].forEach((r, i) => {
    if (r.error) {
      showAlert({
        title: `Imagem ${i ? "B" : "A"}: usando dado de demonstração`,
        message: "A camada configurada não pôde ser carregada (permissão, CORS ou URL). Verifique o checklist.",
        kind: "warning",
        autoClose: false
      });
    }
  });
  state.layers.imageryA = a.layer;
  state.layers.imageryB = b.layer;
  state.imageMeta.A = await readImageMetadata("A", a.layer, a.source);
  state.imageMeta.B = await readImageMetadata("B", b.layer, b.source);
  emit("metadata");

  // Observações
  const obs = await createObservationLayers(mode, state.imageMeta);
  if (obs.error) {
    showAlert({ title: "Observações: usando dados fictícios", message: obs.error.message, kind: "warning", autoClose: false });
  }
  state.layers.observations = obs.layers;

  mapEl.map = new Map({
    basemap: createBasemap(currentTheme()),
    layers: [b.layer, a.layer, ...obs.layers]
  });
  await mapEl.viewOnReady();
  const initial =
    a.source === "enterprise" && a.layer.fullExtent ? a.layer.fullExtent : { center: DEMO.center, zoom: DEMO.zoom };
  await mapEl.goTo(initial, { animate: false }).catch(() => {});

  on("theme", (t) => (mapEl.map.basemap = createBasemap(t)));

  initModules();
  setupResponsive();
  const onboarding = setupOnboarding();
  $("#btn-help").addEventListener("click", () => onboarding.open());

  if (session) {
    watchSessionExpiry(session.expires, {
      onWarning: () =>
        showAlert({
          title: "Sua sessão expira em 5 minutos",
          message: "Salve suas observações. Você pode renovar a sessão agora.",
          kind: "warning",
          autoClose: false,
          action: { label: "Renovar sessão", onClick: () => signIn() }
        }),
      onExpired: () =>
        showAlert({
          title: "Sessão expirada",
          message: "Entre novamente para continuar acessando os dados do ArcGIS Enterprise.",
          kind: "danger",
          autoClose: false,
          action: { label: "Entrar novamente", onClick: () => signIn() }
        })
    });
  }
}

function renderHeader() {
  const chip = $("#mode-chip");
  const enterprise = state.mode === "enterprise";
  chip.textContent = enterprise ? "Conectado ao Enterprise" : "Modo demonstração";
  chip.setAttribute("icon", enterprise ? "check-circle" : "information");
  chip.setAttribute("kind", enterprise ? "brand" : "neutral");
  chip.setAttribute("appearance", enterprise ? "solid" : "outline-fill");

  const userEl = $("#user-name");
  const logout = $("#btn-logout");
  if (state.session) {
    userEl.textContent = state.session.fullName;
    userEl.title = state.session.username;
    userEl.hidden = false;
    logout.hidden = false;
    logout.addEventListener("click", signOut);
  } else {
    logout.hidden = false;
    logout.textContent = "Início";
    logout.setAttribute("icon-start", "home");
    logout.addEventListener("click", () => window.location.reload());
  }
  $("#btn-theme").addEventListener("click", toggleTheme);
}

// ---------------------------------------------------------------------------
// Navegação entre módulos
// ---------------------------------------------------------------------------
const modules = {};
let activeModule = null;

const app = {
  openModule
};

function initModules() {
  const panelFor = (name) => document.querySelector(`calcite-panel[data-panel="${name}"]`);
  // A ordem importa: Explorar define activeImageFor, usado por Registrar.
  modules.pesquisar = createPesquisar(panelFor("pesquisar"), app);
  modules.explorar = createExplorar(panelFor("explorar"), app);
  modules.registrar = createRegistrar(panelFor("registrar"), app);
  modules.video = createVideo(panelFor("video"), app);
  modules.cenarios = createCenarios(panelFor("cenarios"), app);
  modules.compartilhar = createCompartilhar(panelFor("compartilhar"), app);

  document.querySelectorAll("#nav calcite-action[data-module]").forEach((action) => {
    action.addEventListener("click", () => {
      const name = action.dataset.module;
      const shellPanel = $("#side-panel");
      if (name === activeModule && !shellPanel.collapsed) {
        shellPanel.collapsed = true;
        action.active = false;
        return;
      }
      openModule(name);
    });
  });
  openModule("pesquisar");
}

async function openModule(name) {
  const shellPanel = $("#side-panel");
  shellPanel.collapsed = false;
  if (activeModule && activeModule !== name) modules[activeModule]?.deactivate?.();
  document.querySelectorAll("#nav calcite-action[data-module]").forEach((a) => (a.active = a.dataset.module === name));
  document.querySelectorAll("calcite-panel[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== name));
  const changed = activeModule !== name;
  activeModule = name;
  if (changed) await modules[name]?.activate?.();
}

function setupResponsive() {
  const mq = window.matchMedia("(max-width: 860px)");
  const apply = () => {
    const shellPanel = $("#side-panel");
    shellPanel.displayMode = mq.matches ? "overlay" : "dock";
    $("#nav").expanded = !mq.matches;
  };
  mq.addEventListener("change", apply);
  apply();
}

boot();
