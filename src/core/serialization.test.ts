import { describe, expect, it } from "vitest";
import { DEFAULT_LEVEL_HEIGHT_NM, DEFAULT_WALL_THICKNESS_NM, createProject } from "./model";
import {
  deserializeProject,
  migrateAndValidateProject,
  serializeProject,
  validateProject,
} from "./serialization";
import { NM_PER_FOOT, NM_PER_INCH } from "./units";

function makeSampleProject() {
  const project = createProject({
    id: "proj-1",
    name: "Sample House",
    displayUnit: "imperial",
    initialLevelId: "lvl-1",
  });
  project.levels[0]!.nodes.push(
    { id: "n1", x: 0, y: 0 },
    { id: "n2", x: 12 * NM_PER_FOOT, y: 0 },
  );
  project.levels[0]!.walls.push({
    id: "w1",
    startNodeId: "n1",
    endNodeId: "n2",
    thickness: 6 * NM_PER_INCH,
  });
  project.levels[0]!.openings.push({
    id: "o1",
    wallId: "w1",
    type: "door",
    offset: 2 * NM_PER_FOOT,
    width: 3 * NM_PER_FOOT,
    height: 7 * NM_PER_FOOT,
    sill: 0,
    swing: "in-left",
  });
  project.levels[0]!.rooms.push({
    id: "r1",
    name: "Living Room",
    anchorX: 6 * NM_PER_FOOT,
    anchorY: 5 * NM_PER_FOOT,
  });
  return project;
}

describe("project serialization and validation", () => {
  it("round-trips a valid project with exact integer nanometres", () => {
    const project = makeSampleProject();
    const json = serializeProject(project, true);
    const result = deserializeProject(json);

    expect(result).toEqual({ ok: true, value: project });
  });

  it("migrates a legacy v0 project fixture cleanly to schemaVersion 2", () => {
    const legacyV0 = {
      schemaVersion: 0,
      id: "old-proj",
      name: "Old Plan",
      levels: [
        {
          nodes: [
            { id: "n1", x: 0, y: 0 },
            { id: "n2", x: 10 * NM_PER_FOOT, y: 0 },
          ],
          walls: [{ id: "w1", startNodeId: "n1", endNodeId: "n2" }],
        },
      ],
    };

    const result = migrateAndValidateProject(legacyV0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.schemaVersion).toBe(2);
      expect(result.value.displayUnit).toBe("imperial");
      expect(result.value.levels[0]?.id).toBe("lvl-1");
      expect(result.value.levels[0]?.name).toBe("Level 1");
      expect(result.value.levels[0]?.elevation).toBe(0);
      expect(result.value.levels[0]?.height).toBe(DEFAULT_LEVEL_HEIGHT_NM);
      expect(result.value.levels[0]?.walls[0]?.thickness).toBe(
        DEFAULT_WALL_THICKNESS_NM,
      );
      expect(result.value.levels[0]?.openings).toEqual([]);
      expect(result.value.levels[0]?.rooms).toEqual([]);
      expect(result.value.levels[0]?.stairs).toEqual([]);
    }
  });

  it("migrates an old v1 project fixture cleanly to schemaVersion 2", () => {
    const legacyV1 = {
      schemaVersion: 1,
      id: "v1-proj",
      name: "V1 Plan",
      displayUnit: "imperial",
      levels: [
        {
          id: "lvl-1",
          name: "Level 1",
          elevation: 0,
          height: DEFAULT_LEVEL_HEIGHT_NM,
          nodes: [
            { id: "n1", x: 0, y: 0 },
            { id: "n2", x: 12 * NM_PER_FOOT, y: 0 },
          ],
          walls: [
            {
              id: "w1",
              startNodeId: "n1",
              endNodeId: "n2",
              thickness: DEFAULT_WALL_THICKNESS_NM,
            },
          ],
          openings: [],
          rooms: [],
        },
      ],
    };

    const result = migrateAndValidateProject(legacyV1);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.schemaVersion).toBe(2);
      expect(result.value.levels[0]?.stairs).toEqual([]);
      expect(result.value.levels[0]?.walls).toHaveLength(1);
    }
  });

  it("rejects invalid stair definitions and dangling targetLevelId", () => {
    const badRisers = makeSampleProject();
    badRisers.levels[0]!.stairs.push({
      id: "st1",
      kind: "straight",
      x: 0,
      y: 0,
      rotationDeg: 0,
      width: 3 * NM_PER_FOOT,
      totalRise: 8 * NM_PER_FOOT,
      riserCount: 1,
      treadRun: 10 * NM_PER_INCH,
      turn: "right",
    });
    expect(validateProject(badRisers).ok).toBe(false);

    const badTarget = makeSampleProject();
    badTarget.levels[0]!.stairs.push({
      id: "st1",
      kind: "straight",
      x: 0,
      y: 0,
      rotationDeg: 0,
      width: 3 * NM_PER_FOOT,
      totalRise: 8 * NM_PER_FOOT,
      riserCount: 14,
      treadRun: 10 * NM_PER_INCH,
      turn: "right",
      targetLevelId: "missing-lvl",
    });
    expect(validateProject(badTarget).ok).toBe(false);
  });

  it("rejects malformed JSON and future schema versions", () => {
    expect(deserializeProject("{bad json").ok).toBe(false);

    const future = { ...makeSampleProject(), schemaVersion: 99 };
    expect(migrateAndValidateProject(future).ok).toBe(false);
    expect(validateProject(future).ok).toBe(false);
  });

  it("rejects invalid units, float coordinates, bad dimensions, and dangling references", () => {
    const badUnit = { ...makeSampleProject(), displayUnit: "yards" };
    expect(validateProject(badUnit).ok).toBe(false);

    const floatCoord = makeSampleProject();
    floatCoord.levels[0]!.nodes[0]!.x = 1.5;
    expect(validateProject(floatCoord).ok).toBe(false);

    const zeroThickness = makeSampleProject();
    zeroThickness.levels[0]!.walls[0]!.thickness = 0;
    expect(validateProject(zeroThickness).ok).toBe(false);

    const dupNode = makeSampleProject();
    dupNode.levels[0]!.nodes.push({ id: "n1", x: 100, y: 100 });
    expect(validateProject(dupNode).ok).toBe(false);

    const danglingWall = makeSampleProject();
    danglingWall.levels[0]!.walls[0]!.endNodeId = "missing";
    expect(validateProject(danglingWall).ok).toBe(false);

    const danglingOpening = makeSampleProject();
    danglingOpening.levels[0]!.openings[0]!.wallId = "missing-wall";
    expect(validateProject(danglingOpening).ok).toBe(false);

    const emptyLevels = { ...makeSampleProject(), levels: [] };
    expect(validateProject(emptyLevels).ok).toBe(false);
  });
});
