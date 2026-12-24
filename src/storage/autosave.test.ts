import { afterEach, describe, expect, it, vi } from "vitest";
import { createProject } from "../core";
import { AutosaveController, type SaveStatus } from "./autosave";
import { MemoryStorageAdapter } from "./memoryAdapter";

afterEach(() => {
  vi.useRealTimers();
});

describe("AutosaveController", () => {
  it("debounces rapid edits into a single write and creates first snapshot", async () => {
    vi.useFakeTimers();
    const adapter = new MemoryStorageAdapter();
    const saveSpy = vi.spyOn(adapter, "saveProject");
    const statuses: SaveStatus[] = [];

    const controller = new AutosaveController(adapter, {
      debounceMs: 500,
      snapshotIntervalMs: 30_000,
      onStatusChange: (s) => statuses.push(s),
    });

    controller.schedule(createProject({ id: "p1", name: "v1", initialLevelId: "l1" }));
    controller.schedule(createProject({ id: "p1", name: "v2", initialLevelId: "l1" }));
    controller.schedule(createProject({ id: "p1", name: "v3", initialLevelId: "l1" }));

    expect(saveSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);

    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(saveSpy).toHaveBeenCalledWith(
      expect.objectContaining({ name: "v3" }),
      { createSnapshot: true },
    );
    expect(statuses).toEqual(["saving", "saved"]);
    controller.dispose();
  });

  it("throttles automatic snapshots and respects explicit saveNow snapshots", async () => {
    let now = 1_000;
    const adapter = new MemoryStorageAdapter({ now: () => now });
    const saveSpy = vi.spyOn(adapter, "saveProject");

    const controller = new AutosaveController(adapter, {
      debounceMs: 100,
      snapshotIntervalMs: 30_000,
      now: () => now,
    });

    const p1 = createProject({ id: "p1", name: "One", initialLevelId: "l1" });
    await controller.saveNow(p1, { createSnapshot: false });
    expect(saveSpy).toHaveBeenLastCalledWith(p1, { createSnapshot: true });

    // Within throttle window -> no automatic snapshot
    now += 5_000;
    controller.schedule({ ...p1, name: "Two" });
    await controller.flush();
    expect(saveSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: "Two" }),
      { createSnapshot: false },
    );

    // Explicit saveNow forces a snapshot even inside throttle window
    now += 1_000;
    await controller.saveNow({ ...p1, name: "Three" }, { createSnapshot: true });
    expect(saveSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: "Three" }),
      { createSnapshot: true },
    );

    controller.dispose();
  });

  it("reports errors and keeps pending data for retry on flush", async () => {
    const adapter = new MemoryStorageAdapter();
    const statuses: SaveStatus[] = [];
    const saveSpy = vi
      .spyOn(adapter, "saveProject")
      .mockRejectedValueOnce(new Error("disk full"))
      .mockResolvedValueOnce(undefined);

    const controller = new AutosaveController(adapter, {
      onStatusChange: (s) => statuses.push(s),
    });

    const p = createProject({ id: "p1", name: "Retry Me", initialLevelId: "l1" });
    controller.schedule(p);

    expect(await controller.flush()).toBe(false);
    expect(statuses).toEqual(["saving", "error"]);

    expect(await controller.flush()).toBe(true);
    expect(saveSpy).toHaveBeenCalledTimes(2);
    expect(statuses).toEqual(["saving", "error", "saving", "saved"]);
    controller.dispose();
  });
});
