use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

pub const MAX_SNAPSHOTS_PER_PROJECT: i64 = 20;

pub struct DbState(pub Mutex<Connection>);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub id: String,
    pub name: String,
    pub schema_version: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotSummary {
    pub id: i64,
    pub project_id: String,
    pub created_at: i64,
}

fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn init_db(path: &Path) -> rusqlite::Result<Connection> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| {
            rusqlite::Error::ToSqlConversionFailure(Box::new(e))
        })?;
    }
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = FULL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            schema_version INTEGER NOT NULL,
            data_json TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS snapshots (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id TEXT NOT NULL,
            data_json TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_snapshots_project_id
            ON snapshots(project_id, id DESC);

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        ",
    )?;
    Ok(conn)
}

pub fn open_app_db(app: &AppHandle) -> Result<DbState, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to locate app data directory: {e}"))?;
    let db_path = data_dir.join("architect-builder.db");
    let conn = init_db(&db_path).map_err(|e| format!("Failed to open database: {e}"))?;
    Ok(DbState(Mutex::new(conn)))
}

fn list_projects_inner(conn: &Connection) -> rusqlite::Result<Vec<ProjectSummary>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, schema_version, updated_at
         FROM projects
         ORDER BY updated_at DESC, name ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(ProjectSummary {
            id: row.get(0)?,
            name: row.get(1)?,
            schema_version: row.get(2)?,
            updated_at: row.get(3)?,
        })
    })?;
    rows.collect()
}

fn load_project_inner(conn: &Connection, id: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT data_json FROM projects WHERE id = ?1",
        params![id],
        |row| row.get(0),
    )
    .optional()
}

fn save_project_inner(
    conn: &mut Connection,
    id: &str,
    name: &str,
    schema_version: i64,
    data_json: &str,
    create_snapshot: bool,
    timestamp_ms: i64,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO projects (id, name, schema_version, data_json, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           schema_version = excluded.schema_version,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at",
        params![id, name, schema_version, data_json, timestamp_ms],
    )?;

    if create_snapshot {
        tx.execute(
            "INSERT INTO snapshots (project_id, data_json, created_at)
             VALUES (?1, ?2, ?3)",
            params![id, data_json, timestamp_ms],
        )?;
        tx.execute(
            "DELETE FROM snapshots
             WHERE project_id = ?1
               AND id NOT IN (
                   SELECT id FROM snapshots
                   WHERE project_id = ?1
                   ORDER BY id DESC
                   LIMIT ?2
               )",
            params![id, MAX_SNAPSHOTS_PER_PROJECT],
        )?;
    }

    tx.commit()
}

fn delete_project_inner(conn: &mut Connection, id: &str) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM projects WHERE id = ?1", params![id])?;
    tx.commit()
}

fn list_snapshots_inner(
    conn: &Connection,
    project_id: &str,
) -> rusqlite::Result<Vec<SnapshotSummary>> {
    let mut stmt = conn.prepare(
        "SELECT id, project_id, created_at
         FROM snapshots
         WHERE project_id = ?1
         ORDER BY id DESC
         LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![project_id, MAX_SNAPSHOTS_PER_PROJECT], |row| {
        Ok(SnapshotSummary {
            id: row.get(0)?,
            project_id: row.get(1)?,
            created_at: row.get(2)?,
        })
    })?;
    rows.collect()
}

fn load_snapshot_inner(conn: &Connection, snapshot_id: i64) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT data_json FROM snapshots WHERE id = ?1",
        params![snapshot_id],
        |row| row.get(0),
    )
    .optional()
}

fn get_setting_inner(conn: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |row| row.get(0),
    )
    .optional()
}

fn set_setting_inner(conn: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value)
         VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

#[tauri::command]
pub fn db_list_projects(state: State<'_, DbState>) -> Result<Vec<ProjectSummary>, String> {
    let conn = state.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    list_projects_inner(&conn).map_err(|e| format!("Failed to list projects: {e}"))
}

#[tauri::command]
pub fn db_load_project(state: State<'_, DbState>, id: String) -> Result<Option<String>, String> {
    let conn = state.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    load_project_inner(&conn, &id).map_err(|e| format!("Failed to load project: {e}"))
}

#[tauri::command]
pub fn db_save_project(
    state: State<'_, DbState>,
    id: String,
    name: String,
    schema_version: i64,
    data_json: String,
    create_snapshot: bool,
) -> Result<(), String> {
    let mut conn = state.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    save_project_inner(
        &mut conn,
        &id,
        &name,
        schema_version,
        &data_json,
        create_snapshot,
        now_epoch_ms(),
    )
    .map_err(|e| format!("Failed to save project: {e}"))
}

#[tauri::command]
pub fn db_delete_project(state: State<'_, DbState>, id: String) -> Result<(), String> {
    let mut conn = state.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    delete_project_inner(&mut conn, &id).map_err(|e| format!("Failed to delete project: {e}"))
}

#[tauri::command]
pub fn db_list_snapshots(
    state: State<'_, DbState>,
    project_id: String,
) -> Result<Vec<SnapshotSummary>, String> {
    let conn = state.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    list_snapshots_inner(&conn, &project_id).map_err(|e| format!("Failed to list snapshots: {e}"))
}

#[tauri::command]
pub fn db_load_snapshot(
    state: State<'_, DbState>,
    snapshot_id: i64,
) -> Result<Option<String>, String> {
    let conn = state.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    load_snapshot_inner(&conn, snapshot_id).map_err(|e| format!("Failed to load snapshot: {e}"))
}

#[tauri::command]
pub fn db_get_setting(state: State<'_, DbState>, key: String) -> Result<Option<String>, String> {
    let conn = state.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    get_setting_inner(&conn, &key).map_err(|e| format!("Failed to read setting: {e}"))
}

#[tauri::command]
pub fn db_set_setting(
    state: State<'_, DbState>,
    key: String,
    value: String,
) -> Result<(), String> {
    let conn = state.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    set_setting_inner(&conn, &key, &value).map_err(|e| format!("Failed to save setting: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_db_path(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "architect_builder_test_{}_{}_{}",
            name,
            std::process::id(),
            now_epoch_ms()
        ));
        dir.join("test.db")
    }

    #[test]
    fn persists_projects_and_settings_across_reopen() {
        let path = temp_db_path("persist");
        {
            let mut conn = init_db(&path).expect("init db");
            save_project_inner(&mut conn, "p1", "House A", 1, r#"{"id":"p1"}"#, true, 100)
                .expect("save p1");
            save_project_inner(&mut conn, "p2", "House B", 1, r#"{"id":"p2"}"#, false, 200)
                .expect("save p2");
            set_setting_inner(&conn, "lastProjectId", "p2").expect("set setting");
        }

        {
            let conn = init_db(&path).expect("reopen db");
            let list = list_projects_inner(&conn).expect("list");
            assert_eq!(list.len(), 2);
            assert_eq!(list[0].id, "p2");
            assert_eq!(list[1].id, "p1");

            assert_eq!(
                load_project_inner(&conn, "p1").expect("load"),
                Some(r#"{"id":"p1"}"#.to_string())
            );
            assert_eq!(
                get_setting_inner(&conn, "lastProjectId").expect("setting"),
                Some("p2".to_string())
            );
        }

        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn caps_snapshots_at_twenty_and_cascades_delete() {
        let path = temp_db_path("snapshots");
        let mut conn = init_db(&path).expect("init db");

        for i in 1..=25 {
            let json = format!(r#"{{"rev":{i}}}"#);
            save_project_inner(&mut conn, "p1", "Cabin", 1, &json, true, i)
                .expect("save snapshot");
        }

        let snaps = list_snapshots_inner(&conn, "p1").expect("list snapshots");
        assert_eq!(snaps.len(), MAX_SNAPSHOTS_PER_PROJECT as usize);
        assert_eq!(snaps[0].created_at, 25);
        assert_eq!(snaps[19].created_at, 6);

        let newest = load_snapshot_inner(&conn, snaps[0].id).expect("load newest");
        assert_eq!(newest, Some(r#"{"rev":25}"#.to_string()));

        delete_project_inner(&mut conn, "p1").expect("delete project");
        let after_delete = list_snapshots_inner(&conn, "p1").expect("list after delete");
        assert!(after_delete.is_empty());

        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }
}
