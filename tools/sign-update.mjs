// Подпись манифеста обновления ядра закрытым ключом ModHub.
// Использование: node tools/sign-update.mjs <закрытый-ключ.pem> <modhub-update.json>
import { readFile, writeFile } from "node:fs/promises";
import { createPrivateKey, sign } from "node:crypto";
import { canonicalUpdatePayload } from "../src/core/signature.js";

const [keyPath, updatePath] = process.argv.slice(2);
if (!keyPath || !updatePath) {
  console.error("Использование: node tools/sign-update.mjs <закрытый-ключ.pem> <modhub-update.json>");
  process.exit(1);
}
const update = JSON.parse(await readFile(updatePath, "utf8"));
const key = createPrivateKey(await readFile(keyPath, "utf8"));
update.signature = sign(null, Buffer.from(canonicalUpdatePayload(update)), key).toString("base64url");
await writeFile(updatePath, JSON.stringify(update, null, 2) + "\n");
console.log(`Манифест обновления ${update.version} подписан.`);
