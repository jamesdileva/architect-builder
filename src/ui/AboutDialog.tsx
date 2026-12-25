import { useEffect } from "react";

interface AboutDialogProps {
  onClose: () => void;
}

export function AboutDialog({ onClose }: AboutDialogProps) {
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
      aria-label="About Architect Builder"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-card about-card">
        <div className="modal-header">
          <div>
            <h2>Architect Builder</h2>
            <span className="modal-subtitle">Version 1.0.0 · Local Windows Desktop</span>
          </div>
          <button type="button" className="tool-btn" onClick={onClose}>
            Close
          </button>
        </div>

        <p className="about-text">
          Draw a floor plan in 2D and explore it live in 3D. Runs completely
          offline with local SQLite storage — no accounts, no telemetry, and no
          network calls.
        </p>

        <div className="about-disclaimer">
          <strong>Disclaimer:</strong> Architect Builder is{" "}
          <strong>not</strong> a construction, structural, or permit tool. All
          dimensions and room areas are centreline-based planning estimates for
          visualization only.
        </div>
      </div>
    </div>
  );
}
