import { Suspense, lazy, useEffect, useState } from "react";
import { FloorPlanCanvas } from "../editor2d/FloorPlanCanvas";
import { AboutDialog } from "./AboutDialog";
import { FirstRunHint } from "./FirstRunHint";
import { LevelSwitcher } from "./LevelSwitcher";
import { OpeningInspector } from "./OpeningInspector";
import { ProjectDialog } from "./ProjectDialog";
import { RoomInspector } from "./RoomInspector";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { StairInspector } from "./StairInspector";
import { useEditorStore } from "./store";

const Scene3D = lazy(() => import("../viewer3d/Scene3D"));

export function App() {
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const project = useEditorStore((s) => s.project);
  const tool = useEditorStore((s) => s.tool);
  const viewMode = useEditorStore((s) => s.viewMode);
  const selection = useEditorStore((s) => s.selection);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const statusMessage = useEditorStore((s) => s.statusMessage);
  const saveStatus = useEditorStore((s) => s.saveStatus);
  const saveError = useEditorStore((s) => s.saveError);

  const setTool = useEditorStore((s) => s.setTool);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const setDisplayUnit = useEditorStore((s) => s.setDisplayUnit);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const deleteSelection = useEditorStore((s) => s.deleteSelection);
  const copySelection = useEditorStore((s) => s.copySelection);
  const pasteClipboard = useEditorStore((s) => s.pasteClipboard);
  const resetView = useEditorStore((s) => s.resetView);
  const initializeStorage = useEditorStore((s) => s.initializeStorage);
  const saveNow = useEditorStore((s) => s.saveNow);
  const flushAutosave = useEditorStore((s) => s.flushAutosave);

  useEffect(() => {
    void initializeStorage();

    const onBeforeUnload = () => {
      void flushAutosave();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        void flushAutosave();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [initializeStorage, flushAutosave]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveNow(true);
        return;
      }

      if (projectsOpen || shortcutsOpen || aboutOpen) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (!inInput && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        copySelection();
        return;
      }
      if (!inInput && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        e.preventDefault();
        pasteClipboard();
        return;
      }

      if (inInput) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === "v") {
        setTool("select");
      } else if (key === "w") {
        setTool("wall");
      } else if (key === "d") {
        setTool("door");
      } else if (key === "i") {
        setTool("window");
      } else if (key === "s") {
        setTool("stair");
      } else if (key === "h") {
        setTool("pan");
      } else if (key === "g") {
        toggleSnap();
      } else if (key === "u") {
        setDisplayUnit(
          useEditorStore.getState().project.displayUnit === "imperial"
            ? "metric"
            : "imperial",
        );
      } else if (key === "1") {
        setViewMode("2d");
      } else if (key === "2") {
        setViewMode("split");
      } else if (key === "3") {
        setViewMode("3d");
      } else if (key === "0") {
        resetView(window.innerWidth, window.innerHeight - 44);
      } else if (e.key === "?") {
        setShortcutsOpen((open) => !open);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelection();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    setTool,
    setViewMode,
    toggleSnap,
    setDisplayUnit,
    resetView,
    undo,
    redo,
    deleteSelection,
    copySelection,
    pasteClipboard,
    saveNow,
    projectsOpen,
    shortcutsOpen,
    aboutOpen,
  ]);

  const displayUnit = project.displayUnit;
  const saveLabel =
    saveStatus === "saving"
      ? "Saving…"
      : saveStatus === "error"
        ? "Save error"
        : saveStatus === "saved"
          ? "Saved"
          : "";

  return (
    <div className="app-shell">
      <header className="app-header">
        <span className="app-title">Architect Builder</span>

        <div className="toolbar-group" role="group" aria-label="Project">
          <button
            type="button"
            className="tool-btn"
            onClick={() => setProjectsOpen(true)}
            title="Manage projects, snapshots, and JSON import/export"
          >
            Projects
          </button>
          <span className="project-name" title={project.name}>
            {project.name}
          </span>
        </div>

        <div className="toolbar-group" role="group" aria-label="Tools">
          <button
            type="button"
            className={tool === "select" ? "tool-btn active" : "tool-btn"}
            onClick={() => setTool("select")}
            title="Select and move corners (V)"
          >
            Select
          </button>
          <button
            type="button"
            className={tool === "wall" ? "tool-btn active" : "tool-btn"}
            onClick={() => setTool("wall")}
            title="Draw walls (W)"
          >
            Wall
          </button>
          <button
            type="button"
            className={tool === "door" ? "tool-btn active" : "tool-btn"}
            onClick={() => setTool("door")}
            title="Place door (D)"
          >
            Door
          </button>
          <button
            type="button"
            className={tool === "window" ? "tool-btn active" : "tool-btn"}
            onClick={() => setTool("window")}
            title="Place window (I)"
          >
            Window
          </button>
          <button
            type="button"
            className={tool === "stair" ? "tool-btn active" : "tool-btn"}
            onClick={() => setTool("stair")}
            title="Place stair (S)"
          >
            Stair
          </button>
          <button
            type="button"
            className={tool === "pan" ? "tool-btn active" : "tool-btn"}
            onClick={() => setTool("pan")}
            title="Pan canvas (H)"
          >
            Pan
          </button>
        </div>

        <div className="toolbar-group" role="group" aria-label="Edit">
          <button
            type="button"
            className="tool-btn"
            disabled={!canUndo}
            onClick={undo}
            title="Undo (Ctrl+Z)"
          >
            Undo
          </button>
          <button
            type="button"
            className="tool-btn"
            disabled={!canRedo}
            onClick={redo}
            title="Redo (Ctrl+Y)"
          >
            Redo
          </button>
          <button
            type="button"
            className="tool-btn"
            disabled={!selection}
            onClick={deleteSelection}
            title="Delete selected wall or corner (Del)"
          >
            Delete
          </button>
        </div>

        <div className="toolbar-group" role="group" aria-label="View">
          <button
            type="button"
            className={snapEnabled ? "tool-btn active" : "tool-btn"}
            onClick={toggleSnap}
            title="Toggle snapping (hold Alt to temporarily bypass)"
          >
            Snap
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={() =>
              setDisplayUnit(displayUnit === "imperial" ? "metric" : "imperial")
            }
            title="Switch display units (does not change geometry)"
          >
            {displayUnit === "imperial" ? "ft / in" : "m"}
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={() => resetView(window.innerWidth, window.innerHeight - 44)}
            title="Reset zoom and center view"
          >
            Reset View
          </button>
        </div>

        <div className="toolbar-group" role="group" aria-label="View Mode">
          <button
            type="button"
            className={viewMode === "2d" ? "tool-btn active" : "tool-btn"}
            onClick={() => setViewMode("2d")}
            title="2D floor plan only"
          >
            2D
          </button>
          <button
            type="button"
            className={viewMode === "split" ? "tool-btn active" : "tool-btn"}
            onClick={() => setViewMode("split")}
            title="Side-by-side 2D and 3D view"
          >
            Split
          </button>
          <button
            type="button"
            className={viewMode === "3d" ? "tool-btn active" : "tool-btn"}
            onClick={() => setViewMode("3d")}
            title="3D view only"
          >
            3D
          </button>
        </div>

        <div className="header-right">
          {saveLabel && (
            <span
              className={
                saveStatus === "error" ? "save-pill error" : "save-pill"
              }
              title={saveError ?? "Autosave enabled (Ctrl+S saves a snapshot)"}
            >
              {saveLabel}
            </span>
          )}
          <span
            className="centreline-badge"
            title="All wall lengths and room areas are measured centreline-to-centreline. Not a construction, structural, or permit tool."
          >
            Centreline dims
          </span>
          <button
            type="button"
            className="tool-btn"
            onClick={() => setShortcutsOpen(true)}
            title="Keyboard shortcuts (?)"
          >
            ?
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={() => setAboutOpen(true)}
            title="About Architect Builder & disclaimer"
          >
            About
          </button>
        </div>

        {statusMessage && (
          <span className="status-error" role="status">
            {statusMessage}
          </span>
        )}
      </header>

      <main className={`app-canvas mode-${viewMode}`} aria-label="Floor plan workspace">
        {viewMode !== "3d" && (
          <section className="pane-2d">
            <FloorPlanCanvas />
            <LevelSwitcher />
            <FirstRunHint />
            <OpeningInspector />
            <RoomInspector />
            <StairInspector />
          </section>
        )}
        {viewMode !== "2d" && (
          <section className="pane-3d">
            <Suspense fallback={<div className="viewer3d-loading">Loading 3D view…</div>}>
              <Scene3D />
            </Suspense>
          </section>
        )}
      </main>

      {projectsOpen && <ProjectDialog onClose={() => setProjectsOpen(false)} />}
      {shortcutsOpen && (
        <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />
      )}
      {aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}
    </div>
  );
}
