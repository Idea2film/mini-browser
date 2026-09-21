use tauri::{Manager};

#[tauri::command]
fn open_site(app_handle: tauri::AppHandle, mut url: String) {
    // Если нет http/https, подставляем https://
    if !url.starts_with("http://") && !url.starts_with("https://") {
        url = format!("https://{}", url);
    }

    let parsed_url = match url.parse() {
        Ok(u) => u,
        Err(_) => return,
    };

    // Находим главное окно и загружаем в него внешнюю страницу
    if let Some(main_win) = app_handle.get_webview_window("main") {
        let _ = main_win.navigate(parsed_url);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![open_site])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}