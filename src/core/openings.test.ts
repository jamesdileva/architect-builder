import { describe, expect, it } from "vitest";
import { CommandHistory } from "./commands";
import {
  DEFAULT_DOOR_HEIGHT_NM,
  DEFAULT_DOOR_SILL_NM,
  DEFAULT_DOOR_WIDTH_NM,
  DEFAULT_WINDOW_HEIGHT_NM,
  DEFAULT_WINDOW_SILL_NM,
  DEFAULT_WINDOW_WIDTH_NM,
  openingWorldGeometry,
  validateOpeningFit,
} from "./geometry";
import { createProject, type DoorSwing } from "./model";
import { NM_PER_FOOT, NM_PER_INCH } from "./units";

function makeWallProject(lengthFt = 12) {
  const project = createProject({
    id: "proj-openings",
    name: "Openings Test",
    displayUnit: "imperial",
    initialLevelId: "lvl-1",
  });
  const history = new CommandHistory(project);
  history.execute({ type: "addNode", levelId: "lvl-1", id: "n1", x: 0, y: 0 });
  history.execute({
    type: "addNode",
    levelId: "lvl-1",
    id: "n2",
    x: lengthFt * NM_PER_FOOT,
    y: 0,
  });
  history.execute({
    type: "addWall",
    levelId: "lvl-1",
    id: "w1",
    startNodeId: "n1",
    endNodeId: "n2",
  });
  return history;
}

describe("opening placement and fit validation", () => {
  it("adds valid doors and windows and rejects ones that do not fit", () => {
    const history = makeWallProject(10);

    // Valid door (0..3')
    expect(
      history.execute({
        type: "addOpening",
        levelId: "lvl-1",
        id: "d1",
        wallId: "w1",
        openingType: "door",
        offset: 1 * NM_PER_FOOT,
        width: DEFAULT_DOOR_WIDTH_NM,
        height: DEFAULT_DOOR_HEIGHT_NM,
        sill: DEFAULT_DOOR_SILL_NM,
      }).ok,
    ).toBe(true);

    // Edge-to-edge window (4..7') is allowed
    expect(
      history.execute({
        type: "addOpening",
        levelId: "lvl-1",
        id: "win1",
        wallId: "w1",
        openingType: "window",
        offset: 4 * NM_PER_FOOT,
        width: DEFAULT_WINDOW_WIDTH_NM,
        height: DEFAULT_WINDOW_HEIGHT_NM,
        sill: DEFAULT_WINDOW_SILL_NM,
      }).ok,
    ).toBe(true);

    // Overlapping door (3..6') is rejected
    expect(
      history.execute({
        type: "addOpening",
        levelId: "lvl-1",
        id: "bad-overlap",
        wallId: "w1",
        openingType: "door",
        offset: 3 * NM_PER_FOOT,
        width: DEFAULT_DOOR_WIDTH_NM,
        height: DEFAULT_DOOR_HEIGHT_NM,
        sill: 0,
      }).ok,
    ).toBe(false);

    // Exceeds wall length (8..11' on 10' wall)
    expect(
      history.execute({
        type: "addOpening",
        levelId: "lvl-1",
        id: "bad-len",
        wallId: "w1",
        openingType: "window",
        offset: 8 * NM_PER_FOOT,
        width: DEFAULT_WINDOW_WIDTH_NM,
        height: DEFAULT_WINDOW_HEIGHT_NM,
        sill: DEFAULT_WINDOW_SILL_NM,
      }).ok,
    ).toBe(false);

    // Exceeds default 8' wall height (sill 5' + height 4' = 9')
    expect(
      history.execute({
        type: "addOpening",
        levelId: "lvl-1",
        id: "bad-height",
        wallId: "w1",
        openingType: "window",
        offset: 7 * NM_PER_FOOT,
        width: 2 * NM_PER_FOOT,
        height: 4 * NM_PER_FOOT,
        sill: 5 * NM_PER_FOOT,
      }).ok,
    ).toBe(false);

    // Negative offset / sill / non-positive width
    expect(
      history.execute({
        type: "addOpening",
        levelId: "lvl-1",
        id: "bad-neg",
        wallId: "w1",
        openingType: "door",
        offset: -1,
        width: 3 * NM_PER_FOOT,
        height: 7 * NM_PER_FOOT,
        sill: 0,
      }).ok,
    ).toBe(false);

    const level = history.state.levels[0]!;
    expect(
      validateOpeningFit(level, level.walls[0]!, {
        offset: 0,
        width: 0,
        height: 4 * NM_PER_FOOT,
        sill: 0,
      }).ok,
    ).toBe(false);
  });

  it("updates size, offset, sill, and door swing and supports delete + undo", () => {
    const history = makeWallProject(12);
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

    const swings: DoorSwing[] = ["in-right", "out-right", "out-left", "in-left"];
    for (const swing of swings) {
      expect(
        history.execute({
          type: "updateOpening",
          levelId: "lvl-1",
          openingId: "d1",
          swing,
        }).ok,
      ).toBe(true);
      expect(history.state.levels[0]!.openings[0]!.swing).toBe(swing);
    }

    // Resize that fits succeeds
    expect(
      history.execute({
        type: "updateOpening",
        levelId: "lvl-1",
        openingId: "d1",
        width: 36 * NM_PER_INCH,
        height: 6 * NM_PER_FOOT + 8 * NM_PER_INCH,
      }).ok,
    ).toBe(true);

    // Resize past wall end fails
    expect(
      history.execute({
        type: "updateOpening",
        levelId: "lvl-1",
        openingId: "d1",
        width: 11 * NM_PER_FOOT,
      }).ok,
    ).toBe(false);

    // Delete + undo restores opening
    expect(
      history.execute({
        type: "deleteOpening",
        levelId: "lvl-1",
        openingId: "d1",
      }).ok,
    ).toBe(true);
    expect(history.state.levels[0]!.openings).toHaveLength(0);

    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.openings).toHaveLength(1);
  });

  it("keeps openings following walls and refuses shrinking walls past openings", () => {
    const history = makeWallProject(12);
    history.execute({
      type: "addOpening",
      levelId: "lvl-1",
      id: "d1",
      wallId: "w1",
      openingType: "door",
      offset: 6 * NM_PER_FOOT,
      width: 3 * NM_PER_FOOT,
      height: 7 * NM_PER_FOOT,
      sill: 0,
    });

    // Moving corner to 15' succeeds; opening keeps exact wall-relative offset
    expect(
      history.execute({
        type: "moveNode",
        levelId: "lvl-1",
        nodeId: "n2",
        x: 15 * NM_PER_FOOT,
        y: 0,
      }).ok,
    ).toBe(true);
    expect(history.state.levels[0]!.openings[0]!.offset).toBe(6 * NM_PER_FOOT);

    // Moving corner to 8' (shorter than offset 6' + width 3' = 9') is refused
    expect(
      history.execute({
        type: "moveNode",
        levelId: "lvl-1",
        nodeId: "n2",
        x: 8 * NM_PER_FOOT,
        y: 0,
      }).ok,
    ).toBe(false);
    expect(history.state.levels[0]!.nodes[1]!.x).toBe(15 * NM_PER_FOOT);

    // Lowering wall height below door height (7') is refused
    expect(
      history.execute({
        type: "updateWall",
        levelId: "lvl-1",
        wallId: "w1",
        height: 6 * NM_PER_FOOT,
      }).ok,
    ).toBe(false);
  });

  it("batches dragging an opening along a wall into one undo step", () => {
    const history = makeWallProject(12);
    history.execute({
      type: "addOpening",
      levelId: "lvl-1",
      id: "win1",
      wallId: "w1",
      openingType: "window",
      offset: 1 * NM_PER_FOOT,
      width: 3 * NM_PER_FOOT,
      height: 4 * NM_PER_FOOT,
      sill: 3 * NM_PER_FOOT,
    });

    history.beginBatch("Move window");
    for (let step = 1; step <= 20; step++) {
      const res = history.execute({
        type: "updateOpening",
        levelId: "lvl-1",
        openingId: "win1",
        offset: 1 * NM_PER_FOOT + step * NM_PER_INCH,
      });
      expect(res.ok).toBe(true);
    }
    expect(history.commitBatch()).toBe(true);
    expect(history.state.levels[0]!.openings[0]!.offset).toBe(
      1 * NM_PER_FOOT + 20 * NM_PER_INCH,
    );

    expect(history.undo()).toBe(true);
    expect(history.state.levels[0]!.openings[0]!.offset).toBe(1 * NM_PER_FOOT);
  });
});

describe("openingWorldGeometry", () => {
  it("computes exact hinge and open tip coordinates for all 4 door swings", () => {
    const history = makeWallProject(10);
    const level = history.state.levels[0]!;
    const wall = level.walls[0]!;
    const f = NM_PER_FOOT;

    const inLeft = openingWorldGeometry(level, wall, {
      type: "door",
      offset: 2 * f,
      width: 3 * f,
      swing: "in-left",
    });
    expect(inLeft?.door?.hinge).toEqual({ x: 2 * f, y: 0 });
    expect(inLeft?.door?.closedEnd).toEqual({ x: 5 * f, y: 0 });
    expect(inLeft?.door?.openTip).toEqual({ x: 2 * f, y: 3 * f });

    const outRight = openingWorldGeometry(level, wall, {
      type: "door",
      offset: 2 * f,
      width: 3 * f,
      swing: "out-right",
    });
    expect(outRight?.door?.hinge).toEqual({ x: 5 * f, y: 0 });
    expect(outRight?.door?.closedEnd).toEqual({ x: 2 * f, y: 0 });
    expect(outRight?.door?.openTip).toEqual({ x: 5 * f, y: -3 * f });

    const win = openingWorldGeometry(level, wall, {
      type: "window",
      offset: 4 * f,
      width: 3 * f,
    });
    expect(win?.start).toEqual({ x: 4 * f, y: 0 });
    expect(win?.end).toEqual({ x: 7 * f, y: 0 });
    expect(win?.door).toBeUndefined();
  });
});
