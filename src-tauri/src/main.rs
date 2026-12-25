#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[cfg(feature = "ui-smoke")]
mod smoke;
mod storage;
mod backup;
mod import_undo;
use std::sync::Mutex;
use storage::{Library, Store};
use tauri::{Manager, State};
type Db<'a> = State<'a, Mutex<Store>>;
#[tauri::command]
fn load(db: Db<'_>) -> Result<Option<Library>, String> {
    db.lock()
        .map_err(|e| e.to_string())?
        .load()
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn save(db: Db<'_>, library: Library) -> Result<i64, String> {
    db.lock()
        .map_err(|e| e.to_string())?
        .save(&library)
        .map_err(|e| e.to_string())
}
mod ai;
mod chatgpt;
mod export;
mod extract;
mod import;
mod runtime;
mod word;
#[tauri::command]
fn ready(window: tauri::WebviewWindow, db: Db<'_>, visible_rows: usize) -> Result<(), String> {
    #[cfg(feature = "ui-smoke")]
    if std::env::var_os("COMPENDIUM_TEST_DIR").is_some() {
        smoke::run(window.clone());
    }
    #[cfg(not(feature = "ui-smoke"))]
    let _ = window;
    let lib = load(db)?.ok_or("Missing library")?;
    eprintln!(
        "Compendium ready: {:?}, rendered rows: {}",
        lib.counts(),
        visible_rows
    );
    Ok(())
}
#[tauri::command]
fn finish(window: tauri::Window) {
    window.destroy().ok();
}
fn main() {
    if let Err(error) = run() {
        #[cfg(all(windows, feature = "portable"))]
        rfd::MessageDialog::new()
            .set_level(rfd::MessageLevel::Error)
            .set_title("Compendium Portable")
            .set_description(format!("Could not start Compendium. Use a writable folder and make sure Microsoft Edge WebView2 Runtime is installed.\n\n{error}"))
            .show();
        eprintln!("Compendium startup failed: {error}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let context = tauri::generate_context!();
    #[cfg(feature = "portable")]
    let (context, portable_store, webview) = {
        let exe = std::env::current_exe()?;
        let data = exe.parent().ok_or("Executable has no parent directory")?.join("data");
        let webview = data.join("webview");
        std::fs::create_dir_all(&webview)?;
        let mut context = context;
        for window in &mut context.config_mut().app.windows {
            window.create = false;
        }
        let store = Store::open(&data.join("library.sqlite3"))?;
        #[cfg(windows)]
        tauri::webview_version()?;
        (context, store, webview)
    };
    tauri::Builder::default().manage(chatgpt::Login::default()).manage(backup::Pending::default()).setup(move |app| {
        #[cfg(feature = "portable")]
        let store = portable_store;
        #[cfg(not(feature = "portable"))]
        let store = {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let store = Store::open(&dir.join("library.sqlite3"))?;
            #[cfg(feature = "ui-smoke")]
            let store = {
                let mut store = store;
                smoke::seed(&mut store, &dir)?;
                store
            };
            store
        };
        app.manage(Mutex::new(store));
        #[cfg(feature = "portable")]
        for window in &app.config().app.windows {
            // The window config only supports profile-relative paths; use the builder for an absolute path.
            tauri::WebviewWindowBuilder::from_config(app, window)?
                .data_directory(webview.clone())
                .build()?;
        }
        Ok(())
    }).on_window_event(|w,event|{if let tauri::WindowEvent::CloseRequested{api,..}=event{let Some(view)=w.get_webview_window("main") else {return}; if view.eval("if(window.flushAndClose)window.flushAndClose();else window.__TAURI_INTERNALS__.invoke('finish')").is_ok(){api.prevent_close();}}}).invoke_handler(tauri::generate_handler![
        load,save,ai::translate,extract::extract_terms,chatgpt::chatgpt_status,chatgpt::chatgpt_connect,chatgpt::chatgpt_cancel,chatgpt::chatgpt_disconnect,export::export_book,import::import_book,backup::backup_create,backup::backup_preview,backup::backup_discard,backup::backup_restore,
        import_undo::load_editor,import_undo::save_editor,import_undo::apply_import,import_undo::preview_import_undo,import_undo::apply_import_undo,
        ready,finish
    ]).run(context)?;
    Ok(())
}
