const { invoke } = window.__TAURI__.core;

window.addEventListener("DOMContentLoaded", () => {
  const urlForm = document.querySelector("#url-form");
  const urlInput = document.querySelector("#url-input");

  urlForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const url = urlInput.value.trim();
    if (url) {
      invoke("open_site", { url });
    }
  });
});