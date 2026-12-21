// Язык ядра: определяется по устройству, меняется вручную, хранится локально.
// Словарь ядра маленький; описания плагинов переводят сами плагины/каталог.
const STRINGS = {
  ru: {
    installTitle: "Установить плагин",
    installNote: "Из каталога ModHub — под нашу гарантию: протестировано, вирусов нет, баги исправим. Локально — на твой риск.",
    catalog: "Каталог ModHub",
    local: "Локально",
    chooseFile: "Выбрать файл плагина…",
    localNote: "Подписанный плагин ядро отметит ✅. Без подписи установка возможна только на риск пользователя.",
    install: "Установить",
    update: "Обновить",
    remove: "Удалить",
    updated: "обновлён",
    signed: "✅ подписан ModHub",
    unsigned: "без подписи",
    installed: "установлен",
    catalogUnavailable: "Каталог недоступен.",
    start: "Начать: установить плагин",
    leave: "Уйти: закрыть ModHub",
  },
  en: {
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
    signed: "✅ signed by ModHub",
    unsigned: "unsigned",
    installed: "installed",
    catalogUnavailable: "Catalog unavailable.",
    start: "Start: install a plugin",
    leave: "Leave: close ModHub",
  },
  he: {
    installTitle: "התקנת תוסף",
    installNote: "מהקטלוג של ModHub — באחריותנו: נבדק, בלי תוכנות זדוניות, באגים יתוקנו. מקומית — על אחריותך.",
    catalog: "קטלוג ModHub",
    local: "מקומי",
    chooseFile: "בחירת קובץ תוסף…",
    localNote: "הגרעין מסמן תוספים חתומים ✅. התקנה בלי חתימה היא על אחריות המשתמש.",
    install: "התקנה",
    update: "עדכון",
    remove: "הסרה",
    updated: "עודכן",
    signed: "✅ חתום ModHub",
    unsigned: "בלי חתימה",
    installed: "מותקן",
    catalogUnavailable: "הקטלוג לא זמין.",
    start: "התחלה: התקנת תוסף",
    leave: "יציאה: סגירת ModHub",
  },
};

const PLUGIN_DESCRIPTIONS = {
  "modhub.search": {
    en: "Opens pages and searches the web in its own plugin window.",
    he: "פותח דפים ומחפש באינטרנט בחלון התוסף שלו.",
  },
  "modhub.profile": {
    en: "Export and import your ModHub profile: plugins, versions and permissions in one JSON.",
    he: "ייצוא וייבוא של פרופיל ModHub: תוספים, גרסאות והרשאות בקובץ JSON אחד.",
  },
  "modhub.tabs": {
    en: "Plugin windows as tabs: switching does not stop other plugins.",
    he: "חלונות תוספים ככרטיסיות: מעבר ביניהם לא עוצר תוספים אחרים.",
  },
  "modhub.appearance": {
    en: "Themes and white-canvas styling to the user's taste.",
    he: "ערכות נושא ועיצוב הקנבס הלבן לפי טעם המשתמש.",
  },
};

export function detectLanguage() {
  const saved = localStorage.getItem("modhub_language");
  if (saved && STRINGS[saved]) return saved;
  const device = (navigator.language || "ru").slice(0, 2).toLowerCase();
  return STRINGS[device] ? device : "en";
}

export function setLanguage(lang) {
  if (STRINGS[lang]) localStorage.setItem("modhub_language", lang);
}

export function t(lang, key) {
  return STRINGS[lang]?.[key] || STRINGS.ru[key] || key;
}

const PLUGIN_NAMES = {
  "modhub.search": { en: "Search", he: "חיפוש" },
  "modhub.profile": { en: "Profile", he: "פרופיל" },
  "modhub.tabs": { en: "Tabs", he: "כרטיסיות" },
  "modhub.appearance": { en: "Appearance", he: "מראה" },
};

export function pluginName(lang, entry) {
  return entry.name_i18n?.[lang] || PLUGIN_NAMES[entry.id]?.[lang] || entry.name;
}

export function pluginDescription(lang, entry) {
  return entry.description_i18n?.[lang] || PLUGIN_DESCRIPTIONS[entry.id]?.[lang] || entry.description;
}
