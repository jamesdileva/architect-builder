import { useState } from "react";
import {
  computeStairMetrics,
  formatLength,
  parseLength,
  type Stair,
  type StairKind,
  type StairTurn,
} from "../core";
import { getActiveLevel, useEditorStore } from "./store";

interface LengthFieldProps {
  label: string;
  valueNm: number;
  displayUnit: "imperial" | "metric";
  onCommit: (nm: number) => void;
}

function StairLengthField({
  label,
  valueNm,
  displayUnit,
  onCommit,
}: LengthFieldProps) {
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

export function StairInspector() {
  const project = useEditorStore((s) => s.project);
  const activeLevelId = useEditorStore((s) => s.activeLevelId);
  const selection = useEditorStore((s) => s.selection);
  const execute = useEditorStore((s) => s.execute);
  const deleteSelection = useEditorStore((s) => s.deleteSelection);

  if (!selection || selection.kind !== "stair") {
    return null;
  }

  const level = getActiveLevel({ project, activeLevelId });
  const stair: Stair | undefined = level.stairs.find(
    (s) => s.id === selection.id,
  );
  if (!stair) {
    return null;
  }

  const metrics = computeStairMetrics(stair);
  const displayUnit = project.displayUnit;

  const update = (patch: {
    kind?: StairKind;
    turn?: StairTurn;
    rotationDeg?: number;
    width?: number;
    totalRise?: number;
    riserCount?: number;
    treadRun?: number;
    firstFlightRisers?: number | null;
    targetLevelId?: string | null;
  }) => {
    execute({
      type: "updateStair",
      levelId: level.id,
      stairId: stair.id,
      ...patch,
    });
  };

  const upperLevels = project.levels.filter((l) => l.id !== level.id);
  const riserInches = metrics.riserHeightNm / 25_400_000;
  const runInches = metrics.treadRunNm / 25_400_000;
  const comfortNote =
    riserInches > 8 || runInches < 9
      ? "Note: steep rise or narrow tread (typical comfort: ≤8\" rise, ≥9\" run)."
      : null;

  return (
    <aside className="opening-inspector stair-inspector" aria-label="Stair properties">
      <div className="inspector-header">
        <strong>Stair</strong>
        <button type="button" className="tool-btn" onClick={deleteSelection}>
          Delete
        </button>
      </div>

      <div className="stair-kind-row" role="group" aria-label="Stair shape">
        {(["straight", "l", "u"] as const).map((k) => (
          <button
            key={k}
            type="button"
            className={stair.kind === k ? "tool-btn active" : "tool-btn"}
            onClick={() => update({ kind: k })}
          >
            {k === "straight" ? "Straight" : k.toUpperCase()}
          </button>
        ))}
      </div>

      {stair.kind !== "straight" && (
        <div className="stair-kind-row" role="group" aria-label="Turn direction">
          <button
            type="button"
            className={stair.turn === "left" ? "tool-btn active" : "tool-btn"}
            onClick={() => update({ turn: "left" })}
          >
            Turn Left
          </button>
          <button
            type="button"
            className={stair.turn === "right" ? "tool-btn active" : "tool-btn"}
            onClick={() => update({ turn: "right" })}
          >
            Turn Right
          </button>
        </div>
      )}

      <div className="inspector-grid">
        <StairLengthField
          label="Width"
          valueNm={stair.width}
          displayUnit={displayUnit}
          onCommit={(width) => update({ width })}
        />
        <StairLengthField
          label="Total Rise"
          valueNm={stair.totalRise}
          displayUnit={displayUnit}
          onCommit={(totalRise) => update({ totalRise })}
        />
        <label className="inspector-field">
          <span>Risers</span>
          <input
            type="number"
            min={2}
            max={40}
            value={stair.riserCount}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isInteger(n) && n >= 2) {
                update({ riserCount: n });
              }
            }}
          />
        </label>
        <StairLengthField
          label="Tread Run"
          valueNm={stair.treadRun}
          displayUnit={displayUnit}
          onCommit={(treadRun) => update({ treadRun })}
        />
      </div>

      {stair.kind !== "straight" && (
        <label className="inspector-field">
          <span>Flight 1 Risers (1–{stair.riserCount - 1})</span>
          <input
            type="number"
            min={1}
            max={stair.riserCount - 1}
            value={metrics.firstFlightRisers}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isInteger(n) && n >= 1 && n < stair.riserCount) {
                update({ firstFlightRisers: n });
              }
            }}
          />
        </label>
      )}

      <div className="stair-rotate-row">
        <span className="list-meta">Angle: {Math.round(stair.rotationDeg)}°</span>
        <button
          type="button"
          className="tool-btn"
          onClick={() => update({ rotationDeg: stair.rotationDeg + 90 })}
        >
          Rotate 90°
        </button>
      </div>

      {upperLevels.length > 0 && (
        <label className="inspector-field">
          <span>Upper Level (cut-out)</span>
          <select
            value={stair.targetLevelId ?? ""}
            onChange={(e) =>
              update({ targetLevelId: e.target.value || null })
            }
          >
            <option value="">None</option>
            {upperLevels.map((lvl) => (
              <option key={lvl.id} value={lvl.id}>
                {lvl.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="room-areas">
        <div className="room-area-row">
          <span>Rise / step</span>
          <strong>{formatLength(metrics.riserHeightNm, displayUnit)}</strong>
        </div>
        <div className="room-area-row">
          <span>Total run</span>
          <strong>{formatLength(metrics.totalRunNm, displayUnit)}</strong>
        </div>
        {comfortNote && <div className="stair-note">{comfortNote}</div>}
      </div>
    </aside>
  );
}
