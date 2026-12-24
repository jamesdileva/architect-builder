import { create } from "zustand";
import {
  CommandHistory,
  createProject,
  type Command,
  type CommandResult,
  type DisplayUnit,
  type Level,
  type Project,
} from "../core";
import {
  createInitialViewport,
  zoomAroundPoint,
  type Viewport,
} from "../editor2d/viewport";

export type EditorTool = "select" | "wall" | "pan";

export type Selection =
  | { kind: "wall"; id: string }
  | { kind: "node"; id: string }
  | null;

let nextEntitySeq = 1;
export function generateId(prefix: string): string {
  const id = `${prefix}-${nextEntitySeq}`;
  nextEntitySeq += 1;
  return id;
}

const initialProject = createProject({
  id: "proj-local",
  name: "Untitled Floor Plan",
  displayUnit: "imperial",
  initialLevelId: "lvl-1",
  initialLevelName: "Level 1",
});

const history = new CommandHistory(initialProject);

export interface EditorState {
  project: Project;
  activeLevelId: string;
  tool: EditorTool;
  selection: Selection;
  viewport: Viewport;
  snapEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  statusMessage: string | null;

  setTool: (tool: EditorTool) => void;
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
}

function syncFromHistory() {
  return {
    project: history.state,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
  };
}

export function getActiveLevel(state: Pick<EditorState, "project" | "activeLevelId">): Level {
  return (
    state.project.levels.find((l) => l.id === state.activeLevelId) ??
    state.project.levels[0]!
  );
}

export const useEditorStore = create<EditorState>((set, get) => ({
  project: history.state,
  activeLevelId: initialProject.levels[0]!.id,
  tool: "wall",
  selection: null,
  viewport: createInitialViewport(1200, 720),
  snapEnabled: true,
  canUndo: false,
  canRedo: false,
  statusMessage: null,

  setTool: (tool) => set({ tool, statusMessage: null }),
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
    } else {
      set({ statusMessage: result.error });
    }
    return result;
  },

  undo: () => {
    if (history.undo()) {
      set({ ...syncFromHistory(), selection: null, statusMessage: null });
    }
  },

  redo: () => {
    if (history.redo()) {
      set({ ...syncFromHistory(), selection: null, statusMessage: null });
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
        : execute({
            type: "deleteNode",
            levelId: activeLevelId,
            nodeId: selection.id,
          });
    if (result.ok) {
      set({ selection: null });
    }
  },
}));
