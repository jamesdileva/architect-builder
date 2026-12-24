import { describe, expect, it } from "vitest";
import { createProject } from "../core";
import { MemoryStorageAdapter } from "./memoryAdapter";
import { MAX_SNAPSHOTS_PER_PROJECT } from "./types";

describe("MemoryStorageAdapter", () => {
  it("saves, lists (newest first), loads, and deletes projects", async () => {
    let clock = 1000;
    const adapter = new MemoryStorageAdapter({ now: () => ++clock });

    const p1 = createProject({ id: "p1", name: "Alpha", initialLevelId: "l1" });
    const p2 = createProject({ id: "p2", name: "Beta", initialLevelId: "l2" });

    await adapter.saveProject(p1);
    await adapter.saveProject(p2);

    const list = await adapter.listProjects();
    expect(list.map((p) => p.id)).toEqual(["p2", "p1"]);

    expect(await adapter.loadProject("p1")).toEqual(p1);
    expect(await adapter.loadProject("missing")).toBeNull();

    await adapter.deleteProject("p2");
    expect((await adapter.listProjects()).map((p) => p.id)).toEqual(["p1"]);
  });

  it("caps snapshots at the latest 20 per project and removes them on project delete", async () => {
    let clock = 0;
    const adapter = new MemoryStorageAdapter({ now: () => ++clock });

    for (let i = 1; i <= 25; i++) {
      const p = createProject({
        id: "p1",
        name: `Rev ${i}`,
        initialLevelId: "l1",
      });
      await adapter.saveProject(p, { createSnapshot: true });
    }

    const snaps = await adapter.listSnapshots("p1");
    expect(snaps).toHaveLength(MAX_SNAPSHOTS_PER_PROJECT);
    expect((await adapter.loadSnapshot(snaps[0]!.id))?.name).toBe("Rev 25");
    expect((await adapter.loadSnapshot(snaps[19]!.id))?.name).toBe("Rev 6");

    await adapter.deleteProject("p1");
    expect(await adapter.listSnapshots("p1")).toEqual([]);
  });

  it("stores settings and rejects corrupt stored project JSON", async () => {
    const adapter = new MemoryStorageAdapter();
    expect(await adapter.getSetting("lastProjectId")).toBeNull();
    await adapter.setSetting("lastProjectId", "p1");
    expect(await adapter.getSetting("lastProjectId")).toBe("p1");

    adapter.__seedRawProject("corrupt", "{not valid");
    await expect(adapter.loadProject("corrupt")).rejects.toThrow();
  });
});
