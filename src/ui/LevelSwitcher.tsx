import { useState } from "react";
import { useEditorStore } from "./store";

export function LevelSwitcher() {
  const levels = useEditorStore((s) => s.project.levels);
  const activeLevelId = useEditorStore((s) => s.activeLevelId);
  const setActiveLevel = useEditorStore((s) => s.setActiveLevel);
  const addLevel = useEditorStore((s) => s.addLevel);
  const renameActiveLevel = useEditorStore((s) => s.renameActiveLevel);
  const deleteActiveLevel = useEditorStore((s) => s.deleteActiveLevel);

  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState("");

  const activeLevel =
    levels.find((l) => l.id === activeLevelId) ?? levels[0]!;

  const startRename = () => {
    setNameDraft(activeLevel.name);
    setEditing(true);
  };

  const commitRename = () => {
    const trimmed = nameDraft.trim();
    if (trimmed.length > 0 && trimmed !== activeLevel.name) {
      renameActiveLevel(trimmed);
    }
    setEditing(false);
  };

  return (
    <div className="level-switcher" aria-label="Floor levels">
      <span className="level-label">Level</span>
      {editing ? (
        <form
          className="level-rename-form"
          onSubmit={(e) => {
            e.preventDefault();
            commitRename();
          }}
        >
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitRename}
            autoFocus
            aria-label="Level name"
          />
        </form>
      ) : (
        <select
          value={activeLevel.id}
          onChange={(e) => setActiveLevel(e.target.value)}
          aria-label="Active level"
        >
          {levels.map((lvl) => (
            <option key={lvl.id} value={lvl.id}>
              {lvl.name}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        className="level-btn"
        onClick={() => addLevel()}
        title="Add a new level stacked above the top floor"
      >
        + Level
      </button>
      <button
        type="button"
        className="level-btn"
        onClick={startRename}
        title="Rename current level"
      >
        Rename
      </button>
      <button
        type="button"
        className="level-btn"
        disabled={levels.length <= 1}
        onClick={deleteActiveLevel}
        title="Delete current level"
      >
        Delete
      </button>
    </div>
  );
}
