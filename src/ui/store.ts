import { create } from "zustand";
import {
  CommandHistory,
  NM_PER_CM,
  NM_PER_FOOT,
  createProject,
  deserializeProject,
  serializeProject,
  type Command,
  type CommandResult,
  type DisplayUnit,
  type Level,
  type Node,
  type Opening,
  type Project,
  type Wall,
} from "../core";
import {
  AutosaveController,
  createStorageAdapter,
  instantiateTemplate,
  type ProjectSummary,
  type SaveStatus,
  type SnapshotSummary,
} from "../storage";
import {
  createInitialViewport,
  zoomAroundPoint,
  type Viewport,
} from "../editor2d/viewport";

export type EditorTool = "select" | "wall" | "door" | "window" | "stair" | "pan";
export type ViewMode = "2d" | "split" | "3d";

export type Selection =
  | { kind: "wall"; id: string }
  | { kind: "node"; id: string }
  | { kind: "opening"; id: string }
  | { kind: "room"; key: string }
  | { kind: "stair"; id: string }
  | null;

interface ClipboardPayload {
  nodes: Node[];
  walls: Wall[];
  openings: Opening[];
  pasteCount: number;
}

export interface SnapshotInfo extends SnapshotSummary {
  projectName?: string;
  wallCount?: number;
}

const LAST_PROJECT_SETTING_KEY = "lastProjectId";
const FIRST_RUN_DISMISSED_KEY = "firstRunDismissed";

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
  hasClipboard: boolean;
  statusMessage: string | null;
  saveStatus: SaveStatus;
  saveError: string | null;
  storageKind: "memory" | "sqlite";
  storageReady: boolean;
  firstRunDismissed: boolean;

  setTool: (tool: EditorTool) => void;
  setViewMode: (mode: ViewMode) => void;
  setActiveLevel: (levelId: string) => void;
  addLevel: (name?: string) => void;
  renameActiveLevel: (name: string) => void;
  deleteActiveLevel: () => void;
  dismissFirstRun: () => Promise<void>;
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
  copySelection: () => void;
  pasteClipboard: () => void;

  initializeStorage: () => Promise<void>;
  saveNow: (createSnapshot?: boolean) => Promise<boolean>;
  flushAutosave: () => Promise<boolean>;
  listProjects: () => Promise<ProjectSummary[]>;
  listSnapshots: () => Promise<SnapshotInfo[]>;
  createNewProject: (name?: string) => Promise<void>;
  createProjectFromTemplate: (templateId: string) => Promise<void>;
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
let clipboard: ClipboardPayload | null = null;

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
    hasClipboard: false,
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
    hasClipboard: false,
    statusMessage: null,
    saveStatus: "idle",
    saveError: null,
    storageKind: storage.kind,
    storageReady: false,
    firstRunDismissed: false,

    setTool: (tool) => set({ tool, statusMessage: null }),
    setViewMode: (viewMode) => set({ viewMode }),
    setActiveLevel: (levelId) =>
      set((s) =>
        s.project.levels.some((l) => l.id === levelId)
          ? { activeLevelId: levelId, selection: null, statusMessage: null }
          : s,
      ),
    addLevel: (name) => {
      const levels = history.state.levels;
      const top = levels[levels.length - 1]!;
      const id = generateId("lvl");
      const res = get().execute({
        type: "addLevel",
        id,
        name: name?.trim() || `Level ${levels.length + 1}`,
        elevation: top.elevation + top.height,
        height: top.height,
      });
      if (res.ok) {
        set({ activeLevelId: id, selection: null });
      }
    },
    renameActiveLevel: (name) => {
      get().execute({
        type: "renameLevel",
        levelId: get().activeLevelId,
        name,
      });
    },
    deleteActiveLevel: () => {
      const currentId = get().activeLevelId;
      const res = get().execute({ type: "deleteLevel", levelId: currentId });
      if (res.ok) {
        set({
          activeLevelId: history.state.levels[0]!.id,
          selection: null,
        });
      }
    },
    dismissFirstRun: async () => {
      set({ firstRunDismissed: true });
      try {
        await storage.setSetting(FIRST_RUN_DISMISSED_KEY, "1");
      } catch {
        // Non-fatal UI preference.
      }
    },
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
      if (!selection || selection.kind === "room") {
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
            : selection.kind === "opening"
              ? execute({
                  type: "deleteOpening",
                  levelId: activeLevelId,
                  openingId: selection.id,
                })
              : execute({
                  type: "deleteStair",
                  levelId: activeLevelId,
                  stairId: selection.id,
                });
      if (result.ok) {
        set({ selection: null });
      }
    },

    copySelection: () => {
      const { selection, project, activeLevelId } = get();
      if (!selection || selection.kind !== "wall") {
        set({ statusMessage: "Select a wall to copy (Ctrl+C)" });
        return;
      }
      const level = getActiveLevel({ project, activeLevelId });
      const wall = level.walls.find((w) => w.id === selection.id);
      if (!wall) {
        return;
      }
      const start = level.nodes.find((n) => n.id === wall.startNodeId);
      const end = level.nodes.find((n) => n.id === wall.endNodeId);
      if (!start || !end) {
        return;
      }
      const openings = level.openings
        .filter((o) => o.wallId === wall.id)
        .map((o) => ({ ...o }));
      clipboard = {
        nodes: [{ ...start }, { ...end }],
        walls: [{ ...wall }],
        openings,
        pasteCount: 0,
      };
      set({ hasClipboard: true, statusMessage: "Copied wall" });
    },

    pasteClipboard: () => {
      if (!clipboard) {
        return;
      }
      const { project, activeLevelId, execute } = get();
      clipboard.pasteCount += 1;
      const step =
        project.displayUnit === "imperial" ? NM_PER_FOOT : 50 * NM_PER_CM;
      const offset = step * clipboard.pasteCount;

      const nodeIdMap = new Map<string, string>();
      const newNodes: Node[] = clipboard.nodes.map((n) => {
        const newId = generateId("n");
        nodeIdMap.set(n.id, newId);
        return { id: newId, x: n.x + offset, y: n.y + offset };
      });

      const wallIdMap = new Map<string, string>();
      const newWalls: Wall[] = clipboard.walls.map((w) => {
        const newId = generateId("w");
        wallIdMap.set(w.id, newId);
        return {
          ...w,
          id: newId,
          startNodeId: nodeIdMap.get(w.startNodeId)!,
          endNodeId: nodeIdMap.get(w.endNodeId)!,
        };
      });

      const newOpenings: Opening[] = clipboard.openings.map((o) => ({
        ...o,
        id: generateId(o.type === "door" ? "door" : "win"),
        wallId: wallIdMap.get(o.wallId)!,
      }));

      const res = execute({
        type: "pasteSubgraph",
        levelId: activeLevelId,
        nodes: newNodes,
        walls: newWalls,
        openings: newOpenings,
      });
      if (res.ok && newWalls[0]) {
        set({ selection: { kind: "wall", id: newWalls[0].id } });
      }
    },

    initializeStorage: async () => {
      if (initialized) {
        return;
      }
      initialized = true;
      try {
        const dismissed = await storage.getSetting(FIRST_RUN_DISMISSED_KEY);
        const firstRunDismissed = dismissed === "1";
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
              firstRunDismissed,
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
              firstRunDismissed,
              viewMode: hasWalls ? "split" : "2d",
            });
            return;
          }
        }
        await storage.saveProject(history.state, { createSnapshot: true });
        await storage.setSetting(LAST_PROJECT_SETTING_KEY, history.state.id);
        set({
          storageReady: true,
          saveStatus: "saved",
          saveError: null,
          firstRunDismissed,
        });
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
      set({ viewMode: "2d" });
      await autosave?.saveNow(fresh, { createSnapshot: true });
      await storage.setSetting(LAST_PROJECT_SETTING_KEY, fresh.id);
    },

    createProjectFromTemplate: async (templateId) => {
      await get().flushAutosave();
      const fresh = instantiateTemplate(templateId, generateId);
      replaceActiveProject(fresh, set);
      set({ viewMode: "split" });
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
