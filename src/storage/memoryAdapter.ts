import { deserializeProject, serializeProject, type Project } from "../core";
import {
  MAX_SNAPSHOTS_PER_PROJECT,
  type ProjectSummary,
  type SaveProjectOptions,
  type SnapshotSummary,
  type StorageAdapter,
} from "./types";

interface StoredProject {
  id: string;
  name: string;
  schemaVersion: number;
  dataJson: string;
  updatedAt: number;
}

interface StoredSnapshot {
  id: number;
  projectId: string;
  dataJson: string;
  createdAt: number;
}

/**
 * In-memory StorageAdapter used in browser dev mode and unit tests.
 * Serializes and validates on save/load so behavior matches SQLite.
 */
export class MemoryStorageAdapter implements StorageAdapter {
  readonly kind = "memory" as const;

  private projects = new Map<string, StoredProject>();
  private snapshots: StoredSnapshot[] = [];
  private settings = new Map<string, string>();
  private nextSnapshotId = 1;
  private readonly now: () => number;

  constructor(options?: { now?: () => number }) {
    this.now = options?.now ?? (() => Date.now());
  }

  async listProjects(): Promise<ProjectSummary[]> {
    return Array.from(this.projects.values())
      .map((p) => ({
        id: p.id,
        name: p.name,
        schemaVersion: p.schemaVersion,
        updatedAt: p.updatedAt,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
  }

  async loadProject(id: string): Promise<Project | null> {
    const stored = this.projects.get(id);
    if (!stored) {
      return null;
    }
    const parsed = deserializeProject(stored.dataJson);
    if (!parsed.ok) {
      throw new Error(`Invalid stored project "${id}": ${parsed.error}`);
    }
    return parsed.value;
  }

  async saveProject(
    project: Project,
    options?: SaveProjectOptions,
  ): Promise<void> {
    const dataJson = serializeProject(project);
    const timestamp = this.now();
    this.projects.set(project.id, {
      id: project.id,
      name: project.name,
      schemaVersion: project.schemaVersion,
      dataJson,
      updatedAt: timestamp,
    });

    if (options?.createSnapshot) {
      this.snapshots.push({
        id: this.nextSnapshotId++,
        projectId: project.id,
        dataJson,
        createdAt: timestamp,
      });
      const projectSnaps = this.snapshots.filter(
        (s) => s.projectId === project.id,
      );
      if (projectSnaps.length > MAX_SNAPSHOTS_PER_PROJECT) {
        const dropIds = new Set(
          projectSnaps
            .sort((a, b) => b.id - a.id)
            .slice(MAX_SNAPSHOTS_PER_PROJECT)
            .map((s) => s.id),
        );
        this.snapshots = this.snapshots.filter((s) => !dropIds.has(s.id));
      }
    }
  }

  async deleteProject(id: string): Promise<void> {
    this.projects.delete(id);
    this.snapshots = this.snapshots.filter((s) => s.projectId !== id);
  }

  async listSnapshots(projectId: string): Promise<SnapshotSummary[]> {
    return this.snapshots
      .filter((s) => s.projectId === projectId)
      .sort((a, b) => b.id - a.id)
      .slice(0, MAX_SNAPSHOTS_PER_PROJECT)
      .map((s) => ({
        id: s.id,
        projectId: s.projectId,
        createdAt: s.createdAt,
      }));
  }

  async loadSnapshot(snapshotId: number): Promise<Project | null> {
    const stored = this.snapshots.find((s) => s.id === snapshotId);
    if (!stored) {
      return null;
    }
    const parsed = deserializeProject(stored.dataJson);
    if (!parsed.ok) {
      throw new Error(`Invalid snapshot #${snapshotId}: ${parsed.error}`);
    }
    return parsed.value;
  }

  async getSetting(key: string): Promise<string | null> {
    return this.settings.get(key) ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    this.settings.set(key, value);
  }

  /** Test helper to inject raw corrupt JSON directly into storage. */
  __seedRawProject(id: string, dataJson: string): void {
    this.projects.set(id, {
      id,
      name: "Raw",
      schemaVersion: 1,
      dataJson,
      updatedAt: this.now(),
    });
  }
}
