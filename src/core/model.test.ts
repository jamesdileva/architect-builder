import { describe, expect, it } from "vitest";
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_LEVEL_HEIGHT_NM,
  DEFAULT_WALL_THICKNESS_NM,
  assertSafeIntNm,
  createLevel,
  createProject,
  distanceNm,
  isSafeIntNm,
  wallLengthNm,
} from "./model";
import { NM_PER_FOOT } from "./units";

describe("model factories and invariants", () => {
  it("creates a valid default project with one level and integer nm defaults", () => {
    const project = createProject({
      id: "proj-1",
      initialLevelId: "lvl-1",
    });

    expect(project.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(project.displayUnit).toBe("imperial");
    expect(project.levels).toHaveLength(1);
    expect(project.levels[0]).toEqual({
      id: "lvl-1",
      name: "Level 1",
      elevation: 0,
      height: DEFAULT_LEVEL_HEIGHT_NM,
      nodes: [],
      walls: [],
      openings: [],
      rooms: [],
      stairs: [],
    });
    expect(Number.isSafeInteger(DEFAULT_LEVEL_HEIGHT_NM)).toBe(true);
    expect(Number.isSafeInteger(DEFAULT_WALL_THICKNESS_NM)).toBe(true);
  });

  it("rejects non-positive level height and non-integer elevation", () => {
    expect(() => createLevel({ id: "l1", height: 0 })).toThrow(RangeError);
    expect(() => createLevel({ id: "l1", height: -1 })).toThrow(RangeError);
    expect(() => createLevel({ id: "l1", elevation: 1.5 })).toThrow(RangeError);
  });

  it("validates safe integer nanometres", () => {
    expect(isSafeIntNm(0)).toBe(true);
    expect(isSafeIntNm(-42)).toBe(true);
    expect(isSafeIntNm(1.25)).toBe(false);
    expect(isSafeIntNm(Number.NaN)).toBe(false);
    expect(isSafeIntNm(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isSafeIntNm(Number.MAX_SAFE_INTEGER + 1)).toBe(false);

    expect(assertSafeIntNm(100)).toBe(100);
    expect(() => assertSafeIntNm(3.14, "x")).toThrow(RangeError);
  });

  it("computes axis-aligned and 3-4-5 diagonal wall lengths accurately", () => {
    expect(distanceNm(0, 0, 12 * NM_PER_FOOT, 0)).toBe(12 * NM_PER_FOOT);
    expect(distanceNm(0, 0, 3 * NM_PER_FOOT, 4 * NM_PER_FOOT)).toBe(
      5 * NM_PER_FOOT,
    );

    const level = createLevel({ id: "lvl-1" });
    level.nodes.push(
      { id: "n1", x: 0, y: 0 },
      { id: "n2", x: 3 * NM_PER_FOOT, y: 4 * NM_PER_FOOT },
    );
    level.walls.push({
      id: "w1",
      startNodeId: "n1",
      endNodeId: "n2",
      thickness: DEFAULT_WALL_THICKNESS_NM,
    });

    expect(wallLengthNm(level, level.walls[0]!)).toBe(5 * NM_PER_FOOT);
    expect(
      wallLengthNm(level, {
        id: "w-missing",
        startNodeId: "n1",
        endNodeId: "missing",
        thickness: DEFAULT_WALL_THICKNESS_NM,
      }),
    ).toBeNull();
  });
});
