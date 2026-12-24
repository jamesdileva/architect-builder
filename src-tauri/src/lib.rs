mod db;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let state = db::open_app_db(app.handle())?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::db_list_projects,
            db::db_load_project,
            db::db_save_project,
            db::db_delete_project,
            db::db_list_snapshots,
            db::db_load_snapshot,
            db::db_get_setting,
            db::db_set_setting,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Architect Builder");
}
