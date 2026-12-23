#!/usr/bin/env node
// Собирает индекс каталога из реальных пакетов src/catalog/*.plugin.json.
// Список плагинов не рисуется руками: положил пакет в каталог — он в списке.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../src/catalog/", import.meta.url));
const entries = readdirSync(dir)
  .filter((name) => name.endsWith(".plugin.json"))
  .sort()
  .map((file) => {
    const pkg = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const m = pkg.manifest;
    return {
      id: m.id,
      name: m.name,
      version: m.version,
      description: m.description || "",
      icon: m.icon || "🧩",
      category: ["games", "programs", "drivers"].includes(m.category) ? m.category : "programs",
      services: Array.isArray(m.services) ? m.services : [],
      theme: m.theme === true,
      creates: Array.isArray(m.creates) ? m.creates : [],
      name_i18n: m.name_i18n || undefined,
      description_i18n: m.description_i18n || undefined,
      file,
      updated: m.updated || statSync(join(dir, file)).mtime.toISOString().slice(0, 10),
      signed: Boolean(pkg.signature),
    };
  });
writeFileSync(join(dir, "index.json"), JSON.stringify({ format: "modhub/catalog", version: 1, plugins: entries }, null, 2) + "\n");
console.log(`Каталог собран: ${entries.length} плагинов`);
for (const entry of entries) console.log(`- ${entry.icon} ${entry.name} v${entry.version}${entry.signed ? " ✅" : ""}`);
