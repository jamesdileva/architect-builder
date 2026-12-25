import { useCallback, useEffect, useRef, useState } from "react";
import { PROJECT_TEMPLATES } from "../storage";
import { useEditorStore, type SnapshotInfo } from "./store";

interface ProjectDialogProps {
  onClose: () => void;
}

function formatTimestamp(ms: number): string {
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return String(ms);
  }
}

export function ProjectDialog({ onClose }: ProjectDialogProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeProject = useEditorStore((s) => s.project);
  const storageKind = useEditorStore((s) => s.storageKind);
  const execute = useEditorStore((s) => s.execute);
  const saveNow = useEditorStore((s) => s.saveNow);
  const listProjects = useEditorStore((s) => s.listProjects);
  const listSnapshots = useEditorStore((s) => s.listSnapshots);
  const createNewProject = useEditorStore((s) => s.createNewProject);
  const createProjectFromTemplate = useEditorStore(
    (s) => s.createProjectFromTemplate,
  );
  const openProject = useEditorStore((s) => s.openProject);
  const deleteProjectById = useEditorStore((s) => s.deleteProjectById);
  const restoreSnapshot = useEditorStore((s) => s.restoreSnapshot);
  const importProjectJson = useEditorStore((s) => s.importProjectJson);
  const exportActiveProjectJson = useEditorStore(
    (s) => s.exportActiveProjectJson,
  );

  const [projects, setProjects] = useState<
    Array<{ id: string; name: string; schemaVersion: number; updatedAt: number }>
  >([]);
  const [snapshots, setSnapshots] = useState<SnapshotInfo[]>([]);
  const [renameDraft, setRenameDraft] = useState(activeProject.name);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(
    null,
  );

  const refresh = useCallback(async () => {
    const [projList, snapList] = await Promise.all([
      listProjects(),
      listSnapshots(),
    ]);
    setProjects(projList);
    setSnapshots(snapList);
  }, [listProjects, listSnapshots]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([listProjects(), listSnapshots()]).then(
      ([projList, snapList]) => {
        if (!cancelled) {
          setProjects(projList);
          setSnapshots(snapList);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [listProjects, listSnapshots, activeProject.id]);

  // Keep renameDraft in sync when switching projects without an effect.
  const [trackedProjectId, setTrackedProjectId] = useState(activeProject.id);
  if (trackedProjectId !== activeProject.id) {
    setTrackedProjectId(activeProject.id);
    setRenameDraft(activeProject.name);
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = execute({ type: "renameProject", name: renameDraft });
    if (!res.ok) {
      setMessage({ kind: "error", text: res.error });
      return;
    }
    await saveNow(false);
    setMessage({ kind: "ok", text: "Project renamed" });
    await refresh();
  };

  const handleExport = () => {
    const json = exportActiveProjectJson();
    const safeName =
      activeProject.name
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, "-")
        .replace(/^-+|-+$/g, "") || "floor-plan";
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeName}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setMessage({ kind: "ok", text: `Exported ${safeName}.json` });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) {
      return;
    }
    const text = await file.text();
    const res = await importProjectJson(text);
    if (!res.ok) {
      setMessage({ kind: "error", text: `Import failed: ${res.error}` });
      return;
    }
    setMessage({ kind: "ok", text: `Imported ${file.name}` });
    await refresh();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Projects and snapshots"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2>Projects</h2>
            <span className="modal-subtitle">
              Storage:{" "}
              {storageKind === "sqlite"
                ? "Local SQLite (offline)"
                : "In-memory (browser dev mode)"}
            </span>
          </div>
          <button type="button" className="tool-btn" onClick={onClose}>
            Close
          </button>
        </div>

        {message && (
          <div
            className={
              message.kind === "error"
                ? "modal-banner error"
                : "modal-banner ok"
            }
          >
            {message.text}
          </div>
        )}

        <section className="modal-section">
          <h3>Active Project</h3>
          <form className="rename-row" onSubmit={(e) => void handleRenameSubmit(e)}>
            <input
              type="text"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              aria-label="Project name"
            />
            <button type="submit" className="tool-btn">
              Rename
            </button>
            <button
              type="button"
              className="tool-btn primary"
              onClick={async () => {
                // Apply any pending rename draft before capturing the snapshot.
                const trimmedDraft = renameDraft.trim();
                if (trimmedDraft.length > 0 && trimmedDraft !== activeProject.name) {
                  const res = execute({
                    type: "renameProject",
                    name: trimmedDraft,
                  });
                  if (!res.ok) {
                    setMessage({ kind: "error", text: res.error });
                    return;
                  }
                }
                const ok = await saveNow(true);
                setMessage(
                  ok
                    ? { kind: "ok", text: "Saved snapshot" }
                    : { kind: "error", text: "Save failed" },
                );
                await refresh();
              }}
            >
              Save Snapshot
            </button>
          </form>

          <div className="action-row">
            <button
              type="button"
              className="tool-btn"
              onClick={async () => {
                await createNewProject("Untitled Floor Plan");
                setMessage({ kind: "ok", text: "Created new project" });
                await refresh();
              }}
            >
              New Project
            </button>
            {PROJECT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className="tool-btn"
                title={tpl.description}
                onClick={async () => {
                  await createProjectFromTemplate(tpl.id);
                  setMessage({ kind: "ok", text: `Created from ${tpl.name}` });
                  await refresh();
                }}
              >
                + {tpl.name}
              </button>
            ))}
            <button type="button" className="tool-btn" onClick={handleExport}>
              Export JSON
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              Import JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => void handleImportFile(e)}
            />
          </div>
        </section>

        <section className="modal-section">
          <h3>Saved Projects ({projects.length})</h3>
          <div className="modal-list">
            {projects.length === 0 ? (
              <div className="modal-empty">No saved projects yet.</div>
            ) : (
              projects.map((p) => {
                const isCurrent = p.id === activeProject.id;
                const confirming = confirmDeleteId === p.id;
                return (
                  <div
                    key={p.id}
                    className={isCurrent ? "list-row current" : "list-row"}
                  >
                    <div className="list-row-info">
                      <strong>
                        {p.name}
                        {isCurrent && <span className="pill">Current</span>}
                      </strong>
                      <span className="list-meta">
                        Updated {formatTimestamp(p.updatedAt)}
                      </span>
                    </div>
                    <div className="list-row-actions">
                      {!isCurrent && (
                        <button
                          type="button"
                          className="tool-btn"
                          onClick={async () => {
                            const res = await openProject(p.id);
                            if (!res.ok) {
                              setMessage({ kind: "error", text: res.error });
                              return;
                            }
                            setMessage({ kind: "ok", text: `Opened ${p.name}` });
                            await refresh();
                          }}
                        >
                          Open
                        </button>
                      )}
                      {confirming ? (
                        <>
                          <button
                            type="button"
                            className="tool-btn danger"
                            onClick={async () => {
                              await deleteProjectById(p.id);
                              setConfirmDeleteId(null);
                              setMessage({ kind: "ok", text: `Deleted ${p.name}` });
                              await refresh();
                            }}
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            className="tool-btn"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="tool-btn"
                          onClick={() => setConfirmDeleteId(p.id)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section className="modal-section">
          <h3>Snapshots ({snapshots.length}/20)</h3>
          <div className="modal-list snapshots-list">
            {snapshots.length === 0 ? (
              <div className="modal-empty">No snapshots saved for this project.</div>
            ) : (
              snapshots.map((s) => (
                <div key={s.id} className="list-row">
                  <div className="list-row-info">
                    <span>
                      Snapshot #{s.id}
                      {s.projectName ? ` · ${s.projectName}` : ""}
                      {s.wallCount !== undefined
                        ? ` (${s.wallCount} ${s.wallCount === 1 ? "wall" : "walls"})`
                        : ""}
                    </span>
                    <span className="list-meta">
                      {formatTimestamp(s.createdAt)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="tool-btn"
                    onClick={async () => {
                      const res = await restoreSnapshot(s.id);
                      if (!res.ok) {
                        setMessage({ kind: "error", text: res.error });
                        return;
                      }
                      setMessage({
                        kind: "ok",
                        text: `Restored snapshot #${s.id}`,
                      });
                      await refresh();
                    }}
                  >
                    Restore
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
