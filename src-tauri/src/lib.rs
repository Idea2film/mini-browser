use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{Manager, WindowEvent};

static TAB_COUNTER: AtomicUsize = AtomicUsize::new(0);

#[tauri::command]
async fn open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("Главное окно не найдено")?;
    let parsed_url = tauri::Url::parse(&url).map_err(|e| e.to_string())?;
    window.navigate(parsed_url).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn inject_plugin(app: tauri::AppHandle, script_code: String, label: Option<String>) -> Result<(), String> {
    let target = label.as_deref().unwrap_or("main");
    let window = app.get_webview_window(target).ok_or("Вкладка не найдена")?;
    window.eval(&script_code).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn start_drag(window: tauri::Window) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())?;
    Ok(())
}

// Создание дочернего окна строго в Физических Координатах родителя
#[tauri::command]
async fn create_tab_webview(app: tauri::AppHandle, url: String) -> Result<String, String> {
    let main_win = app.get_webview_window("main").ok_or("Главное окно не найдено")?;
    let parsed_url = tauri::Url::parse(&url).map_err(|e| e.to_string())?;

    let tab_id = TAB_COUNTER.fetch_add(1, Ordering::SeqCst);
    let tab_label = format!("tab-win-{}", tab_id);

    // Скрываем все предыдущие вкладки
    for (label, win) in app.webview_windows() {
        if label.starts_with("tab-win-") {
            let _ = win.hide();
        }
    }

    let pos = main_win.outer_position().map_err(|e| e.to_string())?;
    let size = main_win.inner_size().map_err(|e| e.to_string())?;
    let scale_factor = main_win.scale_factor().map_err(|e| e.to_string())?;

    // Смещение на 112px: заголовок + панель + вкладки рабочей области с учетом DPI масштабирования
    let top_offset = (112.0 * scale_factor) as i32;
    let target_x = pos.x;
    let target_y = pos.y + top_offset;
    let target_w = size.width;
    let target_h = size.height.saturating_sub(top_offset as u32).max(100);

    // Создаём окно напрямую с физическими размерами PhysicalSize/PhysicalPosition
    tauri::WebviewWindowBuilder::new(&app, &tab_label, tauri::WebviewUrl::External(parsed_url))
        .parent(&main_win)
        .map_err(|e| e.to_string())?
        .decorations(false)
        .position(target_x as f64, target_y as f64)
        .inner_size(target_w as f64, target_h as f64)
        .build()
        .map_err(|e| e.to_string())?;

    // Принудительно задаем точный Physical размер для исключения погрешностей масштабирования
    if let Some(created_win) = app.get_webview_window(&tab_label) {
        let _ = created_win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(target_x, target_y)));
        let _ = created_win.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(target_w, target_h)));
    }

    Ok(tab_label)
}

// Переключение вкладок
#[tauri::command]
async fn switch_tab_webview(app: tauri::AppHandle, active_label: String) -> Result<(), String> {
    for (label, win) in app.webview_windows() {
        if label.starts_with("tab-win-") {
            if label == active_label {
                let _ = win.show();
                let _ = win.set_focus();
            } else {
                let _ = win.hide();
            }
        }
    }
    Ok(())
}

// Закрытие конкретной вкладки
#[tauri::command]
async fn close_tab_webview(app: tauri::AppHandle, label: String) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.close();
    }
    Ok(())
}

// Закрытие всех вкладок
#[tauri::command]
async fn close_all_tabs(app: tauri::AppHandle) -> Result<(), String> {
    for (label, win) in app.webview_windows() {
        if label.starts_with("tab-win-") {
            let _ = win.close();
        }
    }
    Ok(())
}

// Функция мгновенной синхронизации размеров и координат всех дочерних окон
fn sync_tabs(app: &tauri::AppHandle) {
    if let Some(main_win) = app.get_webview_window("main") {
        if let (Ok(pos), Ok(size), Ok(scale_factor)) = (
            main_win.outer_position(),
            main_win.inner_size(),
            main_win.scale_factor(),
        ) {
            let top_offset = (112.0 * scale_factor) as i32;
            let target_x = pos.x;
            let target_y = pos.y + top_offset;
            let target_w = size.width;
            let target_h = size.height.saturating_sub(top_offset as u32);

            for (label, win) in app.webview_windows() {
                if label.starts_with("tab-win-") {
                    let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
                        target_x,
                        target_y,
                    )));
                    let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
                        target_w,
                        target_h,
                    )));
                }
            }
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .on_window_event(|window, event| {
            if window.label() == "main" {
                match event {
                    WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                        sync_tabs(window.app_handle());
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_url,
            inject_plugin,
            start_drag,
            create_tab_webview,
            switch_tab_webview,
            close_tab_webview,
            close_all_tabs
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}