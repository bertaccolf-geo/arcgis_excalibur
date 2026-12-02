/**
 * Criação das camadas: imagens A/B, observações e basemap.
 * Modo Enterprise usa as URLs do .env; o que não estiver configurado cai no modo demonstração.
 */
import Layer from "@arcgis/core/layers/Layer.js";
import TileLayer from "@arcgis/core/layers/TileLayer.js";
import ImageryLayer from "@arcgis/core/layers/ImageryLayer.js";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import Basemap from "@arcgis/core/Basemap.js";
import Graphic from "@arcgis/core/Graphic.js";
import Point from "@arcgis/core/geometry/Point.js";
import Polygon from "@arcgis/core/geometry/Polygon.js";
import * as webMercatorUtils from "@arcgis/core/geometry/support/webMercatorUtils.js";
import esriRequest from "@arcgis/core/request.js";
import { env, DEMO } from "../config/env.js";
import { CATEGORIAS, PRIORIDADES, categoryColor } from "../data/categorias.js";
import { OBSERVACOES_DEMO } from "../data/observacoes-demo.js";

export function createBasemap(theme = "dark") {
  return new Basemap({
    title: theme === "dark" ? "Cinza escuro" : "Cinza claro",
    baseLayers: [new TileLayer({ url: theme === "dark" ? DEMO.basemapDark : DEMO.basemapLight })]
  });
}

/** Cria a camada de imagem (A ou B). Retorna { layer, source: "enterprise" | "demo" }. */
export async function createImageryLayer(key, mode) {
  const configured = key === "A" ? env.imageryAUrl : env.imageryBUrl;
  const title = key === "A" ? "Imagem A (antes)" : "Imagem B (depois)";
  if (mode === "enterprise" && configured) {
    try {
      // Detecta automaticamente ImageryLayer, ImageryTileLayer ou TileLayer
      const layer = await Layer.fromArcGISServerUrl({ url: configured, properties: { title } });
      await layer.load();
      return { layer, source: "enterprise" };
    } catch (error) {
      console.warn(`[Excalibur Explorer] Falha ao carregar a imagem ${key}; usando demonstração.`, error);
      return { ...(await demoImagery(key, title)), error };
    }
  }
  return demoImagery(key, title);
}

async function demoImagery(key, title) {
  const layer =
    key === "A"
      ? new ImageryLayer({ url: DEMO.imageryA, title, format: "jpgpng" })
      : new TileLayer({ url: DEMO.imageryB, title });
  await layer.load();
  return { layer, source: "demo" };
}

/** Clona a camada para uso em outro mapa (uma camada não pode estar em dois mapas). */
export async function cloneImageryLayer(layer) {
  const copy = await Layer.fromArcGISServerUrl({ url: layer.url, properties: { title: layer.title } });
  await copy.load();
  return copy;
}

// Sensores específicos primeiro; nomes de empresas/genéricos por último
const SENSORES = [
  "WorldView-3", "WorldView-2", "WorldView", "GeoEye-1", "IKONOS", "QuickBird", "Pleiades", "Pléiades", "SPOT",
  "Sentinel-2", "Sentinel-1", "Sentinel", "Landsat", "CBERS", "Amazonia", "PlanetScope", "SkySat", "NAIP",
  "VANT", "drone", "UAV", "aerofoto", "ortofoto", "GeoEye", "Maxar", "Airbus"
];

/** Extrai título, data, sensor e resolução dos metadados do serviço. */
export async function readImageMetadata(key, layer, source) {
  const json = layer.sourceJSON ?? {};
  const text = `${json.description ?? ""} ${json.serviceDescription ?? ""} ${layer.copyright ?? json.copyrightText ?? ""} ${json.name ?? ""}`;
  const sensor = SENSORES.find((s) => text.toLowerCase().includes(s.toLowerCase()));
  const meta = {
    key,
    id: key,
    title: layer.title,
    serviceName: layer.url?.match(/services\/(.+?)\/(ImageServer|MapServer)/i)?.[1] || json.name || "",
    description: stripHtml(json.description || json.serviceDescription || ""),
    sensor: sensor ?? "Não informado no serviço",
    resolution: resolutionOf(layer, json),
    date: null,
    dateLabel: "Não informada",
    nominal: false,
    url: layer.url,
    source,
    extent: layer.fullExtent
  };

  // 1) Tempo do serviço (timeInfo)
  const end = layer.timeInfo?.fullTimeExtent?.end;
  if (end) meta.date = new Date(end);

  // 2) Campo de aquisição no catálogo (mosaic dataset)
  if (!meta.date && layer.type === "imagery") {
    const fieldName = (layer.fields ?? []).find((f) => /acquisition|data_aquis|acqdate/i.test(f.name))?.name;
    if (fieldName) {
      try {
        const { data } = await esriRequest(`${layer.url}/query`, {
          query: { where: "1=1", outFields: fieldName, returnGeometry: false, orderByFields: `${fieldName} DESC`, resultRecordCount: 1, f: "json" }
        });
        const v = data?.features?.[0]?.attributes?.[fieldName];
        if (v) meta.date = new Date(v);
      } catch {
        /* catálogo não disponível: segue para o próximo critério */
      }
    }
  }

  // 3) Ano presente no copyright / descrição
  if (!meta.date) {
    const year = text.match(/\b(19[89]\d|20[0-4]\d)\b/)?.[1];
    if (year) {
      meta.date = new Date(Number(year), 0, 1);
      meta.dateLabel = `${year} (ano informado no serviço)`;
    }
  }

  // Modo demonstração: World Imagery é um mosaico sem data única
  if (source === "demo" && key === "B") {
    meta.title = "World Imagery (Esri)";
    meta.sensor = "Mosaico multissensor (Maxar, Airbus e outros)";
    meta.resolution = "até 0,3 m (varia por região)";
    meta.date = new Date(new Date().getFullYear(), 0, 1);
    meta.dateLabel = "Mosaico atual (data nominal ilustrativa)";
    meta.nominal = true;
  }
  if (source === "demo" && key === "A") meta.title = "Toronto – IKONOS (exemplo público)";

  if (meta.date && meta.dateLabel === "Não informada") {
    meta.dateLabel = meta.date.toLocaleDateString("pt-BR");
  }
  meta.label = `Imagem ${key} – ${meta.title}`;
  return meta;
}

function resolutionOf(layer, json) {
  const px = json.pixelSizeX ?? layer.serviceRasterInfo?.pixelSize?.x;
  if (px) {
    const geographic = layer.spatialReference?.isGeographic;
    return geographic ? `${(px * 111320).toFixed(2)} m (aprox.)` : `${Number(px).toFixed(2)} m`;
  }
  const lods = layer.tileInfo?.lods;
  if (lods?.length) return `${lods[lods.length - 1].resolution.toFixed(2)} m (nível mais detalhado)`;
  return "Não informada";
}

const stripHtml = (s) => {
  const div = document.createElement("div");
  div.innerHTML = s;
  return (div.textContent || "").trim();
};

// ---------------------------------------------------------------------------
// Observações
// ---------------------------------------------------------------------------

export const OBS_FIELDS = [
  { name: "OBJECTID", type: "oid" },
  {
    name: "categoria", alias: "Categoria", type: "string", length: 50,
    domain: { type: "coded-value", name: "categorias", codedValues: CATEGORIAS.map((c) => ({ code: c.value, name: c.value })) }
  },
  { name: "descricao", alias: "Descrição", type: "string", length: 500 },
  {
    name: "prioridade", alias: "Prioridade", type: "string", length: 10,
    domain: { type: "coded-value", name: "prioridades", codedValues: PRIORIDADES.map((p) => ({ code: p, name: p })) }
  },
  { name: "fonte_imagem", alias: "Fonte da imagem", type: "string", length: 200 },
  { name: "data_imagem", alias: "Data da imagem", type: "date" },
  { name: "analista", alias: "Analista", type: "string", length: 100 },
  { name: "criado_em", alias: "Criado em", type: "date" }
];

const popupTemplate = {
  title: "{categoria}",
  content: [
    {
      type: "fields",
      fieldInfos: [
        { fieldName: "descricao", label: "Descrição" },
        { fieldName: "prioridade", label: "Prioridade" },
        { fieldName: "fonte_imagem", label: "Fonte da imagem" },
        { fieldName: "data_imagem", label: "Data da imagem", format: { dateFormat: "short-date" } },
        { fieldName: "analista", label: "Analista" },
        { fieldName: "criado_em", label: "Criado em", format: { dateFormat: "short-date-short-time" } }
      ]
    }
  ]
};

function categoryRenderer(geometryType) {
  return {
    type: "unique-value",
    field: "categoria",
    defaultSymbol: symbolFor(geometryType, "#9c9c9c"),
    uniqueValueInfos: CATEGORIAS.map((c) => ({
      value: c.value,
      label: c.value,
      symbol: symbolFor(geometryType, categoryColor(c.value, "light"))
    }))
  };
}

function symbolFor(geometryType, color) {
  if (geometryType === "polygon") {
    return {
      type: "simple-fill",
      color: hexWithAlpha(color, 0.3),
      outline: { color, width: 2.5 }
    };
  }
  return {
    type: "simple-marker",
    style: "circle",
    size: 12,
    color,
    outline: { color: "#ffffff", width: 2 }
  };
}

const hexWithAlpha = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
};

/** Cria as camadas de observações. Retorna { layers, source, error? }. */
export async function createObservationLayers(mode, imageMeta) {
  if (mode === "enterprise" && env.observationsUrl) {
    try {
      const layers = await enterpriseObservationLayers(env.observationsUrl);
      return { layers, source: "enterprise" };
    } catch (error) {
      console.warn("[Excalibur Explorer] Falha ao carregar Observações; usando demonstração.", error);
      return { layers: demoObservationLayers(imageMeta), source: "demo", error };
    }
  }
  return { layers: demoObservationLayers(imageMeta), source: "demo" };
}

async function enterpriseObservationLayers(url) {
  // Aceita a URL de uma camada (…/FeatureServer/0) ou do serviço (…/FeatureServer)
  if (/\/(FeatureServer|MapServer)\/\d+$/i.test(url)) {
    const layer = new FeatureLayer({ url, outFields: ["*"], popupTemplate });
    await layer.load();
    return [layer];
  }
  const { data } = await esriRequest(url, { query: { f: "json" } });
  const sublayers = (data.layers ?? []).filter((l) => /point|polygon/i.test(l.geometryType ?? ""));
  if (!sublayers.length) throw new Error("Nenhuma camada de pontos ou polígonos no serviço de Observações.");
  const layers = sublayers.map(
    (l) => new FeatureLayer({ url: `${url}/${l.id}`, outFields: ["*"], popupTemplate })
  );
  await Promise.all(layers.map((l) => l.load()));
  return layers;
}

function demoObservationLayers(imageMeta) {
  const now = Date.now();
  const toGraphic = (o, i) => {
    const meta = imageMeta[o.img];
    const geometry =
      o.tipo === "point"
        ? webMercatorUtils.geographicToWebMercator(new Point({ longitude: o.coords[0], latitude: o.coords[1] }))
        : webMercatorUtils.geographicToWebMercator(new Polygon({ rings: [o.coords], spatialReference: { wkid: 4326 } }));
    return new Graphic({
      geometry,
      attributes: {
        OBJECTID: i + 1,
        categoria: o.categoria,
        descricao: o.descricao,
        prioridade: o.prioridade,
        fonte_imagem: meta?.label ?? `Imagem ${o.img}`,
        data_imagem: meta?.date?.getTime() ?? null,
        analista: "Analista fictício",
        criado_em: now - (i + 1) * 3_600_000
      }
    });
  };
  const all = OBSERVACOES_DEMO.map(toGraphic);
  const make = (geometryType, title) =>
    new FeatureLayer({
      title,
      geometryType,
      spatialReference: { wkid: 102100 },
      objectIdField: "OBJECTID",
      fields: OBS_FIELDS,
      outFields: ["*"],
      source: all.filter((g) => g.geometry.type === geometryType),
      renderer: categoryRenderer(geometryType),
      popupTemplate
    });
  return [make("polygon", "Observações (áreas) – fictícias"), make("point", "Observações (pontos) – fictícias")];
}

/** Escolhe a camada de destino conforme o tipo de geometria. */
export const layerForGeometry = (layers, geometryType) =>
  layers.find((l) => l.geometryType === geometryType) ??
  layers.find((l) => geometryType === "polygon" && l.geometryType === "polygon");

/** Consulta todas as observações (atributos) de todas as camadas. */
export async function queryAllObservations(layers) {
  const results = await Promise.all(
    layers.map(async (layer) => {
      const query = layer.createQuery();
      query.outFields = ["*"];
      query.returnGeometry = false;
      query.num = 2000;
      try {
        const fs = await layer.queryFeatures(query);
        return fs.features.map((f) => ({ ...f.attributes, _geometryType: layer.geometryType }));
      } catch (err) {
        console.warn("[Excalibur Explorer] Falha ao consultar observações", err);
        return [];
      }
    })
  );
  return results.flat();
}
