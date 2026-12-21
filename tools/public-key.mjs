#!/usr/bin/env node
// Показать публичный ключ из закрытого, не раскрывая закрытый.
// Использование: node tools/public-key.mjs <закрытый-ключ.pem>
import { createPrivateKey, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";

const privatePath = process.argv[2];
if (!privatePath) {
  console.error("Использование: node tools/public-key.mjs <закрытый-ключ.pem>");
  process.exit(1);
}
const privateKey = createPrivateKey(readFileSync(privatePath, "utf8"));
const publicKey = createPublicKey(privateKey);
const spki = publicKey.export({ type: "spki", format: "der" });
console.log(spki.subarray(spki.length - 32).toString("base64url"));
