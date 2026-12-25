import { useEditorStore } from "./store";

export function FirstRunHint() {
  const project = useEditorStore((s) => s.project);
  const storageReady = useEditorStore((s) => s.storageReady);
  const firstRunDismissed = useEditorStore((s) => s.firstRunDismissed);
  const dismissFirstRun = useEditorStore((s) => s.dismissFirstRun);
  const createProjectFromTemplate = useEditorStore(
    (s) => s.createProjectFromTemplate,
  );

  const hasWalls = project.levels.some((l) => l.walls.length > 0);
  if (!storageReady || firstRunDismissed || hasWalls) {
    return null;
  }

  return (
    <aside className="first-run-hint" aria-label="Quick start guide">
      <div className="first-run-header">
        <strong>Build your first room in 30 seconds</strong>
        <button
          type="button"
          className="level-btn"
          onClick={() => void dismissFirstRun()}
          aria-label="Dismiss quick start hint"
        >
          Got it
        </button>
      </div>
      <ol>
        <li>
          Click on the canvas to start a wall, aim, type{" "}
          <code>12&apos;</code> and press <strong>Enter</strong> (repeat to close
          the room).
        </li>
        <li>
          Press <strong>D</strong> to place a door, or <strong>I</strong> for a
          window.
        </li>
        <li>
          Press <strong>2</strong> (or click <strong>Split</strong>) to see it
          live in 3D.
        </li>
      </ol>
      <div className="first-run-actions">
        <button
          type="button"
          className="tool-btn"
          onClick={() => void createProjectFromTemplate("one-story-cottage")}
        >
          Try 1-Story Cottage
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={() => void createProjectFromTemplate("two-story-home")}
        >
          Try 2-Story Home
        </button>
      </div>
    </aside>
  );
}
