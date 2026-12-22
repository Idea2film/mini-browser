// Паспорт плагина: кто он, что умеет и к чему просит доступ.
// Ядро не запускает код, пока пользователь не подтвердил разрешения из паспорта.

export const PERMISSIONS = Object.freeze({
  "page:inject": "Run code on the open page",
  "storage:own": "Store the plugin's own data",
  "files:read": "Read files in allowed folders",
  "files:write": "Write files in allowed folders",
  "device:camera": "Use the camera",
  "device:microphone": "Use the microphone",
  "device:serial": "Work with serial devices (for example a 3D printer)",
  "network:fetch": "Access the network",
  "network:peer": "Direct connection to another ModHub device (messenger)",
  "page:open": "Open pages in the plugin window",
  "ui:appearance": "Change the white-canvas theme and layout",
  "windows:manage": "See and switch plugin windows",
  "profile:manage": "Read and apply the environment profile",
  "core:settings": "Change core settings and policy",
  "core:monitor": "See resource usage of active plugins",
});

const ID_RE = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const VERSION_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

export function validateManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return ["Паспорт плагина должен быть объектом JSON"];
  }
  if (typeof manifest.id !== "string" || !ID_RE.test(manifest.id)) {
    errors.push("id: нужны строчные латинские буквы, цифры, точки и дефисы");
  }
  if (typeof manifest.name !== "string" || !manifest.name.trim()) {
    errors.push("name: нужно человеческое имя плагина");
  }
  if (typeof manifest.version !== "string" || !VERSION_RE.test(manifest.version)) {
    errors.push("version: нужна версия вида 1.0.0");
  }
  if (!Array.isArray(manifest.permissions)) {
    errors.push("permissions: нужен список разрешений");
  } else {
    for (const permission of manifest.permissions) {
      if (!(permission in PERMISSIONS)) errors.push(`Неизвестное разрешение: ${permission}`);
    }
    if (new Set(manifest.permissions).size !== manifest.permissions.length) {
      errors.push("permissions: разрешения не должны повторяться");
    }
  }
  if (manifest.services !== undefined && !Array.isArray(manifest.services)) {
    errors.push("services: нужен список служб, которые плагин предоставляет другим");
  }
  if (manifest.dependsOn !== undefined && !Array.isArray(manifest.dependsOn)) {
    errors.push("dependsOn: нужен список id плагинов-зависимостей");
  }
  return errors;
}

export function validatePluginPackage(pkg) {
  if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) {
    return ["Пакет плагина должен быть объектом JSON"];
  }
  const errors = validateManifest(pkg.manifest);
  if (typeof pkg.code === "string" && pkg.code.length > 512 * 1024) {
    errors.push("code: плагин больше 512 КБ, ядро такой пакет не принимает");
  }
  if (typeof pkg.code !== "string" || !pkg.code.trim()) {
    errors.push("code: нужен непустой JavaScript-код плагина");
  }
  return errors;
}

export function normalizePluginPackage(pkg, grantedPermissions) {
  const errors = validatePluginPackage(pkg);
  if (errors.length) throw new Error(errors.join("\n"));
  const requested = [...pkg.manifest.permissions];
  const granted = grantedPermissions === undefined
    ? requested
    : requested.filter((permission) => grantedPermissions.includes(permission));
  return {
    manifest: {
      id: pkg.manifest.id,
      name: pkg.manifest.name.trim(),
      version: pkg.manifest.version,
      description: typeof pkg.manifest.description === "string" ? pkg.manifest.description : "",
      icon: typeof pkg.manifest.icon === "string" && pkg.manifest.icon ? pkg.manifest.icon : "🧩",
      category: ["games", "programs", "drivers"].includes(pkg.manifest.category) ? pkg.manifest.category : "programs",
      permissions: requested,
      services: Array.isArray(pkg.manifest.services) ? [...pkg.manifest.services] : [],
      dependsOn: Array.isArray(pkg.manifest.dependsOn) ? [...pkg.manifest.dependsOn] : [],
    },
    grantedPermissions: granted,
    code: pkg.code,
    legacy: false,
  };
}

// Старый формат Ильи: один .js без паспорта. Не запрещаем, но честно помечаем
// как legacy и требуем явного подтверждения перед установкой.
export function normalizeLegacyPlugin(fileName, code) {
  const base = fileName.replace(/\.js$/i, "");
  const id = base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "legacy-plugin";
  const plugin = normalizePluginPackage({
    manifest: {
      id: `legacy.${id}`,
      name: base || "Плагин без паспорта",
      version: "0.0.0",
      description: "Старый плагин одним .js файлом, без паспорта",
      permissions: ["page:inject"],
      services: [],
      dependsOn: [],
    },
    code,
  });
  plugin.legacy = true;
  return plugin;
}

export function missingDependencies(plugin, installedPlugins) {
  const installed = new Set(installedPlugins.map((item) => item.manifest.id));
  return (plugin.manifest.dependsOn || []).filter((id) => !installed.has(id));
}

export function canInjectIntoPage(plugin) {
  return Boolean(
    plugin?.manifest?.permissions?.includes("page:inject") &&
    plugin?.grantedPermissions?.includes("page:inject"),
  );
}

export function describePermissions(permissions) {
  if (!permissions.length) return "Разрешений не просит.";
  return permissions.map((permission) => `• ${PERMISSIONS[permission] || permission}`).join("\n");
}
