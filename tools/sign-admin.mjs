// Сертификат админа: автор подписывает связку роль+имя+ключ профиля+номер.
// Использование: node tools/sign-admin.mjs <закрытый-ключ.pem> <имя> <ключ-профиля> [номер]
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { canonicalAdminPayload } from "../src/core/signature.js";
const [keyPath, name, profileKey, serialArg] = process.argv.slice(2);
if (!keyPath || !name || !profileKey) {
  console.error("Использование: node tools/sign-admin.mjs <закрытый-ключ.pem> <имя> <ключ-профиля> [номер]");
  process.exit(1);
}
const cert = { role: "admin", name, profileKey, serial: Number(serialArg || 1) };
const privateKey = createPrivateKey(readFileSync(keyPath, "utf8"));
cert.signature = sign(null, Buffer.from(canonicalAdminPayload(cert), "utf8"), privateKey).toString("base64url");
console.log(JSON.stringify(cert));
