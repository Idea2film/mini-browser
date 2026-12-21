import {
  canInjectIntoPage,
  describePermissions,
  missingDependencies,
  normalizeLegacyPlugin,
  normalizePluginPackage,
} from "./core/manifest.js";
import { createProfile, profileDiff } from "./core/profile.js";
import { verifyPluginSignature } from "./core/signature.js";
import { MODHUB_PUBLIC_KEY } from "./core/trust.js";

const { invoke } = window.__TAURI__.core;
const { getCurrentWindow } = window.__TAURI__.window;
const appWindow = getCurrentWindow();

const PLUGINS_KEY = "installed_plugins_v2";
const LEGACY_PLUGINS_KEY = "installed_plugins";

window.addEventListener("DOMContentLoaded", () => {
  const urlForm = document.querySelector("#url-form");
  const urlInput = document.querySelector("#url-input");
  const btnPlugin = document.querySelector("#btn-plugin");
  const btnHome = document.querySelector("#btn-home");
  const btnProfileExport = document.querySelector("#btn-profile-export");
  const btnProfileImport = document.querySelector("#btn-profile-import");
  const pluginsContainer = document.querySelector("#plugins-container");
  const tabsBar = document.querySelector("#tabs-bar");

  // --- Вкладки ---
  // Страницы открываются в дочерних вебвью (create_tab_webview в Rust),
  // а не навигацией главного окна: оболочка, плагины и профиль не теряются.
  const tabs = [];
  let activeTabLabel = null;

  function renderTabs() {
    tabsBar.innerHTML = "";
    for (const tab of tabs) {
      const item = document.createElement("div");
      item.className = "tab-item" + (tab.label === activeTabLabel ? " active" : "");

      const title = document.createElement("button");
      title.className = "tab-title";
      title.textContent = tab.title;
      title.title = tab.url;
      title.onclick = () => switchTab(tab.label);

      const close = document.createElement("button");
      close.className = "tab-close";
      close.textContent = "✕";
      close.title = "Закрыть вкладку";
      close.onclick = (event) => {
        event.stopPropagation();
        closeTab(tab.label);
      };

      item.append(title, close);
      tabsBar.appendChild(item);
    }
  }

  async function openTab(url) {
    const label = await invoke("create_tab_webview", { url });
    let title = url;
    try { title = new URL(url).hostname || url; } catch { /* оставляем URL */ }
    tabs.push({ label, url, title });
    activeTabLabel = label;
    renderTabs();
  }

  async function switchTab(label) {
    await invoke("switch_tab_webview", { activeLabel: label });
    activeTabLabel = label;
    const tab = tabs.find((item) => item.label === label);
    if (tab) urlInput.value = tab.url;
    renderTabs();
  }

  async function closeTab(label) {
    await invoke("close_tab_webview", { label });
    const index = tabs.findIndex((item) => item.label === label);
    if (index >= 0) tabs.splice(index, 1);
    if (activeTabLabel === label) {
      activeTabLabel = tabs.length ? tabs[tabs.length - 1].label : null;
      if (activeTabLabel) await invoke("switch_tab_webview", { activeLabel: activeTabLabel });
    }
    renderTabs();
  }

  // --- Управление кастомным окном ---
  document.getElementById("titlebar-minimize").addEventListener("click", () => appWindow.minimize());
  document.getElementById("titlebar-maximize").addEventListener("click", async () => {
    if (await appWindow.isMaximized()) appWindow.unmaximize();
    else appWindow.maximize();
  });
  document.getElementById("titlebar-close").addEventListener("click", () => appWindow.close());

  // --- Кнопка "Домой": закрыть все вкладки, оболочка остаётся ---
  btnHome.addEventListener("click", async () => {
    await invoke("close_all_tabs").catch(() => {});
    tabs.length = 0;
    activeTabLabel = null;
    urlInput.value = "";
    renderTabs();
  });

  // --- Плагины с паспортами ---
  function getSavedPlugins() {
    try {
      const current = JSON.parse(localStorage.getItem(PLUGINS_KEY) || "null");
      if (Array.isArray(current)) return current;
    } catch { /* повреждённые данные не должны ломать оболочку */ }
    // Миграция старого формата {name, code} в плагины с паспортами.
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

  function savePlugins(plugins) {
    localStorage.setItem(PLUGINS_KEY, JSON.stringify(plugins));
  }

  function renderPlugins() {
    pluginsContainer.innerHTML = "";
    const plugins = getSavedPlugins();
    plugins.forEach((plugin, index) => {
      const pluginTag = document.createElement("div");
      pluginTag.className = "plugin-tag";

      const runBtn = document.createElement("button");
      runBtn.className = "btn-run-plugin";
      runBtn.textContent = `🧩 ${plugin.manifest.name}`;
      runBtn.title = `${plugin.manifest.id} v${plugin.manifest.version}\n${describePermissions(plugin.grantedPermissions || [])}`;
      runBtn.onclick = () => runPlugin(plugin);

      const delBtn = document.createElement("button");
      delBtn.className = "btn-del-plugin";
      delBtn.textContent = "✕";
      delBtn.title = "Удалить плагин";
      delBtn.onclick = (event) => {
        event.stopPropagation();
        const next = getSavedPlugins();
        next.splice(index, 1);
        savePlugins(next);
        renderPlugins();
      };

      pluginTag.append(runBtn, delBtn);
      pluginsContainer.appendChild(pluginTag);
    });
  }

  async function runPlugin(plugin) {
    if (!canInjectIntoPage(plugin)) {
      alert(`Плагину «${plugin.manifest.name}» не выдано разрешение на выполнение кода на странице.`);
      return;
    }
    if (!activeTabLabel) {
      alert("Сначала откройте страницу во вкладке, потом запускайте плагин.");
      return;
    }
    try {
      await invoke("inject_plugin", { scriptCode: plugin.code, label: activeTabLabel });
    } catch (err) {
      alert("Ошибка запуска плагина: " + err);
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

  btnPlugin.addEventListener("click", () => {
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
              `«${plugin.manifest.name}» — старый плагин без паспорта.\n\n` +
              `Он просит доступ:\n${describePermissions(plugin.manifest.permissions)}\n\n` +
              "Устанавливайте только код, которому доверяете. Продолжить?",
            );
            if (!ok) return;
          } else {
            const pkg = JSON.parse(String(reader.result));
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
            if (!ok) return;
            plugin = candidate;
          }
          if (installPlugin(plugin)) alert(`Плагин «${plugin.manifest.name}» установлен.`);
        } catch (err) {
          alert("Не удалось установить плагин:\n" + err.message);
        }
      };
      reader.readAsText(file);
    };
    fileInput.click();
  });

  // --- Профиль системы ---
  btnProfileExport.addEventListener("click", () => {
    const profile = createProfile(getSavedPlugins());
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "mini-browser-profile.json";
    link.click();
    URL.revokeObjectURL(link.href);
  });

  btnProfileImport.addEventListener("click", () => {
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".json";
    fileInput.onchange = () => {
      const file = fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const profile = JSON.parse(String(reader.result));
          const diff = profileDiff(profile, getSavedPlugins());
          const lines = [];
          if (diff.missing.length) {
            lines.push("Не хватает плагинов:", ...diff.missing.map((p) => `• ${p.id} v${p.version}`));
          }
          if (diff.versionMismatch.length) {
            lines.push("Версии отличаются:", ...diff.versionMismatch.map((p) => `• ${p.id}: нужно ${p.wanted}, стоит ${p.current}`));
          }
          alert(lines.length ? lines.join("\n") : "Эта машина уже соответствует профилю. 🌰");
        } catch (err) {
          alert("Не удалось прочитать профиль:\n" + err.message);
        }
      };
      reader.readAsText(file);
    };
    fileInput.click();
  });

  // --- Переход по URL: новая вкладка, а не потеря оболочки ---
  urlForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const query = urlInput.value.trim();
    if (!query) return;
    let targetUrl = query;
    if (!query.startsWith("http://") && !query.startsWith("https://")) {
      targetUrl = query.includes(".") && !query.includes(" ")
        ? "https://" + query
        : "https://www.google.com/search?q=" + encodeURIComponent(query);
    }
    urlInput.value = targetUrl;
    try {
      await openTab(targetUrl);
    } catch (err) {
      alert("Не удалось открыть страницу: " + err);
    }
  });

  renderPlugins();
  renderTabs();
});
