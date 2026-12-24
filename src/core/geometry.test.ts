import { describe, expect, it } from "vitest";
import {
  DEFAULT_IMPERIAL_GRID_NM,
  DEFAULT_MITRE_LIMIT,
  areSegmentsOverlapping,
  computeSnapPoint,
  computeWallPolygons,
  isPointOnSegmentInterior,
  pointAtLengthAlongDirection,
  projectPointOntoSegment,
  splitWallOpenings,
} from "./geometry";
import { DEFAULT_WALL_THICKNESS_NM, createLevel, type Level } from "./model";
import { NM_PER_FOOT, NM_PER_INCH } from "./units";

const HALF = DEFAULT_WALL_THICKNESS_NM / 2;

function hasPoint(
  points: ReadonlyArray<{ x: number; y: number }>,
  x: number,
  y: number,
  tol = 1,
): boolean {
  return points.some((p) => Math.abs(p.x - x) <= tol && Math.abs(p.y - y) <= tol);
}

describe("segment overlap and projection", () => {
  it("detects collinear overlapping segments while allowing touching endpoints", () => {
    const f = NM_PER_FOOT;
    // Identical
    expect(areSegmentsOverlapping(0, 0, 10 * f, 0, 0, 0, 10 * f, 0)).toBe(true);
    // Partial overlap
    expect(areSegmentsOverlapping(0, 0, 10 * f, 0, 5 * f, 0, 15 * f, 0)).toBe(true);
    // Contained (reversed)
    expect(areSegmentsOverlapping(0, 0, 10 * f, 0, 8 * f, 0, 2 * f, 0)).toBe(true);
    // Diagonal collinear overlap
    expect(
      areSegmentsOverlapping(0, 0, 10 * f, 10 * f, 4 * f, 4 * f, 12 * f, 12 * f),
    ).toBe(true);

    // Touching only at endpoint is allowed
    expect(areSegmentsOverlapping(0, 0, 10 * f, 0, 10 * f, 0, 20 * f, 0)).toBe(false);
    // Parallel non-collinear is allowed
    expect(areSegmentsOverlapping(0, 0, 10 * f, 0, 0, f, 10 * f, f)).toBe(false);
    // Perpendicular crossing is not a collinear overlap
    expect(
      areSegmentsOverlapping(0, 0, 10 * f, 0, 5 * f, -5 * f, 5 * f, 5 * f),
    ).toBe(false);
    // Zero-length segment
    expect(areSegmentsOverlapping(0, 0, 0, 0, 0, 0, 10 * f, 0)).toBe(false);
  });

  it("projects points onto segments and checks strict interior membership", () => {
    const f = NM_PER_FOOT;
    const mid = projectPointOntoSegment(5 * f, 2 * f, 0, 0, 10 * f, 0);
    expect(mid.point).toEqual({ x: 5 * f, y: 0 });
    expect(mid.t).toBeCloseTo(0.5);
    expect(mid.distance).toBe(2 * f);

    // Clamps to endpoint beyond segment
    const past = projectPointOntoSegment(15 * f, 0, 0, 0, 10 * f, 0);
    expect(past.point).toEqual({ x: 10 * f, y: 0 });
    expect(past.t).toBe(1);

    expect(isPointOnSegmentInterior(5 * f, 0, 0, 0, 10 * f, 0)).toBe(true);
    expect(isPointOnSegmentInterior(0, 0, 0, 0, 10 * f, 0)).toBe(false);
    expect(isPointOnSegmentInterior(10 * f, 0, 0, 0, 10 * f, 0)).toBe(false);
    expect(isPointOnSegmentInterior(5 * f, f, 0, 0, 10 * f, 0)).toBe(false);
  });

  it("computes points at an exact length along a ray", () => {
    const f = NM_PER_FOOT;
    expect(
      pointAtLengthAlongDirection({ x: 0, y: 0 }, { x: 3 * f, y: 4 * f }, 10 * f),
    ).toEqual({ x: 6 * f, y: 8 * f });
    expect(
      pointAtLengthAlongDirection({ x: f, y: f }, { x: f, y: f }, 10 * f),
    ).toBeNull();
  });
});

describe("computeSnapPoint priority order", () => {
  function makeLevel(): Level {
    const level = createLevel({ id: "lvl-1" });
    level.nodes.push(
      { id: "n1", x: 0, y: 0 },
      { id: "n2", x: 10 * NM_PER_FOOT, y: 0 },
    );
    level.walls.push({
      id: "w1",
      startNodeId: "n1",
      endNodeId: "n2",
      thickness: DEFAULT_WALL_THICKNESS_NM,
    });
    return level;
  }

  it("prioritizes node > wall > angle (45°) > grid", () => {
    const level = makeLevel();
    const inch = NM_PER_INCH;

    // 1. Node beats wall, angle, and grid
    const nodeSnap = computeSnapPoint(2 * inch, 2 * inch, level, {
      anchor: { x: 0, y: 5 * NM_PER_FOOT },
      nodeToleranceNm: 6 * inch,
      wallToleranceNm: 6 * inch,
    });
    expect(nodeSnap).toEqual({ x: 0, y: 0, kind: "node", targetId: "n1" });

    // 2a. Wall midpoint snap catches exact midpoint before general wall snap
    const midSnap = computeSnapPoint(5 * NM_PER_FOOT + 2 * inch, 2 * inch, level, {
      anchor: { x: 5 * NM_PER_FOOT, y: 5 * NM_PER_FOOT },
      nodeToleranceNm: 6 * inch,
      wallToleranceNm: 6 * inch,
    });
    expect(midSnap).toEqual({
      x: 5 * NM_PER_FOOT,
      y: 0,
      kind: "midpoint",
      targetId: "w1",
    });

    // 2b. Wall snap away from midpoint beats angle and grid
    const wallSnap = computeSnapPoint(3 * NM_PER_FOOT, 2 * inch, level, {
      anchor: { x: 3 * NM_PER_FOOT, y: 5 * NM_PER_FOOT },
      nodeToleranceNm: 4 * inch,
      wallToleranceNm: 4 * inch,
    });
    expect(wallSnap).toEqual({
      x: 3 * NM_PER_FOOT,
      y: 0,
      kind: "wall",
      targetId: "w1",
    });

    // 3. 45° angle beats grid when away from nodes/walls
    const angleSnap = computeSnapPoint(
      5 * NM_PER_FOOT,
      5 * NM_PER_FOOT + 2 * inch,
      level,
      {
        anchor: { x: 0, y: 5 * NM_PER_FOOT },
        nodeToleranceNm: 4 * inch,
        wallToleranceNm: 4 * inch,
      },
    );
    expect(angleSnap.kind).toBe("angle");
    expect(angleSnap.y).toBe(5 * NM_PER_FOOT);
    expect(Number.isSafeInteger(angleSnap.x)).toBe(true);

    // Exact 45° diagonal yields exact integer equal legs
    const diagSnap = computeSnapPoint(
      4 * NM_PER_FOOT,
      4 * NM_PER_FOOT + 1.5 * inch,
      level,
      {
        anchor: { x: 0, y: 0 },
        nodeToleranceNm: 2 * inch,
        wallToleranceNm: 2 * inch,
      },
    );
    expect(diagSnap.kind).toBe("angle");
    expect(Math.abs(diagSnap.x)).toBe(Math.abs(diagSnap.y));

    // 4. Grid fallback
    const gridSnap = computeSnapPoint(
      5 * NM_PER_FOOT + 2 * inch,
      5 * NM_PER_FOOT + 1 * inch,
      level,
      {
        nodeToleranceNm: 2 * inch,
        wallToleranceNm: 2 * inch,
        gridStepNm: DEFAULT_IMPERIAL_GRID_NM,
      },
    );
    expect(gridSnap).toEqual({
      x: 5 * NM_PER_FOOT,
      y: 5 * NM_PER_FOOT,
      kind: "grid",
    });
  });

  it("bypasses snapping when disabled and respects ignore sets", () => {
    const level = makeLevel();
    const raw = computeSnapPoint(1234.6, 5678.2, level, {
      snapDisabled: true,
    });
    expect(raw).toEqual({ x: 1235, y: 5678, kind: "none" });

    const ignored = computeSnapPoint(1 * NM_PER_INCH, 1 * NM_PER_INCH, level, {
      ignoreNodeIds: new Set(["n1"]),
      ignoreWallIds: new Set(["w1"]),
      gridStepNm: DEFAULT_IMPERIAL_GRID_NM,
    });
    expect(ignored.kind).toBe("grid");
    expect(ignored.x).toBe(0);
    expect(ignored.y).toBe(0);
  });
});

describe("splitWallOpenings", () => {
  it("reassigns openings cleanly on both sides and rejects straddling splits", () => {
    const f = NM_PER_FOOT;
    const openings = [
      {
        id: "door-left",
        wallId: "w1",
        type: "door" as const,
        offset: 1 * f,
        width: 3 * f,
        height: 7 * f,
        sill: 0,
      },
      {
        id: "win-right",
        wallId: "w1",
        type: "window" as const,
        offset: 6 * f,
        width: 3 * f,
        height: 4 * f,
        sill: 3 * f,
      },
    ];

    const ok = splitWallOpenings(openings, 5 * f);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.firstHalf).toEqual([openings[0]]);
      expect(ok.secondHalf).toEqual([{ ...openings[1]!, offset: 1 * f }]);
    }

    // Touching split boundary is allowed (offset ends right at 4')
    const boundary = splitWallOpenings(openings, 4 * f);
    expect(boundary.ok).toBe(true);

    // Splitting inside the door (at 2.5') is refused
    const bad = splitWallOpenings(openings, Math.round(2.5 * f));
    expect(bad.ok).toBe(false);
  });
});

describe("computeWallPolygons mitred joins", () => {
  it("builds a clean rectangle for a single free-ended wall", () => {
    const level = createLevel({ id: "lvl-1" });
    level.nodes.push({ id: "n1", x: 0, y: 0 }, { id: "n2", x: 10 * NM_PER_FOOT, y: 0 });
    level.walls.push({
      id: "w1",
      startNodeId: "n1",
      endNodeId: "n2",
      thickness: DEFAULT_WALL_THICKNESS_NM,
    });

    const polys = computeWallPolygons(level);
    expect(polys).toHaveLength(1);
    const poly = polys[0]!;
    expect(poly.points).toHaveLength(4);
    expect(poly.mitreClamped).toBe(false);
    expect(hasPoint(poly.points, 0, -HALF)).toBe(true);
    expect(hasPoint(poly.points, 0, HALF)).toBe(true);
    expect(hasPoint(poly.points, 10 * NM_PER_FOOT, -HALF)).toBe(true);
    expect(hasPoint(poly.points, 10 * NM_PER_FOOT, HALF)).toBe(true);
  });

  it("mitres an L join with exact inner and outer corners", () => {
    const level = createLevel({ id: "lvl-1" });
    level.nodes.push(
      { id: "n0", x: 0, y: 0 },
      { id: "n1", x: 10 * NM_PER_FOOT, y: 0 },
      { id: "n2", x: 0, y: 10 * NM_PER_FOOT },
    );
    level.walls.push(
      { id: "w1", startNodeId: "n0", endNodeId: "n1", thickness: DEFAULT_WALL_THICKNESS_NM },
      { id: "w2", startNodeId: "n0", endNodeId: "n2", thickness: DEFAULT_WALL_THICKNESS_NM },
    );

    const polys = computeWallPolygons(level);
    expect(polys).toHaveLength(2);
    for (const poly of polys) {
      expect(poly.mitreClamped).toBe(false);
      expect(hasPoint(poly.points, HALF, HALF)).toBe(true);
      expect(hasPoint(poly.points, -HALF, -HALF)).toBe(true);
      expect(hasPoint(poly.points, 0, 0)).toBe(true);
    }
  });

  it("handles a T join cleanly with continuous opposite face", () => {
    const level = createLevel({ id: "lvl-1" });
    level.nodes.push(
      { id: "nL", x: -5 * NM_PER_FOOT, y: 0 },
      { id: "nC", x: 0, y: 0 },
      { id: "nR", x: 5 * NM_PER_FOOT, y: 0 },
      { id: "nU", x: 0, y: 5 * NM_PER_FOOT },
    );
    level.walls.push(
      { id: "wL", startNodeId: "nL", endNodeId: "nC", thickness: DEFAULT_WALL_THICKNESS_NM },
      { id: "wR", startNodeId: "nC", endNodeId: "nR", thickness: DEFAULT_WALL_THICKNESS_NM },
      { id: "wU", startNodeId: "nC", endNodeId: "nU", thickness: DEFAULT_WALL_THICKNESS_NM },
    );

    const polys = computeWallPolygons(level);
    const byId = new Map(polys.map((p) => [p.wallId, p]));

    expect(hasPoint(byId.get("wL")!.points, -HALF, HALF)).toBe(true);
    expect(hasPoint(byId.get("wL")!.points, 0, -HALF)).toBe(true);
    expect(hasPoint(byId.get("wR")!.points, HALF, HALF)).toBe(true);
    expect(hasPoint(byId.get("wR")!.points, 0, -HALF)).toBe(true);
    expect(hasPoint(byId.get("wU")!.points, -HALF, HALF)).toBe(true);
    expect(hasPoint(byId.get("wU")!.points, HALF, HALF)).toBe(true);
  });

  it("handles an X join with all four inner corners", () => {
    const level = createLevel({ id: "lvl-1" });
    level.nodes.push(
      { id: "nC", x: 0, y: 0 },
      { id: "nE", x: 5 * NM_PER_FOOT, y: 0 },
      { id: "nW", x: -5 * NM_PER_FOOT, y: 0 },
      { id: "nN", x: 0, y: 5 * NM_PER_FOOT },
      { id: "nS", x: 0, y: -5 * NM_PER_FOOT },
    );
    level.walls.push(
      { id: "wE", startNodeId: "nC", endNodeId: "nE", thickness: DEFAULT_WALL_THICKNESS_NM },
      { id: "wW", startNodeId: "nC", endNodeId: "nW", thickness: DEFAULT_WALL_THICKNESS_NM },
      { id: "wN", startNodeId: "nC", endNodeId: "nN", thickness: DEFAULT_WALL_THICKNESS_NM },
      { id: "wS", startNodeId: "nC", endNodeId: "nS", thickness: DEFAULT_WALL_THICKNESS_NM },
    );

    const polys = computeWallPolygons(level);
    expect(polys).toHaveLength(4);
    for (const poly of polys) {
      expect(poly.mitreClamped).toBe(false);
    }

    const byId = new Map(polys.map((p) => [p.wallId, p]));
    expect(hasPoint(byId.get("wE")!.points, HALF, HALF)).toBe(true);
    expect(hasPoint(byId.get("wE")!.points, HALF, -HALF)).toBe(true);
    expect(hasPoint(byId.get("wW")!.points, -HALF, HALF)).toBe(true);
    expect(hasPoint(byId.get("wW")!.points, -HALF, -HALF)).toBe(true);
  });

  it("clamps mitre length on very sharp angles", () => {
    const level = createLevel({ id: "lvl-1" });
    const rad = (10 * Math.PI) / 180;
    const len = 10 * NM_PER_FOOT;
    level.nodes.push(
      { id: "n0", x: 0, y: 0 },
      { id: "n1", x: len, y: 0 },
      { id: "n2", x: Math.round(len * Math.cos(rad)), y: Math.round(len * Math.sin(rad)) },
    );
    level.walls.push(
      { id: "w1", startNodeId: "n0", endNodeId: "n1", thickness: DEFAULT_WALL_THICKNESS_NM },
      { id: "w2", startNodeId: "n0", endNodeId: "n2", thickness: DEFAULT_WALL_THICKNESS_NM },
    );

    const polys = computeWallPolygons(level, DEFAULT_MITRE_LIMIT);
    const maxAllowed = DEFAULT_MITRE_LIMIT * HALF + 2; // +2 nm rounding margin
    for (const poly of polys) {
      expect(poly.mitreClamped).toBe(true);
      for (const pt of poly.points) {
        if (Math.hypot(pt.x, pt.y) < len / 2) {
          expect(Math.hypot(pt.x, pt.y)).toBeLessThanOrEqual(maxAllowed);
        }
      }
    }
  });
});
