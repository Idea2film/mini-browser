// Подпись плагина: печать мастера ModHub.
// Подпись считается от паспорта и кода. Изменили хоть букву — не сойдётся.
// Проверка работает офлайн публичным ключом, зашитым в ядро (trust.js).

export function canonicalPluginPayload(pkg) {
  const manifest = pkg.manifest || {};
  return JSON.stringify({
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description || "",
    permissions: [...(manifest.permissions || [])].sort(),
    services: [...(manifest.services || [])].sort(),
    dependsOn: [...(manifest.dependsOn || [])].sort(),
    code: pkg.code,
  });
}

function base64UrlToBytes(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

// Возвращает: "signed" — подпись верна, "unsigned" — подписи нет,
// "invalid" — подпись есть, но не сходится или ключ ядра не настроен.
export async function verifyPluginSignature(pkg, publicKeyBase64Url) {
  const signature = pkg?.signature;
  if (!signature) return "unsigned";
  if (!publicKeyBase64Url) return "invalid";
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      base64UrlToBytes(publicKeyBase64Url),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      base64UrlToBytes(signature),
      new TextEncoder().encode(canonicalPluginPayload(pkg)),
    );
    return ok ? "signed" : "invalid";
  } catch {
    return "invalid";
  }
}

// Подпись манифеста обновления ядра тем же ключом ModHub.
export function canonicalUpdatePayload(update) {
  return JSON.stringify({
    version: update.version,
    notes: update.notes || "",
    downloads: update.downloads || {},
  });
}
export async function verifyUpdateSignature(update, publicKeyBase64Url) {
  if (!update?.signature) return "unsigned";
  if (!publicKeyBase64Url) return "invalid";
  try {
    const key = await crypto.subtle.importKey("raw", base64UrlToBytes(publicKeyBase64Url), { name: "Ed25519" }, false, ["verify"]);
    const ok = await crypto.subtle.verify({ name: "Ed25519" }, key, base64UrlToBytes(update.signature),
      new TextEncoder().encode(canonicalUpdatePayload(update)));
    return ok ? "signed" : "invalid";
  } catch { return "invalid"; }
}
