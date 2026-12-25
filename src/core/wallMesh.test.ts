import { describe, expect, it } from "vitest";
import {
  DEFAULT_LEVEL_HEIGHT_NM,
  DEFAULT_WALL_THICKNESS_NM,
  createLevel,
  type Level,
} from "./model";
import { NM_PER_FOOT } from "./units";
import {
  buildOpeningInsertsNm,
  buildWallSegmentsNm,
  computeLevelBoundsNm,
} from "./wallMesh";

function makeWallLevel(lengthFt: number, heightFt = 8): Level {
  const level = createLevel({ id: "lvl-1", height: heightFt * NM_PER_FOOT });
  level.nodes.push(
    { id: "n1", x: 0, y: 0 },
    { id: "n2", x: lengthFt * NM_PER_FOOT, y: 0 },
  );
  level.walls.push({
    id: "w1",
    startNodeId: "n1",
    endNodeId: "n2",
    thickness: DEFAULT_WALL_THICKNESS_NM,
  });
  return level;
}

function totalSegmentArea(
  segments: ReadonlyArray<{
    uStart: number;
    uEnd: number;
    yBottom: number;
    yTop: number;
  }>,
): number {
  return segments.reduce(
    (sum, s) => sum + (s.uEnd - s.uStart) * (s.yTop - s.yBottom),
    0,
  );
}

describe("buildWallSegmentsNm", () => {
  it("returns one full-height box for a solid wall with no openings", () => {
    const level = makeWallLevel(12);
    const segments = buildWallSegmentsNm(level, level.walls[0]!);
    expect(segments).toEqual([
      {
        kind: "pier",
        uStart: 0,
        uEnd: 12 * NM_PER_FOOT,
        yBottom: 0,
        yTop: DEFAULT_LEVEL_HEIGHT_NM,
        thickness: DEFAULT_WALL_THICKNESS_NM,
      },
    ]);
  });

  it("splits a wall around a door into left pier, header, and right pier", () => {
    const f = NM_PER_FOOT;
    const level = makeWallLevel(10);
    level.openings.push({
      id: "d1",
      wallId: "w1",
      type: "door",
      offset: 2 * f,
      width: 3 * f,
      height: 7 * f,
      sill: 0,
      swing: "out-right",
    });

    const segments = buildWallSegmentsNm(level, level.walls[0]!);
    expect(segments.map((s) => s.kind)).toEqual(["pier", "header", "pier"]);
    expect(segments[0]).toMatchObject({ uStart: 0, uEnd: 2 * f, yBottom: 0, yTop: 8 * f });
    expect(segments[1]).toMatchObject({ uStart: 2 * f, uEnd: 5 * f, yBottom: 7 * f, yTop: 8 * f });
    expect(segments[2]).toMatchObject({ uStart: 5 * f, uEnd: 10 * f, yBottom: 0, yTop: 8 * f });

    // Exact area conservation invariant
    expect(totalSegmentArea(segments) + 3 * f * 7 * f).toBe(10 * f * 8 * f);

    const inserts = buildOpeningInsertsNm(level, level.walls[0]!);
    expect(inserts).toEqual([
      {
        openingId: "d1",
        type: "door",
        uStart: 2 * f,
        uEnd: 5 * f,
        yBottom: 0,
        yTop: 7 * f,
        swing: "out-right",
      },
    ]);
  });

  it("splits a wall around a window into pier, sill, header, and pier", () => {
    const f = NM_PER_FOOT;
    const level = makeWallLevel(12);
    level.openings.push({
      id: "win1",
      wallId: "w1",
      type: "window",
      offset: 4 * f,
      width: 4 * f,
      height: 4 * f,
      sill: 3 * f,
    });

    const segments = buildWallSegmentsNm(level, level.walls[0]!);
    expect(segments.map((s) => s.kind)).toEqual(["pier", "sill", "header", "pier"]);
    expect(segments[1]).toMatchObject({ uStart: 4 * f, uEnd: 8 * f, yBottom: 0, yTop: 3 * f });
    expect(segments[2]).toMatchObject({ uStart: 4 * f, uEnd: 8 * f, yBottom: 7 * f, yTop: 8 * f });
    expect(totalSegmentArea(segments) + 4 * f * 4 * f).toBe(12 * f * 8 * f);
  });

  it("handles edge-to-edge and flush openings without zero-width piers", () => {
    const f = NM_PER_FOOT;
    const level = makeWallLevel(6);
    level.openings.push(
      {
        id: "d1",
        wallId: "w1",
        type: "door",
        offset: 0,
        width: 3 * f,
        height: 8 * f,
        sill: 0,
      },
      {
        id: "win1",
        wallId: "w1",
        type: "window",
        offset: 3 * f,
        width: 3 * f,
        height: 4 * f,
        sill: 2 * f,
      },
    );

    const segments = buildWallSegmentsNm(level, level.walls[0]!);
    // Door fills full height [0..3'] (no pier, no sill, no header).
    // Window [3..6'] yields only sill + header.
    expect(segments.map((s) => s.kind)).toEqual(["sill", "header"]);
    expect(totalSegmentArea(segments) + 3 * f * 8 * f + 3 * f * 4 * f).toBe(
      6 * f * 8 * f,
    );
  });

  it("respects custom wall height override and computes padded bounds", () => {
    const f = NM_PER_FOOT;
    const level = makeWallLevel(10, 8);
    level.walls[0]!.height = 10 * f;

    const segments = buildWallSegmentsNm(level, level.walls[0]!);
    expect(segments[0]?.yTop).toBe(10 * f);

    expect(computeLevelBoundsNm(level, f)).toEqual({
      minX: -f,
      maxX: 11 * f,
      minY: -f,
      maxY: f,
    });
    expect(computeLevelBoundsNm(createLevel({ id: "empty" }))).toBeNull();
  });
});
