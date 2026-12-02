/**
 * Onboarding: calcite-stepper com os 4 passos do fluxo do Excalibur (primeira visita ou botão Ajuda).
 */
import { h } from "./ui.js";

const KEY = "excalibur-explorer-onboarding-v1";

const STEPS = [
  {
    heading: "Pesquisar",
    description: "Encontre imagens",
    text: "Defina a área e o período de interesse e encontre as imagens disponíveis no portal, com data, sensor e resolução.",
    bullets: ["Filtre por área desenhada no mapa e por data", "Monte a fila de imagens do projeto"]
  },
  {
    heading: "Explorar",
    description: "Compare e ajuste",
    text: "Compare datas diferentes da mesma área para enxergar mudanças.",
    bullets: ["Lado a lado sincronizado, cortina (swipe) e oscilação", "Brilho, contraste, gama e presets de realce"]
  },
  {
    heading: "Registrar",
    description: "Meça e anote",
    text: "Meça distâncias e áreas e registre observações. Cada observação guarda automaticamente a imagem e a data de origem.",
    bullets: ["Categorias de Segurança Pública", "Rastreabilidade: fonte_imagem e data_imagem"]
  },
  {
    heading: "Compartilhar",
    description: "Divulgue resultados",
    text: "Transforme as observações em indicadores, exporte a vista e o relatório e continue no ArcGIS Excalibur oficial.",
    bullets: ["Indicadores por categoria e por data", "Relatório HTML imprimível"]
  }
];

export function setupOnboarding() {
  const dialog = document.getElementById("onboarding");
  const stepper = h(
    "calcite-stepper",
    { numbered: true, layout: "horizontal", scale: "s", icon: true },
    ...STEPS.map((s, i) =>
      h(
        "calcite-stepper-item",
        { heading: s.heading, description: s.description, selected: i === 0 || undefined },
        h("div", { class: "onboarding-step" }, h("p", { text: s.text }), h("ul", {}, ...s.bullets.map((b) => h("li", { text: b }))))
      )
    )
  );
  const prev = h("calcite-button", { slot: "footer-start", appearance: "outline", kind: "neutral", onclick: () => stepper.prevStep() }, "Anterior");
  const next = h("calcite-button", { slot: "footer-end", "icon-end": "arrow-right", onclick: () => advance() }, "Próximo");
  const skip = h("calcite-button", { slot: "footer-end", appearance: "transparent", kind: "neutral", onclick: () => close() }, "Pular");

  dialog.description = "Demo ilustrativa: o fluxo em 4 passos";
  dialog.replaceChildren(stepper, prev, skip, next);

  const index = () => [...stepper.querySelectorAll("calcite-stepper-item")].findIndex((s) => s.selected);
  const update = () => {
    const i = index();
    prev.disabled = i <= 0;
    next.textContent = i >= STEPS.length - 1 ? "Começar" : "Próximo";
  };
  stepper.addEventListener("calciteStepperChange", update);

  function advance() {
    if (index() >= STEPS.length - 1) close();
    else stepper.nextStep();
  }
  function close() {
    dialog.open = false;
    localStorage.setItem(KEY, "1");
  }
  dialog.addEventListener("calciteDialogClose", () => localStorage.setItem(KEY, "1"));

  const open = () => {
    stepper.goToStep?.(1);
    dialog.open = true;
    requestAnimationFrame(update);
  };
  if (!localStorage.getItem(KEY)) open();
  return { open };
}
