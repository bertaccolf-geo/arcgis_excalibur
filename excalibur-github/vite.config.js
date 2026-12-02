import { defineConfig, loadEnv } from "vite";
import fs from "node:fs";
import path from "node:path";

const MIME = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".gpx": "application/gpx+xml",
  ".geojson": "application/geo+json",
  ".json": "application/json",
  ".mov": "video/quicktime",
  ".m4v": "video/mp4",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp"
};

/**
 * Somente em desenvolvimento: serve arquivos de mídia locais (ex.: vídeo 360° de 600 MB)
 * em /media/, com suporte a HTTP Range (necessário para buscar posições no vídeo).
 * A pasta vem de MEDIA_DIR (.env.local, SEM prefixo VITE_, portanto não vai para o bundle).
 * Os arquivos NÃO são copiados para public/, para o Git nem para o build.
 */
function localMedia(mediaDir) {
  return {
    name: "local-media",
    apply: "serve",
    configureServer(server) {
      if (!mediaDir) return;
      // Várias pastas separadas por ";" – o arquivo é procurado em cada uma, na ordem
      const roots = mediaDir.split(";").map((d) => d.trim()).filter(Boolean).map((d) => path.resolve(d));
      server.middlewares.use("/media", (req, res, next) => {
        const rel = decodeURIComponent((req.url || "/").split("?")[0]);
        const file = roots
          .map((root) => ({ root, file: path.resolve(root, `.${rel}`) }))
          .find(({ root, file }) => file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile())?.file;
        if (!file) return next();
        const { size } = fs.statSync(file);
        const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
        const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Content-Type", type);
        if (range) {
          let start = range[1] ? Number(range[1]) : size - Number(range[2]);
          let end = range[1] && range[2] ? Number(range[2]) : size - 1;
          start = Math.max(0, start);
          end = Math.min(end, size - 1);
          if (start > end) {
            res.statusCode = 416;
            res.setHeader("Content-Range", `bytes */${size}`);
            return res.end();
          }
          res.statusCode = 206;
          res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
          res.setHeader("Content-Length", end - start + 1);
          fs.createReadStream(file, { start, end }).pipe(res);
        } else {
          res.setHeader("Content-Length", size);
          fs.createReadStream(file).pipe(res);
        }
      });
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [localMedia(env.MEDIA_DIR)],
    server: { port: 5173 },
    build: {
      target: "es2022",
      // O @arcgis/core é grande por natureza; os módulos internos já são divididos sob demanda.
      chunkSizeWarningLimit: 8000
    }
  };
});
