// SPDX-FileCopyrightText: 2025-2026 Chewing Project Authors
//
// SPDX-License-Identifier: GPL-3.0-or-later

use self::config::export_config;
use self::config::import_config;
use self::config::load_config;
use self::config::reset_config;
use self::config::save_config;
use self::fonts::get_system_fonts;
use self::version::chewing_version;
use tauri::Emitter;
use tauri::Manager;
use tauri::menu::{MenuBuilder, SubmenuBuilder};

mod config;
mod fonts;
mod sync;
mod version;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if sync::ran_in_background() {
        return;
    }
    tauri::Builder::default()
        .manage(config::Loaded::default())
        .manage(sync::Binding::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let hide_main = std::env::args().any(|arg| {
                ["/about", "--about", "chewing-preferences://about/", "luna-ime-preferences://about/", "luna-ime-preferences://about"].contains(&arg.as_str())
            });
            let file_menu = SubmenuBuilder::new(app, "檔案")
                .text("reset", "復原初始設定")
                .text("import", "匯入設定檔...")
                .text("export", "匯出設定檔...")
                .build()?;
            let about_menu = SubmenuBuilder::new(app, "關於")
                .text("about", "關於露娜輸入法")
                .build()?;
            let menu = MenuBuilder::new(app)
                .items(&[&file_menu, &about_menu])
                .build()?;
            if let Some(window) = app.get_webview_window("main") {
                if hide_main {
                    window.hide().expect("failed to hide main window");
                    if let Some(about_window) = app.get_webview_window("about") {
                        let _ = about_window.show();
                        let _ = about_window.center();
                    }
                } else {
                    window.show().expect("failed to show main window");
                }
                window.set_menu(menu)?;
                let app = app.handle().clone();
                window.on_menu_event(move |window, event| match event.id().0.as_str() {
                    "about" => {
                        if let Some(about_window) = app.get_webview_window("about") {
                            about_window.show().expect("failed to show about window");
                        }
                    }
                    "reset" => {
                        window
                            .emit("reset", ())
                            .expect("failed to emit reset event");
                    }
                    "export" => {
                        window
                            .emit("export", ())
                            .expect("failed to emit export event");
                    }
                    "import" => {
                        window
                            .emit("import", ())
                            .expect("failed to emit import event");
                    }
                    _ => {}
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            import_config,
            export_config,
            reset_config,
            load_config,
            save_config,
            get_system_fonts,
            chewing_version,
            sync::sync_status,
            sync::sync_setup_start,
            sync::sync_setup_check,
            sync::sync_setup_created,
            sync::sync_setup_not_created,
            sync::sync_setup_cancel,
            sync::sync_choose_settings,
            sync::sync_open_page,
            sync::sync_now,
            sync::sync_page_first,
            sync::sync_answer,
            sync::sync_versions,
            sync::sync_restore,
            sync::sync_include_settings,
            sync::sync_auto_upload,
            sync::sync_unbind,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
