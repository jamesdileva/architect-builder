import { describe, expect, it } from "vitest";
import { CommandHistory, applyCommand } from "./commands";
import { DEFAULT_WALL_THICKNESS_NM, createProject, wallLengthNm } from "./model";
import { NM_PER_FOOT, NM_PER_INCH, NM_PER_METER } from "./units";
import { parseLength } from "./units";

function makeBaseProject() {
  return createProject({
    id: "proj-1",
    name: "Test House",
    displayUnit: "imperial",
    initialLevelId: "lvl-1",
  });
}

describe("project and level commands", () => {
  it("renames project and toggles display unit without altering geometry", () => {
    const history = new CommandHistory(makeBaseProject());

    expect(
      history.execute({
        type: "addNode",
        levelId: "lvl-1",
        id: "n1",
        x: 0,
        y: 0,
      }).ok,
    ).toBe(true);
    expect(
      history.execute({
        type: "addNode",
        levelId: "lvl-1",
        id: "n2",
        x: 12 * NM_PER_FOOT,
        y: 0,
      }).ok,
    ).toBe(true);
    expect(
      history.execute({
        type: "addWall",
        levelId: "lvl-1",
        id: "w1",
        startNodeId: "n1",
        endNodeId: "n2",
      }).ok,
    ).toBe(true);

    const nodesBefore = structuredClone(history.state.levels[0]!.nodes);
    const wallsBefore = structuredClone(history.state.levels[0]!.walls);

    expect(
      history.execute({ type: "renameProject", name: "  Cabin  " }).ok,
    ).toBe(true);
    expect(history.state.name).toBe("Cabin");

    expect(
      history.execute({ type: "setDisplayUnit", displayUnit: "metric" }).ok,
    ).toBe(true);
    expect(history.state.displayUnit).toBe("metric");
    expect(history.state.levels[0]!.nodes).toEqual(nodesBefore);
    expect(history.state.levels[0]!.walls).toEqual(wallsBefore);

    expect(history.execute({ type: "renameProject", name: "   " }).ok).toBe(
      false,
    );
  });

  it("adds, renames, and deletes levels while refusing to delete the last one", () => {
    const history = new CommandHistory(makeBaseProject());

    expect(history.execute({ type: "deleteLevel", levelId: "lvl-1" }).ok).toBe(
      false,
    );

    expect(
      history.execute({
        type: "addLevel",
        id: "lvl-2",
        name: "Second Floor",
        elevation: 9 * NM_PER_FOOT,
      }).ok,
    ).toBe(true);
    expect(history.state.levels).toHaveLength(2);
    expect(history.state.levels[1]?.elevation).toBe(9 * NM_PER_FOOT);

    expect(
      history.execute({
        type: "renameLevel",
        levelId: "lvl-2",
        name: "Upper Floor",
      }).ok,
    ).toBe(true);
    expect(history.state.levels[1]?.name).toBe("Upper Floor");

    expect(history.execute({ type: "deleteLevel", levelId: "lvl-2" }).ok).toBe(
      true,
    );
    expect(history.state.levels).toHaveLength(1);
    expect(history.undo()).toBe(true);
    expect(history.state.levels).toHaveLength(2);
    expect(history.state.levels[1]?.name).toBe("Upper Floor");
  });
});

describe("node and wall commands", () => {
  it("moves connected walls together via shared node IDs", () => {
    const history = new CommandHistory(makeBaseProject());
    history.execute({ type: "addNode", levelId: "lvl-1", id: "n1", x: 0, y: 0 });
    history.execute({
      type: "addNode",
      levelId: "lvl-1",
      id: "n2",
      x: 3 * NM_PER_FOOT,
      y: 0,
    });
    history.execute({
      type: "addNode",
      levelId: "lvl-1",
      id: "n3",
      x: 3 * NM_PER_FOOT,
      y: 4 * NM_PER_FOOT,
    });
    history.execute({
      type: "addWall",
      levelId: "lvl-1",
      id: "w1",
      startNodeId: "n1",
      endNodeId: "n2",
    });
    history.execute({
      type: "addWall",
      levelId: "lvl-1",
      id: "w2",
      startNodeId: "n2",
      endNodeId: "n3",
    });

    // Moving n2 updates the length of both connected walls automatically.
    history.execute({
      type: "moveNode",
      levelId: "lvl-1",
      nodeId: "n2",
      x: 4 * NM_PER_FOOT,
      y: 0,
    });
    const level = history.state.levels[0]!;
    expect(wallLengthNm(level, level.walls[0]!)).toBe(4 * NM_PER_FOOT);
    expect(wallLengthNm(level, level.walls[1]!)).toBe(
      Math.round(Math.hypot(NM_PER_FOOT, 4 * NM_PER_FOOT)),
    );
  });

  it("rejects zero-length, self-loop, missing-node, and duplicate walls", () => {
    const history = new CommandHistory(makeBaseProject());
    history.execute({ type: "addNode", levelId: "lvl-1", id: "n1", x: 0, y: 0 });
    history.execute({
      type: "addNode",
      levelId: "lvl-1",
      id: "n2",
      x: 10 * NM_PER_FOOT,
      y: 0,
    });
    history.execute({
      type: "addNode",
      levelId: "lvl-1",
      id: "n3",
      x: 0,
      y: 0,
    });

    // Self-loop
    expect(
      history.execute({
        type: "addWall",
        levelId: "lvl-1",
        id: "w-self",
        startNodeId: "n1",
        endNodeId: "n1",
      }).ok,
    ).toBe(false);

    // Zero-length (distinct nodes at same coordinate)
    expect(
      history.execute({
        type: "addWall",
        levelId: "lvl-1",
        id: "w-zero",
        startNodeId: "n1",
        endNodeId: "n3",
      }).ok,
    ).toBe(false);

    // Missing node
    expect(
      history.execute({
        type: "addWall",
        levelId: "lvl-1",
        id: "w-missing",
        startNodeId: "n1",
        endNodeId: "n999",
      }).ok,
    ).toBe(false);

    // Valid wall
    expect(
      history.execute({
        type: "addWall",
        levelId: "lvl-1",
        id: "w1",
        startNodeId: "n1",
        endNodeId: "n2",
      }).ok,
    ).toBe(true);

    // Duplicate (same order and reversed)
    expect(
      history.execute({
        type: "addWall",
        levelId: "lvl-1",
        id: "w-dup",
        startNodeId: "n1",
        endNodeId: "n2",
      }).ok,
    ).toBe(false);
    expect(
      history.execute({
        type: "addWall",
        levelId: "lvl-1",
        id: "w-rev-dup",
        startNodeId: "n2",
        endNodeId: "n1",
      }).ok,
    ).toBe(false);
  });

  it("updates and clears wall height and rejects non-positive dimensions", () => {
    const history = new CommandHistory(makeBaseProject());
    history.execute({ type: "addNode", levelId: "lvl-1", id: "n1", x: 0, y: 0 });
    history.execute({
      type: "addNode",
      levelId: "lvl-1",
      id: "n2",
      x: 4 * NM_PER_METER,
      y: 0,
    });
    history.execute({
      type: "addWall",
      levelId: "lvl-1",
      id: "w1",
      startNodeId: "n1",
      endNodeId: "n2",
    });

    expect(history.state.levels[0]!.walls[0]!.thickness).toBe(
      DEFAULT_WALL_THICKNESS_NM,
    );
    expect(
      history.execute({
        type: "updateWall",
        levelId: "lvl-1",
        wallId: "w1",
        thickness: 0,
      }).ok,
    ).toBe(false);
    expect(
      history.execute({
        type: "updateWall",
        levelId: "lvl-1",
        wallId: "w1",
        height: -10,
      }).ok,
    ).toBe(false);

    expect(
      history.execute({
        type: "updateWall",
        levelId: "lvl-1",
        wallId: "w1",
        thickness: 8 * NM_PER_INCH,
        height: 10 * NM_PER_FOOT,
      }).ok,
    ).toBe(true);
    expect(history.state.levels[0]!.walls[0]).toMatchObject({
      thickness: 8 * NM_PER_INCH,
      height: 10 * NM_PER_FOOT,
    });

    expect(
      history.execute({
        type: "updateWall",
        levelId: "lvl-1",
        wallId: "w1",
        height: null,
      }).ok,
    ).toBe(true);
    expect("height" in history.state.levels[0]!.walls[0]!).toBe(false);

    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.walls[0]!.height).toBe(10 * NM_PER_FOOT);
  });

  it("removes attached openings when deleting a wall or node and restores them on undo", () => {
    const base = makeBaseProject();
    base.levels[0]!.nodes.push(
      { id: "n1", x: 0, y: 0 },
      { id: "n2", x: 10 * NM_PER_FOOT, y: 0 },
      { id: "n3", x: 10 * NM_PER_FOOT, y: 10 * NM_PER_FOOT },
    );
    base.levels[0]!.walls.push(
      {
        id: "w1",
        startNodeId: "n1",
        endNodeId: "n2",
        thickness: DEFAULT_WALL_THICKNESS_NM,
      },
      {
        id: "w2",
        startNodeId: "n2",
        endNodeId: "n3",
        thickness: DEFAULT_WALL_THICKNESS_NM,
      },
    );
    base.levels[0]!.openings.push(
      {
        id: "o1",
        wallId: "w1",
        type: "door",
        offset: NM_PER_FOOT,
        width: 3 * NM_PER_FOOT,
        height: 7 * NM_PER_FOOT,
        sill: 0,
        swing: "in-left",
      },
      {
        id: "o2",
        wallId: "w2",
        type: "window",
        offset: 2 * NM_PER_FOOT,
        width: 4 * NM_PER_FOOT,
        height: 4 * NM_PER_FOOT,
        sill: 3 * NM_PER_FOOT,
      },
    );

    const history = new CommandHistory(base);
    history.execute({ type: "deleteWall", levelId: "lvl-1", wallId: "w1" });
    expect(history.state.levels[0]!.walls.map((w) => w.id)).toEqual(["w2"]);
    expect(history.state.levels[0]!.openings.map((o) => o.id)).toEqual(["o2"]);

    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.walls).toHaveLength(2);
    expect(history.state.levels[0]!.openings).toHaveLength(2);

    history.execute({ type: "deleteNode", levelId: "lvl-1", nodeId: "n2" });
    expect(history.state.levels[0]!.nodes.map((n) => n.id)).toEqual([
      "n1",
      "n3",
    ]);
    expect(history.state.levels[0]!.walls).toHaveLength(0);
    expect(history.state.levels[0]!.openings).toHaveLength(0);

    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.nodes).toHaveLength(3);
    expect(history.state.levels[0]!.walls).toHaveLength(2);
    expect(history.state.levels[0]!.openings).toHaveLength(2);
  });
});

describe("CommandHistory undo/redo and batching", () => {
  it("handles empty stacks, redo clearing, and failed commands cleanly", () => {
    const base = makeBaseProject();
    const history = new CommandHistory(base);

    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(false);

    // Pure applyCommand leaves original untouched on error
    const fail = applyCommand(base, {
      type: "addNode",
      levelId: "lvl-1",
      id: "bad",
      x: 1.5,
      y: 0,
    });
    expect(fail.ok).toBe(false);
    expect(base.levels[0]!.nodes).toHaveLength(0);

    history.execute({ type: "renameProject", name: "First" });
    history.execute({ type: "renameProject", name: "Second" });
    expect(history.undoCount).toBe(2);

    // Failed command must not change state or undo/redo stacks
    const beforeFail = history.state;
    expect(history.execute({ type: "renameProject", name: "" }).ok).toBe(false);
    expect(history.state).toBe(beforeFail);
    expect(history.undoCount).toBe(2);

    expect(history.undo()).toBe(true);
    expect(history.state.name).toBe("First");
    expect(history.canRedo).toBe(true);

    // New command clears redo stack
    history.execute({ type: "renameProject", name: "Branch" });
    expect(history.canRedo).toBe(false);
    expect(history.redo()).toBe(false);

    // No-op command does not pollute undo history
    const undoBeforeNoOp = history.undoCount;
    expect(history.execute({ type: "renameProject", name: "Branch" }).ok).toBe(
      true,
    );
    expect(history.undoCount).toBe(undoBeforeNoOp);
  });

  it("collapses a 50-step drag into a single undo/redo step", () => {
    const history = new CommandHistory(makeBaseProject());
    history.execute({ type: "addNode", levelId: "lvl-1", id: "n1", x: 0, y: 0 });
    expect(history.undoCount).toBe(1);

    history.beginBatch("Drag node");
    expect(history.isBatching).toBe(true);
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(false);

    for (let step = 1; step <= 50; step++) {
      const res = history.execute({
        type: "moveNode",
        levelId: "lvl-1",
        nodeId: "n1",
        x: step * NM_PER_INCH,
        y: step * 2 * NM_PER_INCH,
      });
      expect(res.ok).toBe(true);
    }

    expect(history.commitBatch()).toBe(true);
    expect(history.isBatching).toBe(false);
    expect(history.undoCount).toBe(2);
    expect(history.undoLabels[1]).toBe("Drag node");
    expect(history.state.levels[0]!.nodes[0]).toEqual({
      id: "n1",
      x: 50 * NM_PER_INCH,
      y: 100 * NM_PER_INCH,
    });

    // One undo reverts all 50 moves
    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.nodes[0]).toEqual({ id: "n1", x: 0, y: 0 });

    // One redo reapplies all 50 moves
    expect(history.redo()).toBe(true);
    expect(history.state.levels[0]!.nodes[0]).toEqual({
      id: "n1",
      x: 50 * NM_PER_INCH,
      y: 100 * NM_PER_INCH,
    });
  });

  it("rolls back cancelled batches without disturbing existing undo/redo stacks", () => {
    const history = new CommandHistory(makeBaseProject());
    history.execute({ type: "addNode", levelId: "lvl-1", id: "n1", x: 0, y: 0 });
    history.execute({ type: "renameProject", name: "Keep Redo" });
    expect(history.undo()).toBe(true);
    expect(history.redoCount).toBe(1);

    history.beginBatch("Cancelled drag");
    history.execute({
      type: "moveNode",
      levelId: "lvl-1",
      nodeId: "n1",
      x: 5 * NM_PER_FOOT,
      y: 5 * NM_PER_FOOT,
    });
    expect(history.cancelBatch()).toBe(true);
    expect(history.isBatching).toBe(false);
    expect(history.state.levels[0]!.nodes[0]).toEqual({ id: "n1", x: 0, y: 0 });
    expect(history.undoCount).toBe(1);
    expect(history.redoCount).toBe(1);

    // Empty batch does not push history or clear redo
    history.beginBatch("Empty");
    expect(history.commitBatch()).toBe(false);
    expect(history.redoCount).toBe(1);

    // Nested batch throws
    history.beginBatch("Outer");
    expect(() => history.beginBatch("Inner")).toThrow();
    expect(history.cancelBatch()).toBe(true);
    expect(history.cancelBatch()).toBe(false);
    expect(history.commitBatch()).toBe(false);
  });

  it("caps undo history length at maxHistory", () => {
    const history = new CommandHistory(makeBaseProject(), { maxHistory: 3 });
    for (let i = 1; i <= 5; i++) {
      history.execute({ type: "renameProject", name: `Name ${i}` });
    }
    expect(history.undoCount).toBe(3);

    expect(history.undo()).toBe(true);
    expect(history.state.name).toBe("Name 4");
    expect(history.undo()).toBe(true);
    expect(history.state.name).toBe("Name 3");
    expect(history.undo()).toBe(true);
    expect(history.state.name).toBe("Name 2");
    expect(history.undo()).toBe(false);
  });
});

describe("Sprint 2 wall overlap, splitting, and atomic placement", () => {
  it("rejects collinear overlapping walls via addWall", () => {
    const history = new CommandHistory(makeBaseProject());
    history.execute({ type: "addNode", levelId: "lvl-1", id: "n1", x: 0, y: 0 });
    history.execute({
      type: "addNode",
      levelId: "lvl-1",
      id: "n2",
      x: 10 * NM_PER_FOOT,
      y: 0,
    });
    history.execute({
      type: "addNode",
      levelId: "lvl-1",
      id: "n3",
      x: 5 * NM_PER_FOOT,
      y: 0,
    });
    history.execute({
      type: "addNode",
      levelId: "lvl-1",
      id: "n4",
      x: 15 * NM_PER_FOOT,
      y: 0,
    });
    expect(
      history.execute({
        type: "addWall",
        levelId: "lvl-1",
        id: "w1",
        startNodeId: "n1",
        endNodeId: "n2",
      }).ok,
    ).toBe(true);

    expect(
      history.execute({
        type: "addWall",
        levelId: "lvl-1",
        id: "w-overlap",
        startNodeId: "n3",
        endNodeId: "n4",
      }).ok,
    ).toBe(false);
  });

  it("splits a wall, reassigns openings, refuses cuts through openings, and undoes cleanly", () => {
    const base = makeBaseProject();
    base.levels[0]!.nodes.push(
      { id: "n1", x: 0, y: 0 },
      { id: "n2", x: 12 * NM_PER_FOOT, y: 0 },
    );
    base.levels[0]!.walls.push({
      id: "w1",
      startNodeId: "n1",
      endNodeId: "n2",
      thickness: 8 * NM_PER_INCH,
      height: 10 * NM_PER_FOOT,
    });
    base.levels[0]!.openings.push(
      {
        id: "door-1",
        wallId: "w1",
        type: "door",
        offset: 1 * NM_PER_FOOT,
        width: 3 * NM_PER_FOOT,
        height: 7 * NM_PER_FOOT,
        sill: 0,
        swing: "in-left",
      },
      {
        id: "win-1",
        wallId: "w1",
        type: "window",
        offset: 7 * NM_PER_FOOT,
        width: 3 * NM_PER_FOOT,
        height: 4 * NM_PER_FOOT,
        sill: 3 * NM_PER_FOOT,
      },
    );

    const history = new CommandHistory(base);

    // Cutting right through door-1 (at 2') must be rejected
    expect(
      history.execute({
        type: "splitWall",
        levelId: "lvl-1",
        wallId: "w1",
        newNodeId: "n-bad",
        secondWallId: "w-bad",
        x: 2 * NM_PER_FOOT,
        y: 0,
      }).ok,
    ).toBe(false);

    // Splitting at 5' succeeds and reassigns win-1 to w2 with offset 2'
    expect(
      history.execute({
        type: "splitWall",
        levelId: "lvl-1",
        wallId: "w1",
        newNodeId: "n-mid",
        secondWallId: "w2",
        x: 5 * NM_PER_FOOT,
        y: 0,
      }).ok,
    ).toBe(true);

    const level = history.state.levels[0]!;
    expect(level.walls).toHaveLength(2);
    expect(level.walls[1]).toMatchObject({
      id: "w2",
      startNodeId: "n-mid",
      endNodeId: "n2",
      thickness: 8 * NM_PER_INCH,
      height: 10 * NM_PER_FOOT,
    });
    expect(level.openings.find((o) => o.id === "door-1")).toMatchObject({
      wallId: "w1",
      offset: 1 * NM_PER_FOOT,
    });
    expect(level.openings.find((o) => o.id === "win-1")).toMatchObject({
      wallId: "w2",
      offset: 2 * NM_PER_FOOT,
    });

    // Undo restores single wall and original opening offsets
    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.walls).toHaveLength(1);
    expect(history.state.levels[0]!.openings.find((o) => o.id === "win-1")).toMatchObject({
      wallId: "w1",
      offset: 7 * NM_PER_FOOT,
    });
  });

  it("places a wall branching off mid-wall in one atomic undo step", () => {
    const history = new CommandHistory(makeBaseProject());
    history.execute({
      type: "placeWall",
      levelId: "lvl-1",
      wallId: "w1",
      start: { x: 0, y: 0, newNodeId: "n1" },
      end: { x: 10 * NM_PER_FOOT, y: 0, newNodeId: "n2" },
    });
    expect(history.undoCount).toBe(1);

    // Branch straight up from midpoint (5', 0)
    const res = history.execute({
      type: "placeWall",
      levelId: "lvl-1",
      wallId: "w-branch",
      start: {
        x: 5 * NM_PER_FOOT,
        y: 0,
        newNodeId: "n-mid",
        splitWallId: "w1",
        splitSecondWallId: "w1b",
      },
      end: { x: 5 * NM_PER_FOOT, y: 6 * NM_PER_FOOT, newNodeId: "n3" },
    });
    expect(res.ok).toBe(true);
    expect(history.undoCount).toBe(2);
    expect(history.state.levels[0]!.walls).toHaveLength(3);
    expect(history.state.levels[0]!.nodes).toHaveLength(4);

    // Single undo reverts both the split and the branch wall
    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.walls).toHaveLength(1);
    expect(history.state.levels[0]!.nodes).toHaveLength(2);
  });

  it("draws a 12' x 10' room by typing lengths with exact integer nm dimensions", () => {
    const w = parseLength(`12'`, "imperial");
    const h = parseLength(`10'`, "imperial");
    expect(w.ok && h.ok).toBe(true);
    if (!w.ok || !h.ok) {
      return;
    }

    const history = new CommandHistory(makeBaseProject());
    history.execute({
      type: "placeWall",
      levelId: "lvl-1",
      wallId: "south",
      start: { x: 0, y: 0, newNodeId: "n1" },
      end: { x: w.nm, y: 0, newNodeId: "n2" },
    });
    history.execute({
      type: "placeWall",
      levelId: "lvl-1",
      wallId: "east",
      start: { x: w.nm, y: 0, newNodeId: "n2-tmp", existingNodeId: "n2" },
      end: { x: w.nm, y: h.nm, newNodeId: "n3" },
    });
    history.execute({
      type: "placeWall",
      levelId: "lvl-1",
      wallId: "north",
      start: { x: w.nm, y: h.nm, newNodeId: "n3-tmp", existingNodeId: "n3" },
      end: { x: 0, y: h.nm, newNodeId: "n4" },
    });
    history.execute({
      type: "placeWall",
      levelId: "lvl-1",
      wallId: "west",
      start: { x: 0, y: h.nm, newNodeId: "n4-tmp", existingNodeId: "n4" },
      end: { x: 0, y: 0, newNodeId: "n1-tmp", existingNodeId: "n1" },
    });

    const level = history.state.levels[0]!;
    expect(level.nodes).toHaveLength(4);
    expect(level.walls).toHaveLength(4);
    expect(level.walls.map((wall) => wallLengthNm(level, wall))).toEqual([
      3_657_600_000,
      3_048_000_000,
      3_657_600_000,
      3_048_000_000,
    ]);
  });
});

describe("Sprint 6 room names and copy/paste", () => {
  it("creates, updates, clears, and undoes room metadata", () => {
    const history = new CommandHistory(makeBaseProject());

    expect(
      history.execute({
        type: "setRoomName",
        levelId: "lvl-1",
        roomId: "room-1",
        name: "  Kitchen  ",
        anchorX: 5 * NM_PER_FOOT,
        anchorY: 4 * NM_PER_FOOT,
      }).ok,
    ).toBe(true);
    expect(history.state.levels[0]!.rooms).toEqual([
      {
        id: "room-1",
        name: "Kitchen",
        anchorX: 5 * NM_PER_FOOT,
        anchorY: 4 * NM_PER_FOOT,
      },
    ]);

    history.execute({
      type: "setRoomName",
      levelId: "lvl-1",
      roomId: "room-1",
      name: "Dining Room",
      anchorX: 5 * NM_PER_FOOT,
      anchorY: 4 * NM_PER_FOOT,
    });
    expect(history.state.levels[0]!.rooms[0]!.name).toBe("Dining Room");

    // Empty name removes metadata
    history.execute({
      type: "setRoomName",
      levelId: "lvl-1",
      roomId: "room-1",
      name: "   ",
      anchorX: 5 * NM_PER_FOOT,
      anchorY: 4 * NM_PER_FOOT,
    });
    expect(history.state.levels[0]!.rooms).toHaveLength(0);

    // Undo restores Dining Room
    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.rooms[0]!.name).toBe("Dining Room");
  });

  it("pastes a wall and attached opening in one atomic undo step", () => {
    const history = new CommandHistory(makeBaseProject());
    history.execute({ type: "addNode", levelId: "lvl-1", id: "n1", x: 0, y: 0 });
    history.execute({
      type: "addNode",
      levelId: "lvl-1",
      id: "n2",
      x: 10 * NM_PER_FOOT,
      y: 0,
    });
    history.execute({
      type: "addWall",
      levelId: "lvl-1",
      id: "w1",
      startNodeId: "n1",
      endNodeId: "n2",
    });
    history.execute({
      type: "addOpening",
      levelId: "lvl-1",
      id: "d1",
      wallId: "w1",
      openingType: "door",
      offset: 2 * NM_PER_FOOT,
      width: 3 * NM_PER_FOOT,
      height: 7 * NM_PER_FOOT,
      sill: 0,
      swing: "in-left",
    });

    const undoBefore = history.undoCount;
    const res = history.execute({
      type: "pasteSubgraph",
      levelId: "lvl-1",
      nodes: [
        { id: "n1-copy", x: NM_PER_FOOT, y: NM_PER_FOOT },
        { id: "n2-copy", x: 11 * NM_PER_FOOT, y: NM_PER_FOOT },
      ],
      walls: [
        {
          id: "w1-copy",
          startNodeId: "n1-copy",
          endNodeId: "n2-copy",
          thickness: DEFAULT_WALL_THICKNESS_NM,
        },
      ],
      openings: [
        {
          id: "d1-copy",
          wallId: "w1-copy",
          type: "door",
          offset: 2 * NM_PER_FOOT,
          width: 3 * NM_PER_FOOT,
          height: 7 * NM_PER_FOOT,
          sill: 0,
          swing: "in-left",
        },
      ],
    });
    expect(res.ok).toBe(true);
    expect(history.undoCount).toBe(undoBefore + 1);
    expect(history.state.levels[0]!.walls).toHaveLength(2);
    expect(history.state.levels[0]!.openings).toHaveLength(2);

    // One undo removes the pasted wall, its nodes, and its door
    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.nodes).toHaveLength(2);
    expect(history.state.levels[0]!.walls).toHaveLength(1);
    expect(history.state.levels[0]!.openings).toHaveLength(1);
  });
});

describe("Sprint 8 stair commands", () => {
  it("adds, edits, batches drags, clears deleted targetLevelId, and deletes stairs", () => {
    const history = new CommandHistory(makeBaseProject());
    history.execute({
      type: "addLevel",
      id: "lvl-2",
      name: "Level 2",
      elevation: 8 * NM_PER_FOOT,
    });

    expect(
      history.execute({
        type: "addStair",
        levelId: "lvl-1",
        stair: {
          id: "st-1",
          kind: "straight",
          x: 0,
          y: 0,
          rotationDeg: 0,
          width: 3 * NM_PER_FOOT,
          totalRise: 8 * NM_PER_FOOT,
          riserCount: 14,
          treadRun: 10 * NM_PER_INCH,
          turn: "right",
          targetLevelId: "lvl-2",
        },
      }).ok,
    ).toBe(true);

    // Reject riserCount < 2
    expect(
      history.execute({
        type: "updateStair",
        levelId: "lvl-1",
        stairId: "st-1",
        riserCount: 1,
      }).ok,
    ).toBe(false);

    // Change shape, turn, rotation, and rise/run
    expect(
      history.execute({
        type: "updateStair",
        levelId: "lvl-1",
        stairId: "st-1",
        kind: "u",
        turn: "left",
        rotationDeg: 450, // wraps to 90°
        riserCount: 16,
        treadRun: 11 * NM_PER_INCH,
      }).ok,
    ).toBe(true);
    expect(history.state.levels[0]!.stairs[0]).toMatchObject({
      kind: "u",
      turn: "left",
      rotationDeg: 90,
      riserCount: 16,
      treadRun: 11 * NM_PER_INCH,
    });

    // Batched drag undoes in one step
    history.beginBatch("Move stair");
    for (let i = 1; i <= 10; i++) {
      history.execute({
        type: "updateStair",
        levelId: "lvl-1",
        stairId: "st-1",
        x: i * NM_PER_FOOT,
        y: i * NM_PER_INCH,
      });
    }
    expect(history.commitBatch()).toBe(true);
    expect(history.state.levels[0]!.stairs[0]!.x).toBe(10 * NM_PER_FOOT);
    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.stairs[0]!.x).toBe(0);

    // Deleting target level clears targetLevelId on the stair cleanly
    expect(history.execute({ type: "deleteLevel", levelId: "lvl-2" }).ok).toBe(true);
    expect("targetLevelId" in history.state.levels[0]!.stairs[0]!).toBe(false);

    // Delete + undo restores stair
    expect(
      history.execute({ type: "deleteStair", levelId: "lvl-1", stairId: "st-1" }).ok,
    ).toBe(true);
    expect(history.state.levels[0]!.stairs).toHaveLength(0);
    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.stairs).toHaveLength(1);
  });
});
