// ModHub core 0.02: белый холст.
// Ядро умеет только находить и присоединять модули: показать установленные
// плагины иконками, установить новый с проверкой паспорта и подписи.
// Поиск, вкладки, профиль и внешний вид — плагины, а не функции ядра.
import {
  describePermissions,
  missingDependencies,
  normalizeLegacyPlugin,
  normalizePluginPackage,
} from "./core/manifest.js";
import { verifyPluginSignature } from "./core/signature.js";
import { MODHUB_PUBLIC_KEY } from "./core/trust.js";
import { detectLanguage, pluginDescription, pluginName, setLanguage, t } from "./core/i18n.js";

const { getCurrentWindow } = window.__TAURI__.window;
const { invoke } = window.__TAURI__.core;
const appWindow = getCurrentWindow();
const PLUGINS_KEY = "installed_plugins_v2";
const LEGACY_PLUGINS_KEY = "installed_plugins";

window.addEventListener("DOMContentLoaded", () => {
  const canvasPlugins = document.querySelector("#canvas-plugins");
  const btnAddPlugin = document.querySelector("#btn-add-plugin");
  const installSheet = document.querySelector("#install-sheet");
  const installClose = document.querySelector("#install-close");
  const btnInstallLocal = document.querySelector("#btn-install-local");
  const catalogEl = document.querySelector("#catalog");
  const languageSelect = document.querySelector("#language-select");
  const pluginWindow = document.querySelector("#plugin-window");
  const pluginWindowBody = document.querySelector("#plugin-window-body");
  let lang = detectLanguage();
  languageSelect.value = lang;
  function applyTheme(theme) {
    if (!theme) return;
    const root = document.documentElement.style;
    if (theme.bg) root.setProperty("--mh-bg", theme.bg);
    if (theme.card) root.setProperty("--mh-card", theme.card);
    if (theme.text) root.setProperty("--mh-text", theme.text);
    if (theme.muted) root.setProperty("--mh-muted", theme.muted);
    if (theme.border) root.setProperty("--mh-border", theme.border);
    if (theme.accent) root.setProperty("--mh-accent", theme.accent);
  }
  try { applyTheme(JSON.parse(localStorage.getItem("modhub_theme") || "null")); } catch { /* тема по умолчанию */ }
  function applyLayout(layout) {
    if (!layout) return;
    const root = document.documentElement.style;
    if (layout.iconSize) root.setProperty("--mh-icon-size", `${layout.iconSize}px`);
    if (layout.fontSize) root.setProperty("--mh-font-size", `${layout.fontSize}px`);
    if (layout.align) root.setProperty("--mh-align", layout.align);
  }
  try { applyLayout(JSON.parse(localStorage.getItem("modhub_layout") || "null")); } catch { /* раскладка по умолчанию */ }
  function applyLanguage() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "he" ? "rtl" : "ltr";
    document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(lang, el.dataset.i18n); });
    btnAddPlugin.title = t(lang, "start");
    btnAddPlugin.setAttribute("aria-label", t(lang, "start"));
    document.querySelector("#btn-close-app").title = t(lang, "leave");
    document.querySelector("#btn-close-app").setAttribute("aria-label", t(lang, "leave"));
  }
  languageSelect.addEventListener("change", () => {
    lang = languageSelect.value;
    setLanguage(lang);
    applyLanguage();
    if (!installSheet.classList.contains("hidden")) renderCatalog();
  });

  document.getElementById("btn-close-app").addEventListener("click", async () => { try { await appWindow.close(); } catch (err) { alert("Не удалось закрыть ModHub: " + err); } });

  function getSavedPlugins() {
    try {
      const current = JSON.parse(localStorage.getItem(PLUGINS_KEY) || "null");
      if (Array.isArray(current)) return current;
    } catch { /* повреждённые данные не должны ломать холст */ }
    try {
      const legacy = JSON.parse(localStorage.getItem(LEGACY_PLUGINS_KEY) || "[]");
      if (Array.isArray(legacy) && legacy.length) {
        const migrated = legacy
          .filter((item) => item && typeof item.code === "string")
          .map((item) => normalizeLegacyPlugin(`${item.name || "plugin"}.js`, item.code));
        savePlugins(migrated);
        return migrated;
      }
    } catch { /* игнорируем битый legacy-список */ }
    return [];
  }

  // Удаление плагина возвращает его настройки к заводским:
  // ядро не должно оставаться заложником удалённого плагина.
  function resetPluginSettings(pluginId) {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(`plugin:${pluginId}:`)) localStorage.removeItem(key);
    }
    if (pluginId === "modhub.appearance") {
      localStorage.removeItem("modhub_theme");
      localStorage.removeItem("modhub_layout");
      const root = document.documentElement.style;
      for (const name of ["--mh-bg","--mh-card","--mh-text","--mh-muted","--mh-border","--mh-accent","--mh-icon-size","--mh-font-size","--mh-align"]) {
        root.removeProperty(name);
      }
    }
    if (pluginWindows.has(pluginId)) closePluginTab(pluginId);
  }

  function savePlugins(plugins) {
    localStorage.setItem(PLUGINS_KEY, JSON.stringify(plugins));
  }

  // Окна плагинов вкладками: каждое окно живёт своим состоянием,
  // переключение только показывает и прячет, работу не завершает.
  const pluginWindows = new Map();
  let activePluginId = null;

  async function showPluginWindow(id) {
    activePluginId = id;
    for (const [windowId, win] of pluginWindows) {
      win.pane.classList.toggle("hidden", windowId !== id);
    }
    const active = pluginWindows.get(id);
    await invoke("switch_tab_webview", { activeLabel: active?.pageLabel || "__none__" }).catch(() => {});
    renderPluginTabs();
  }

  function renderPluginTabs() {
    const tabsEl = document.querySelector("#plugin-tabs");
    tabsEl.innerHTML = "";
    for (const [id, win] of pluginWindows) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "plugin-tab" + (id === activePluginId ? " active" : "");
      const label = document.createElement("span");
      label.textContent = `${win.plugin.manifest.icon || "🧩"} ${pluginName(lang, win.plugin.manifest)}`;
      const close = document.createElement("span");
      close.className = "plugin-tab-close";
      close.textContent = "×";
      close.title = "Закрыть вкладку";
      close.onclick = (event) => { event.stopPropagation(); closePluginTab(id); };
      tab.append(label, close);
      tab.onclick = () => showPluginWindow(id);
      tabsEl.appendChild(tab);
    }
  }

  async function closePluginTab(id) {
    const win = pluginWindows.get(id);
    if (!win) return;
    if (win.pageLabel) await invoke("close_tab_webview", { label: win.pageLabel }).catch(() => {});
    win.pane.remove();
    pluginWindows.delete(id);
    if (!pluginWindows.size) {
      activePluginId = null;
      pluginWindow.classList.add("hidden");
      return;
    }
    if (activePluginId === id) await showPluginWindow([...pluginWindows.keys()].at(-1));
    else renderPluginTabs();
  }

  document.querySelector("#plugin-home").addEventListener("click", async () => {
    // Домик: на белый холст, вкладки и страницы плагинов продолжают жить.
    await invoke("switch_tab_webview", { activeLabel: "__none__" }).catch(() => {});
    pluginWindow.classList.add("hidden");
  });
  document.querySelector("#plugin-window-close").addEventListener("click", () => {
    if (activePluginId) closePluginTab(activePluginId);
  });

  function openPlugin(plugin) {
    pluginWindow.classList.remove("hidden");
    if (pluginWindows.has(plugin.manifest.id)) {
      showPluginWindow(plugin.manifest.id);
      return;
    }
    const pane = document.createElement("div");
    pane.className = "plugin-pane";
    pluginWindowBody.appendChild(pane);
    const win = { plugin, pane, pageLabel: null };
    pluginWindows.set(plugin.manifest.id, win);
    const api = {
      lang,
      body: pane,
      storage: {
        get: (key, fallback) => {
          try { return JSON.parse(localStorage.getItem(`plugin:${plugin.manifest.id}:${key}`) ?? "null") ?? fallback; }
          catch { return fallback; }
        },
        set: (key, value) => localStorage.setItem(`plugin:${plugin.manifest.id}:${key}`, JSON.stringify(value)),
      },
      openPage: async (url) => {
        if (win.pageLabel) await invoke("close_tab_webview", { label: win.pageLabel }).catch(() => {});
        win.pageLabel = await invoke("create_tab_webview", { url, topOffsetPx: 32 + 52 + 74 });
      },
      setTheme: (theme) => {
        localStorage.setItem("modhub_theme", JSON.stringify(theme));
        applyTheme(theme);
      },
      setLayout: (layout) => {
        const next = { ...(api.getLayout() || {}), ...layout };
        localStorage.setItem("modhub_layout", JSON.stringify(next));
        applyLayout(next);
      },
      getLayout: () => {
        try { return JSON.parse(localStorage.getItem("modhub_layout") || "null"); } catch { return null; }
      },
      getTheme: () => {
        try { return JSON.parse(localStorage.getItem("modhub_theme") || "null"); } catch { return null; }
      },
      windows: () => [...pluginWindows.values()].map((item) => ({
        id: item.plugin.manifest.id,
        name: pluginName(lang, item.plugin.manifest),
        icon: item.plugin.manifest.icon || "🧩",
        active: item.plugin.manifest.id === activePluginId,
      })),
      showWindow: (id) => showPluginWindow(id),
      closeWindow: (id) => closePluginTab(id),
      closePage: async () => {
        if (win.pageLabel) await invoke("close_tab_webview", { label: win.pageLabel }).catch(() => {});
        win.pageLabel = null;
      },
    };
    try {
      new Function("ModHub", plugin.code)(api);
    } catch (err) {
      pane.textContent = `Ошибка плагина «${plugin.manifest.name}»: ${err.message}`;
    }
    showPluginWindow(plugin.manifest.id);
  }

  function renderPlugins() {
    canvasPlugins.innerHTML = "";
    for (const plugin of getSavedPlugins()) {
      const wrap = document.createElement("div");
      wrap.className = "canvas-plugin-wrap";
      const card = document.createElement("button");
      card.className = "canvas-plugin";
      card.type = "button";
      card.title = `${plugin.manifest.id} v${plugin.manifest.version}\n${describePermissions(plugin.grantedPermissions || [])}`;
      const icon = document.createElement("span");
      icon.className = "icon";
      icon.textContent = plugin.manifest.icon || "🧩";
      const name = document.createElement("span");
      name.className = "canvas-plugin-name";
      name.textContent = pluginName(lang, plugin.manifest);
      name.title = name.textContent;
      card.append(icon, name);
      if (plugin.signed) {
        const signed = document.createElement("span");
        signed.className = "signed";
        signed.textContent = "✅";
        signed.title = t(lang, "signed");
        card.appendChild(signed);
      }
      card.onclick = () => openPlugin(plugin);
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "canvas-plugin-remove";
      removeBtn.textContent = "×";
      removeBtn.title = `${t(lang, "remove")}: ${pluginName(lang, plugin.manifest)}`;
      removeBtn.setAttribute("aria-label", removeBtn.title);
      removeBtn.onclick = (event) => {
        event.stopPropagation();
        if (!confirm(`Удалить плагин «${plugin.manifest.name}»?`)) return;
        savePlugins(getSavedPlugins().filter((item) => item.manifest.id !== plugin.manifest.id));
        resetPluginSettings(plugin.manifest.id);
        renderPlugins();
      };
      wrap.append(card, removeBtn);
      canvasPlugins.appendChild(wrap);
    }
  }

  function installPlugin(plugin) {
    const plugins = getSavedPlugins();
    const missing = missingDependencies(plugin, plugins);
    if (missing.length) {
      alert(`Плагину не хватает зависимостей: ${missing.join(", ")}. Установите их первыми.`);
      return false;
    }
    const existing = plugins.findIndex((item) => item.manifest.id === plugin.manifest.id);
    if (existing >= 0) plugins.splice(existing, 1, plugin);
    else plugins.push(plugin);
    savePlugins(plugins);
    renderPlugins();
    return true;
  }

  async function confirmAndInstallPackage(pkg) {
    const candidate = normalizePluginPackage(pkg);
    const trust = await verifyPluginSignature(pkg, MODHUB_PUBLIC_KEY);
    candidate.signed = trust === "signed";
    const trustLine = trust === "signed"
      ? "✅ Подписан ModHub: протестировано, вирусов нет, баги исправим."
      : trust === "invalid"
        ? "⛔ Подпись не сходится: плагин изменён после подписи или подписан чужим ключом."
        : "⚠️ Без подписи ModHub: установка на ваш риск.";
    const ok = confirm(
      `Установить «${candidate.manifest.name}» v${candidate.manifest.version}?\n` +
      `${candidate.manifest.description}\n\n${trustLine}\n\nПросит доступ:\n` +
      `${describePermissions(candidate.manifest.permissions)}`,
    );
    if (!ok) return false;
    if (installPlugin(candidate)) {
      installSheet.classList.add("hidden");
      alert(`Плагин «${candidate.manifest.name}» установлен.`);
      return true;
    }
    return false;
  }

  function compareVersions(a, b) {
    const pa = String(a).split(".").map((part) => parseInt(part, 10) || 0);
    const pb = String(b).split(".").map((part) => parseInt(part, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    }
    return 0;
  }

  // Каталог формируется из реальных пакетов src/catalog/*.plugin.json,
  // индекс собирает tools/build-catalog.mjs. Руками список не рисуется.
  // Вид как установка и удаление программ: один столбик, иконка слева,
  // описание и дата справа, кнопки установить / обновить / удалить.
  async function renderCatalog() {
    catalogEl.innerHTML = "";
    try {
      const response = await fetch("catalog/index.json");
      const catalog = await response.json();
      const installed = new Map(getSavedPlugins().map((plugin) => [plugin.manifest.id, plugin]));
      for (const entry of catalog.plugins) {
        const row = document.createElement("div");
        row.className = "catalog-row";

        const icon = document.createElement("div");
        icon.className = "catalog-icon";
        icon.textContent = entry.icon || "🧩";

        const main = document.createElement("div");
        main.className = "catalog-main";
        const title = document.createElement("div");
        title.className = "catalog-title";
        title.textContent = pluginName(lang, entry);
        const desc = document.createElement("div");
        desc.className = "catalog-desc";
        desc.textContent = pluginDescription(lang, entry);
        const meta = document.createElement("div");
        meta.className = "catalog-meta";
        const current = installed.get(entry.id);
        meta.textContent =
          `v${entry.version} · ${t(lang, "updated")} ${entry.updated || "—"}` +
          (entry.signed ? ` · ${t(lang, "signed")}` : ` · ${t(lang, "unsigned")}`) +
          (current ? ` · ${t(lang, "installed")} v${current.manifest.version}` : "");
        main.append(title, desc, meta);

        const actions = document.createElement("div");
        actions.className = "catalog-actions";
        const hasUpdate = current && compareVersions(entry.version, current.manifest.version) > 0;
        if (!current || hasUpdate) {
          const installBtn = document.createElement("button");
          installBtn.type = "button";
          installBtn.className = "btn-install";
          installBtn.textContent = hasUpdate ? t(lang, "update") : t(lang, "install");
        installBtn.onclick = async () => {
          try {
            const pkgResponse = await fetch(`catalog/${entry.file}`);
            const pkg = await pkgResponse.json();
            if (await confirmAndInstallPackage(pkg)) renderCatalog();
          } catch (err) {
            alert("Не удалось установить плагин из каталога:\n" + err.message);
          }
        };
          actions.appendChild(installBtn);
        }
        if (current) {
          const deleteBtn = document.createElement("button");
          deleteBtn.type = "button";
          deleteBtn.className = "btn-delete";
          deleteBtn.textContent = t(lang, "remove");
          deleteBtn.onclick = () => {
            if (!confirm(`Удалить плагин «${entry.name}»?`)) return;
            savePlugins(getSavedPlugins().filter((plugin) => plugin.manifest.id !== entry.id));
            resetPluginSettings(entry.id);
            renderPlugins();
            renderCatalog();
          };
          actions.appendChild(deleteBtn);
        }

        row.append(icon, main, actions);
        catalogEl.appendChild(row);
      }
    } catch {
      catalogEl.textContent = t(lang, "catalogUnavailable");
    }
  }

  btnAddPlugin.addEventListener("click", () => {
    renderCatalog();
    installSheet.classList.remove("hidden");
  });
  installClose.addEventListener("click", () => installSheet.classList.add("hidden"));
  installSheet.addEventListener("click", (event) => {
    if (event.target === installSheet) installSheet.classList.add("hidden");
  });

  btnInstallLocal.addEventListener("click", () => {
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".json,.js";
    fileInput.onchange = () => {
      const file = fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          let plugin;
          if (file.name.toLowerCase().endsWith(".js")) {
            plugin = normalizeLegacyPlugin(file.name, String(reader.result));
            const ok = confirm(
              `«${plugin.manifest.name}» — старый плагин без паспорта и без подписи.\n\n` +
              `Он просит доступ:\n${describePermissions(plugin.manifest.permissions)}\n\n` +
              "Установка на ваш риск. Продолжить?",
            );
            if (!ok) return;
          } else {
            const pkg = JSON.parse(String(reader.result));
            await confirmAndInstallPackage(pkg);
            return;
          }
          if (installPlugin(plugin)) {
            installSheet.classList.add("hidden");
            alert(`Плагин «${plugin.manifest.name}» установлен.`);
          }
        } catch (err) {
          alert("Не удалось установить плагин:\n" + err.message);
        }
      };
      reader.readAsText(file);
    };
    fileInput.click();
  });

  applyLanguage();
  renderPlugins();
});
