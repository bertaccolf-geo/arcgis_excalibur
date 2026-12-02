/**
 * Operações compartilhadas sobre a camada de Observações (Registrar e Vídeo 360°).
 */
import Graphic from "@arcgis/core/Graphic.js";
import { state, emit } from "./state.js";
import { layerForGeometry } from "./layers.js";

const polygonFromExtent = (ext) => ({
  type: "polygon",
  spatialReference: ext.spatialReference,
  rings: [[[ext.xmin, ext.ymin], [ext.xmin, ext.ymax], [ext.xmax, ext.ymax], [ext.xmax, ext.ymin], [ext.xmin, ext.ymin]]]
});

/**
 * Grava uma observação na camada adequada ao tipo de geometria.
 * Só envia campos existentes na camada (nomes comparados sem diferenciar caixa).
 */
export async function addObservation(geometry, values) {
  const geom = geometry.type === "extent" ? polygonFromExtent(geometry) : geometry;
  const geometryType = geom.type;
  const target = layerForGeometry(state.layers.observations, geometryType);
  if (!target) throw new Error(`Não há camada de Observações para geometria do tipo ${geometryType}.`);

  const attributes = {};
  for (const [k, v] of Object.entries(values)) {
    const field = target.fields?.find((f) => f.name.toLowerCase() === k.toLowerCase());
    if (field && field.editable !== false) attributes[field.name] = v;
  }
  const result = await target.applyEdits({ addFeatures: [new Graphic({ geometry: geom, attributes })] });
  const err = result.addFeatureResults?.[0]?.error;
  if (err) throw new Error(err.message || "Falha ao salvar.");
  emit("observations-changed");
  return result;
}

/** Observações com posição em WGS84 (polígonos representados pelo centroide). */
export async function queryObservationLocations(layers = state.layers.observations) {
  const all = await Promise.all(
    layers.map(async (layer) => {
      const q = layer.createQuery();
      q.outFields = ["*"];
      q.returnGeometry = true;
      q.outSpatialReference = { wkid: 4326 };
      q.num = 2000;
      try {
        const fs = await layer.queryFeatures(q);
        return fs.features
          .map((f) => {
            const g = f.geometry;
            const pt = g?.type === "point" ? g : g?.centroid ?? g?.extent?.center;
            return pt ? { lon: pt.x, lat: pt.y, ...f.attributes } : null;
          })
          .filter(Boolean);
      } catch {
        return [];
      }
    })
  );
  return all.flat();
}
