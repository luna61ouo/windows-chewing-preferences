// SPDX-License-Identifier: GPL-3.0-or-later

//! The 同步 page. The work is in `chewing_tip_core::sync`; these commands only pass it on.

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use chewing_tip_core::sync::setup::{Setup, Step};
use chewing_tip_core::sync::{self, Asked, Question, Status, Syncer, Version};
use tauri::State;

/// The set-up in progress, if there is one.
#[derive(Default)]
pub(crate) struct Binding(Mutex<Option<Setup>>);

impl Binding {
    fn get(&self) -> MutexGuard<'_, Option<Setup>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Argument that opens the window on the 同步 page.
const SHOW: &str = "--sync-page";

/// Handles the arguments Windows starts us with to sync; `true`: nothing else to do.
pub(crate) fn ran_in_background() -> bool {
    let settle = match std::env::args().nth(1).as_deref() {
        Some(sync::RUN_NOW) => Duration::ZERO,
        // Several words added one after another are saved one after another.
        Some(sync::RUN_LATER) => Duration::from_secs(5),
        _ => return false,
    };
    if let Ok(syncer) = Syncer::on_this_computer() {
        if syncer.run_quietly(settle) {
            show_question();
        }
        stay_in_background(&syncer);
    }
    true
}

/// In a program of its own: Windows ends the hourly task after a while, window and all.
fn show_question() {
    if let Ok(program) = std::env::current_exe() {
        let _ = std::process::Command::new(program).arg(SHOW).spawn();
    }
}

#[tauri::command]
pub(crate) fn sync_page_first() -> bool {
    // The address comes from the menu of the input method.
    std::env::args().nth(1).is_some_and(|arg| {
        [SHOW, "luna-ime-preferences://sync", "luna-ime-preferences://sync/"].contains(&arg.as_str())
    })
}

fn text(e: impl ToString) -> String {
    e.to_string()
}

fn in_background() -> Result<(), String> {
    sync::run_in_background(true)
        .map_err(|e| format!("已經綁定，但是每小時的自動同步沒有設定成功：{e}"))
}

fn stay_in_background(syncer: &Syncer) {
    if syncer.is_set_up() {
        // Saving something and signing in to Windows still sync without it.
        let _ = sync::keep_running_in_background();
    }
}

#[tauri::command(async)]
pub(crate) fn sync_status() -> Result<Status, String> {
    let syncer = Syncer::on_this_computer()?;
    let status = syncer.status();
    std::thread::spawn(move || stay_in_background(&syncer));
    Ok(status)
}

#[tauri::command(async)]
pub(crate) fn sync_setup_start(binding: State<'_, Binding>) -> Result<Step, String> {
    let setup = Setup::start(&Syncer::on_this_computer()?).map_err(text)?;
    let step = setup.step();
    *binding.get() = Some(setup);
    Ok(step)
}

#[tauri::command(async)]
pub(crate) fn sync_setup_check(binding: State<'_, Binding>) -> Result<Step, String> {
    let mut binding = binding.get();
    let setup = binding.as_mut().ok_or("已經取消綁定")?;
    match setup.check(&Syncer::on_this_computer()?) {
        Ok(Step::Done) => {
            *binding = None;
            in_background()?;
            Ok(Step::Done)
        }
        Ok(step) => Ok(step),
        Err(e) => {
            *binding = None;
            Err(text(e))
        }
    }
}

#[tauri::command(async)]
pub(crate) fn sync_setup_created(binding: State<'_, Binding>) -> Result<Step, String> {
    let mut binding = binding.get();
    let setup = binding.as_mut().ok_or("已經取消綁定")?;
    setup.created();
    Ok(setup.step())
}

#[tauri::command(async)]
pub(crate) fn sync_setup_not_created(binding: State<'_, Binding>) -> Result<Step, String> {
    let mut binding = binding.get();
    let setup = binding.as_mut().ok_or("已經取消綁定")?;
    setup.not_created();
    Ok(setup.step())
}

#[tauri::command(async)]
pub(crate) fn sync_setup_cancel(binding: State<'_, Binding>) {
    *binding.get() = None;
}

/// `upload`: the settings of this computer replace the ones on GitHub.
#[tauri::command(async)]
pub(crate) fn sync_choose_settings(
    binding: State<'_, Binding>,
    upload: bool,
) -> Result<(), String> {
    let mut setup = binding.get().take().ok_or("已經取消綁定")?;
    let bound = setup.finish(&Syncer::on_this_computer()?, upload);
    // Bound even when the first exchange failed; the background tries again.
    if Syncer::on_this_computer()?.is_set_up() {
        in_background()?;
    }
    bound.map_err(text)
}

/// The page the current step is about, or where the data is kept.
#[tauri::command(async)]
pub(crate) fn sync_open_page(binding: State<'_, Binding>, place: bool) -> Result<(), String> {
    let page = match (place, binding.get().as_ref()) {
        (false, Some(setup)) => setup.page(),
        _ => format!(
            "https://github.com/{}",
            Syncer::on_this_computer()?.status().place
        ),
    };
    tauri_plugin_opener::open_url(page, None::<&str>).map_err(text)
}

#[tauri::command(async)]
pub(crate) fn sync_now() -> Result<(), String> {
    Syncer::on_this_computer()?.run(Asked::ByUser).map_err(text)
}

/// `question`: the one the user saw; nothing happens if another has taken its place.
#[tauri::command(async)]
pub(crate) fn sync_answer(question: Question, agree: bool) -> Result<(), String> {
    Syncer::on_this_computer()?
        .answer(&question, agree)
        .map_err(text)
}

#[tauri::command(async)]
pub(crate) fn sync_versions() -> Result<Vec<Version>, String> {
    Syncer::on_this_computer()?.versions().map_err(text)
}

#[tauri::command(async)]
pub(crate) fn sync_restore(id: String) -> Result<(), String> {
    Syncer::on_this_computer()?.restore(&id).map_err(text)
}

#[tauri::command(async)]
pub(crate) fn sync_include_settings(on: bool) -> Result<(), String> {
    let syncer = Syncer::on_this_computer()?;
    syncer.set_include_settings(on).map_err(text)?;
    syncer.run(Asked::Automatically).map_err(text)
}

#[tauri::command(async)]
pub(crate) fn sync_auto_upload(on: bool) -> Result<(), String> {
    let syncer = Syncer::on_this_computer()?;
    syncer.set_auto_upload(on).map_err(text)?;
    syncer.run(Asked::Automatically).map_err(text)
}

#[tauri::command(async)]
pub(crate) fn sync_unbind() -> Result<(), String> {
    Syncer::on_this_computer()?.unbind().map_err(text)?;
    // Without a sign-in the task has nothing to do, so failing to remove it does no harm.
    let _ = sync::run_in_background(false);
    Ok(())
}
