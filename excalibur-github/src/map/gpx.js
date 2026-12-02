/**
 * Leitura de trilhas GPX (trkpt, rtept ou wpt com <time>) e interpolação
 * de posição/rumo pelo tempo do vídeo.
 */
const R = 6371008.8;
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

export function parseGpx(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Arquivo GPX inválido.");
  let nodes = [...doc.getElementsByTagName("trkpt")];
  if (!nodes.length) nodes = [...doc.getElementsByTagName("rtept")];
  if (!nodes.length) nodes = [...doc.getElementsByTagName("wpt")];
  const tagNum = (n, name) => Number(n.getElementsByTagName(name)[0]?.textContent ?? NaN);
  const pts = nodes
    .map((n) => ({
      lat: Number(n.getAttribute("lat")),
      lon: Number(n.getAttribute("lon")),
      ele: tagNum(n, "ele"),
      time: Date.parse(n.getElementsByTagName("time")[0]?.textContent ?? ""),
      // Rumo da câmera (graus) e inclinação do gimbal (graus, negativo = para baixo), quando a trilha traz
      // (<course> do GPX 1.0 ou em <extensions>). Essencial para drone quase parado, que gira sem se deslocar.
      course: tagNum(n, "course"),
      pitch: tagNum(n, "pitch"),
      // Altura da câmera em relação ao solo de decolagem (m), como a RelativeAltitude dos drones DJI
      height: tagNum(n, "height")
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Number.isFinite(p.time))
    .sort((a, b) => a.time - b.time);
  if (pts.length < 2) throw new Error("A trilha GPX precisa de ao menos 2 pontos com horário.");

  const t0 = pts[0].time;
  let dist = 0;
  let lastHeading = null;
  pts.forEach((p, i) => {
    p.t = (p.time - t0) / 1000; // segundos desde o início
    if (i > 0) dist += distance(pts[i - 1], p);
    p.dist = dist;
  });
  // Rumo: olha à frente até achar deslocamento > 0,5 m (evita ruído parado)
  pts.forEach((p, i) => {
    let j = i + 1;
    while (j < pts.length && distance(p, pts[j]) < 0.5) j++;
    if (j < pts.length) lastHeading = bearing(p, pts[j]);
    p.heading = lastHeading;
  });
  const first = pts.find((p) => p.heading !== null)?.heading ?? 0;
  pts.forEach((p) => (p.heading ??= first));
  // Rumo explícito da câmera prevalece sobre o rumo do deslocamento
  const hasCourse = pts.every((p) => Number.isFinite(p.course));
  if (hasCourse) pts.forEach((p) => (p.heading = ((p.course % 360) + 360) % 360));
  return {
    points: pts,
    start: t0,
    duration: pts[pts.length - 1].t,
    length: dist,
    hasCourse,
    hasHeight: pts.every((p) => Number.isFinite(p.height)),
    hasPitch: pts.every((p) => Number.isFinite(p.pitch))
  };
}

/** Posição e rumo interpolados para o tempo t (s desde o início da trilha). */
export function positionAt(track, t) {
  const pts = track.points;
  if (t <= 0) return { ...pts[0] };
  if (t >= track.duration) return { ...pts[pts.length - 1] };
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const k = (t - a.t) / (b.t - a.t || 1);
  return {
    lat: a.lat + (b.lat - a.lat) * k,
    lon: a.lon + (b.lon - a.lon) * k,
    ele: a.ele + (b.ele - a.ele) * k,
    pitch: a.pitch + (b.pitch - a.pitch) * k,
    height: a.height + (b.height - a.height) * k,
    time: a.time + (b.time - a.time) * k,
    dist: a.dist + (b.dist - a.dist) * k,
    heading: lerpAngle(a.heading, b.heading, k),
    t
  };
}

/** Ponto da trilha mais próximo de (lon, lat). */
export function nearestPoint(track, lon, lat) {
  let best = null;
  let bestD = Infinity;
  for (const p of track.points) {
    const d = distance(p, { lon, lat });
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return { point: best, distance: bestD };
}

/** Desloca (lon, lat) por d metros no rumo b (graus). */
export function offset(lon, lat, d, b) {
  const br = toRad(b);
  return [lon + (d * Math.sin(br)) / (111320 * Math.cos(toRad(lat))), lat + (d * Math.cos(br)) / 111320];
}

export function distance(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function bearing(a, b) {
  const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function lerpAngle(a, b, k) {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * k + 360) % 360;
}

export const fmtClock = (s) => {
  const v = Math.max(0, Math.floor(s));
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
};
