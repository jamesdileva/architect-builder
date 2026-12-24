import type { Project } from "../core";

export const MAX_SNAPSHOTS_PER_PROJECT = 20;

export interface ProjectSummary {
  id: string;
  name: string;
  schemaVersion: number;
  updatedAt: number;
}

export interface SnapshotSummary {
  id: number;
  projectId: string;
  createdAt: number;
}

export interface SaveProjectOptions {
  createSnapshot?: boolean;
}

export interface StorageAdapter {
  readonly kind: "memory" | "sqlite";
  listProjects(): Promise<ProjectSummary[]>;
  loadProject(id: string): Promise<Project | null>;
  saveProject(project: Project, options?: SaveProjectOptions): Promise<void>;
  deleteProject(id: string): Promise<void>;
  listSnapshots(projectId: string): Promise<SnapshotSummary[]>;
  loadSnapshot(snapshotId: number): Promise<Project | null>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
}
