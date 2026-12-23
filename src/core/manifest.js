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
  "network:peer": "Direct connection to another Modhub device (messenger)",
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
    return ["Plugin passport must be a JSON object"];
  }
  if (typeof manifest.id !== "string" || !ID_RE.test(manifest.id)) {
    errors.push("id: lowercase Latin letters, digits, dots and dashes required");
  }
  if (typeof manifest.name !== "string" || !manifest.name.trim()) {
    errors.push("name: a human-readable plugin name is required");
  }
  if (typeof manifest.version !== "string" || !VERSION_RE.test(manifest.version)) {
    errors.push("version: a version like 1.0.0 is required");
  }
  if (!Array.isArray(manifest.permissions)) {
    errors.push("permissions: a list of permissions is required");
  } else {
    for (const permission of manifest.permissions) {
      if (!(permission in PERMISSIONS)) errors.push(`Unknown permission: ${permission}`);
    }
    if (new Set(manifest.permissions).size !== manifest.permissions.length) {
      errors.push("permissions: permissions must not repeat");
    }
  }
  if (manifest.services !== undefined && !Array.isArray(manifest.services)) {
    errors.push("services: a list of services the plugin provides is required");
  }
  if (manifest.dependsOn !== undefined && !Array.isArray(manifest.dependsOn)) {
    errors.push("dependsOn: a list of dependency plugin ids is required");
  }
  if (manifest.hidden !== undefined && typeof manifest.hidden !== "boolean") {
    errors.push("hidden: true for a background service with no desktop icon");
  }
  if (manifest.theme !== undefined && typeof manifest.theme !== "boolean") {
    errors.push("theme: true when the plugin uses core theme variables");
  }
  if (manifest.creates !== undefined) {
    if (!Array.isArray(manifest.creates) || manifest.creates.length > 8) {
      errors.push("creates: a list of up to 8 things this plugin can create");
    } else {
      for (const item of manifest.creates) {
        if (!item || typeof item !== "object" || Array.isArray(item) ||
            typeof item.service !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.service) ||
            typeof item.label !== "string" || !item.label.trim() || item.label.length > 60 ||
            (item.icon !== undefined && (typeof item.icon !== "string" || item.icon.length > 16))) {
          errors.push("creates: each item needs service, label and an optional icon");
          break;
        }
      }
    }
  }
  return errors;
}

export function validatePluginPackage(pkg) {
  if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) {
    return ["Plugin package must be a JSON object"];
  }
  const errors = validateManifest(pkg.manifest);
  if (typeof pkg.code === "string" && pkg.code.length > 512 * 1024) {
    errors.push("code: plugin is larger than 512 KB, the core does not accept it");
  }
  if (typeof pkg.code !== "string" || !pkg.code.trim()) {
    errors.push("code: non-empty plugin JavaScript is required");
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
      // hidden: фоновая служба, а не приложение — без ярлыка на рабочем столе.
      hidden: pkg.manifest.hidden === true,
      // theme: плагин оформляется переменными ядра и виден во Внешнем виде.
      theme: pkg.manifest.theme === true,
      // creates: что плагин умеет создать новым с рабочего стола.
      creates: Array.isArray(pkg.manifest.creates)
        ? pkg.manifest.creates.map((item) => ({
            service: item.service,
            label: item.label.trim(),
            icon: typeof item.icon === "string" && item.icon ? item.icon : "➕",
          }))
        : [],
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
      name: base || "Plugin without a passport",
      version: "0.0.0",
      description: "Old single-file .js plugin, no passport",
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
  if (!permissions.length) return "Requests no permissions.";
  return permissions.map((permission) => `• ${PERMISSIONS[permission] || permission}`).join("\n");
}
