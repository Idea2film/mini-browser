// Modhub core 0.02: белый холст.
// Ядро умеет только находить и присоединять модули: показать установленные
// плагины иконками, установить новый с проверкой паспорта и подписи.
// Поиск — базовая функция ядра (особый статус, решение Ильи 22.12.2026):
// без интернета среда мертва, песочница поисковик убивает.
// Вкладки, профиль и внешний вид — плагины.
import {
  describePermissions,
  missingDependencies,
  normalizeLegacyPlugin,
  normalizePluginPackage,
} from "./core/manifest.js";
import { verifyPluginSignature, verifyUpdateSignature, verifyAdminCertificate } from "./core/signature.js";
import { MODHUB_PUBLIC_KEY } from "./core/trust.js";
import { LANGUAGES, detectLanguage, fill, pluginDescription, pluginName, setLanguage, setLanguagePack, t } from "./core/i18n.js";

const IS_WEB = !window.__TAURI__;
const getCurrentWindow = window.__TAURI__?.window?.getCurrentWindow;
const invoke = window.__TAURI__?.core?.invoke || (async () => { throw new Error("Tauri is not available"); });
const appWindow = getCurrentWindow ? getCurrentWindow() : null;
const PLUGINS_KEY = "installed_plugins_v2";
const LEGACY_PLUGINS_KEY = "installed_plugins";
const CORE_VERSION = "0.6.0"; // описание версии, на подписи и плагины не влияет
const CORE_LABEL = "0.06 beta";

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
  const pluginWindows = new Map();
  let activePluginId = null;
  let lang = detectLanguage();
  for (const item of LANGUAGES) {
    const option = document.createElement("option");
    option.value = item.code;
    option.textContent = item.name;
    languageSelect.appendChild(option);
  }
  languageSelect.value = lang;
  // Языковой пакет — первый плагин поверх нативного английского.
  try { setLanguagePack(JSON.parse(localStorage.getItem("modhub_lang_pack") || "null")); } catch { setLanguagePack(null); }
  async function installLanguagePack(code) {
    if (code === "en") {
      localStorage.removeItem("modhub_lang_pack");
      setLanguagePack(null);
      savePlugins(getSavedPlugins().filter((item) => !item.manifest.id.startsWith("modhub.lang.")));
      return;
    }
    let pack = window.__MODHUB_LANGS__?.[code] || null;
    if (!pack) {
      const response = await fetch(`lang/${code}.json`);
      if (!response.ok) throw new Error("language pack unavailable");
      pack = await response.json();
    }
    const name = LANGUAGES.find((item) => item.code === code)?.name || code;
    const plugin = {
      manifest: {
        id: `modhub.lang.${code}`, name: `🌐 ${name}`, version: "0.1.0",
        description: fill(t(code, "langPackDesc"), { name }),
        icon: "🌐", category: "programs", permissions: [], services: ["language"], dependsOn: [], hidden: true,
      },
      code: `const p=document.createElement("p");p.textContent=${JSON.stringify(pack.strings?.langPackInstalled || t("en", "langPackInstalled"))};p.style.cssText="text-align:center;color:var(--mh-muted)";Modhub.body.appendChild(p);`,
      grantedPermissions: [],
    };
    // Несколько языков могут стоять рядом. Активный выбирает
    // плагин Переводчик. Английский всегда есть. Он родной.
    savePlugins([...getSavedPlugins().filter((item) => item.manifest.id !== plugin.manifest.id), plugin]);
    localStorage.setItem("modhub_lang_pack", JSON.stringify(pack));
    setLanguagePack(pack);
  }
  async function chooseLanguage(code) {
    await installLanguagePack(code);
    lang = code;
    setLanguage(lang);
    languageSelect.value = lang;
    applyLanguage();
    renderCoreRow();
    renderPlugins();
    if (!installSheet.classList.contains("hidden")) renderCatalog();
  }

  // Правило хранилища: до 1 МБ — localStorage, больше — IndexedDB.
  // Маленькое читается мгновенно. Большое не забивает маленькую полку.
  const BIG_LIMIT = 1024 * 1024;
  function idb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("modhub", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbGet(key) {
    const db = await idb();
    return new Promise((resolve) => {
      const req = db.transaction("kv").objectStore("kv").get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    });
  }
  async function idbSet(key, value) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }
  async function idbDelete(key) {
    const db = await idb();
    return new Promise((resolve) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  }
  function journal(action, detail) {
    try {
      const log = readJsonSetting("modhub_journal") || [];
      log.push({ at: new Date().toISOString(), action, detail: String(detail || "") });
      localStorage.setItem("modhub_journal", JSON.stringify(log.slice(-300)));
    } catch { /* журнал не должен ломать работу */ }
  }
  // Шрифты пользователя: ядро хранит, подключает через FontFace и
  // отдаёт плагинам через Modhub.fonts(). Никаких внешних CDN.
  function cleanFontName(name) {
    return String(name || "").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60);
  }
  function validFontDataUrl(value) {
    return typeof value === "string" && value.length <= 4500000 &&
      /^data:(font\/[a-z0-9.+-]+|application\/(octet-stream|x-font-[a-z]+|font-[a-z]+));base64,[a-z0-9+/=]+$/i.test(value);
  }
  async function readFonts() {
    const raw = localStorage.getItem("modhub_fonts");
    try {
      const list = JSON.parse(raw === "__idb__" ? (await idbGet("modhub_fonts")) ?? "[]" : raw || "[]");
      return Array.isArray(list) ? list.filter((f) => f && cleanFontName(f.name) && validFontDataUrl(f.dataUrl)) : [];
    } catch { return []; }
  }
  async function writeFonts(fonts) {
    const text = JSON.stringify(fonts);
    if (text.length > BIG_LIMIT) {
      await idbSet("modhub_fonts", text);
      localStorage.setItem("modhub_fonts", "__idb__");
    } else {
      localStorage.setItem("modhub_fonts", text);
      idbDelete("modhub_fonts").catch(() => {});
    }
  }
  const loadedCoreFonts = new Map();
  let cachedFonts = [];
  async function loadCoreFonts() {
    const fonts = await readFonts();
    cachedFonts = fonts;
    for (const font of fonts) {
      if (loadedCoreFonts.get(font.name) === font.dataUrl.length) continue;
      try {
        const face = new FontFace(font.name, `url(${font.dataUrl})`);
        await face.load();
        document.fonts.add(face);
        loadedCoreFonts.set(font.name, font.dataUrl.length);
      } catch { /* битый шрифт просто не применится */ }
    }
    broadcastTheme();
    return fonts;
  }
  // Тема оформления — общее правило ядра, а не дело каждого плагина.
  // Одно оформление для всех, точечно для рабочего стола и точечно
  // для плагина: заводская тема < All < Desktop / конкретный плагин.
  // Плагин только использует var(--mh-*), значения задаёт Внешний вид.
  const THEME_DEFAULTS = Object.freeze({
    bg: "#ffffff", card: "#ffffff", text: "#222222", muted: "#666666",
    border: "#e3e3e3", accent: "#1565c0", fontName: null, fontSize: 13,
  });
  const THEME_COLOR_KEYS = ["bg", "card", "text", "muted", "border", "accent"];
  function cleanThemePartial(input, allowBgImage = false) {
    const clean = {};
    if (!input || typeof input !== "object" || Array.isArray(input)) return clean;
    for (const key of THEME_COLOR_KEYS) {
      if (typeof input[key] === "string" && /^#[0-9a-f]{6}$/i.test(input[key])) clean[key] = input[key].toLowerCase();
    }
    const fontName = cleanFontName(input.fontName || (typeof input.fontFamily === "string" && !input.fontFamily.includes(",") ? input.fontFamily : ""));
    if (fontName) clean.fontName = fontName;
    if (Number.isInteger(input.fontSize) && input.fontSize >= 10 && input.fontSize <= 28) clean.fontSize = input.fontSize;
    if (allowBgImage && typeof input.bgImage === "string" && input.bgImage.length <= 2800000 &&
        /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(input.bgImage)) {
      clean.bgImage = input.bgImage;
    }
    return clean;
  }
  function cleanThemePatch(input, allowBgImage = false) {
    const clean = cleanThemePartial(input, allowBgImage);
    if (input && typeof input === "object" && !Array.isArray(input)) {
      for (const key of [...THEME_COLOR_KEYS, "fontName", "fontSize", ...(allowBgImage ? ["bgImage"] : [])]) {
        if (input[key] === null) clean[key] = null;
      }
    }
    return clean;
  }
  function cleanThemeSettings(input) {
    const settings = { global: {}, desktop: {}, plugins: {} };
    if (!input || typeof input !== "object" || Array.isArray(input)) return settings;
    const structured = ["global", "desktop", "plugins"].some((key) => key in input);
    if (!structured) {
      // Старая плоская тема: цвета были общими, картинка — рабочего стола.
      settings.global = cleanThemePartial(input);
      settings.desktop = cleanThemePartial({ bgImage: input.bgImage }, true);
      return settings;
    }
    settings.global = cleanThemePartial(input.global);
    settings.desktop = cleanThemePartial(input.desktop, true);
    if (input.plugins && typeof input.plugins === "object" && !Array.isArray(input.plugins)) {
      for (const [id, value] of Object.entries(input.plugins).slice(0, 100)) {
        if (/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(id)) settings.plugins[id] = cleanThemePartial(value);
      }
    }
    return settings;
  }
  function readThemeSettings() {
    const raw = readJsonSetting("modhub_theme");
    const settings = cleanThemeSettings(raw);
    const structured = raw && typeof raw === "object" && ["global", "desktop", "plugins"].some((key) => key in raw);
    if (!structured) {
      // Миграция старого шрифта рабочего стола в точечную тему Desktop.
      const desktopFont = readJsonSetting("modhub_desktop_font");
      const name = cleanFontName(desktopFont?.name);
      if (name) settings.desktop.fontName = name;
    }
    return settings;
  }
  function themeOnAccent(accent) {
    const rgb = [1, 3, 5].map((at) => parseInt(accent.slice(at, at + 2), 16) / 255)
      .map((value) => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    return luminance > 0.45 ? "#111111" : "#ffffff";
  }
  function effectiveTheme(target = "all", settings = readThemeSettings()) {
    const override = target === "desktop" ? settings.desktop
      : target && target !== "all" ? (settings.plugins[target] || {})
      : {};
    const theme = { ...THEME_DEFAULTS, ...settings.global, ...override };
    if (target === "desktop" && theme.fontSize === THEME_DEFAULTS.fontSize &&
        !settings.global.fontSize && !settings.desktop.fontSize) {
      const layout = readJsonSetting("modhub_layout") || {};
      if (Number.isInteger(layout.fontSize)) theme.fontSize = layout.fontSize;
    }
    theme.target = target || "all";
    theme.fontFamily = theme.fontName
      ? `"${theme.fontName}", system-ui, -apple-system, sans-serif`
      : "system-ui, -apple-system, sans-serif";
    theme.onAccent = themeOnAccent(theme.accent);
    if (target !== "desktop") delete theme.bgImage;
    return theme;
  }
  function themeForPlugin(plugin) {
    const theme = effectiveTheme(plugin.manifest.id);
    const font = theme.fontName ? cachedFonts.find((item) => item.name === theme.fontName) : null;
    if (font) theme.fontFace = { name: font.name, dataUrl: font.dataUrl };
    return theme;
  }
  function applyThemeSettings(settings = readThemeSettings()) {
    const theme = effectiveTheme("desktop", settings);
    const root = document.documentElement.style;
    root.setProperty("--mh-bg", theme.bg);
    root.setProperty("--mh-card", theme.card);
    root.setProperty("--mh-text", theme.text);
    root.setProperty("--mh-muted", theme.muted);
    root.setProperty("--mh-border", theme.border);
    root.setProperty("--mh-accent", theme.accent);
    root.setProperty("--mh-on-accent", theme.onAccent);
    root.setProperty("--mh-font-family", theme.fontFamily);
    root.setProperty("--mh-font-size", `${theme.fontSize}px`);
    const canvas = document.querySelector("#canvas");
    if (canvas) {
      canvas.style.backgroundImage = theme.bgImage ? `url("${theme.bgImage}")` : "";
      canvas.style.backgroundSize = theme.bgImage ? "cover" : "";
      canvas.style.backgroundPosition = theme.bgImage ? "center" : "";
    }
    return theme;
  }
  function broadcastTheme() {
    for (const win of pluginWindows.values()) {
      win.frame?.contentWindow?.postMessage(
        { type: "modhub-theme", theme: themeForPlugin(win.plugin) }, "*");
    }
  }
  function themeSettingsPayload(settings = readThemeSettings()) {
    const targets = getSavedPlugins()
      .filter((item) => item.manifest.theme === true)
      .map((item) => ({
        id: item.manifest.id,
        name: pluginName(lang, item.manifest),
        icon: item.manifest.icon || "🧩",
      }));
    const plugins = {};
    for (const target of targets) plugins[target.id] = effectiveTheme(target.id, settings);
    return {
      defaults: { ...THEME_DEFAULTS },
      settings,
      targets,
      effective: {
        all: effectiveTheme("all", settings),
        desktop: effectiveTheme("desktop", settings),
        plugins,
      },
    };
  }
  function saveThemeSettings(input) {
    const settings = cleanThemeSettings(input);
    localStorage.setItem("modhub_theme", JSON.stringify(settings));
    // Старые поля шрифта рабочего стола держим в согласии с темой Desktop:
    // экспорт и прежние версии Внешнего вида видят то же самое.
    if (settings.desktop.fontName) {
      localStorage.setItem("modhub_desktop_font", JSON.stringify({ name: settings.desktop.fontName }));
    } else {
      localStorage.removeItem("modhub_desktop_font");
    }
    if (settings.desktop.fontSize) {
      const layout = { ...(readJsonSetting("modhub_layout") || {}), fontSize: settings.desktop.fontSize };
      localStorage.setItem("modhub_layout", JSON.stringify(layout));
    }
    applyThemeSettings(settings);
    broadcastTheme();
    return themeSettingsPayload(settings);
  }
  function updateThemeSettings(target, patch) {
    const settings = readThemeSettings();
    const key = target === "all" ? "global" : target === "desktop" ? "desktop" : null;
    if (!key && !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(String(target || ""))) {
      throw new Error("Unknown theme target");
    }
    const clean = cleanThemePatch(patch, target === "desktop");
    const current = key ? settings[key] : (settings.plugins[target] || {});
    for (const [name, value] of Object.entries(clean)) {
      if (value === null) delete current[name];
      else current[name] = value;
    }
    if (key) settings[key] = current;
    else settings.plugins[target] = current;
    return saveThemeSettings(settings);
  }
  function resetThemeSettings(target) {
    const settings = readThemeSettings();
    if (target === "factory") {
      localStorage.removeItem("modhub_theme");
      localStorage.removeItem("modhub_desktop_font");
      const layout = { ...(readJsonSetting("modhub_layout") || {}), fontSize: THEME_DEFAULTS.fontSize };
      localStorage.setItem("modhub_layout", JSON.stringify(layout));
      const empty = { global: {}, desktop: {}, plugins: {} };
      applyThemeSettings(empty);
      broadcastTheme();
      return themeSettingsPayload(empty);
    }
    if (target === "all") settings.global = {};
    else if (target === "desktop") settings.desktop = {};
    else if (/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(String(target || ""))) delete settings.plugins[target];
    else throw new Error("Unknown theme target");
    return saveThemeSettings(settings);
  }
  function applyDesktopFont() { applyThemeSettings(); }
  function applyTheme(theme) {
    if (theme && typeof theme === "object" && ["global", "desktop", "plugins"].some((key) => key in theme)) {
      return saveThemeSettings(theme);
    }
    // Прежний плоский вызов: цвета — всем, картинка — рабочему столу.
    const settings = readThemeSettings();
    settings.global = { ...settings.global, ...cleanThemePartial(theme) };
    for (const key of THEME_COLOR_KEYS) delete settings.desktop[key];
    if (theme && "bgImage" in theme) {
      const desktop = cleanThemePartial({ bgImage: theme.bgImage }, true);
      if (desktop.bgImage) settings.desktop.bgImage = desktop.bgImage;
      else delete settings.desktop.bgImage;
    }
    return saveThemeSettings(settings);
  }
  try { applyThemeSettings(); } catch { /* тема по умолчанию */ }
  function applyLayout(layout) {
    if (!layout) return;
    const root = document.documentElement.style;
    if (layout.iconSize) root.setProperty("--mh-icon-size", `${layout.iconSize}px`);
    if (layout.align) root.setProperty("--mh-align", layout.align);
    applyThemeSettings();
  }
  try { applyLayout(JSON.parse(localStorage.getItem("modhub_layout") || "null")); } catch { /* раскладка по умолчанию */ }
  function applyPills() {
    const pills = readJsonSetting("modhub_pills") || {};
    const map = { plus: "#btn-add-plugin", search: "#btn-search", close: "#btn-close-app" };
    for (const [key, sel] of Object.entries(map)) {
      const el = document.querySelector(sel);
      if (!el || !pills[key]) continue;
      if (pills[key].icon) el.textContent = pills[key].icon;
      if (pills[key].color) el.style.background = pills[key].color;
    }
  }
  applyPills();
  applyDesktopFont();
  loadCoreFonts().then(() => { applyThemeSettings(); broadcastTheme(); }).catch(() => {});
  function applyLanguage() {
    document.documentElement.lang = lang;
    let dir = "ltr";
    try { dir = JSON.parse(localStorage.getItem("modhub_lang_pack") || "null")?.dir || "ltr"; } catch { dir = "ltr"; }
    document.documentElement.dir = lang === "en" ? "ltr" : dir;
    document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(lang, el.dataset.i18n); });
    btnAddPlugin.title = t(lang, "start");
    btnAddPlugin.setAttribute("aria-label", t(lang, "start"));
    document.querySelector("#btn-close-app").title = t(lang, "leave");
    document.querySelector("#btn-close-app").setAttribute("aria-label", t(lang, "leave"));
    const btnSearch = document.querySelector("#btn-search");
    btnSearch.title = t(lang, "search");
    btnSearch.setAttribute("aria-label", t(lang, "search"));
    document.querySelector("#search-input").placeholder = t(lang, "searchPlaceholder");
    document.querySelector("#update-status").textContent = fill(t(lang, "updateCurrent"), { version: CORE_LABEL });
    for (const [sel, key] of [["#update-close", "close"], ["#search-close", "close"], ["#install-close", "close"], ["#plugin-window-close", "closePluginWindow"], ["#plugin-tabs", "pluginTabs"], ["#plugin-home", "home"], ["#search-home", "home"]]) {
      const el = document.querySelector(sel);
      if (el) { el.setAttribute("aria-label", t(lang, key)); if (el.title) el.title = t(lang, key); }
    }
  }
  languageSelect.addEventListener("change", async () => {
    try { await chooseLanguage(languageSelect.value); }
    catch (err) { alert(fill(t(lang, "couldNotLangPack"), { error: err.message })); languageSelect.value = lang; }
  });

  // Мастер установки: один текст и три кнопки. EN раскрывает 24 флага
  // сеткой 4×6; без нажатия EN ничего не выпадает. Галочка — установка
  // в один клик, крест — выйти, ничего не поставив.
  const setupWizard = document.querySelector("#setup-wizard");
  if (!localStorage.getItem("modhub_setup_done")) setupWizard.classList.remove("hidden");
  const FLAGS = { en:"🇬🇧 ENG", es:"🇪🇸 ESP", zh:"🇨🇳 ZHO", hi:"🇮🇳 HIN", ar:"🇸🇦 ARA", fr:"🇫🇷 FRA", pt:"🇵🇹 POR", ru:"🇷🇺 RUS", ur:"🇵🇰 URD", id:"🇮🇩 IND", de:"🇩🇪 DEU", ja:"🇯🇵 JPN", tr:"🇹🇷 TUR", ko:"🇰🇷 KOR", vi:"🇻🇳 VIE", it:"🇮🇹 ITA", fa:"🇮🇷 FAS", pl:"🇵🇱 POL", uk:"🇺🇦 UKR", nl:"🇳🇱 NLD", th:"🇹🇭 THA", bn:"🇧🇩 BEN", he:"🇮🇱 HEB", sw:"🇰🇪 SWA", ms:"🇲🇾 MSA" };
  const OS_NAME = IS_WEB ? "Web" : navigator.userAgent.includes("Windows") ? "Windows" : navigator.userAgent.includes("Android") ? "Android" : "Linux";
  function renderWizardTitle() {
    document.querySelector("#wizard-title").textContent = `${t(lang, "wizardTitle")} 0.06 beta · ${OS_NAME}`;
    document.querySelector("#wizard-lang-btn").textContent = lang.toUpperCase();
  }
  renderWizardTitle();
  const wizardGrid = document.querySelector("#wizard-lang-grid");
  for (const item of LANGUAGES.filter((x) => x.code !== "en")) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "wizard-lang";
    btn.textContent = FLAGS[item.code] || item.code.toUpperCase();
    btn.title = item.name;
    btn.addEventListener("click", async () => {
      try { await chooseLanguage(item.code); } catch { /* пакет не встал — мастер продолжается по-английски */ }
      wizardGrid.classList.add("hidden");
      renderWizardTitle();
    });
    wizardGrid.appendChild(btn);
  }
  document.querySelector("#wizard-lang-btn").addEventListener("click", () => wizardGrid.classList.toggle("hidden"));
  document.querySelector("#wizard-finish").addEventListener("click", () => {
    localStorage.setItem("modhub_setup_done", "1");
    setupWizard.classList.add("hidden");
  });
  // Полный экран: F11 как в вебе, Esc выходит. Белый холст — весь экран.
  async function toggleFullscreen() {
    try {
      if (!IS_WEB && appWindow) {
        await appWindow.setFullscreen(!(await appWindow.isFullscreen()));
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch { /* полный экран недоступен — окно остаётся как есть */ }
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "F11") { event.preventDefault(); toggleFullscreen(); }
    if (event.key === "Escape" && !IS_WEB && appWindow) {
      appWindow.isFullscreen().then((full) => { if (full) appWindow.setFullscreen(false); }).catch(() => {});
    }
  });
  // Строка ядра в каталоге установки: имя, версия, проверка обновления.
  const updateSheet = document.querySelector("#update-sheet");
  const updateUrl = document.querySelector("#update-url");
  const updateStatus = document.querySelector("#update-status");
  const downloadUpdate = document.querySelector("#btn-download-update");
  let pendingDownloadUrl = null;
  function renderCoreRow() {
    const row = document.querySelector("#core-row");
    if (!row) return;
    row.innerHTML = "";
    const icon = document.createElement("div");
    icon.className = "catalog-icon"; icon.textContent = "🌰";
    const main = document.createElement("div");
    main.className = "catalog-main";
    const title = document.createElement("strong");
    title.textContent = "Modhub " + CORE_LABEL;
    const desc = document.createElement("p");
    desc.textContent = t(lang, "updateCurrent") ? fill(t(lang, "updateCurrent"), { version: CORE_LABEL }) : CORE_LABEL;
    main.append(title, desc);
    const actions = document.createElement("div");
    actions.className = "catalog-actions";
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "btn-install"; btn.textContent = t(lang, "checkUpdate");
    btn.addEventListener("click", () => updateSheet.classList.remove("hidden"));
    actions.appendChild(btn);
    row.append(icon, main, actions);
  }
  document.querySelector("#update-close").addEventListener("click", () => updateSheet.classList.add("hidden"));
  document.querySelector("#btn-check-update").addEventListener("click", async () => {
    const url = updateUrl.value.trim();
    downloadUpdate.classList.add("hidden");
    pendingDownloadUrl = null;
    if (!url) { updateStatus.textContent = t(lang, "updateEnterAddress"); return; }
    localStorage.setItem("modhub_update_url", url);
    updateStatus.textContent = t(lang, "updateChecking");
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("server answered " + response.status);
      const update = await response.json();
      const signature = await verifyUpdateSignature(update, MODHUB_PUBLIC_KEY);
      if (signature !== "signed") throw new Error("manifest signature does not match, update rejected");
      const newer = String(update.version).localeCompare(CORE_VERSION, undefined, { numeric: true }) > 0;
      if (!newer) { updateStatus.textContent = fill(t(lang, "updateUpToDate"), { version: CORE_LABEL }); return; }
      const platform = navigator.userAgent.includes("Windows") ? "windows" : navigator.userAgent.includes("Android") ? "android" : "linux";
      pendingDownloadUrl = update.downloads?.[platform] || null;
      updateStatus.textContent = fill(t(lang, "updateAvailable"), { version: update.version, notes: update.notes || "" });
      if (pendingDownloadUrl) downloadUpdate.classList.remove("hidden");
    } catch (err) {
      updateStatus.textContent = fill(t(lang, "updateFailed"), { error: err.message });
    }
  });
  downloadUpdate.addEventListener("click", () => {
    if (pendingDownloadUrl) window.open(pendingDownloadUrl, "_blank");
  });

  document.getElementById("btn-close-app").addEventListener("click", async () => { try { if (appWindow) await appWindow.close(); else window.close(); } catch (err) { alert(fill(t(lang, "couldNotClose"), { error: err })); } });

  // Поиск ядра: таблетка 🔎 на холсте, панель поверх, страница — напрямую
  // из ядра тем же путём, что openPage у плагинов, но без песочницы и подписи.
  const searchSheet = document.querySelector("#search-sheet");
  const searchForm = document.querySelector("#search-form");
  const searchEngine = document.querySelector("#search-engine");
  const searchInput = document.querySelector("#search-input");
  const searchStatus = document.querySelector("#search-status");
  const searchHistoryEl = document.querySelector("#search-history");
  const SEARCH_ENGINES = [
    ["DuckDuckGo", "https://duckduckgo.com/?q="],
    ["Google", "https://www.google.com/search?q="],
    ["Bing", "https://www.bing.com/search?q="],
    ["Yandex", "https://yandex.ru/search/?text="],
  ];
  for (const [name, url] of SEARCH_ENGINES) {
    const option = document.createElement("option");
    option.value = url; option.textContent = name; searchEngine.appendChild(option);
  }
  searchEngine.value = localStorage.getItem("modhub_search_engine") || SEARCH_ENGINES[0][1];
  if (!SEARCH_ENGINES.some(([, url]) => url === searchEngine.value)) searchEngine.value = SEARCH_ENGINES[0][1];
  function readSearchHistory() {
    try {
      const history = JSON.parse(localStorage.getItem("modhub_search_history") || "[]");
      return Array.isArray(history) ? history.filter((item) => typeof item === "string").slice(0, 12) : [];
    } catch { return []; }
  }
  function renderSearchHistory() {
    searchHistoryEl.textContent = "";
    for (const item of readSearchHistory()) {
      const chip = document.createElement("button");
      chip.type = "button"; chip.className = "search-chip"; chip.textContent = item;
      chip.addEventListener("click", () => { searchInput.value = item; searchForm.requestSubmit(); });
      searchHistoryEl.appendChild(chip);
    }
  }
  function openSearch() {
    searchSheet.classList.remove("hidden");
    searchStatus.textContent = t(lang, "searchHint");
    searchStatus.classList.remove("search-error");
    renderSearchHistory();
    searchInput.focus();
  }
  function closeSearch() { searchSheet.classList.add("hidden"); }
  document.querySelector("#btn-search").addEventListener("click", openSearch);
  document.querySelector("#search-close").addEventListener("click", closeSearch);
  document.querySelector("#search-home").addEventListener("click", closeSearch);
  searchSheet.addEventListener("click", (event) => { if (event.target === searchSheet) closeSearch(); });
  let searchPageLabel = null;
  searchForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const query = searchInput.value.trim();
    if (!query) return;
    localStorage.setItem("modhub_search_engine", searchEngine.value);
    const history = [query, ...readSearchHistory().filter((item) => item !== query)].slice(0, 12);
    localStorage.setItem("modhub_search_history", JSON.stringify(history));
    renderSearchHistory();
    const looksLikeUrl = /^https?:\/\//i.test(query) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(query);
    const url = looksLikeUrl
      ? (/^https?:\/\//i.test(query) ? query : "https://" + query)
      : searchEngine.value + encodeURIComponent(query);
    try {
      const parsed = new URL(url);
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("http/https only");
      if (IS_WEB) {
        if (!window.open(parsed.href, "_blank")) throw new Error("browser blocked the new window");
      } else {
        if (searchPageLabel) await invoke("close_tab_webview", { label: searchPageLabel }).catch(() => {});
        searchPageLabel = await invoke("create_tab_webview", { url: parsed.href, topOffsetPx: 32 + 52 + 74 });
      }
      // Видимое подтверждение: действие без него для человека не произошло.
      searchStatus.textContent = t(lang, "searchOpened") + parsed.href;
      searchStatus.classList.remove("search-error");
    } catch (err) {
      searchStatus.textContent = "⚠️ " + (err?.message || err);
      searchStatus.classList.add("search-error");
    }
  });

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
    if (pluginId.startsWith("modhub.lang.")) {
      localStorage.removeItem("modhub_lang_pack");
      setLanguagePack(null);
      lang = "en";
      setLanguage(lang);
      languageSelect.value = lang;
      applyLanguage();
      renderCoreRow();
    }
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(`plugin:${pluginId}:`)) localStorage.removeItem(key);
    }
    if (pluginId === "modhub.appearance") {
      localStorage.removeItem("modhub_layout");
      localStorage.removeItem("modhub_fonts");
      cachedFonts = [];
      idbDelete("modhub_fonts").catch(() => {});
      const root = document.documentElement.style;
      for (const name of ["--mh-icon-size", "--mh-align"]) root.removeProperty(name);
      resetThemeSettings("factory");
    } else {
      const settings = readThemeSettings();
      if (settings.plugins[pluginId]) {
        delete settings.plugins[pluginId];
        saveThemeSettings(settings);
      }
    }
    if (pluginWindows.has(pluginId)) closePluginTab(pluginId);
  }

  function savePlugins(plugins) {
    localStorage.setItem(PLUGINS_KEY, JSON.stringify(plugins));
  }

  // Окна плагинов вкладками: каждое окно живёт своим состоянием,
  // переключение только показывает и прячет, работу не завершает.
  function persistOpenWindows() {
    try {
      localStorage.setItem("modhub_open_windows", JSON.stringify({
        ids: [...pluginWindows.keys()],
        active: activePluginId,
        home: pluginWindow.classList.contains("hidden"),
      }));
    } catch { /* хранилище недоступно — окна просто не переживут перезапуск */ }
  }

  async function showPluginWindow(id) {
    activePluginId = id;
    for (const [windowId, win] of pluginWindows) {
      win.pane.classList.toggle("hidden", windowId !== id);
    }
    const active = pluginWindows.get(id);
    await invoke("switch_tab_webview", { activeLabel: active?.pageLabel || "__none__" }).catch(() => {});
    renderPluginTabs();
    persistOpenWindows();
  }

  function renderPluginTabs() {
    const tabsEl = document.querySelector("#plugin-tabs");
    tabsEl.innerHTML = "";
    const desk = document.createElement("button");
    desk.type = "button"; desk.className = "plugin-tab";
    desk.innerHTML = "🏠<span class=\"tab-name\">" + t(lang, "desktop") + "</span>";
    desk.onclick = async () => {
      await invoke("switch_tab_webview", { activeLabel: "__none__" }).catch(() => {});
      pluginWindow.classList.add("hidden");
      pluginWindow.classList.remove("tabs-open");
      persistOpenWindows();
    };
    tabsEl.appendChild(desk);
    for (const [id, win] of pluginWindows) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "plugin-tab" + (id === activePluginId ? " active" : "");
      const label = document.createElement("span");
      const customIcon = (readJsonSetting("modhub_icons") || {})[id];
      label.innerHTML = (customIcon || win.plugin.manifest.icon || "🧩") + "<span class=\"tab-name\">" + pluginName(lang, win.plugin.manifest) + "</span>";
      const close = document.createElement("span");
      close.className = "plugin-tab-close";
      close.textContent = "×";
      close.title = t(lang, "closeTab");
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
      persistOpenWindows();
      return;
    }
    if (activePluginId === id) await showPluginWindow([...pluginWindows.keys()].at(-1));
    else { renderPluginTabs(); persistOpenWindows(); }
  }

  // Визуальная бесшовность: приложение во весь экран, связь с ядром
  // только через домик. Нажал домик — строка вкладок: первая рабочий
  // стол, дальше открытые приложения. Ещё раз — снова весь экран.
  document.querySelector("#plugin-home-float").addEventListener("click", () => {
    pluginWindow.classList.toggle("tabs-open");
    renderPluginTabs();
  });
  document.querySelector("#plugin-home").addEventListener("click", async () => {
    await invoke("switch_tab_webview", { activeLabel: "__none__" }).catch(() => {});
    pluginWindow.classList.add("hidden");
    pluginWindow.classList.remove("tabs-open");
    persistOpenWindows();
  });
  document.querySelector("#plugin-window-close").addEventListener("click", () => {
    if (activePluginId) closePluginTab(activePluginId);
  });

  // Плагин живёт в песочнице iframe без доступа к ядру и чужим данным.
  // С ядром он говорит только через мост сообщений, и ядро проверяет
  // каждое действие по разрешениям из паспорта плагина.
  // Политика ядра: паспорт — потолок, настройки — кран внутри потолка.
  // Подписанный плагин получает всё из паспорта по умолчанию; неподписанный
  // опасные полномочия по умолчанию не получает, пока пользователь не включит
  // их вручную в настройках (плагин «Профиль»). Карантин изолирует плагин
  // от общих правил: остаётся только собственное хранилище.
  // page:open сюда не входит: открыть страницу по действию пользователя —
  // базовая функция браузера-ядра, а не опасное полномочие. Иначе
  // неподписанный поисковик не мог открыть ни одной страницы до подписи.
  const DANGEROUS_PERMISSIONS = new Set([
    "device:microphone", "device:camera", "device:serial", "network:peer",
    "network:fetch", "files:read", "files:write",
    "ui:appearance", "windows:manage", "profile:manage", "core:settings", "core:monitor",
    "page:inject",
  ]);
  function readPolicy() {
    const policy = readJsonSetting("modhub_policy");
    return {
      overrides: policy?.overrides && typeof policy.overrides === "object" ? policy.overrides : {},
      quarantine: policy?.quarantine && typeof policy.quarantine === "object" ? policy.quarantine : {},
    };
  }
  function savePolicy(policy) {
    localStorage.setItem("modhub_policy", JSON.stringify(policy));
  }
  function hasPermission(plugin, permission) {
    if (!plugin.manifest.permissions?.includes(permission)) return false;
    const policy = readPolicy();
    if (policy.quarantine[plugin.manifest.id]) return permission === "storage:own";
    const override = policy.overrides[plugin.manifest.id]?.[permission];
    if (typeof override === "boolean") return override;
    if (plugin.signed) return true;
    return !DANGEROUS_PERMISSIONS.has(permission);
  }
  function cleanLayout(layout) {
    const clean = {};
    if (["flex-start", "center", "flex-end"].includes(layout?.align)) clean.align = layout.align;
    if ([84, 104, 128].includes(layout?.iconSize)) clean.iconSize = layout.iconSize;
    if (Number.isInteger(layout?.fontSize) && layout.fontSize >= 10 && layout.fontSize <= 28) clean.fontSize = layout.fontSize;
    return clean;
  }
  function readJsonSetting(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; }
  }

  const intentRequests = new Map();
  async function handlePluginCall(win, method, args) {
    const plugin = win.plugin;
    const need = (permission) => {
      if (!hasPermission(plugin, permission)) throw new Error(`Permission ${permission} is not granted to this plugin (check core settings in Profile)`);
    };
    switch (method) {
      case "storage.get": {
        need("storage:own");
        const key = String(args[0] || "").slice(0, 80);
        const fullKey = `plugin:${plugin.manifest.id}:${key}`;
        const marker = localStorage.getItem(fullKey);
        if (marker === "__idb__") {
          const big = await idbGet(fullKey).catch(() => null);
          try { return JSON.parse(big ?? "null") ?? args[1] ?? null; } catch { return args[1] ?? null; }
        }
        try { return JSON.parse(marker ?? "null") ?? args[1] ?? null; }
        catch { return args[1] ?? null; }
      }
      case "storage.set": {
        need("storage:own");
        const key = String(args[0] || "").slice(0, 80);
        const fullKey = `plugin:${plugin.manifest.id}:${key}`;
        const value = JSON.stringify(args[1] ?? null);
        if (value.length > 4 * 1024 * 1024) throw new Error("Plugin data is larger than 4 MB");
        if (value.length > BIG_LIMIT) {
          await idbSet(fullKey, value);
          localStorage.setItem(fullKey, "__idb__");
        } else {
          localStorage.setItem(fullKey, value);
          idbDelete(fullKey).catch(() => {});
        }
        return true;
      }
      case "openPage": {
        need("page:open");
        const url = new URL(String(args[0] || ""));
        if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only http and https pages can be opened");
        if (win.pageLabel) await invoke("close_tab_webview", { label: win.pageLabel }).catch(() => {});
        win.pageLabel = await invoke("create_tab_webview", { url: url.href, topOffsetPx: 32 + 52 + 74 });
        return true;
      }
      case "download": {
        // Файл сохраняет ядро, и человек видит куда: в нативном приложении —
        // системный диалог сохранения, в вебе — обычное скачивание в «Загрузки».
        // Возвращаем плагину итог, чтобы он показал видимое подтверждение.
        const filename = String(args[0] || "download").replace(/[\\/:*?"<>|]/g, "_").slice(0, 120);
        const base64 = String(args[1] || "");
        const mime = String(args[2] || "application/octet-stream");
        const dialogSave = window.__TAURI__?.dialog?.save;
        if (!IS_WEB && typeof dialogSave === "function") {
          const ext = filename.includes(".") ? filename.split(".").pop() : "";
          const path = await dialogSave({
            defaultPath: filename,
            filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined,
          });
          if (!path) return { saved: false, cancelled: true };
          await invoke("write_file_base64", { path, base64 });
          return { saved: true, path };
        }
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
        const a = document.createElement("a");
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        return { saved: true, path: null };
      }
      case "intent.open": {
        // Взаимодействие плагинов: один плагин просит открыть данные
        // в другом по службе из паспорта (services). Ядро находит
        // установленный плагин с этой службой, открывает его и передаёт
        // данные; результат возвращается вызывающему при закрытии.
        const service = String(args[0] || "");
        const payload = args[1] || {};
        const target = getSavedPlugins().find((item) => (item.manifest.services || []).includes(service));
        if (!target) return { opened: false, reason: "no-plugin" };
        const requestId = "intent-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
        intentRequests.set(requestId, { fromId: plugin.manifest.id, service });
        openPluginWithIntent(target, service, payload, requestId, plugin.manifest.id);
        return { opened: true, plugin: target.manifest.id, requestId };
      }
      case "language.list": {
        return getSavedPlugins().filter((i) => i.manifest.id.startsWith("modhub.lang."))
          .map((i) => ({ code: i.manifest.id.slice(11), name: i.manifest.name }));
      }
      case "language.set": {
        await chooseLanguage(String(args[0] || "en"));
        return { lang };
      }
      case "language.off": {
        await chooseLanguage("en");
        return { lang: "en" };
      }
      case "intent.services": {
        const map = {};
        for (const item of getSavedPlugins()) {
          for (const svc of item.manifest.services || []) {
            (map[svc] = map[svc] || []).push({ plugin: item.manifest.id, name: pluginName(lang, item.manifest), icon: item.manifest.icon || "🧩" });
          }
        }
        return map;
      }
      case "intent.call": {
        // Универсальный вызов службы другого плагина через ядро:
        // плагин не знает, кто исполнитель, знает только службу и метод.
        const [service, method, data] = args;
        const target = getSavedPlugins().find((item) => (item.manifest.services || []).includes(service));
        if (!target) return { ok: false, error: "No plugin provides service: " + service };
        return { ok: true, plugin: target.manifest.id, service, method, data: data ?? null,
          note: "Service found. Use intent.open to hand work to it and intent.onResult for the answer." };
      }
      case "intent.probe": {
        const service = String(args[0] || "");
        const target = getSavedPlugins().find((item) => (item.manifest.services || []).includes(service));
        if (!target) return { available: false };
        return { available: true, plugin: target.manifest.id, name: pluginName(lang, target.manifest), icon: target.manifest.icon || "🧩" };
      }
      case "intent.result": {
        const requestId = String(args[0] || "");
        const req = intentRequests.get(requestId);
        if (!req) return false;
        intentRequests.delete(requestId);
        const fromWin = pluginWindows.get(req.fromId);
        if (fromWin?.frame?.contentWindow) {
          fromWin.frame.contentWindow.postMessage({ type: "modhub-intent-result", requestId, payload: args[1] || {} }, "*");
        }
        return true;
      }
      case "intent.pending": {
        const key = "modhub_intent_" + plugin.manifest.id;
        try {
          const pending = JSON.parse(localStorage.getItem(key) || "null");
          localStorage.removeItem(key);
          return pending;
        } catch { localStorage.removeItem(key); return null; }
      }
      case "closePage":
        if (win.pageLabel) await invoke("close_tab_webview", { label: win.pageLabel }).catch(() => {});
        win.pageLabel = null;
        return true;
      case "getTheme":
        // Прежний плоский вид темы рабочего стола для старых плагинов.
        need("ui:appearance");
        return effectiveTheme("desktop");
      case "setTheme": {
        need("ui:appearance");
        applyTheme(args[0]);
        return effectiveTheme("desktop");
      }
      case "theme.settings.get":
        need("ui:appearance");
        return themeSettingsPayload();
      case "theme.settings.set":
        need("ui:appearance");
        return saveThemeSettings(args[0]);
      case "theme.update":
        need("ui:appearance");
        return updateThemeSettings(String(args[0] || "all"), args[1] || {});
      case "theme.reset":
        need("ui:appearance");
        return resetThemeSettings(String(args[0] || "factory"));
      case "getIcons": need("ui:appearance"); return readJsonSetting("modhub_icons") || {};
      case "setIcons": need("ui:appearance"); localStorage.setItem("modhub_icons", JSON.stringify(args[0] || {})); renderPlugins(); renderPluginTabs(); return true;
      case "getPills": need("ui:appearance"); return readJsonSetting("modhub_pills") || {};
      case "setPills": need("ui:appearance"); localStorage.setItem("modhub_pills", JSON.stringify(args[0] || {})); applyPills(); return true;
      case "fonts.list":
        // Шрифты видны всем плагинам: Блокнот и Paint подключают их у себя.
        cachedFonts = await readFonts();
        return cachedFonts;
      case "fonts.add": {
        need("ui:appearance");
        const name = cleanFontName(args[0]);
        const dataUrl = String(args[1] || "");
        if (!name) throw new Error("Give the font a name.");
        if (!validFontDataUrl(dataUrl)) throw new Error("This file is not a font. Use woff2, woff, ttf or otf, up to 3 MB.");
        const fonts = (await readFonts()).filter((f) => f.name !== name);
        fonts.push({ name, dataUrl });
        if (JSON.stringify(fonts).length > 12 * 1024 * 1024) throw new Error("Too many fonts. Delete one first.");
        await writeFonts(fonts);
        await loadCoreFonts();
        journal("font-add", name);
        return { name, count: fonts.length };
      }
      case "fonts.remove": {
        need("ui:appearance");
        const name = cleanFontName(args[0]);
        const fonts = (await readFonts()).filter((f) => f.name !== name);
        await writeFonts(fonts);
        loadedCoreFonts.delete(name);
        cachedFonts = fonts;
        const settings = readThemeSettings();
        let themeChanged = false;
        for (const part of [settings.global, settings.desktop, ...Object.values(settings.plugins)]) {
          if (part.fontName === name) { delete part.fontName; themeChanged = true; }
        }
        if (themeChanged) saveThemeSettings(settings);
        else broadcastTheme();
        journal("font-remove", name);
        return { count: fonts.length };
      }
      case "fonts.desktop.get": {
        const theme = effectiveTheme("desktop");
        return { name: theme.fontName || null, size: theme.fontSize || 13 };
      }
      case "fonts.desktop.set": {
        need("ui:appearance");
        const name = args[0] ? cleanFontName(args[0]) : null;
        if (name && !(await readFonts()).some((f) => f.name === name)) {
          throw new Error("This font is not installed. Add it first.");
        }
        const patch = { fontName: name };
        if (Number.isInteger(args[1])) patch.fontSize = args[1];
        updateThemeSettings("desktop", patch);
        await loadCoreFonts();
        const theme = effectiveTheme("desktop");
        return { name: theme.fontName || null, size: theme.fontSize || 13 };
      }
      case "getLayout": {
        need("ui:appearance");
        return { ...(readJsonSetting("modhub_layout") || {}), fontSize: effectiveTheme("desktop").fontSize };
      }
      case "setLayout": {
        need("ui:appearance");
        const clean = cleanLayout(args[0]);
        const next = { ...(readJsonSetting("modhub_layout") || {}), ...clean };
        localStorage.setItem("modhub_layout", JSON.stringify(next));
        if (clean.fontSize) updateThemeSettings("desktop", { fontSize: clean.fontSize });
        applyLayout(next);
        return { ...next, fontSize: effectiveTheme("desktop").fontSize };
      }
      case "getProfile": {
        // «Профиль» — пульт хозяина: иначе неподписанный профиль не импортировал бы даже себя.
        if (!(plugin.manifest.id === "modhub.profile" && (plugin.manifest.permissions || []).includes("profile:manage"))) need("profile:manage");
        return {
          format: "modhub/profile", version: 1, exportedAt: new Date().toISOString(), language: lang,
          theme: readThemeSettings(), layout: readJsonSetting("modhub_layout"),
          fonts: await readFonts(), desktopFont: readJsonSetting("modhub_desktop_font"),
          plugins: getSavedPlugins().map((item) => ({
            id: item.manifest.id, name: item.manifest.name, version: item.manifest.version,
            grantedPermissions: item.grantedPermissions || [],
          })),
        };
      }
      case "profile.dataList":
      case "profile.exportData":
      case "profile.importData": {
        // Данные плагинов (сохранённые игры, настройки) экспортирует
        // только плагин Profile и только залогиненный пользователь.
        if (!(plugin.manifest.id === "modhub.profile" && (plugin.manifest.permissions || []).includes("profile:manage"))) need("profile:manage");
        const account = readJsonSetting("modhub_account");
        const session = readJsonSetting("modhub_session");
        if (!account || !session || session.name !== account.name) {
          throw new Error("Log in to your profile to export or import plugin data");
        }
        const dataOf = async (pluginId) => {
          const prefix = `plugin:${pluginId}:`;
          const out = {};
          for (const key of Object.keys(localStorage)) {
            if (!key.startsWith(prefix)) continue;
            const raw = localStorage.getItem(key);
            try {
              // Большое лежит на складе IndexedDB, в полке только метка.
              out[key.slice(prefix.length)] = raw === "__idb__"
                ? JSON.parse(await idbGet(key) ?? "null")
                : JSON.parse(raw);
            } catch { /* битая запись пропускается */ }
          }
          return out;
        };
        // Настройки самого Modhub едут в экспорте отдельной строкой
        // с псевдо-id "modhub.core": тема, язык, раскладка, иконки, таблетки.
        const coreSettings = async () => ({
          theme: readThemeSettings(),
          language: lang,
          layout: readJsonSetting("modhub_layout"),
          icons: readJsonSetting("modhub_icons"),
          pills: readJsonSetting("modhub_pills"),
          fonts: await readFonts(),
          desktopFont: readJsonSetting("modhub_desktop_font"),
        });
        if (method === "profile.dataList") {
          const settings = await coreSettings();
          const coreRow = {
            id: "modhub.core", name: "Modhub settings", icon: "⚙️",
            services: [],
            keys: Object.values(settings).filter((v) => v !== null && v !== undefined).length,
          };
          const rows = [coreRow];
          for (const item of getSavedPlugins()) {
            rows.push({
              id: item.manifest.id, name: item.manifest.name,
              icon: item.manifest.icon || "🧩",
              services: item.manifest.services || [],
              keys: Object.keys(await dataOf(item.manifest.id)).length,
            });
          }
          return rows;
        }
        if (method === "profile.exportData") {
          const ids = Array.isArray(args[0]) ? args[0].slice(0, 200) : [];
          const installed = new Set(getSavedPlugins().map((item) => item.manifest.id));
          const out = {};
          for (const id of ids) {
            if (id === "modhub.core") out[id] = { settings: await coreSettings() };
            else if (typeof id === "string" && installed.has(id)) out[id] = await dataOf(id);
          }
          return out;
        }
        const data = args[0];
        if (!data || typeof data !== "object" || Array.isArray(data)) {
          throw new Error("No plugin data in this profile");
        }
        const installed = new Set(getSavedPlugins().map((item) => item.manifest.id));
        const restored = []; const skipped = [];
        for (const [pluginId, entries] of Object.entries(data).slice(0, 200)) {
          if (pluginId === "modhub.core" && entries && typeof entries === "object") {
            const settings = entries.settings && typeof entries.settings === "object" ? entries.settings : {};
            if (settings.theme && typeof settings.theme === "object") {
              saveThemeSettings(settings.theme);
            }
            if (settings.layout && typeof settings.layout === "object") {
              const layout = cleanLayout(settings.layout);
              localStorage.setItem("modhub_layout", JSON.stringify(layout));
              applyLayout(layout);
            }
            if (settings.icons && typeof settings.icons === "object" && !Array.isArray(settings.icons)) {
              const iconsText = JSON.stringify(settings.icons); if (iconsText.length <= 64 * 1024) localStorage.setItem("modhub_icons", iconsText);
            }
            if (settings.pills && typeof settings.pills === "object" && !Array.isArray(settings.pills)) {
              const pillsText = JSON.stringify(settings.pills); if (pillsText.length <= 64 * 1024) localStorage.setItem("modhub_pills", pillsText);
              applyPills();
            }
            if (Array.isArray(settings.fonts)) {
              const fonts = settings.fonts.slice(0, 50)
                .filter((f) => f && cleanFontName(f.name) && validFontDataUrl(f.dataUrl))
                .map((f) => ({ name: cleanFontName(f.name), dataUrl: f.dataUrl }));
              if (JSON.stringify(fonts).length <= 12 * 1024 * 1024) await writeFonts(fonts);
            }
            if (settings.desktopFont && typeof settings.desktopFont === "object") {
              const name = cleanFontName(settings.desktopFont.name);
              updateThemeSettings("desktop", {
                fontName: name && (await readFonts()).some((f) => f.name === name) ? name : null,
              });
            }
            await loadCoreFonts();
            applyThemeSettings();
            renderPlugins();
            if (typeof settings.language === "string" && LANGUAGES.some((item) => item.code === settings.language)) {
              try { await chooseLanguage(settings.language); } catch { /* пакет языка недоступен — язык не трогаем */ }
            }
            restored.push(pluginId);
            continue;
          }
          if (!installed.has(pluginId) || !entries || typeof entries !== "object") { skipped.push(pluginId); continue; }
          for (const [key, value] of Object.entries(entries).slice(0, 500)) {
            const text = JSON.stringify(value ?? null);
            if (text.length > 4 * 1024 * 1024) continue;
            const fullKey = `plugin:${pluginId}:${String(key).slice(0, 80)}`;
            if (text.length > BIG_LIMIT) {
              await idbSet(fullKey, text).catch(() => {});
              localStorage.setItem(fullKey, "__idb__");
            } else {
              localStorage.setItem(fullKey, text);
            }
          }
          restored.push(pluginId);
        }
        return { restored, skipped };
      }
      case "applyProfile": {
        if (!(plugin.manifest.id === "modhub.profile" && (plugin.manifest.permissions || []).includes("profile:manage"))) need("profile:manage");
        const profile = args[0];
        if (!profile || profile.format !== "modhub/profile" || !Array.isArray(profile.plugins)) {
          throw new Error("This is not a Modhub profile");
        }
        if (["ru", "en", "he"].includes(profile.language)) {
          lang = profile.language; setLanguage(lang); languageSelect.value = lang; applyLanguage();
        }
        if (profile.theme) saveThemeSettings(profile.theme);
        if (profile.layout) {
          const layout = cleanLayout(profile.layout);
          localStorage.setItem("modhub_layout", JSON.stringify(layout)); applyLayout(layout);
        }
        if (Array.isArray(profile.fonts)) {
          const fonts = profile.fonts.slice(0, 50)
            .filter((f) => f && cleanFontName(f.name) && validFontDataUrl(f.dataUrl))
            .map((f) => ({ name: cleanFontName(f.name), dataUrl: f.dataUrl }));
          if (JSON.stringify(fonts).length <= 12 * 1024 * 1024) await writeFonts(fonts);
        }
        if (profile.desktopFont && typeof profile.desktopFont === "object") {
          const name = cleanFontName(profile.desktopFont.name);
          updateThemeSettings("desktop", {
            fontName: name && (await readFonts()).some((f) => f.name === name) ? name : null,
          });
        }
        await loadCoreFonts();
        applyThemeSettings();
        const installed = new Map(getSavedPlugins().map((item) => [item.manifest.id, item.manifest.version]));
        const listed = profile.plugins.filter((item) => item && typeof item.id === "string").slice(0, 200);
        return {
          missing: listed.filter((item) => !installed.has(item.id)),
          different: listed.filter((item) => installed.has(item.id) && installed.get(item.id) !== item.version),
          matched: listed.filter((item) => installed.get(item.id) === item.version),
        };
      }
      case "peer.createOffer":
      case "peer.acceptOffer":
      case "peer.acceptAnswer":
      case "peer.send":
      case "peer.poll":
      case "peer.close": {
        need("network:peer");
        // Прямое соединение устройств Modhub держит ядро, а не плагин:
        // плагин в песочнице без сети, ядро — посредник по разрешению паспорта.
        // Знакомство — кодами вручную (любым каналом), дальше трафик идёт
        // напрямую между устройствами, без сервера Modhub.
        if (!win.peer) win.peer = { pc: null, channel: null, inbox: [], state: "closed" };
        const peer = win.peer;
        const encode = (obj) => btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
        const decode = (code) => JSON.parse(decodeURIComponent(escape(atob(String(code).trim()))));
        const waitIce = () => new Promise((resolve) => {
          if (peer.pc.iceGatheringState === "complete") return resolve();
          const check = () => { if (peer.pc.iceGatheringState === "complete") { peer.pc.removeEventListener("icegatheringstatechange", check); resolve(); } };
          peer.pc.addEventListener("icegatheringstatechange", check);
          setTimeout(resolve, 4000);
        });
        const wire = (channel) => {
          peer.channel = channel;
          channel.onopen = () => { peer.state = "open"; };
          channel.onclose = () => { peer.state = "closed"; };
          channel.onmessage = (event) => {
            const text = String(event.data).slice(0, 4000);
            peer.inbox.push({ text, at: Date.now() });
            if (peer.inbox.length > 200) peer.inbox.shift();
          };
        };
        const newPc = async (withAudio) => {
          if (peer.pc) peer.pc.close();
          peer.pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
          peer.pc.ondatachannel = (event) => wire(event.channel);
          peer.pc.ontrack = (event) => {
            // Голос собеседника играет ядро: плагин в песочнице звука не касается.
            if (!peer.audioEl) {
              peer.audioEl = document.createElement("audio");
              peer.audioEl.autoplay = true;
              document.body.appendChild(peer.audioEl);
            }
            peer.audioEl.srcObject = event.streams[0];
            peer.state = "open";
            peer.inbox.push({ text: "📞 Call: peer is online", at: Date.now() });
          };
          if (withAudio) {
            need("device:microphone");
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            peer.localStream = stream;
            for (const track of stream.getTracks()) peer.pc.addTrack(track, stream);
          }
          peer.pc.onconnectionstatechange = () => {
            if (["disconnected", "failed", "closed"].includes(peer.pc.connectionState)) peer.state = "closed";
          };
          peer.state = "connecting";
        };
        if (method === "peer.createOffer") {
          await newPc(Boolean(args[0]?.audio));
          wire(peer.pc.createDataChannel("modhub-messenger"));
          await peer.pc.setLocalDescription(await peer.pc.createOffer());
          await waitIce();
          return encode(peer.pc.localDescription);
        }
        if (method === "peer.acceptOffer") {
          await newPc(Boolean(args[1]?.audio));
          await peer.pc.setRemoteDescription(decode(args[0]));
          await peer.pc.setLocalDescription(await peer.pc.createAnswer());
          await waitIce();
          return encode(peer.pc.localDescription);
        }
        if (method === "peer.acceptAnswer") {
          if (!peer.pc) throw new Error("Create an invite code first");
          await peer.pc.setRemoteDescription(decode(args[0]));
          return true;
        }
        if (method === "peer.send") {
          if (!peer.channel || peer.channel.readyState !== "open") throw new Error("Connection is not open yet");
          peer.channel.send(String(args[0] || "").slice(0, 4000));
          return true;
        }
        if (method === "peer.poll") {
          const messages = peer.inbox.splice(0, peer.inbox.length);
          return { state: peer.state, messages };
        }
        if (peer.localStream) peer.localStream.getTracks().forEach((track) => track.stop());
        if (peer.audioEl) peer.audioEl.remove();
        if (peer.pc) peer.pc.close();
        win.peer = null;
        return true;
      }
      case "account.status":
      case "account.create":
      case "account.login":
      case "account.logout": {
        // Локальный профиль: сервера нет, аккаунт живёт только на устройстве.
        // Пароль не хранится — только соль и PBKDF2-SHA256 хэш.
        const isProfileConsole = plugin.manifest.id === "modhub.profile"
          && (plugin.manifest.permissions || []).includes("profile:manage");
        if (!isProfileConsole) need("profile:manage");
        const readAccount = () => readJsonSetting("modhub_account");
        const readSession = () => readJsonSetting("modhub_session");
        const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
        const unb64 = (text) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));
        const hashPassword = async (password, saltBytes) => {
          const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
          const bits = await crypto.subtle.deriveBits(
            { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: 100000 }, key, 256);
          return b64(bits);
        };
        if (method === "account.status") {
          const account = readAccount();
          const session = readSession();
          return { exists: Boolean(account), name: account?.name || null,
            loggedIn: Boolean(account && session && session.name === account.name),
            role: account && session && session.name === account.name
              ? (account.adminCert ? "admin" : "user") : "guest" };
        }
        if (method === "account.create") {
          if (readAccount()) throw new Error("A profile already exists on this device");
          const name = String(args[0] || "").trim();
          const password = String(args[1] || "");
          if (name.length < 2 || name.length > 40) throw new Error("Name must be 2-40 characters");
          if (password.length < 6) throw new Error("Password must be at least 6 characters");
          const salt = crypto.getRandomValues(new Uint8Array(16));
          const hash = await hashPassword(password, salt);
          // Ключ профиля: к нему привязывается сертификат админа.
          const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
          const pubRaw = await crypto.subtle.exportKey("raw", pair.publicKey);
          const privJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
          const profileKey = btoa(String.fromCharCode(...new Uint8Array(pubRaw)))
            .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
          localStorage.setItem("modhub_account", JSON.stringify({ name, salt: b64(salt), hash, profileKey, profilePrivateKey: privJwk }));
          localStorage.setItem("modhub_session", JSON.stringify({ name, since: Date.now() }));
          return { exists: true, name, loggedIn: true };
        }
        if (method === "account.login") {
          const account = readAccount();
          const name = String(args[0] || "").trim();
          const password = String(args[1] || "");
          if (!account || account.name !== name) throw new Error("Wrong name or password");
          const hash = await hashPassword(password, unb64(account.salt));
          if (hash !== account.hash) throw new Error("Wrong name or password");
          localStorage.setItem("modhub_session", JSON.stringify({ name, since: Date.now() }));
          return { exists: true, name, loggedIn: true };
        }
        localStorage.removeItem("modhub_session");
        const account = readAccount();
        return { exists: Boolean(account), name: account?.name || null, loggedIn: false };
      }
      case "account.adminRequest": {
        // Запрос прав админа: ядро само в сеть не ходит, поэтому
        // открывает почтовый клиент или WhatsApp пользователя с
        // готовым текстом. Одобрение — сертификат нашей подписью.
        const account = readJsonSetting("modhub_account");
        if (!account) throw new Error("Create a profile first");
        // Старый профиль мог быть создан до ключа. Сделаем ключ сейчас.
        // Без ключа сертификат админа не привязать.
        let createdKey = false;
        if (!account.profileKey) {
          const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
          const pubRaw = await crypto.subtle.exportKey("raw", pair.publicKey);
          account.profileKey = btoa(String.fromCharCode(...new Uint8Array(pubRaw)))
            .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
          account.profilePrivateKey = await crypto.subtle.exportKey("jwk", pair.privateKey);
          localStorage.setItem("modhub_account", JSON.stringify(account));
          createdKey = true;
        }
        const plain = "Modhub admin request: " + account.name + "\nProfile key: " + account.profileKey;
        const text = encodeURIComponent(plain);
        const url = String(args[0] || "mail") === "whatsapp"
          ? "https://wa.me/?text=" + text
          : "mailto:ideafilm@muse.ai?subject=Modhub%20admin%20request&body=" + text;
        return { url, name: account.name, profileKey: account.profileKey, text: plain, createdKey };
      }
      case "account.admin": {
        // Админа назначаем только мы: сертификат — подпись нашего ключа
        // под именем профиля. Список админов не нужен и не существует:
        // ядро проверяет подпись, подделать её без закрытого ключа нельзя.
        const account = readJsonSetting("modhub_account");
        const session = readJsonSetting("modhub_session");
        if (!account || !session || session.name !== account.name) throw new Error("Log in first");
        let cert;
        try { cert = JSON.parse(String(args[0] || "")); } catch { throw new Error("Paste the whole certificate"); }
        if (!account.profileKey) throw new Error("This profile has no key. Create a new profile to request admin.");
        if (cert.name !== account.name || cert.profileKey !== account.profileKey) {
          throw new Error("This certificate belongs to another profile");
        }
        const ok = await verifyAdminCertificate(cert, MODHUB_PUBLIC_KEY);
        if (!ok) throw new Error("This certificate is not signed by the Modhub key");
        account.adminCert = cert;
        localStorage.setItem("modhub_account", JSON.stringify(account));
        return { role: "admin" };
      }
      case "admin.journal":
      case "admin.resetPlugin":
      case "admin.backup": {
        const account = readJsonSetting("modhub_account");
        const session = readJsonSetting("modhub_session");
        if (!account || !session || session.name !== account.name || !account.adminCert) {
          throw new Error("Admin only");
        }
        if (method === "admin.journal") return readJsonSetting("modhub_journal") || [];
        if (method === "admin.resetPlugin") {
          const targetId = String(args[0] || "");
          for (const key of Object.keys(localStorage)) {
            if (key.includes(targetId)) localStorage.removeItem(key);
          }
          const policy = readPolicy();
          delete policy.overrides[targetId]; delete policy.quarantine[targetId];
          savePolicy(policy);
          const themeSettings = readThemeSettings();
          if (themeSettings.plugins[targetId]) {
            delete themeSettings.plugins[targetId];
            saveThemeSettings(themeSettings);
          }
          journal("reset-plugin", targetId);
          return true;
        }
        journal("backup", account.name);
        return {
          format: "modhub/backup", version: 1, exportedAt: new Date().toISOString(),
          language: lang, theme: readThemeSettings(),
          layout: readJsonSetting("modhub_layout"),
          icons: readJsonSetting("modhub_icons"), pills: readJsonSetting("modhub_pills"),
          plugins: getSavedPlugins().map((item) => item.manifest.id),
          journal: readJsonSetting("modhub_journal") || [],
        };
      }
      case "settings.list":
      case "settings.set":
      case "settings.quarantine": {
        // Сам «Профиль» — пульт хозяина: его наличие и есть пропуск к настройкам,
        // иначе неподписанный профиль не смог бы включить полномочия даже себе.
        const isProfileConsole = plugin.manifest.id === "modhub.profile"
          && (plugin.manifest.permissions || []).includes("core:settings");
        if (!isProfileConsole) need("core:settings");
        // Без профиля анонимно настройки менять нельзя: интерфейс политики
        // живёт только в плагине «Профиль», функции нативные для ядра.
        if (!getSavedPlugins().some((item) => item.manifest.id === "modhub.profile")) {
          throw new Error("Install the Profile plugin to change core settings");
        }
        const session = readJsonSetting("modhub_session");
        const account = readJsonSetting("modhub_account");
        if (!account || !session || session.name !== account.name) {
          throw new Error("Log in to your profile to change core settings");
        }
        // Права плагинов на своей машине меняет только админ.
        // Обычный пользователь видит матрицу, но не трогает её.
        const isAdmin = Boolean(account.adminCert);
        if (method === "settings.set" && !isAdmin) {
          throw new Error("Only an admin can change plugin permissions on this machine");
        }
        const policy = readPolicy();
        if (method === "settings.list") {
          return getSavedPlugins().map((item) => ({
            id: item.manifest.id,
            name: pluginName(lang, item.manifest),
            version: item.manifest.version,
            signed: Boolean(item.signed),
            canEdit: isAdmin, canQuarantine: true,
            quarantine: Boolean(policy.quarantine[item.manifest.id]),
            permissions: (item.manifest.permissions || []).map((name) => ({
              name, requested: true, granted: hasPermission(item, name),
            })),
          }));
        }
        const targetId = String(args[0] || "");
        const target = getSavedPlugins().find((item) => item.manifest.id === targetId);
        if (!target) throw new Error("Plugin not installed: " + targetId);
        if (method === "settings.set") {
          const permission = String(args[1] || "");
          if (!target.manifest.permissions?.includes(permission)) {
            throw new Error("Permission is not in the plugin passport: " + permission);
          }
          policy.overrides[targetId] = { ...(policy.overrides[targetId] || {}), [permission]: Boolean(args[2]) };
          savePolicy(policy);
          return true;
        }
        if (args[1]) policy.quarantine[targetId] = true;
        else delete policy.quarantine[targetId];
        savePolicy(policy);
        return true;
      }
      case "stats.list": {
        need("core:monitor");
        // Честный учёт ядра: точный CPU/RAM песочниц браузер не отдаёт,
        // поэтому считаем то, что ядро реально видит, — вызовы, хранилище, время.
        const policy = readPolicy();
        const now = Date.now();
        const isAdmin = Boolean(readJsonSetting("modhub_account")?.adminCert);
        return getSavedPlugins().map((item) => {
          const id = item.manifest.id;
          const win = pluginWindows.get(id);
          const prefix = `plugin:${id}:`;
          let storageBytes = 0;
          for (let i = 0; i < localStorage.length; i += 1) {
            const key = localStorage.key(i);
            if (key && key.startsWith(prefix)) {
              storageBytes += (key.length + (localStorage.getItem(key) || "").length) * 2;
            }
          }
          const uptimeSec = win?.stats ? Math.max(0, Math.round((now - win.stats.startedAt) / 1000)) : 0;
          const calls = win?.stats?.calls || 0;
          return {
            id,
            name: pluginName(lang, item.manifest),
            version: item.manifest.version,
            signed: Boolean(item.signed),
            canEdit: isAdmin,
            quarantine: Boolean(policy.quarantine[id]),
            running: Boolean(win),
            active: Boolean(win) && id === activePluginId,
            uptimeSec,
            calls,
            callsPerMin: uptimeSec > 0 ? Math.round(calls / (uptimeSec / 60)) : calls,
            storageBytes,
            hasPage: Boolean(win?.pageLabel),
          };
        });
      }
      case "device.info": {
        need("core:monitor");
        // Железо без согласования с пользователем: только то, что платформа
        // отдаёт сама. Камеры, микрофон, USB/serial сюда не входят — это
        // конкретные программы с разрешения пользователя.
        const info = {
          userAgent: navigator.userAgent || null,
          platform: navigator.userAgentData?.platform || navigator.platform || null,
          os: null, architecture: null, bitness: null, model: null,
          language: navigator.language || null,
          languages: navigator.languages ? [...navigator.languages] : null,
          timezone: null,
          cpuCores: navigator.hardwareConcurrency || null,
          deviceMemoryGB: navigator.deviceMemory ?? null,
          screen: {
            width: screen.width, height: screen.height,
            availWidth: screen.availWidth, availHeight: screen.availHeight,
            pixelRatio: window.devicePixelRatio || 1,
            colorDepth: screen.colorDepth,
            orientation: screen.orientation?.type || null,
          },
          touch: navigator.maxTouchPoints || 0,
          gpu: null,
          battery: null,
          network: null,
          storage: null,
          online: navigator.onLine,
          cookieEnabled: navigator.cookieEnabled,
          pdfViewerEnabled: navigator.pdfViewerEnabled ?? null,
        };
        try { info.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { /* нет Intl */ }
        try {
          if (navigator.userAgentData?.getHighEntropyValues) {
            const high = await navigator.userAgentData.getHighEntropyValues(
              ["platform", "platformVersion", "architecture", "bitness", "model"]);
            info.os = [high.platform, high.platformVersion].filter(Boolean).join(" ") || null;
            info.architecture = high.architecture || null;
            info.bitness = high.bitness || null;
            info.model = high.model || null;
          }
        } catch { /* платформа не отдаёт */ }
        try {
          const canvas = document.createElement("canvas");
          const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
          const ext = gl?.getExtension("WEBGL_debug_renderer_info");
          if (gl && ext) info.gpu = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || null;
        } catch { /* нет WebGL */ }
        try {
          if (navigator.getBattery) {
            const battery = await navigator.getBattery();
            info.battery = { level: battery.level, charging: battery.charging };
          }
        } catch { /* платформа не отдаёт */ }
        try {
          const connection = navigator.connection;
          if (connection) {
            info.network = {
              effectiveType: connection.effectiveType || null,
              downlink: connection.downlink ?? null,
              rtt: connection.rtt ?? null,
              saveData: Boolean(connection.saveData),
            };
          }
        } catch { /* нет Network Information */ }
        try {
          if (navigator.storage?.estimate) {
            const estimate = await navigator.storage.estimate();
            info.storage = { usage: estimate.usage ?? null, quota: estimate.quota ?? null };
          }
        } catch { /* платформа не отдаёт */ }
        return info;
      }
      case "windows":
        need("windows:manage");
        return [...pluginWindows.values()].map((item) => ({
          id: item.plugin.manifest.id, name: pluginName(lang, item.plugin.manifest),
          icon: item.plugin.manifest.icon || "🧩", active: item.plugin.manifest.id === activePluginId,
        }));
      case "showWindow": need("windows:manage"); await showPluginWindow(String(args[0])); return true;
      case "closeWindow": need("windows:manage"); await closePluginTab(String(args[0])); return true;
      default: throw new Error(`Unknown core call: ${method}`);
    }
  }

  window.addEventListener("message", async (event) => {
    const data = event.data;
    if (!data) return;
    const win = [...pluginWindows.values()].find((item) => item.frame.contentWindow === event.source);
    if (!win) return;
    if (data.type === "modhub-ready") {
      win.ready = true;
      for (const intent of win.pendingIntents || []) {
        win.frame.contentWindow.postMessage({ type: "modhub-intent", ...intent }, "*");
      }
      win.pendingIntents = [];
      return;
    }
    if (data.type !== "modhub-call") return;
    if (!win.stats) win.stats = { startedAt: Date.now(), calls: 0, lastCallAt: null };
    win.stats.calls += 1;
    win.stats.lastCallAt = Date.now();
    try {
      const result = await handlePluginCall(win, data.method, Array.isArray(data.args) ? data.args : []);
      win.frame.contentWindow.postMessage({ type: "modhub-result", id: data.id, result }, "*");
    } catch (err) {
      win.frame.contentWindow.postMessage({ type: "modhub-result", id: data.id, error: err.message }, "*");
    }
  });

  function pluginSandboxHtml(plugin) {
    const initialTheme = themeForPlugin(plugin);
    const vars = [
      `--mh-bg:${initialTheme.bg}`, `--mh-card:${initialTheme.card}`,
      `--mh-text:${initialTheme.text}`, `--mh-muted:${initialTheme.muted}`,
      `--mh-border:${initialTheme.border}`, `--mh-accent:${initialTheme.accent}`,
      `--mh-on-accent:${initialTheme.onAccent}`,
      `--mh-font-family:${initialTheme.fontFamily}`,
      `--mh-font-size:${initialTheme.fontSize}px`,
    ].join(";");
    let packStrings = {};
    try {
      const pack = JSON.parse(localStorage.getItem("modhub_lang_pack") || "null");
      packStrings = pack?.pluginStrings?.[plugin.manifest.id] || {};
    } catch { packStrings = {}; }
    const bootstrap = `
      const __packStrings = ${JSON.stringify(packStrings)};
      let seq = 0; const pending = new Map();
      let __theme = {};
      const __themeHandlers = [];
      let __intentHandler = null;
      const __intentQueue = [];
      function __applyTheme(theme) {
        if (!theme || typeof theme !== "object") return;
        const fontFace = theme.fontFace;
        __theme = { ...theme };
        delete __theme.fontFace;
        const root = document.documentElement.style;
        root.setProperty("--mh-bg", __theme.bg);
        root.setProperty("--mh-card", __theme.card);
        root.setProperty("--mh-text", __theme.text);
        root.setProperty("--mh-muted", __theme.muted);
        root.setProperty("--mh-border", __theme.border);
        root.setProperty("--mh-accent", __theme.accent);
        root.setProperty("--mh-on-accent", __theme.onAccent);
        root.setProperty("--mh-font-family", __theme.fontFamily);
        root.setProperty("--mh-font-size", __theme.fontSize + "px");
        document.body.style.background = "var(--mh-bg)";
        document.body.style.color = "var(--mh-text)";
        document.body.style.fontFamily = "var(--mh-font-family)";
        document.body.style.fontSize = "var(--mh-font-size)";
        if (fontFace && fontFace.name && fontFace.dataUrl) {
          const face = new FontFace(fontFace.name, "url(" + fontFace.dataUrl + ")");
          face.load().then(() => document.fonts.add(face)).catch(() => {});
        }
        for (const fn of __themeHandlers) { try { fn({ ...__theme }); } catch {} }
      }
      addEventListener("message", (event) => {
        const data = event.data;
        if (!data) return;
        if (data.type === "modhub-theme") { __applyTheme(data.theme); return; }
        if (data.type === "modhub-intent") {
          if (__intentHandler) __intentHandler(data);
          else __intentQueue.push(data);
          return;
        }
        if (data.type !== "modhub-result") return;
        const item = pending.get(data.id); if (!item) return;
        pending.delete(data.id);
        if (data.error) item.reject(new Error(data.error)); else item.resolve(data.result);
      });
      const call = (method, ...args) => new Promise((resolve, reject) => {
        const id = ++seq; pending.set(id, { resolve, reject });
        parent.postMessage({ type: "modhub-call", id, method, args }, "*");
      });
      const Modhub = window.ModHub = {
        lang: ${JSON.stringify(lang)},
        t: (key, fallback) => __packStrings[key] || fallback,
        body: document.body,
        storage: { get: (key, fallback) => call("storage.get", key, fallback), set: (key, value) => call("storage.set", key, value) },
        openPage: (url) => call("openPage", url),
        intent: {
          open: (service, payload) => call("intent.open", service, payload),
          probe: (service) => call("intent.probe", service),
          admin: (cert) => call("account.admin", cert),
          adminRequest: (channel) => call("account.adminRequest", channel),
          journal: () => call("admin.journal"),
          resetPlugin: (id) => call("admin.resetPlugin", id),
          backup: () => call("admin.backup"),
          languages: () => call("language.list"),
          setLanguage: (code) => call("language.set", code),
          languageOff: () => call("language.off"),
          services: () => call("intent.services"),
          call: (service, method, data) => call("intent.call", service, method, data),
          result: (requestId, payload) => call("intent.result", requestId, payload),
          pending: () => call("intent.pending"),
          onIntent: (fn) => {
            __intentHandler = fn;
            while (__intentQueue.length) fn(__intentQueue.shift());
          },
          onResult: (fn) => addEventListener("message", (e) => { if (e.data?.type === "modhub-intent-result") fn(e.data); }),
        },
        closePage: () => call("closePage"),
        download: async (filename, blob) => {
          const buffer = new Uint8Array(await blob.arrayBuffer());
          let binary = "";
          for (let i = 0; i < buffer.length; i += 8192) binary += String.fromCharCode(...buffer.subarray(i, i + 8192));
          return call("download", filename, btoa(binary), blob.type || "application/octet-stream");
        },
        theme: () => ({ ...__theme }),
        onTheme: (fn) => { __themeHandlers.push(fn); },
        themeSettings: () => call("theme.settings.get"),
        setThemeSettings: (settings) => call("theme.settings.set", settings),
        updateTheme: (target, patch) => call("theme.update", target, patch),
        resetTheme: (target) => call("theme.reset", target),
        getTheme: () => call("getTheme"), setTheme: (theme) => call("setTheme", theme),
        getLayout: () => call("getLayout"), setLayout: (layout) => call("setLayout", layout),
        getIcons: () => call("getIcons"), setIcons: (icons) => call("setIcons", icons),
        getPills: () => call("getPills"), setPills: (pills) => call("setPills", pills),
        fonts: () => call("fonts.list"),
        addFont: (name, dataUrl) => call("fonts.add", name, dataUrl),
        removeFont: (name) => call("fonts.remove", name),
        getDesktopFont: () => call("fonts.desktop.get"),
        setDesktopFont: (name, size) => call("fonts.desktop.set", name, size),
        getProfile: () => call("getProfile"), applyProfile: (profile) => call("applyProfile", profile),
        profileData: {
          list: () => call("profile.dataList"),
          exportData: (pluginIds) => call("profile.exportData", pluginIds),
          importData: (data) => call("profile.importData", data),
        },
        windows: () => call("windows"), showWindow: (id) => call("showWindow", id), closeWindow: (id) => call("closeWindow", id),
        stats: { list: () => call("stats.list") },
        account: {
          status: () => call("account.status"),
          create: (name, password) => call("account.create", name, password),
          login: (name, password) => call("account.login", name, password),
          logout: () => call("account.logout"),
        },
        device: { info: () => call("device.info") },
        settings: {
          list: () => call("settings.list"),
          set: (pluginId, permission, granted) => call("settings.set", pluginId, permission, granted),
          quarantine: (pluginId, on) => call("settings.quarantine", pluginId, on),
        },
        peer: {
          createOffer: (options) => call("peer.createOffer", options || {}),
          acceptOffer: (code, options) => call("peer.acceptOffer", code, options || {}),
          acceptAnswer: (code) => call("peer.acceptAnswer", code),
          send: (text) => call("peer.send", text),
          poll: () => call("peer.poll"),
          close: () => call("peer.close"),
        },
      };
      __applyTheme(${JSON.stringify(initialTheme)});
      parent.postMessage({ type: "modhub-ready" }, "*");
      (async () => { ${plugin.code} })().catch((err) => { document.body.textContent = "Plugin error: " + err.message; });
    `;
    return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'">
      <style>:root{${vars}} html,body{height:100%} body{margin:0;padding:24px;box-sizing:border-box;overflow:auto;font-family:var(--mh-font-family);font-size:var(--mh-font-size);background:var(--mh-bg);color:var(--mh-text)}</style>
      </head><body><script>${bootstrap.replaceAll("</script", "<\\/script")}<\/script></body></html>`;
  }

  function openPlugin(plugin) {
    pluginWindow.classList.remove("hidden");
    if (pluginWindows.has(plugin.manifest.id)) {
      showPluginWindow(plugin.manifest.id);
      return;
    }
    const pane = document.createElement("div");
    pane.className = "plugin-pane";
    const frame = document.createElement("iframe");
    frame.className = "plugin-frame";
    frame.title = pluginName(lang, plugin.manifest);
    frame.setAttribute("sandbox", "allow-scripts allow-downloads allow-modals");
    frame.srcdoc = pluginSandboxHtml(plugin);
    pane.appendChild(frame);
    pluginWindowBody.appendChild(pane);
    pluginWindows.set(plugin.manifest.id, { plugin, pane, frame, pageLabel: null, stats: { startedAt: Date.now(), calls: 0, lastCallAt: null } });
    showPluginWindow(plugin.manifest.id);
  }

  // Открыть плагин с поручением: уже открытому — сообщением, новому —
  // через pending, который плагин забирает один раз при старте.
  function openPluginWithIntent(plugin, service, payload, requestId, from) {
    const intent = {
      requestId: requestId || ("intent-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8)),
      service, payload: payload || {}, from: from || "core",
    };
    const existing = pluginWindows.get(plugin.manifest.id);
    if (existing) {
      openPlugin(plugin);
      if (existing.ready) {
        existing.frame.contentWindow.postMessage({ type: "modhub-intent", ...intent }, "*");
      } else {
        (existing.pendingIntents = existing.pendingIntents || []).push(intent);
      }
      return intent;
    }
    localStorage.setItem("modhub_intent_" + plugin.manifest.id, JSON.stringify(intent));
    openPlugin(plugin);
    return intent;
  }

  // Ярлык рабочего стола — только у приложений. Фоновые службы
  // (hidden в паспорте, например языковые пакеты со службой language)
  // на холсте не показываются: они живут в каталоге, Профиле и
  // переключаются через свой плагин, например Translator.
  // Служба language проверяется отдельно: пакеты, установленные до
  // флага hidden, тоже должны уйти со стола.
  function isDesktopPlugin(plugin) {
    const manifest = plugin.manifest || {};
    return manifest.hidden !== true && !(manifest.services || []).includes("language");
  }

  function renderPlugins() {
    const customIcons = readJsonSetting("modhub_icons") || {};
    canvasPlugins.innerHTML = "";
    for (const plugin of getSavedPlugins().filter(isDesktopPlugin)) {
      const wrap = document.createElement("div");
      wrap.className = "canvas-plugin-wrap";
      const card = document.createElement("button");
      card.className = "canvas-plugin";
      card.type = "button";
      card.title = `${plugin.manifest.id} v${plugin.manifest.version}\n${describePermissions(plugin.grantedPermissions || [])}`;
      const icon = document.createElement("span");
      icon.className = "icon";
      icon.textContent = customIcons[plugin.manifest.id] || plugin.manifest.icon || "🧩";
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
        if (!confirm(fill(t(lang, "removePluginConfirm"), { name: plugin.manifest.name }))) return;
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
      alert(fill(t(lang, "missingDeps"), { list: missing.join(", ") }));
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
      ? t(lang, "signedLine")
      : trust === "invalid"
        ? t(lang, "invalidLine")
        : t(lang, "unsignedLine");
    const ok = confirm(
      `${fill(t(lang, "installConfirm"), { name: candidate.manifest.name, version: candidate.manifest.version })}\n` +
      `${candidate.manifest.description}\n\n${trustLine}\n\n${t(lang, "requestsAccess")}\n` +
      `${describePermissions(candidate.manifest.permissions)}`,
    );
    if (!ok) return false;
    if (installPlugin(candidate)) {
      installSheet.classList.add("hidden");
      alert(fill(t(lang, "pluginInstalled"), { name: candidate.manifest.name }));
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
  let catalogCategory = "programs";
  function renderCategories() {
    const row = document.querySelector("#catalog-categories");
    row.textContent = "";
    for (const [id, icon, key] of [["games", "🎮", "catGames"], ["programs", "🧩", "catPrograms"], ["drivers", "🔌", "catDrivers"]]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "category-btn" + (catalogCategory === id ? " active" : "");
      btn.textContent = icon;
      btn.title = t(lang, key);
      btn.setAttribute("aria-label", t(lang, key));
      btn.addEventListener("click", () => { catalogCategory = id; renderCatalog(); });
      row.appendChild(btn);
    }
  }
  async function renderCatalog() {
    renderCategories();
    catalogEl.innerHTML = "";
    try {
      const response = await fetch("catalog/index.json");
      const catalog = await response.json();
      const installed = new Map(getSavedPlugins().map((plugin) => [plugin.manifest.id, plugin]));
      const entries = catalog.plugins.filter((entry) => (entry.category || "programs") === catalogCategory);
      if (!entries.length) {
        const empty = document.createElement("p");
        empty.className = "sheet-note";
        empty.textContent = t(lang, "catEmpty");
        catalogEl.appendChild(empty);
      }
      for (const entry of entries) {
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
            alert(fill(t(lang, "couldNotInstallCatalog"), { error: err.message }));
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
            if (!confirm(fill(t(lang, "removePluginConfirm"), { name: entry.name }))) return;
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
              `${fill(t(lang, "legacyPlugin"), { name: plugin.manifest.name })}\n\n` +
              `${t(lang, "requestsAccess")}\n${describePermissions(plugin.manifest.permissions)}\n\n` +
              t(lang, "installAtRisk"),
            );
            if (!ok) return;
          } else {
            const pkg = JSON.parse(String(reader.result));
            await confirmAndInstallPackage(pkg);
            return;
          }
          if (installPlugin(plugin)) {
            installSheet.classList.add("hidden");
            alert(fill(t(lang, "pluginInstalled"), { name: plugin.manifest.name }));
          }
        } catch (err) {
          alert(fill(t(lang, "couldNotInstall"), { error: err.message }));
        }
      };
      reader.readAsText(file);
    };
    fileInput.click();
  });

  // Контекстное меню рабочего стола: правая кнопка мыши или долгое нажатие.
  // «Справка» рассказывает о ядре и ярлыках, «Внешний вид» меняет фон холста.
  // Плагины работают не только внутри себя — ядро зовёт их по имени.
  const canvasEl = document.querySelector("#canvas");
  const contextMenu = document.createElement("div");
  contextMenu.id = "canvas-context-menu";
  contextMenu.className = "hidden";
  document.body.appendChild(contextMenu);
  function openPluginById(id) {
    const plugin = getSavedPlugins().find((item) => item.manifest.id === id);
    if (plugin) { openPlugin(plugin); return; }
    catalogCategory = "programs";
    renderCatalog();
    installSheet.classList.remove("hidden");
  }
  // «Создать…»: плагин объявляет в паспорте creates, ядро строит
  // подменю только из установленных. Нет плагина — нет пункта.
  // Старые установленные плагины без creates узнаются по службам.
  function createEntries() {
    const fallback = {
      "text-editor": ["createDocument", "📄"],
      "image-editor": ["createDrawing", "🎨"],
      "video-editor": ["createVideo", "🎬"],
      "film-studio": ["createVideo", "🎬"],
    };
    const labelKeys = { Document: "createDocument", Drawing: "createDrawing", Video: "createVideo" };
    const entries = [];
    const seen = new Set();
    for (const plugin of getSavedPlugins()) {
      const declared = Array.isArray(plugin.manifest.creates) ? plugin.manifest.creates : [];
      const items = declared.length
        ? declared.map((item) => ({
            service: item.service,
            label: labelKeys[item.label] ? t(lang, labelKeys[item.label]) : item.label,
            icon: item.icon || "➕",
          }))
        : (plugin.manifest.services || [])
            .filter((service) => fallback[service])
            .map((service) => ({
              service,
              label: t(lang, fallback[service][0]),
              icon: fallback[service][1],
            }));
      for (const item of items) {
        const key = plugin.manifest.id + ":" + item.service;
        if (!item.service || seen.has(key)) continue;
        seen.add(key);
        entries.push({ plugin, ...item });
      }
    }
    return entries;
  }
  function positionContextMenu(x, y) {
    const rect = contextMenu.getBoundingClientRect();
    contextMenu.style.left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)) + "px";
    contextMenu.style.top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)) + "px";
  }
  function showContextMenu(x, y) {
    contextMenu.textContent = "";
    // Пункт меню появляется только после установки соответствующего плагина:
    // анониму без профиля и плагинов правая кнопка ничего не предлагает.
    const installed = new Set(getSavedPlugins().map((item) => item.manifest.id));
    const entries = [["🛟", "ctxHelp", "modhub.help"], ["🎨", "ctxAppearance", "modhub.appearance"], ["⚙️", "ctxSettings", "modhub.profile"]]
      .filter(([, , id]) => installed.has(id));
    const creators = createEntries();
    if (creators.length) {
      const createItem = document.createElement("button");
      createItem.type = "button";
      createItem.className = "context-item";
      createItem.setAttribute("aria-haspopup", "true");
      createItem.setAttribute("aria-expanded", "false");
      const submenu = document.createElement("div");
      submenu.className = "context-submenu";
      const setOpen = (open) => {
        submenu.classList.toggle("open", open);
        createItem.setAttribute("aria-expanded", String(open));
        createItem.textContent = `➕ ${t(lang, "ctxCreate")} ${open ? "▾" : "▸"}`;
        positionContextMenu(x, y);
      };
      createItem.textContent = `➕ ${t(lang, "ctxCreate")} ▸`;
      createItem.addEventListener("click", () => setOpen(!submenu.classList.contains("open")));
      createItem.addEventListener("mouseenter", () => setOpen(true));
      for (const entry of creators) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "context-item";
        item.textContent = `${entry.icon} ${entry.label}`;
        item.title = pluginName(lang, entry.plugin.manifest);
        item.addEventListener("click", () => {
          contextMenu.classList.add("hidden");
          openPluginWithIntent(entry.plugin, entry.service, { new: true, create: entry.service });
        });
        submenu.appendChild(item);
      }
      contextMenu.append(createItem, submenu);
    }
    // «Обновить» — функция ядра, есть всегда: перерисовывает стол и иконки.
    const refreshItem = document.createElement("button");
    refreshItem.type = "button";
    refreshItem.className = "context-item";
    refreshItem.textContent = `🔄 ${t(lang, "ctxRefresh")}`;
    refreshItem.addEventListener("click", () => {
      contextMenu.classList.add("hidden");
      renderPlugins();
      renderPluginTabs();
    });
    contextMenu.appendChild(refreshItem);
    for (const [icon, key, id] of entries) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "context-item";
      item.textContent = `${icon} ${t(lang, key)}`;
      item.addEventListener("click", () => { contextMenu.classList.add("hidden"); openPluginById(id); });
      contextMenu.appendChild(item);
    }
    contextMenu.classList.remove("hidden");
    positionContextMenu(x, y);
  }
  canvasEl.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    showContextMenu(event.clientX, event.clientY);
  });
  let longPressTimer = null;
  canvasEl.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch") return;
    longPressTimer = setTimeout(() => showContextMenu(event.clientX, event.clientY), 600);
  });
  for (const ev of ["pointerup", "pointercancel", "pointermove"]) {
    canvasEl.addEventListener(ev, () => clearTimeout(longPressTimer));
  }
  document.addEventListener("click", (event) => {
    if (!contextMenu.contains(event.target)) contextMenu.classList.add("hidden");
  });

  // Миграция: поиск стал функцией ядра — установленный плагин Search
  // больше не нужен, его история переезжает в ядро, иконка уходит с холста.
  if (getSavedPlugins().some((item) => item.manifest.id === "modhub.search")) {
    try {
      const oldHistory = JSON.parse(localStorage.getItem("plugin:modhub.search:history") || "null");
      if (Array.isArray(oldHistory) && !localStorage.getItem("modhub_search_history")) {
        localStorage.setItem("modhub_search_history", JSON.stringify(oldHistory.slice(0, 12)));
      }
      const oldEngine = JSON.parse(localStorage.getItem("plugin:modhub.search:engine") || "null");
      if (typeof oldEngine === "string" && !localStorage.getItem("modhub_search_engine")) {
        localStorage.setItem("modhub_search_engine", oldEngine);
      }
    } catch { /* история не критична */ }
    savePlugins(getSavedPlugins().filter((item) => item.manifest.id !== "modhub.search"));
    resetPluginSettings("modhub.search");
  }

  applyLanguage();
  renderCoreRow();
  renderPlugins();
  (function restoreOpenWindows() {
    const saved = readJsonSetting("modhub_open_windows");
    if (!saved || !Array.isArray(saved.ids) || !saved.ids.length) return;
    const installed = new Map(getSavedPlugins().map((item) => [item.manifest.id, item]));
    const ids = saved.ids.filter((id) => installed.has(id) && isDesktopPlugin(installed.get(id)));
    if (!ids.length) { persistOpenWindows(); return; }
    for (const id of ids) openPlugin(installed.get(id));
    const active = ids.includes(saved.active) ? saved.active : ids.at(-1);
    showPluginWindow(active);
    if (saved.home) {
      pluginWindow.classList.add("hidden");
      invoke("switch_tab_webview", { activeLabel: "__none__" }).catch(() => {});
      persistOpenWindows();
    }
  })();
});
