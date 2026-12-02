/**
 * Tema escuro (padrão) e claro. Alterna a classe calcite-mode-* e o CSS de tema do @arcgis/core.
 */
import darkCss from "@arcgis/core/assets/esri/themes/dark/main.css?url";
import lightCss from "@arcgis/core/assets/esri/themes/light/main.css?url";
import { emit } from "../map/state.js";

const KEY = "excalibur-explorer-theme";
let link;

export const currentTheme = () =>
  document.body.classList.contains("calcite-mode-light") ? "light" : "dark";

export function applyTheme(theme) {
  const t = theme === "light" ? "light" : "dark";
  document.body.classList.toggle("calcite-mode-dark", t === "dark");
  document.body.classList.toggle("calcite-mode-light", t === "light");
  if (!link) {
    link = document.createElement("link");
    link.rel = "stylesheet";
    link.id = "arcgis-theme";
    document.head.prepend(link);
  }
  link.href = t === "dark" ? darkCss : lightCss;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#19271C" : "#F2F2F2");
  localStorage.setItem(KEY, t);
  emit("theme", t);
}

export function initTheme() {
  applyTheme(localStorage.getItem(KEY) ?? "dark");
}

export const toggleTheme = () => applyTheme(currentTheme() === "dark" ? "light" : "dark");
