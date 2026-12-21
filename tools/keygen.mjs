#!/usr/bin/env node
// Генератор ключей ModHub.
// Использование: node tools/keygen.mjs <путь-для-закрытого-ключа.pem>
// Закрытый ключ храните вне репозитория и никому не передавайте.
// Публичный ключ впишите в src/core/trust.js.
import { generateKeyPairSync } from "node:crypto";
import { writeFileSync, existsSync } from "node:fs";

const privatePath = process.argv[2];
if (!privatePath) {
  console.error("Использование: node tools/keygen.mjs <путь-для-закрытого-ключа.pem>");
  process.exit(1);
}
if (existsSync(privatePath)) {
  console.error(`Файл уже существует: ${privatePath}. Не перезаписываю ключи.`);
  process.exit(1);
}

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
writeFileSync(privatePath, privatePem, { mode: 0o600 });

// Сырой публичный ключ Ed25519 — последние 32 байта SPKI DER.
const spki = publicKey.export({ type: "spki", format: "der" });
const rawPublic = spki.subarray(spki.length - 32);
const publicBase64Url = rawPublic.toString("base64url");

console.log("Закрытый ключ записан:", privatePath);
console.log("Храните его вне репозитория и никому не передавайте.");
console.log("");
console.log("Публичный ключ ModHub (вписать в src/core/trust.js):");
console.log(publicBase64Url);
