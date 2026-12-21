// Bundles the mini app (script + css) into one html string that tools.ts embeds.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";

const js = (await build({ entryPoints: ["src/ui/run.ts"], bundle: true, minify: true, format: "esm", target: "es2022", write: false })).outputFiles[0].text;
const css = readFileSync("src/ui/run.css", "utf8");
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root">Cargando…</div><script type="module">${js.replace(/<\/script/g, "<\\/script")}</script></body></html>`;
writeFileSync("src/ui/run-html.ts", `export default ${JSON.stringify(html)};\n`);
