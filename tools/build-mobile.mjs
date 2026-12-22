// Собирает ModHub для смартфона в один HTML:
// ядро, каталог и родные плагины внутри, сервер не нужен.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFile(path.join(root, file), "utf8");

let html = await read("src/index.html");
const css = await read("src/styles.css");
const coreFiles = ["src/core/manifest.js", "src/core/signature.js", "src/core/trust.js", "src/core/i18n.js"];
let core = "";
for (const file of coreFiles) {
  core += (await read(file)).replace(/^export /gm, "") + "\n";
}
let main = await read("src/main.js");
main = main
  .replace(/^import[\s\S]*?;\n/gm, "")
  .replace(
    'const { getCurrentWindow } = window.__TAURI__.window;\nconst { invoke } = window.__TAURI__.core;\nconst appWindow = getCurrentWindow();',
    `const appWindow = window.__TAURI__ ? window.__TAURI__.window.getCurrentWindow() : { close: async () => window.close() };
const invoke = window.__TAURI__ ? window.__TAURI__.core.invoke : async (command, args) => {
  if (command === "create_tab_webview") { window.open(args.url, "_blank"); return "mobile-page"; }
  return null;
};`,
  )
  .replace(/const response = await fetch\("catalog\/index\.json"\);\s*const catalog = await response\.json\(\);/,
    "const catalog = window.__MODHUB_CATALOG__;")
  .replace(/const pkgResponse = await fetch\(`catalog\/\$\{entry\.file\}`\);\s*const pkg = await pkgResponse\.json\(\);/,
    "const pkg = window.__MODHUB_PACKAGES__[entry.file];");

const catalog = JSON.parse(await read("src/catalog/index.json"));
const langPacks = {};
for (const file of await readdir(path.join(root, "src/lang"))) {
  if (file.endsWith(".json")) langPacks[file.replace(".json", "")] = JSON.parse(await read(`src/lang/${file}`));
}
const packages = {};
for (const file of await readdir(path.join(root, "src/catalog"))) {
  if (file.endsWith(".plugin.json")) packages[file] = JSON.parse(await read(`src/catalog/${file}`));
}

const safeJson = (value) => JSON.stringify(value).replace(/<\/script/gi, "<\\/script");

html = html
  .replace('<link rel="stylesheet" href="styles.css" />', `<style>\n${css}\n</style>`)
  .replace(
    '<script type="module" src="/main.js" defer></script>',
    `<script>window.__MODHUB_CATALOG__=${safeJson(catalog)};window.__MODHUB_PACKAGES__=${safeJson(packages)};window.__MODHUB_LANGS__=${safeJson(langPacks)};</script>\n<script>\n${core}\n${main}\n</script>`,
  );

await mkdir(path.join(root, "dist"), { recursive: true });
await writeFile(path.join(root, "dist/modhub-mobile.html"), html);
console.log(`dist/modhub-mobile.html: ${Math.round(html.length / 1024)} KB, плагинов в каталоге: ${catalog.plugins.length}`);
