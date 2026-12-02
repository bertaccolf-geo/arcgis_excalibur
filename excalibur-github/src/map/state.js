/**
 * Estado compartilhado mínimo da aplicação, com um barramento de eventos simples.
 */
const listeners = new Map();

export const state = {
  mode: "demo", // "demo" | "enterprise"
  session: null, // sessão ArcGIS (quando logado)
  mapEl: null, // <arcgis-map> principal
  compareEl: null, // <arcgis-map> do modo lado a lado
  layers: {
    imageryA: null,
    imageryB: null,
    observations: [], // FeatureLayers (pontos/polígonos)
    video: null
  },
  imageMeta: { A: null, B: null },
  exploreMode: "single", // single | swipe | side | flicker
  activeImage: "A", // imagem selecionada no modo "única"
  flickerVisible: "A",
  swipeEl: null,
  queue: [] // fila de imagens do projeto (ids "A" / "B")
};

export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}

export function emit(event, payload) {
  listeners.get(event)?.forEach((fn) => {
    try {
      fn(payload);
    } catch (err) {
      console.error(`[Excalibur Explorer] erro no evento ${event}`, err);
    }
  });
}

/** Usuário que aparece como "analista" nas observações. */
export const analystName = () => state.session?.fullName || "Analista (demonstração)";
