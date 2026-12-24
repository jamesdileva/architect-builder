import { useState } from "react";
import {
  formatLength,
  parseLength,
  type DoorSwing,
  type Opening,
} from "../core";
import { getActiveLevel, useEditorStore } from "./store";

function flipInOut(swing: DoorSwing): DoorSwing {
  return swing.startsWith("in")
    ? (swing.replace("in", "out") as DoorSwing)
    : (swing.replace("out", "in") as DoorSwing);
}

function flipLeftRight(swing: DoorSwing): DoorSwing {
  return swing.endsWith("left")
    ? (swing.replace("left", "right") as DoorSwing)
    : (swing.replace("right", "left") as DoorSwing);
}

interface FieldProps {
  label: string;
  valueNm: number;
  displayUnit: "imperial" | "metric";
  onCommit: (nm: number) => void;
}

function LengthField({ label, valueNm, displayUnit, onCommit }: FieldProps) {
  const formatted = formatLength(valueNm, displayUnit);
  const [draft, setDraft] = useState(formatted);
  const [lastFormatted, setLastFormatted] = useState(formatted);
  if (formatted !== lastFormatted) {
    setLastFormatted(formatted);
    setDraft(formatted);
  }

  const commit = () => {
    const parsed = parseLength(draft, displayUnit);
    if (!parsed.ok) {
      setDraft(formatted);
      useEditorStore.getState().setStatusMessage(parsed.error);
      return;
    }
    if (parsed.nm === valueNm) {
      return;
    }
    onCommit(parsed.nm);
  };

  return (
    <label className="inspector-field">
      <span>{label}</span>
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            setDraft(formatted);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </label>
  );
}

export function OpeningInspector() {
  const project = useEditorStore((s) => s.project);
  const activeLevelId = useEditorStore((s) => s.activeLevelId);
  const selection = useEditorStore((s) => s.selection);
  const execute = useEditorStore((s) => s.execute);
  const deleteSelection = useEditorStore((s) => s.deleteSelection);

  if (!selection || selection.kind !== "opening") {
    return null;
  }

  const level = getActiveLevel({ project, activeLevelId });
  const opening: Opening | undefined = level.openings.find(
    (o) => o.id === selection.id,
  );
  if (!opening) {
    return null;
  }

  const update = (
    patch: Partial<Pick<Opening, "offset" | "width" | "height" | "sill" | "swing">>,
  ) => {
    execute({
      type: "updateOpening",
      levelId: level.id,
      openingId: opening.id,
      ...patch,
    });
  };

  const currentSwing: DoorSwing = opening.swing ?? "in-left";

  return (
    <aside className="opening-inspector" aria-label="Opening properties">
      <div className="inspector-header">
        <strong>{opening.type === "door" ? "Door" : "Window"}</strong>
        <button type="button" className="tool-btn" onClick={deleteSelection}>
          Delete
        </button>
      </div>

      <div className="inspector-grid">
        <LengthField
          label="Offset"
          valueNm={opening.offset}
          displayUnit={project.displayUnit}
          onCommit={(offset) => update({ offset })}
        />
        <LengthField
          label="Width"
          valueNm={opening.width}
          displayUnit={project.displayUnit}
          onCommit={(width) => update({ width })}
        />
        <LengthField
          label="Height"
          valueNm={opening.height}
          displayUnit={project.displayUnit}
          onCommit={(height) => update({ height })}
        />
        <LengthField
          label="Sill"
          valueNm={opening.sill}
          displayUnit={project.displayUnit}
          onCommit={(sill) => update({ sill })}
        />
      </div>

      {opening.type === "door" && (
        <div className="inspector-swing">
          <span className="swing-label">Swing: {currentSwing}</span>
          <div className="swing-buttons">
            <button
              type="button"
              className="tool-btn"
              onClick={() => update({ swing: flipInOut(currentSwing) })}
            >
              Flip In/Out
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={() => update({ swing: flipLeftRight(currentSwing) })}
            >
              Flip L/R
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
