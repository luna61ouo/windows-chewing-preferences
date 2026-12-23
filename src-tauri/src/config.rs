// SPDX-FileCopyrightText: 2025-2026 Chewing Project Authors
//
// SPDX-License-Identifier: GPL-3.0-or-later

use std::fs;
use std::sync::{Mutex, PoisonError};

use chewing::SearchPath;
use chewing_tip_core::config::{ChewingTsfConfig, Config};
use chewing_tip_core::sync::saved_something;
use scoped_error::{Error, ErrorExt, expect_error};
use tauri::State;

#[tauri::command]
pub(crate) fn import_config(path: String) -> Result<Config, String> {
    fn inner(path: &str) -> Result<Config, Error> {
        expect_error("無法讀取設定檔", || {
            let content = fs::read_to_string(path)?;
            let cfg: Config = toml::from_str(&content)?;
            Ok(cfg)
        })
    }
    inner(&path).map_err(|e| e.report().to_string())
}

#[tauri::command]
pub(crate) fn export_config(path: String, config: Config) -> Result<(), String> {
    fn inner(path: &str, config: &Config) -> Result<(), Error> {
        expect_error("無法匯出設定檔", || {
            let content = toml::to_string_pretty(config)?;
            fs::write(path, &content)?;
            Ok(())
        })
    }
    inner(&path, &config).map_err(|e| e.report().to_string())
}

#[tauri::command]
pub(crate) fn reset_config() -> Result<Config, String> {
    fn inner() -> Result<Config, Error> {
        expect_error("無法讀取設定檔", || {
            let mut cfg = Config::default();
            let sp = SearchPath::from_env();
            if let Some(path) = sp.find_file("symbols.dat") {
                cfg.symbols_dat = fs::read_to_string(path)?.into();
            }

            if let Some(path) = sp.find_file("swkb.dat") {
                cfg.swkb_dat = fs::read_to_string(path)?.into();
            }

            Ok(cfg)
        })
    }

    inner().map_err(|e| e.report().to_string())
}

/// What the window was given. Syncing may change the files while the window is open, so
/// saving only writes what the user changed in the window since then.
#[derive(Default)]
pub(crate) struct Loaded(Mutex<Config>);

fn read_config() -> Result<Config, Error> {
    expect_error("無法讀取設定檔", || {
        let mut cfg = Config::from_file()?;
        let sp = SearchPath::from_env();

        if let Some(path) = sp.find_file("symbols.dat") {
            cfg.symbols_dat = fs::read_to_string(path)?.into();
        }

        if let Some(path) = sp.find_file("swkb.dat") {
            cfg.swkb_dat = fs::read_to_string(path)?.into();
        }

        Ok(cfg)
    })
}

#[tauri::command]
pub(crate) fn load_config(loaded: State<'_, Loaded>) -> Result<Config, String> {
    let read = || read_config().map_err(|e| e.report().to_string());
    *loaded.0.lock().unwrap_or_else(PoisonError::into_inner) = read()?;
    read()
}

/// `window` where the user changed something since `loaded`, `file` everywhere else.
fn changed_in_window(
    window: &ChewingTsfConfig,
    loaded: &ChewingTsfConfig,
    file: &ChewingTsfConfig,
) -> Result<ChewingTsfConfig, Error> {
    expect_error("無法比對設定", || {
        let loaded = toml::Table::try_from(loaded)?;
        let mut result = toml::Table::try_from(file)?;
        for (key, value) in toml::Table::try_from(window)? {
            if loaded.get(&key) != Some(&value) {
                result.insert(key, value);
            }
        }
        Ok(result.try_into()?)
    })
}

/// Returns what is in the files now, for the window to show.
#[tauri::command]
pub fn save_config(mut config: Config, loaded: State<'_, Loaded>) -> Result<Config, String> {
    fn inner(config: &mut Config, loaded: &Config) -> Result<(), Error> {
        expect_error("無法儲存設定", || {
            if let Ok(file) = Config::from_file() {
                config.chewing_tsf = changed_in_window(
                    &config.chewing_tsf,
                    &loaded.chewing_tsf,
                    &file.chewing_tsf,
                )?;
            }
            config.save_file()?;

            let sp = SearchPath::from_env();
            let user_datadir = sp
                .user_datadir()
                .ok_or_else(|| Error::new("無法開啟使用者檔案夾"))?;

            if config.symbols_dat != loaded.symbols_dat {
                fs::create_dir_all(&user_datadir)?;
                fs::write(user_datadir.join("symbols.dat"), &config.symbols_dat)?;
            }
            if config.swkb_dat != loaded.swkb_dat {
                fs::create_dir_all(&user_datadir)?;
                fs::write(user_datadir.join("swkb.dat"), &config.swkb_dat)?;
            }

            Ok(())
        })
    }

    let mut loaded = loaded.0.lock().unwrap_or_else(PoisonError::into_inner);
    inner(&mut config, &loaded).map_err(|e| e.report().to_string())?;
    saved_something();
    let read = || read_config().map_err(|e| e.report().to_string());
    *loaded = read()?;
    read()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saving_keeps_what_sync_changed_meanwhile() {
        let default = ChewingTsfConfig::default;
        let window = ChewingTsfConfig { cand_per_page: 5, ..default() };
        let file = ChewingTsfConfig { cand_per_page: 7, beep_on_error: true, ..default() };
        let saved = changed_in_window(&window, &default(), &file).unwrap();
        assert_eq!(saved, ChewingTsfConfig { cand_per_page: 5, beep_on_error: true, ..default() });
    }
}
