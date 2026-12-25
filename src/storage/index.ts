import { MemoryStorageAdapter } from "./memoryAdapter";
import { SqliteStorageAdapter } from "./sqliteAdapter";
import type { StorageAdapter } from "./types";

function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" && "__TAURI_INTERNALS__" in window
  );
}

export function createStorageAdapter(): StorageAdapter {
  if (isTauriRuntime()) {
    return new SqliteStorageAdapter();
  }
  return new MemoryStorageAdapter();
}

export { AutosaveController, type AutosaveOptions, type SaveStatus } from "./autosave";
export { MemoryStorageAdapter } from "./memoryAdapter";
export { SqliteStorageAdapter } from "./sqliteAdapter";
export {
  MAX_SNAPSHOTS_PER_PROJECT,
  type ProjectSummary,
  type SaveProjectOptions,
  type SnapshotSummary,
  type StorageAdapter,
} from "./types";
export {
  PROJECT_TEMPLATES,
  instantiateTemplate,
  type ProjectTemplate,
} from "./templates";
