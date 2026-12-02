/**
 * Utilitários de UI reutilizáveis (Calcite).
 */

/** Cria um elemento com atributos/propriedades e filhos. */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "html") el.innerHTML = v; // usar apenas com conteúdo estático do próprio app
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "props") Object.assign(el, v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

/** Escapa texto para uso seguro em HTML gerado (relatório). */
export const escapeHtml = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/**
 * Exibe um calcite-alert.
 * @param {{title:string, message?:string, kind?:"brand"|"info"|"success"|"warning"|"danger", autoClose?:boolean, action?:{label:string,onClick:Function}}} opts
 */
export function showAlert({ title, message = "", kind = "info", autoClose = true, action } = {}) {
  const alert = h(
    "calcite-alert",
    {
      kind,
      icon: true,
      open: true,
      label: title,
      "auto-close": autoClose ? true : undefined,
      "auto-close-duration": "medium",
      placement: "bottom-end"
    },
    h("div", { slot: "title", text: title }),
    message ? h("div", { slot: "message", text: message }) : null,
    action
      ? h("calcite-link", { slot: "link", text: action.label, onclick: action.onClick })
      : null
  );
  alert.addEventListener("calciteAlertClose", () => setTimeout(() => alert.remove(), 400));
  document.body.append(alert);
  return alert;
}

/** Selo padrão dos cenários e dados fictícios. */
export const illustrativeChip = (label = "Cenário ilustrativo") =>
  h("calcite-chip", { scale: "s", kind: "brand", appearance: "outline-fill", icon: "information", label }, label);

/** Formata datas em pt-BR. */
export const fmtDate = (v, withTime = false) => {
  if (v === null || v === undefined || v === "") return "—";
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  return withTime ? d.toLocaleString("pt-BR") : d.toLocaleDateString("pt-BR");
};

/** Bloco de seção dentro de um painel. */
export const section = (heading, description, ...content) =>
  h("calcite-block", { heading, description, expanded: true, expandable: true }, ...content);

export function downloadDataUrl(dataUrl, filename) {
  const a = h("a", { href: dataUrl, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
}
