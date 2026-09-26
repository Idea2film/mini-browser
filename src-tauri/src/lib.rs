use tauri::{AppHandle, Manager, Url};

#[tauri::command]
async fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        let parsed_url = Url::parse(&url).map_err(|e| e.to_string())?;
        window.navigate(parsed_url).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn inject_plugin(app: AppHandle, script_code: String) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window.eval(&script_code).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![open_url, inject_plugin])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}