/**
 * Leitura centralizada das variáveis de ambiente públicas (prefixo VITE_).
 * Nenhum segredo deve existir aqui: tudo o que está em import.meta.env vai para o bundle do navegador.
 */
const raw = import.meta.env;

const clean = (value) => {
  const v = (value ?? "").toString().trim();
  return v.length ? v.replace(/\/+$/, "") : "";
};

const num = (value) => {
  const v = (value ?? "").toString().trim().replace(",", ".");
  return v && Number.isFinite(Number(v)) ? Number(v) : null;
};

export const env = Object.freeze({
  portalUrl: clean(raw.VITE_PORTAL_URL),
  clientId: clean(raw.VITE_ARCGIS_CLIENT_ID),
  imageryAUrl: clean(raw.VITE_IMAGERY_LAYER_A_URL),
  imageryBUrl: clean(raw.VITE_IMAGERY_LAYER_B_URL),
  observationsUrl: clean(raw.VITE_OBSERVATIONS_LAYER_URL),
  videoUrl: clean(raw.VITE_VIDEO_LAYER_URL),
  // Vídeo terrestre/360° georreferenciado por trilha GPX (MP4 + GPX), sem Video Server
  geovideoUrl: clean(raw.VITE_GEOVIDEO_URL),
  geovideoTrackUrl: clean(raw.VITE_GEOVIDEO_TRACK_URL),
  geovideoTitle: (raw.VITE_GEOVIDEO_TITLE ?? "").trim() || "Vídeo terrestre 360° georreferenciado",
  geovideoProjection: (raw.VITE_GEOVIDEO_PROJECTION ?? "equirectangular").trim().toLowerCase(),
  geovideoOffset: Number(raw.VITE_GEOVIDEO_OFFSET_SECONDS ?? 0) || 0,
  geovideoYawOffset: Number(raw.VITE_GEOVIDEO_YAW_OFFSET_DEGREES ?? 0) || 0,
  // Altura da câmera em relação ao solo (m): usada para converter cliques no vídeo em pontos no mapa
  geovideoCameraHeight: Number(raw.VITE_GEOVIDEO_CAMERA_HEIGHT ?? 2.5) || 2.5,
  // Segundo vídeo georreferenciado (ex.: drone, quadro plano), mesmo formato do primeiro
  geovideo2Url: clean(raw.VITE_GEOVIDEO2_URL),
  geovideo2TrackUrl: clean(raw.VITE_GEOVIDEO2_TRACK_URL),
  geovideo2Title: (raw.VITE_GEOVIDEO2_TITLE ?? "").trim() || "Vídeo de drone georreferenciado",
  geovideo2Projection: (raw.VITE_GEOVIDEO2_PROJECTION ?? "flat").trim().toLowerCase(),
  geovideo2Offset: Number(raw.VITE_GEOVIDEO2_OFFSET_SECONDS ?? 0) || 0,
  geovideo2YawOffset: Number(raw.VITE_GEOVIDEO2_YAW_OFFSET_DEGREES ?? 0) || 0,
  geovideo2CameraHeight: Number(raw.VITE_GEOVIDEO2_CAMERA_HEIGHT ?? 40) || 40,
  // Imagem (foto 360° ou comum) georreferenciada por posição fixa. Sem posição, o usuário posiciona no mapa.
  geoimageUrl: clean(raw.VITE_GEOIMAGE_URL),
  geoimageTitle: (raw.VITE_GEOIMAGE_TITLE ?? "").trim() || "Imagem 360° georreferenciada",
  geoimageProjection: (raw.VITE_GEOIMAGE_PROJECTION ?? "equirectangular").trim().toLowerCase(),
  geoimageLat: num(raw.VITE_GEOIMAGE_LAT),
  geoimageLon: num(raw.VITE_GEOIMAGE_LON),
  // Rumo do centro da imagem (graus). Quando preenchido, prevalece sobre o rumo dos metadados
  // (bússolas de câmeras 360° montadas em drone costumam errar bastante).
  geoimageHeading: num(raw.VITE_GEOIMAGE_HEADING),
  geoimageCameraHeight: num(raw.VITE_GEOIMAGE_CAMERA_HEIGHT) ?? 30,
  geoimageDate: (raw.VITE_GEOIMAGE_DATE ?? "").trim(),
  excaliburUrl: clean(raw.VITE_EXCALIBUR_URL),
  supabaseUrl: clean(raw.VITE_SUPABASE_URL),
  supabaseAnonKey: (raw.VITE_SUPABASE_ANON_KEY ?? "").trim()
});

/** Login com ArcGIS Enterprise só é oferecido quando portal e Client ID existem. */
export const authConfigured = Boolean(env.portalUrl && env.clientId);

/** Há pelo menos uma camada governada configurada? */
export const enterpriseDataConfigured = Boolean(
  env.imageryAUrl || env.imageryBUrl || env.observationsUrl || env.videoUrl
);

export const geovideoConfigured = Boolean(env.geovideoUrl && env.geovideoTrackUrl);
export const geovideo2Configured = Boolean(env.geovideo2Url && env.geovideo2TrackUrl);
export const geoimageConfigured = Boolean(env.geoimageUrl);

export const supabaseConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey);

/** URL do Excalibur: variável explícita ou caminho padrão do portal (/apps/excalibur). */
export const excaliburUrl =
  env.excaliburUrl || (env.portalUrl ? `${env.portalUrl}/apps/excalibur` : "");

/** Serviços públicos usados no modo demonstração. */
export const DEMO = Object.freeze({
  imageryA: "https://sampleserver6.arcgisonline.com/arcgis/rest/services/Toronto/ImageServer",
  imageryB: "https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer",
  basemapDark: "https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Dark_Gray_Base/MapServer",
  basemapLight: "https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Light_Gray_Base/MapServer",
  // Centro aproximado da cena IKONOS de Toronto (área coberta pela Imagem A)
  center: [-79.383, 43.655],
  zoom: 13
});

export const LINKS = Object.freeze({
  oficial: "https://www.esri.com/pt-br/arcgis/products/arcgis-excalibur/overview",
  storymap: "https://storymaps.arcgis.com/stories/c426425e6b4d4771ac2d4e5fc412836e",
  tutorial: "https://learn.arcgis.com/en/projects/get-started-with-arcgis-excalibur",
  novidades: "https://www.esri.com/arcgis-blog/products/excalibur/imagery/q2-2026",
  videoTutorial: "https://learn.arcgis.com/en/projects/get-started-with-arcgis-video-server/"
});
