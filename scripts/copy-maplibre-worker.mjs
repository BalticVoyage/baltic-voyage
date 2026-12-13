// MapLibre loads its web worker from a file next to its own bundle, which the Next.js
// bundler does not emit. Copy it to public/ (served at /maplibre-gl-worker.mjs) before
// dev and build; VoyageMap points MapLibre at it with setWorkerUrl().
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const src = path.join(path.dirname(require.resolve("maplibre-gl/package.json")), "dist", "maplibre-gl-worker.mjs");
mkdirSync("public", { recursive: true });
copyFileSync(src, path.join("public", "maplibre-gl-worker.mjs"));
console.log("copied maplibre-gl-worker.mjs to public/");
