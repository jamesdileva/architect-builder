import { useEffect } from "react";

interface ShortcutsDialogProps {
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string; description: string }> = [
  { keys: "V", description: "Select tool (wall, corner, opening, room)" },
  { keys: "W", description: "Draw wall tool" },
  { keys: "D", description: "Place door tool" },
  { keys: "I", description: "Place window tool" },
  { keys: "S", description: "Place stair tool" },
  { keys: "H / Space+Drag", description: "Pan 2D canvas" },
  { keys: "Alt (hold)", description: "Bypass snapping temporarily" },
  { keys: "G", description: "Toggle snap on/off" },
  { keys: "U", description: "Toggle ft/in and metric units" },
  { keys: "1 / 2 / 3", description: "Switch 2D / Split / 3D view" },
  { keys: "0", description: "Reset 2D zoom and center" },
  { keys: "Type length + Enter", description: "Place exact wall length" },
  { keys: "Ctrl+C / Ctrl+V", description: "Copy / paste selected wall" },
  { keys: "Ctrl+Z / Ctrl+Y", description: "Undo / redo" },
  { keys: "Ctrl+S", description: "Save snapshot now" },
  { keys: "Del / Backspace", description: "Delete selected item" },
  { keys: "Esc", description: "Cancel chain / drag / dialog" },
  { keys: "?", description: "Toggle this shortcuts panel" },
];

export function ShortcutsDialog({ onClose }: ShortcutsDialogProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-card shortcuts-card">
        <div className="modal-header">
          <h2>Keyboard Shortcuts</h2>
          <button type="button" className="tool-btn" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="shortcuts-list">
          {SHORTCUTS.map((s) => (
            <div key={s.keys} className="shortcut-row">
              <kbd>{s.keys}</kbd>
              <span>{s.description}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
