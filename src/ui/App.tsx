import { useEffect } from "react";
import { FloorPlanCanvas } from "../editor2d/FloorPlanCanvas";
import { useEditorStore } from "./store";

export function App() {
  const project = useEditorStore((s) => s.project);
  const tool = useEditorStore((s) => s.tool);
  const selection = useEditorStore((s) => s.selection);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const statusMessage = useEditorStore((s) => s.statusMessage);

  const setTool = useEditorStore((s) => s.setTool);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const setDisplayUnit = useEditorStore((s) => s.setDisplayUnit);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const deleteSelection = useEditorStore((s) => s.deleteSelection);
  const resetView = useEditorStore((s) => s.resetView);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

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

      if (inInput) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === "v") {
        setTool("select");
      } else if (key === "w") {
        setTool("wall");
      } else if (key === "h") {
        setTool("pan");
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelection();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setTool, undo, redo, deleteSelection]);

  const displayUnit = project.displayUnit;

  return (
    <div className="app-shell">
      <header className="app-header">
        <span className="app-title">Architect Builder</span>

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

        <span
          className="centreline-badge"
          title="All wall lengths are measured centreline-to-centreline. Not a construction, structural, or permit tool."
        >
          Centreline dims
        </span>

        {statusMessage && (
          <span className="status-error" role="status">
            {statusMessage}
          </span>
        )}
      </header>

      <main className="app-canvas" aria-label="Floor plan canvas">
        <FloorPlanCanvas />
      </main>
    </div>
  );
}
