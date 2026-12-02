/**
 * Formulário de feedback (opcional). Grava SOMENTE na tabela "feedback_demo" do Supabase,
 * usando a anon key pública com RLS ativo (apenas INSERT liberado).
 * Observações analíticas NUNCA vão para o Supabase: ficam no ArcGIS Enterprise.
 */
import { h, showAlert } from "./ui.js";
import { env } from "../config/env.js";

let clientPromise = null;
const getClient = () => {
  clientPromise ??= import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(env.supabaseUrl, env.supabaseAnonKey, { auth: { persistSession: false } })
  );
  return clientPromise;
};

export function createFeedbackForm() {
  const nome = h("calcite-input-text", { label: "Nome", "max-length": 100, scale: "s", required: true });
  const unidade = h("calcite-input-text", { label: "Unidade", "max-length": 100, scale: "s", placeholder: "Ex.: CAPE" });
  const nota = h("calcite-rating", { "label-text": "Nota para a demo", value: 0, scale: "m" });
  const comentario = h("calcite-text-area", { label: "Comentário", "max-length": 1000, rows: 3, scale: "s" });
  const submit = h("calcite-button", { type: "submit", "icon-start": "speech-bubble", width: "full" }, "Enviar feedback");

  const form = h(
    "form",
    { class: "stack", "aria-label": "Formulário de feedback" },
    h("p", { class: "muted", text: "Não informe dados pessoais sensíveis. O feedback é usado apenas para melhorar a demo." }),
    h("calcite-label", { scale: "s" }, "Nome", nome),
    h("calcite-label", { scale: "s" }, "Unidade", unidade),
    h("calcite-label", { scale: "s" }, "Nota", nota),
    h("calcite-label", { scale: "s" }, "Comentário", comentario),
    submit
  );

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      nome: (nome.value ?? "").trim().slice(0, 100),
      unidade: (unidade.value ?? "").trim().slice(0, 100),
      nota: Math.max(0, Math.min(5, Number(nota.value) || 0)),
      comentario: (comentario.value ?? "").trim().slice(0, 1000)
    };
    if (!payload.nome || !payload.nota) {
      showAlert({ title: "Preencha nome e nota", kind: "warning" });
      return;
    }
    submit.loading = true;
    try {
      const supabase = await getClient();
      const { error } = await supabase.from("feedback_demo").insert(payload);
      if (error) throw error;
      form.reset();
      nome.value = unidade.value = comentario.value = "";
      nota.value = 0;
      showAlert({ title: "Obrigado pelo feedback!", kind: "success" });
    } catch (err) {
      showAlert({ title: "Não foi possível enviar o feedback", message: err.message, kind: "danger" });
    } finally {
      submit.loading = false;
    }
  });
  return form;
}
