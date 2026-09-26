const { invoke } = window.__TAURI__.core;
const { getCurrentWindow } = window.__TAURI__.window;

const appWindow = getCurrentWindow();

window.addEventListener("DOMContentLoaded", () => {
  const urlForm = document.querySelector("#url-form");
  const urlInput = document.querySelector("#url-input");
  const btnPlugin = document.querySelector("#btn-plugin");
  const btnHome = document.querySelector("#btn-home");
  const pluginsContainer = document.querySelector("#plugins-container");

  // --- Управление кастомным окном ---
  document.getElementById("titlebar-minimize").addEventListener("click", () => {
    appWindow.minimize();
  });

  document.getElementById("titlebar-maximize").addEventListener("click", async () => {
    if (await appWindow.isMaximized()) {
      appWindow.unmaximize();
    } else {
      appWindow.maximize();
    }
  });

  document.getElementById("titlebar-close").addEventListener("click", () => {
    appWindow.close();
  });

  // --- Кнопка "Домой" ---
  btnHome.addEventListener("click", () => {
    window.location.reload();
  });

  // --- Хранилище и запуск плагинов ---
  function getSavedPlugins() {
    return JSON.parse(localStorage.getItem("installed_plugins") || "[]");
  }

  function savePlugins(plugins) {
    localStorage.setItem("installed_plugins", JSON.stringify(plugins));
  }

  function renderPlugins() {
    pluginsContainer.innerHTML = "";
    const plugins = getSavedPlugins();

    plugins.forEach((plugin, index) => {
      const pluginTag = document.createElement("div");
      pluginTag.className = "plugin-tag";

      const runBtn = document.createElement("button");
      runBtn.className = "btn-run-plugin";
      runBtn.textContent = `🧩 ${plugin.name}`;
      runBtn.title = `Запустить "${plugin.name}"`;
      runBtn.onclick = () => {
        invoke("inject_plugin", { scriptCode: plugin.code })
          .catch((err) => alert("Ошибка запуска плагина: " + err));
      };

      const delBtn = document.createElement("button");
      delBtn.className = "btn-del-plugin";
      delBtn.textContent = "✕";
      delBtn.title = "Удалить плагин";
      delBtn.onclick = (e) => {
        e.stopPropagation();
        deletePlugin(index);
      };

      pluginTag.appendChild(runBtn);
      pluginTag.appendChild(delBtn);
      pluginsContainer.appendChild(pluginTag);
    });
  }

  function deletePlugin(index) {
    const plugins = getSavedPlugins();
    plugins.splice(index, 1);
    savePlugins(plugins);
    renderPlugins();
  }

  // --- Переход по URL ---
  urlForm.addEventListener("submit", (e) => {
    e.preventDefault();
    let query = urlInput.value.trim();
    if (!query) return;

    let targetUrl = query;
    if (!query.startsWith("http://") && !query.startsWith("https://")) {
      if (query.includes(".") && !query.includes(" ")) {
        targetUrl = "https://" + query;
      } else {
        targetUrl = "https://www.google.com/search?q=" + encodeURIComponent(query);
      }
    }

    urlInput.value = targetUrl;
    invoke("open_url", { url: targetUrl }).catch((err) => {
      alert("Не удалось открыть страницу: " + err);
    });
  });

  // --- Установка плагина ---
  btnPlugin.addEventListener("click", () => {
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".js";

    fileInput.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        const scriptCode = event.target.result;
        const pluginName = file.name.replace(".js", "");

        const plugins = getSavedPlugins();
        plugins.push({ name: pluginName, code: scriptCode });
        savePlugins(plugins);

        renderPlugins();
        alert(`Плагин "${pluginName}" сохранён!`);
      };
      reader.readAsText(file);
    };

    fileInput.click();
  });

  renderPlugins();
});