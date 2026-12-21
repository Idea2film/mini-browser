#!/usr/bin/env node
// Подписать плагин закрытым ключом ModHub.
// Использование: node tools/sign-plugin.mjs <закрытый-ключ.pem> <плагин.plugin.json>
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { canonicalPluginPayload } from "../src/core/signature.js";

const [privatePath, pluginPath] = process.argv.slice(2);
if (!privatePath || !pluginPath) {
  console.error("Использование: node tools/sign-plugin.mjs <закрытый-ключ.pem> <плагин.plugin.json>");
  process.exit(1);
}

const privateKey = createPrivateKey(readFileSync(privatePath, "utf8"));
const pkg = JSON.parse(readFileSync(pluginPath, "utf8"));
const payload = Buffer.from(canonicalPluginPayload(pkg), "utf8");
pkg.signature = sign(null, payload, privateKey).toString("base64url");
writeFileSync(pluginPath, JSON.stringify(pkg, null, 2) + "\n");
console.log(`Подписан плагин ${pkg.manifest.id} v${pkg.manifest.version}: ${pluginPath}`);
