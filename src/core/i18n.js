// Язык ядра: нативный английский, ядро лёгкое.
// Остальные 24 языка — языковые пакеты-плагины поверх английского:
// выбрал язык в мастере — пакет встал в фоне первым плагином;
// удалил пакет — всё падает к заводскому английскому.
export const LANGUAGES = [{"code": "en", "name": "English"}, {"code": "es", "name": "Español"}, {"code": "zh", "name": "中文"}, {"code": "hi", "name": "हिन्दी"}, {"code": "ar", "name": "العربية"}, {"code": "fr", "name": "Français"}, {"code": "pt", "name": "Português"}, {"code": "ru", "name": "Русский"}, {"code": "ur", "name": "اردو"}, {"code": "id", "name": "Bahasa Indonesia"}, {"code": "de", "name": "Deutsch"}, {"code": "ja", "name": "日本語"}, {"code": "tr", "name": "Türkçe"}, {"code": "ko", "name": "한국어"}, {"code": "vi", "name": "Tiếng Việt"}, {"code": "it", "name": "Italiano"}, {"code": "fa", "name": "فارسی"}, {"code": "pl", "name": "Polski"}, {"code": "uk", "name": "Українська"}, {"code": "nl", "name": "Nederlands"}, {"code": "th", "name": "ไทย"}, {"code": "bn", "name": "বাংলা"}, {"code": "he", "name": "עברית"}, {"code": "sw", "name": "Kiswahili"}, {"code": "ms", "name": "Bahasa Melayu"}];

const STRINGS = {
  en: {
    ctxHelp: "Help: about the core and shortcuts",
    desktop: "Desktop",
    ctxAppearance: "Appearance and desktop background",
    ctxSettings: "Settings",
    ctxRefresh: "Refresh",
    ctxCreate: "Create…",
    createDocument: "Document",
    createDrawing: "Drawing",
    createVideo: "Video",
    catGames: "Games",
    catPrograms: "Programs",
    catDrivers: "Drivers",
    catEmpty: "Nothing in this category yet.",
    language: "Language",
    coreDesc: "The Modhub core: a white canvas and a docking place for modules. It updates like plugins do — manually, with signature verification.",
    checkUpdate: "Check for updates",
    downloadApp: "Download the app",
    wizardTitle: "Installing Modhub",
    wizardIntro: "With Modhub you can create a virtual film studio or an art workshop. Instead of one program, modules give you as many tools as you need. Do you agree to begin?",
    wizardGuarantee: "Guarantee — signed catalog plugins are tested, contain no malware, and bugs will be fixed. Local unsigned installation is at your own risk.",
    wizardStart: "Start — the blue plus installs plugins, the red cross closes Modhub, the home icon returns to the canvas.",
    wizardRemove: "Removal — remove a plugin and its settings return to factory defaults. Remove all and you are back to the white canvas.",
    wizardFinish: "Start with the white canvas",
    installTitle: "Install a plugin",
    installNote: "From the Modhub catalog — under our guarantee: tested, no malware, bugs fixed. Locally — at your own risk.",
    catalog: "Modhub catalog",
    local: "Local",
    chooseFile: "Choose a plugin file…",
    localNote: "The core marks signed plugins ✅. Unsigned installation is at the user's own risk.",
    install: "Install",
    update: "Update",
    remove: "Remove",
    updated: "updated",
    signed: "✅",
    unsigned: "unsigned",
    installed: "installed",
    catalogUnavailable: "Catalog unavailable.",
    start: "Start: install a plugin",
    search: "Search: an address or a query",
    searchTitle: "Search",
    searchPlaceholder: "Address or search query…",
    searchGo: "Search",
    searchHint: "An address opens as a page, a query goes to the chosen search engine. History stays only with you.",
    searchOpened: "Opened: ",
    leave: "Leave: close Modhub",
    close: "Close",
    home: "Home: the white canvas",
    pluginTabs: "Plugin tabs",
    closePluginWindow: "Close the plugin window",
    closeTab: "Close tab",
    updateTitle: "Core update",
    updateCurrent: "Current version: {version}. Updates are checked only manually, by your button.",
    updateManifestAddress: "Update manifest address",
    updateCheck: "Check",
    updateDownload: "Download update",
    updateEnterAddress: "Enter the update manifest address. The core makes no silent checks.",
    updateChecking: "Checking the signed manifest…",
    updateUpToDate: "Your core is up to date: {version}. Manifest signed ✅",
    updateAvailable: "Core available: {version}. {notes} Signed ✅. Download starts only by your button.",
    updateFailed: "Could not check for updates: {error}",
    couldNotClose: "Could not close Modhub: {error}",
    couldNotLangPack: "Could not install the language pack: {error}",
    langPackDesc: "Language pack: {name}. Remove it and Modhub returns to native English.",
    langPackInstalled: "Language pack installed. Remove this plugin and Modhub returns to native English.",
    removePluginConfirm: "Remove plugin “{name}”?",
    missingDeps: "Missing dependencies: {list}. Install them first.",
    pluginInstalled: "Plugin “{name}” installed.",
    installConfirm: "Install “{name}” v{version}?",
    signedLine: "✅ Signed by Modhub: tested, no malware, bugs will be fixed.",
    invalidLine: "⛔ Signature does not match: the plugin was changed after signing or signed with another key.",
    unsignedLine: "⚠️ No Modhub signature: install at your own risk.",
    requestsAccess: "Requests access:",
    legacyPlugin: "“{name}” is an old plugin with no passport and no signature.",
    installAtRisk: "Install at your own risk. Continue?",
    couldNotInstall: "Could not install the plugin:\n{error}",
    couldNotInstallCatalog: "Could not install the plugin from the catalog:\n{error}",
  },
};

let activePack = null;
export function setLanguagePack(pack) {
  activePack = pack && pack.strings ? pack : null;
}
export function getLanguagePack() { return activePack; }

export function detectLanguage() {
  const saved = localStorage.getItem("modhub_language");
  if (saved && LANGUAGES.some((item) => item.code === saved)) return saved;
  return "en";
}

export function setLanguage(lang) {
  if (LANGUAGES.some((item) => item.code === lang)) localStorage.setItem("modhub_language", lang);
}

export function fill(template, values = {}) {
  return Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value ?? "")), template);
}
export function t(lang, key) {
  if (lang !== "en" && activePack?.code === lang && activePack.strings[key]) return activePack.strings[key];
  return STRINGS.en[key] || key;
}

const PLUGIN_NAMES_EN = {
  "modhub.search": "Search",
  "modhub.profile": "Profile",
  "modhub.tabs": "Tabs",
  "modhub.appearance": "Appearance",
  "modhub.basket": "Smart Basket",
  "modhub.help": "Help & Support",
  "modhub.lines": "Lines",
  "modhub.stronghold": "Neiu Stronghold",
  "modhub.lotus": "Lotus",
  "modhub.messenger": "Messenger",
};

export function pluginName(lang, entry) {
  if (lang !== "en" && activePack?.code === lang && activePack.pluginNames?.[entry.id]) return activePack.pluginNames[entry.id];
  if (lang === "en") return entry.name_i18n?.en || PLUGIN_NAMES_EN[entry.id] || entry.name;
  return entry.name_i18n?.[lang] || entry.name;
}

export function pluginDescription(lang, entry) {
  if (lang === "en") return entry.description_i18n?.en || entry.description;
  return entry.description_i18n?.[lang] || entry.description_i18n?.en || entry.description;
}
