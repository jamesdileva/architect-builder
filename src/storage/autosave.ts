import type { Project } from "../core";
import type { StorageAdapter } from "./types";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export interface AutosaveOptions {
  /** Debounce delay in ms before writing pending edits. Default: 800 ms. */
  debounceMs?: number;
  /** Minimum interval in ms between automatic snapshots. Default: 30,000 ms. */
  snapshotIntervalMs?: number;
  onStatusChange?: (status: SaveStatus, error?: string) => void;
  now?: () => number;
}

/**
 * Debounced autosave controller that writes projects transactionally via a
 * StorageAdapter and throttles automatic snapshot creation.
 */
export class AutosaveController {
  private readonly adapter: StorageAdapter;
  private readonly debounceMs: number;
  private readonly snapshotIntervalMs: number;
  private readonly onStatusChange:
    | ((status: SaveStatus, error?: string) => void)
    | undefined;
  private readonly now: () => number;

  private timer: ReturnType<typeof setTimeout> | null = null;
  private pendingProject: Project | null = null;
  private lastSnapshotByProject = new Map<string, number>();
  private inFlight: Promise<void> | null = null;

  constructor(adapter: StorageAdapter, options?: AutosaveOptions) {
    this.adapter = adapter;
    this.debounceMs = options?.debounceMs ?? 800;
    this.snapshotIntervalMs = options?.snapshotIntervalMs ?? 30_000;
    this.onStatusChange = options?.onStatusChange;
    this.now = options?.now ?? (() => Date.now());
  }

  schedule(project: Project): void {
    this.pendingProject = project;
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush({ createSnapshot: false });
    }, this.debounceMs);
  }

  async saveNow(
    project: Project,
    options?: { createSnapshot?: boolean },
  ): Promise<boolean> {
    this.pendingProject = project;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    return this.flush({ createSnapshot: options?.createSnapshot ?? true });
  }

  async flush(options?: { createSnapshot?: boolean }): Promise<boolean> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (this.inFlight) {
      await this.inFlight;
    }

    const project = this.pendingProject;
    if (!project) {
      return true;
    }
    this.pendingProject = null;

    const currentTime = this.now();
    const lastSnap = this.lastSnapshotByProject.get(project.id);
    const shouldSnapshot =
      options?.createSnapshot === true ||
      lastSnap === undefined ||
      currentTime - lastSnap >= this.snapshotIntervalMs;

    this.onStatusChange?.("saving");

    let ok = true;
    const writePromise = (async () => {
      try {
        await this.adapter.saveProject(project, {
          createSnapshot: shouldSnapshot,
        });
        if (shouldSnapshot) {
          this.lastSnapshotByProject.set(project.id, currentTime);
        }
        this.onStatusChange?.("saved");
      } catch (err) {
        ok = false;
        // Restore pending project if no newer edit arrived while saving.
        if (!this.pendingProject) {
          this.pendingProject = project;
        }
        const message =
          err instanceof Error ? err.message : "Failed to save project";
        this.onStatusChange?.("error", message);
      }
    })();

    this.inFlight = writePromise;
    await writePromise;
    this.inFlight = null;
    return ok;
  }

  dispose(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
