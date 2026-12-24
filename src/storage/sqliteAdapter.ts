import { invoke } from "@tauri-apps/api/core";
import { deserializeProject, serializeProject, type Project } from "../core";
import type {
  ProjectSummary,
  SaveProjectOptions,
  SnapshotSummary,
  StorageAdapter,
} from "./types";

/**
 * SQLite-backed StorageAdapter communicating with Tauri Rust commands.
 */
export class SqliteStorageAdapter implements StorageAdapter {
  readonly kind = "sqlite" as const;

  async listProjects(): Promise<ProjectSummary[]> {
    return invoke<ProjectSummary[]>("db_list_projects");
  }

  async loadProject(id: string): Promise<Project | null> {
    const json = await invoke<string | null>("db_load_project", { id });
    if (json === null) {
      return null;
    }
    const parsed = deserializeProject(json);
    if (!parsed.ok) {
      throw new Error(`Invalid stored project "${id}": ${parsed.error}`);
    }
    return parsed.value;
  }

  async saveProject(
    project: Project,
    options?: SaveProjectOptions,
  ): Promise<void> {
    await invoke<void>("db_save_project", {
      id: project.id,
      name: project.name,
      schemaVersion: project.schemaVersion,
      dataJson: serializeProject(project),
      createSnapshot: options?.createSnapshot ?? false,
    });
  }

  async deleteProject(id: string): Promise<void> {
    await invoke<void>("db_delete_project", { id });
  }

  async listSnapshots(projectId: string): Promise<SnapshotSummary[]> {
    return invoke<SnapshotSummary[]>("db_list_snapshots", { projectId });
  }

  async loadSnapshot(snapshotId: number): Promise<Project | null> {
    const json = await invoke<string | null>("db_load_snapshot", {
      snapshotId,
    });
    if (json === null) {
      return null;
    }
    const parsed = deserializeProject(json);
    if (!parsed.ok) {
      throw new Error(`Invalid snapshot #${snapshotId}: ${parsed.error}`);
    }
    return parsed.value;
  }

  async getSetting(key: string): Promise<string | null> {
    return invoke<string | null>("db_get_setting", { key });
  }

  async setSetting(key: string, value: string): Promise<void> {
    await invoke<void>("db_set_setting", { key, value });
  }
}
