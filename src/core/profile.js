// Профиль системы: геном экосистемы. Один JSON переносит комплектацию
// между компьютером, смартфоном и сервером. Код плагинов в профиль не входит:
// профиль фиксирует, что установлено, каких версий и с какими разрешениями.

export const PROFILE_FORMAT = "mini-browser/profile";
export const PROFILE_VERSION = 1;

export const PRESETS = Object.freeze({
  base: { name: "Базовая · скорость", plugins: [] },
  cinema: { name: "Киностудия", plugins: ["core.camera", "core.audio", "core.timeline"] },
  games: { name: "Игровая", plugins: ["core.saves", "core.gamepad"] },
  print: { name: "3D-печать", plugins: ["core.serial-printer", "core.slicer-bridge"] },
});

export function createProfile(installedPlugins, preset = "base") {
  return {
    format: PROFILE_FORMAT,
    version: PROFILE_VERSION,
    preset,
    exportedAt: new Date().toISOString(),
    plugins: installedPlugins.map((plugin) => ({
      id: plugin.manifest.id,
      name: plugin.manifest.name,
      version: plugin.manifest.version,
      grantedPermissions: [...(plugin.grantedPermissions || [])],
    })),
  };
}

export function validateProfile(profile) {
  const errors = [];
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    return ["Профиль должен быть объектом JSON"];
  }
  if (profile.format !== PROFILE_FORMAT) errors.push("Неизвестный формат профиля");
  if (profile.version !== PROFILE_VERSION) errors.push(`Неподдерживаемая версия профиля: ${profile.version}`);
  if (!Array.isArray(profile.plugins)) {
    errors.push("plugins: нужен список плагинов профиля");
  } else {
    for (const plugin of profile.plugins) {
      if (!plugin || typeof plugin.id !== "string" || typeof plugin.version !== "string") {
        errors.push("Каждый плагин профиля должен иметь id и version");
        break;
      }
    }
  }
  return errors;
}

// Что нужно доустановить, чтобы эта машина соответствовала профилю.
export function profileDiff(profile, installedPlugins) {
  const errors = validateProfile(profile);
  if (errors.length) throw new Error(errors.join("\n"));
  const installed = new Map(installedPlugins.map((plugin) => [plugin.manifest.id, plugin]));
  const missing = [];
  const versionMismatch = [];
  for (const wanted of profile.plugins) {
    const current = installed.get(wanted.id);
    if (!current) missing.push(wanted);
    else if (current.manifest.version !== wanted.version) {
      versionMismatch.push({ id: wanted.id, wanted: wanted.version, current: current.manifest.version });
    }
  }
  return { missing, versionMismatch };
}
