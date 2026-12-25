import { useMemo, useState } from "react";
import { detectRooms, formatArea } from "../core";
import { generateId, getActiveLevel, useEditorStore } from "./store";

export function RoomInspector() {
  const project = useEditorStore((s) => s.project);
  const activeLevelId = useEditorStore((s) => s.activeLevelId);
  const selection = useEditorStore((s) => s.selection);
  const execute = useEditorStore((s) => s.execute);

  const level = useMemo(
    () => getActiveLevel({ project, activeLevelId }),
    [project, activeLevelId],
  );
  const rooms = useMemo(() => detectRooms(level), [level]);

  const room =
    selection?.kind === "room"
      ? rooms.find((r) => r.key === selection.key) ?? null
      : null;

  const [draft, setDraft] = useState(room?.meta?.name ?? "");
  const [trackedKey, setTrackedKey] = useState<string | null>(room?.key ?? null);

  if ((room?.key ?? null) !== trackedKey) {
    setTrackedKey(room?.key ?? null);
    setDraft(room?.meta?.name ?? "");
  }

  if (!room) {
    return null;
  }

  const commitName = (nextName: string) => {
    const roomId = room.meta?.id ?? generateId("room");
    execute({
      type: "setRoomName",
      levelId: level.id,
      roomId,
      name: nextName,
      anchorX: room.anchor.x,
      anchorY: room.anchor.y,
    });
  };

  return (
    <aside className="opening-inspector" aria-label="Room properties">
      <div className="inspector-header">
        <strong>Room</strong>
        <span className="list-meta">Centreline area</span>
      </div>

      <form
        className="room-name-form"
        onSubmit={(e) => {
          e.preventDefault();
          commitName(draft);
        }}
      >
        <label className="inspector-field">
          <span>Name</span>
          <input
            type="text"
            value={draft}
            placeholder="e.g. Living Room"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => commitName(draft)}
          />
        </label>
        <button type="submit" className="tool-btn primary">
          Save Name
        </button>
      </form>

      <div className="room-areas">
        <div className="room-area-row">
          <span>Imperial</span>
          <strong>{formatArea(room.areaSqM, "imperial")}</strong>
        </div>
        <div className="room-area-row">
          <span>Metric</span>
          <strong>{formatArea(room.areaSqM, "metric")}</strong>
        </div>
        {room.holes.length > 0 && (
          <div className="list-meta">
            Excludes {room.holes.length} nested{" "}
            {room.holes.length === 1 ? "room" : "rooms"} inside.
          </div>
        )}
      </div>
    </aside>
  );
}
