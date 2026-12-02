/**
 * Metadados de georreferência de fotos JPEG, lidos no navegador (o arquivo não sai da máquina):
 * - EXIF: GPS (lat/lon/altitude/direção) e DateTimeOriginal;
 * - XMP de drones DJI (GpsLatitude, GpsLongitude, RelativeAltitude, FlightYawDegree)
 *   e Photo Sphere / GPano (PoseHeadingDegrees, ProjectionType).
 * Retorna apenas o que encontrar: { lat, lon, heading, height, date, projection }.
 */
export async function readImageMeta(blob) {
  const buf = await blob.slice(0, 256 * 1024).arrayBuffer();
  const out = {};
  try {
    Object.assign(out, readExif(new DataView(buf)));
  } catch {
    /* EXIF ausente ou malformado */
  }
  Object.assign(out, readXmp(new TextDecoder("latin1").decode(buf)), keepDefined(out));
  return out;
}

const keepDefined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !Number.isNaN(v)));

function readXmp(text) {
  const get = (name) => {
    const m = new RegExp(`${name}\\s*=\\s*"([^"]*)"`).exec(text) || new RegExp(`<${name}>([^<]*)</${name}>`).exec(text);
    return m ? m[1].trim() : null;
  };
  const n = (v) => (v === null || v === "" ? undefined : Number(v));
  const r = {
    lat: n(get("drone-dji:GpsLatitude") ?? get("drone-dji:Latitude")),
    lon: n(get("drone-dji:GpsLongitude") ?? get("drone-dji:GpsLongtitude") ?? get("drone-dji:Longitude")),
    height: n(get("drone-dji:RelativeAltitude")),
    heading: n(get("GPano:PoseHeadingDegrees") ?? get("drone-dji:FlightYawDegree") ?? get("drone-dji:GimbalYawDegree"))
  };
  const proj = get("GPano:ProjectionType");
  if (proj) r.projection = proj.toLowerCase() === "equirectangular" ? "equirectangular" : "flat";
  if (Number.isFinite(r.heading)) r.heading = (r.heading + 360) % 360;
  return keepDefined(r);
}

function readExif(dv) {
  if (dv.getUint16(0) !== 0xffd8) return {};
  let off = 2;
  while (off + 4 < dv.byteLength) {
    const marker = dv.getUint16(off);
    const size = dv.getUint16(off + 2);
    if (marker === 0xffe1 && dv.getUint32(off + 4) === 0x45786966) return parseTiff(dv, off + 10);
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
    off += 2 + size;
  }
  return {};
}

function parseTiff(dv, tiff) {
  const le = dv.getUint16(tiff) === 0x4949;
  const u16 = (o) => dv.getUint16(o, le);
  const u32 = (o) => dv.getUint32(o, le);
  const ifd = (start) => {
    const tags = {};
    const n = u16(start);
    for (let i = 0; i < n; i++) {
      const e = start + 2 + i * 12;
      tags[u16(e)] = { type: u16(e + 2), count: u32(e + 4), valueOff: e + 8 };
    }
    return tags;
  };
  const ptr = (t) => tiff + u32(t.valueOff);
  const rationals = (t) => {
    const base = ptr(t);
    return Array.from({ length: t.count }, (_, i) => u32(base + i * 8) / (u32(base + i * 8 + 4) || 1));
  };
  const ascii = (t) => {
    const base = t.count > 4 ? ptr(t) : t.valueOff;
    let s = "";
    for (let i = 0; i < t.count - 1; i++) s += String.fromCharCode(dv.getUint8(base + i));
    return s;
  };

  const out = {};
  const ifd0 = ifd(tiff + u32(tiff + 4));
  if (ifd0[0x8769]) {
    const ex = ifd(ptr(ifd0[0x8769]));
    const dt = ex[0x9003] ?? ifd0[0x0132];
    if (dt) {
      const m = /(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(ascii(dt));
      if (m) out.date = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    }
  }
  if (ifd0[0x8825]) {
    const g = ifd(ptr(ifd0[0x8825]));
    const dms = (t) => {
      const [d, m, s] = rationals(t);
      return d + (m || 0) / 60 + (s || 0) / 3600;
    };
    const ref = (t) => String.fromCharCode(dv.getUint8(t.valueOff));
    if (g[2] && g[4]) {
      out.lat = dms(g[2]) * (g[1] && ref(g[1]) === "S" ? -1 : 1);
      out.lon = dms(g[4]) * (g[3] && ref(g[3]) === "W" ? -1 : 1);
    }
    if (g[17]) out.heading = rationals(g[17])[0];
  }
  return out;
}
