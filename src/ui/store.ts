import { create } from "zustand";
import {
  CommandHistory,
  createProject,
  deserializeProject,
  serializeProject,
  type Command,
  type CommandResult,
  type DisplayUnit,
  type Level,
  type Project,
} from "../core";
import {
  AutosaveController,
  createStorageAdapter,
  type ProjectSummary,
  type SaveStatus,
  type SnapshotSummary,
} from "../storage";
import {
  createInitialViewport,
  zoomAroundPoint,
  type Viewport,
} from "../editor2d/viewport";

export type EditorTool = "select" | "wall" | "door" | "window" | "pan";
export type ViewMode = "2d" | "split" | "3d";

export type Selection =
  | { kind: "wall"; id: string }
  | { kind: "node"; id: string }
  | { kind: "opening"; id: string }
  | null;

export interface SnapshotInfo extends SnapshotSummary {
  projectName?: string;
  wallCount?: number;
}

const LAST_PROJECT_SETTING_KEY = "lastProjectId";

let fallbackSeq = 1;
export function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  const id = `${prefix}-${Date.now().toString(36)}-${fallbackSeq}`;
  fallbackSeq += 1;
  return id;
}

function makeFreshProject(name = "Untitled Floor Plan", displayUnit: DisplayUnit = "imperial"): Project {
  return createProject({
    id: generateId("proj"),
    name,
    displayUnit,
    initialLevelId: generateId("lvl"),
    initialLevelName: "Level 1",
  });
}

const storage = createStorageAdapter();
let history = new CommandHistory(makeFreshProject());

export interface EditorState {
  project: Project;
  activeLevelId: string;
  tool: EditorTool;
  viewMode: ViewMode;
  selection: Selection;
  viewport: Viewport;
  snapEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  statusMessage: string | null;
  saveStatus: SaveStatus;
  saveError: string | null;
  storageKind: "memory" | "sqlite";
  storageReady: boolean;

  setTool: (tool: EditorTool) => void;
  setViewMode: (mode: ViewMode) => void;
  setSelection: (selection: Selection) => void;
  setViewport: (viewport: Viewport) => void;
  panBy: (dx: number, dy: number) => void;
  zoomAt: (anchorX: number, anchorY: number, factor: number) => void;
  resetView: (width: number, height: number) => void;
  toggleSnap: () => void;
  setDisplayUnit: (unit: DisplayUnit) => void;
  setStatusMessage: (message: string | null) => void;

  execute: (command: Command, label?: string) => CommandResult;
  undo: () => void;
  redo: () => void;
  beginBatch: (label: string) => void;
  commitBatch: () => void;
  cancelBatch: () => void;
  deleteSelection: () => void;

  initializeStorage: () => Promise<void>;
  saveNow: (createSnapshot?: boolean) => Promise<boolean>;
  flushAutosave: () => Promise<boolean>;
  listProjects: () => Promise<ProjectSummary[]>;
  listSnapshots: () => Promise<SnapshotInfo[]>;
  createNewProject: (name?: string) => Promise<void>;
  openProject: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  deleteProjectById: (id: string) => Promise<void>;
  restoreSnapshot: (snapshotId: number) => Promise<{ ok: true } | { ok: false; error: string }>;
  importProjectJson: (json: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  exportActiveProjectJson: () => string;
}

function syncFromHistory() {
  return {
    project: history.state,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
  };
}

export function getActiveLevel(
  state: Pick<EditorState, "project" | "activeLevelId">,
): Level {
  return (
    state.project.levels.find((l) => l.id === state.activeLevelId) ??
    state.project.levels[0]!
  );
}

let autosave: AutosaveController | null = null;
let initialized = false;

function replaceActiveProject(
  nextProject: Project,
  set: (partial: Partial<EditorState>) => void,
) {
  history = new CommandHistory(nextProject);
  set({
    project: history.state,
    activeLevelId: nextProject.levels[0]!.id,
    selection: null,
    canUndo: false,
    canRedo: false,
    statusMessage: null,
  });
}

export const useEditorStore = create<EditorState>((set, get) => {
  autosave = new AutosaveController(storage, {
    onStatusChange: (status, error) => {
      set({ saveStatus: status, saveError: error ?? null });
    },
  });

  return {
    project: history.state,
    activeLevelId: history.state.levels[0]!.id,
    tool: "wall",
    viewMode: "2d",
    selection: null,
    viewport: createInitialViewport(1200, 720),
    snapEnabled: true,
    canUndo: false,
    canRedo: false,
    statusMessage: null,
    saveStatus: "idle",
    saveError: null,
    storageKind: storage.kind,
    storageReady: false,

    setTool: (tool) => set({ tool, statusMessage: null }),
    setViewMode: (viewMode) => set({ viewMode }),
    setSelection: (selection) => set({ selection }),
    setViewport: (viewport) => set({ viewport }),
    panBy: (dx, dy) =>
      set((s) => ({
        viewport: {
          ...s.viewport,
          panX: s.viewport.panX + dx,
          panY: s.viewport.panY + dy,
        },
      })),
    zoomAt: (anchorX, anchorY, factor) =>
      set((s) => ({
        viewport: zoomAroundPoint(s.viewport, anchorX, anchorY, factor),
      })),
    resetView: (width, height) =>
      set({ viewport: createInitialViewport(width, height) }),
    toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
    setDisplayUnit: (unit) => {
      get().execute({ type: "setDisplayUnit", displayUnit: unit });
    },
    setStatusMessage: (statusMessage) => set({ statusMessage }),

    execute: (command, label) => {
      const result = history.execute(command, label);
      if (result.ok) {
        set({ ...syncFromHistory(), statusMessage: null });
        if (!history.isBatching) {
          autosave?.schedule(history.state);
        }
      } else {
        set({ statusMessage: result.error });
      }
      return result;
    },

    undo: () => {
      if (history.undo()) {
        set({ ...syncFromHistory(), selection: null, statusMessage: null });
        autosave?.schedule(history.state);
      }
    },

    redo: () => {
      if (history.redo()) {
        set({ ...syncFromHistory(), selection: null, statusMessage: null });
        autosave?.schedule(history.state);
      }
    },

    beginBatch: (label) => {
      if (!history.isBatching) {
        history.beginBatch(label);
      }
    },

    commitBatch: () => {
      if (history.commitBatch()) {
        set(syncFromHistory());
        autosave?.schedule(history.state);
      }
    },

    cancelBatch: () => {
      if (history.cancelBatch()) {
        set({ ...syncFromHistory(), statusMessage: null });
      }
    },

    deleteSelection: () => {
      const { selection, activeLevelId, execute } = get();
      if (!selection) {
        return;
      }
      const result =
        selection.kind === "wall"
          ? execute({
              type: "deleteWall",
              levelId: activeLevelId,
              wallId: selection.id,
            })
          : selection.kind === "node"
            ? execute({
                type: "deleteNode",
                levelId: activeLevelId,
                nodeId: selection.id,
              })
            : execute({
                type: "deleteOpening",
                levelId: activeLevelId,
                openingId: selection.id,
              });
      if (result.ok) {
        set({ selection: null });
      }
    },

    initializeStorage: async () => {
      if (initialized) {
        return;
      }
      initialized = true;
      try {
        const lastId = await storage.getSetting(LAST_PROJECT_SETTING_KEY);
        if (lastId) {
          const loaded = await storage.loadProject(lastId);
          if (loaded) {
            replaceActiveProject(loaded, set);
            const hasWalls = loaded.levels.some((l) => l.walls.length > 0);
            set({
              storageReady: true,
              saveStatus: "saved",
              saveError: null,
              viewMode: hasWalls ? "split" : "2d",
            });
            return;
          }
        }
        const projects = await storage.listProjects();
        if (projects.length > 0) {
          const first = await storage.loadProject(projects[0]!.id);
          if (first) {
            replaceActiveProject(first, set);
            await storage.setSetting(LAST_PROJECT_SETTING_KEY, first.id);
            const hasWalls = first.levels.some((l) => l.walls.length > 0);
            set({
              storageReady: true,
              saveStatus: "saved",
              saveError: null,
              viewMode: hasWalls ? "split" : "2d",
            });
            return;
          }
        }
        await storage.saveProject(history.state, { createSnapshot: true });
        await storage.setSetting(LAST_PROJECT_SETTING_KEY, history.state.id);
        set({ storageReady: true, saveStatus: "saved", saveError: null });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to initialize storage";
        set({ storageReady: true, saveStatus: "error", saveError: message });
      }
    },

    saveNow: async (createSnapshot = true) => {
      if (!autosave) {
        return false;
      }
      const ok = await autosave.saveNow(history.state, { createSnapshot });
      if (ok) {
        await storage.setSetting(LAST_PROJECT_SETTING_KEY, history.state.id);
      }
      return ok;
    },

    flushAutosave: async () => {
      if (!autosave) {
        return true;
      }
      return autosave.flush();
    },

    listProjects: () => storage.listProjects(),

    listSnapshots: async () => {
      const summaries = await storage.listSnapshots(history.state.id);
      const enriched: SnapshotInfo[] = [];
      for (const s of summaries) {
        try {
          const snap = await storage.loadSnapshot(s.id);
          if (snap) {
            const wallCount = snap.levels.reduce(
              (sum, lvl) => sum + lvl.walls.length,
              0,
            );
            enriched.push({ ...s, projectName: snap.name, wallCount });
            continue;
          }
        } catch {
          // Fallback to base summary if snapshot preview fails.
        }
        enriched.push(s);
      }
      return enriched;
    },

    createNewProject: async (name) => {
      await get().flushAutosave();
      const unit = get().project.displayUnit;
      const fresh = makeFreshProject(name?.trim() || "Untitled Floor Plan", unit);
      replaceActiveProject(fresh, set);
      await autosave?.saveNow(fresh, { createSnapshot: true });
      await storage.setSetting(LAST_PROJECT_SETTING_KEY, fresh.id);
    },

    openProject: async (id) => {
      await get().flushAutosave();
      try {
        const loaded = await storage.loadProject(id);
        if (!loaded) {
          return { ok: false, error: "Project not found" };
        }
        replaceActiveProject(loaded, set);
        await storage.setSetting(LAST_PROJECT_SETTING_KEY, loaded.id);
        set({ saveStatus: "saved", saveError: null });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Failed to open project",
        };
      }
    },

    deleteProjectById: async (id) => {
      const wasActive = id === history.state.id;
      await storage.deleteProject(id);
      if (wasActive) {
        const remaining = await storage.listProjects();
        if (remaining.length > 0) {
          const loaded = await storage.loadProject(remaining[0]!.id);
          if (loaded) {
            replaceActiveProject(loaded, set);
            await storage.setSetting(LAST_PROJECT_SETTING_KEY, loaded.id);
            set({ saveStatus: "saved", saveError: null });
            return;
          }
        }
        const fresh = makeFreshProject("Untitled Floor Plan", get().project.displayUnit);
        replaceActiveProject(fresh, set);
        await autosave?.saveNow(fresh, { createSnapshot: true });
        await storage.setSetting(LAST_PROJECT_SETTING_KEY, fresh.id);
      }
    },

    restoreSnapshot: async (snapshotId) => {
      try {
        const loaded = await storage.loadSnapshot(snapshotId);
        if (!loaded) {
          return { ok: false, error: "Snapshot not found" };
        }
        replaceActiveProject(loaded, set);
        await autosave?.saveNow(loaded, { createSnapshot: false });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Failed to restore snapshot",
        };
      }
    },

    importProjectJson: async (json) => {
      const parsed = deserializeProject(json);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }
      await get().flushAutosave();
      // Never overwrite an existing saved project on import; clone ID if needed.
      const existing = await storage.listProjects();
      const idTaken = existing.some((p) => p.id === parsed.value.id);
      const projectToLoad: Project = idTaken
        ? { ...parsed.value, id: generateId("proj") }
        : parsed.value;
      replaceActiveProject(projectToLoad, set);
      await autosave?.saveNow(projectToLoad, { createSnapshot: true });
      await storage.setSetting(LAST_PROJECT_SETTING_KEY, projectToLoad.id);
      return { ok: true };
    },

    exportActiveProjectJson: () => serializeProject(history.state, true),
  };
});
