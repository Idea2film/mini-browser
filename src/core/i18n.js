// Язык ядра: нативный английский, ядро лёгкое.
// Остальные 24 языка — языковые пакеты-плагины поверх английского:
// выбрал язык в мастере — пакет встал в фоне первым плагином;
// удалил пакет — всё падает к заводскому английскому.
export const LANGUAGES = [{"code": "en", "name": "English"}, {"code": "es", "name": "Español"}, {"code": "zh", "name": "中文"}, {"code": "hi", "name": "हिन्दी"}, {"code": "ar", "name": "العربية"}, {"code": "fr", "name": "Français"}, {"code": "pt", "name": "Português"}, {"code": "ru", "name": "Русский"}, {"code": "ur", "name": "اردو"}, {"code": "id", "name": "Bahasa Indonesia"}, {"code": "de", "name": "Deutsch"}, {"code": "ja", "name": "日本語"}, {"code": "tr", "name": "Türkçe"}, {"code": "ko", "name": "한국어"}, {"code": "vi", "name": "Tiếng Việt"}, {"code": "it", "name": "Italiano"}, {"code": "fa", "name": "فارسی"}, {"code": "pl", "name": "Polski"}, {"code": "uk", "name": "Українська"}, {"code": "nl", "name": "Nederlands"}, {"code": "th", "name": "ไทย"}, {"code": "bn", "name": "বাংলা"}, {"code": "he", "name": "עברית"}, {"code": "sw", "name": "Kiswahili"}, {"code": "ms", "name": "Bahasa Melayu"}];

const STRINGS = {
  en: {
    ctxHelp: "Help: about the core and shortcuts",
    ctxAppearance: "Appearance and desktop background",
    ctxSettings: "Settings",
    catGames: "Games",
    catPrograms: "Programs",
    catDrivers: "Drivers",
    catEmpty: "Nothing in this category yet.",
    language: "Language",
    coreDesc: "The ModHub core: a white canvas and a docking place for modules. It updates like plugins do — manually, with signature verification.",
    checkUpdate: "Check for updates",
    downloadApp: "Download the app",
    wizardIntro: "A white canvas and modules. The core only finds, verifies and installs plugins — everything else is up to you.",
    wizardGuarantee: "Guarantee — signed catalog plugins are tested, contain no malware, and bugs will be fixed. Local unsigned installation is at your own risk.",
    wizardStart: "Start — the blue plus installs plugins, the red cross closes ModHub, the home icon returns to the canvas.",
    wizardRemove: "Removal — remove a plugin and its settings return to factory defaults. Remove all and you are back to the white canvas.",
    wizardFinish: "Start with the white canvas",
    installTitle: "Install a plugin",
    installNote: "From the ModHub catalog — under our guarantee: tested, no malware, bugs fixed. Locally — at your own risk.",
    catalog: "ModHub catalog",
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
    leave: "Leave: close ModHub",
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
