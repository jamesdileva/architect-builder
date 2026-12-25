import { describe, expect, it } from "vitest";
import { createLevel, createProject, type Stair } from "./model";
import {
  DEFAULT_STAIR_LANDING_GAP_NM,
  DEFAULT_STAIR_TREAD_RUN_NM,
  DEFAULT_STAIR_WIDTH_NM,
  buildStairGeometryNm,
  collectLevelCutoutsNm,
  computeStairMetrics,
} from "./stairs";
import { NM_PER_FOOT, NM_PER_INCH } from "./units";

const F = NM_PER_FOOT;

function makeStair(overrides?: Partial<Stair>): Stair {
  return {
    id: "st-1",
    kind: "straight",
    x: 0,
    y: 0,
    rotationDeg: 0,
    width: DEFAULT_STAIR_WIDTH_NM,
    totalRise: 8 * F,
    riserCount: 16,
    treadRun: DEFAULT_STAIR_TREAD_RUN_NM,
    turn: "right",
    ...overrides,
  };
}

describe("stair geometry and metrics", () => {
  it("computes exact straight stair metrics, treads, and cut-out polygon", () => {
    const stair = makeStair({ kind: "straight", riserCount: 16, totalRise: 8 * F });
    const metrics = computeStairMetrics(stair);

    expect(metrics.riserHeightNm).toBe(6 * NM_PER_INCH);
    expect(metrics.totalRunNm).toBe(15 * DEFAULT_STAIR_TREAD_RUN_NM);

    const geom = buildStairGeometryNm(stair);
    expect(geom.treads).toHaveLength(15);
    expect(geom.landings).toHaveLength(0);
    expect(geom.treads[0]?.yTopNm).toBe(6 * NM_PER_INCH);
    expect(geom.treads[14]?.yTopNm).toBe(15 * 6 * NM_PER_INCH);
    expect(geom.cutoutPolygons).toHaveLength(1);
    expect(geom.arrowPath).toHaveLength(2);
  });

  it("builds L-shaped stairs for both right and left turns with a square landing", () => {
    const rightStair = makeStair({
      kind: "l",
      turn: "right",
      riserCount: 14,
      firstFlightRisers: 7,
    });
    const geomR = buildStairGeometryNm(rightStair);
    expect(geomR.landings).toHaveLength(1);
    expect(geomR.treads).toHaveLength(6 + 6);
    expect(geomR.arrowPath).toHaveLength(3);
    // Landing is W x W = 3' x 3'
    const landR = geomR.landings[0]!.polygon;
    const widthR = Math.max(...landR.map((p) => p.x)) - Math.min(...landR.map((p) => p.x));
    const heightR = Math.max(...landR.map((p) => p.y)) - Math.min(...landR.map((p) => p.y));
    expect(widthR).toBe(3 * F);
    expect(heightR).toBe(3 * F);
    // Right turn goes toward +Y
    const maxYR = Math.max(...geomR.treads.flatMap((t) => t.polygon.map((p) => p.y)));
    expect(maxYR).toBeGreaterThan(3 * F);

    const leftStair = makeStair({
      kind: "l",
      turn: "left",
      riserCount: 14,
      firstFlightRisers: 7,
    });
    const geomL = buildStairGeometryNm(leftStair);
    // Left turn goes toward -Y
    const minYL = Math.min(...geomL.treads.flatMap((t) => t.polygon.map((p) => p.y)));
    expect(minYL).toBeLessThan(0);
  });

  it("builds U-shaped stairs with parallel reversed flight and gap landing", () => {
    const uStair = makeStair({
      kind: "u",
      turn: "right",
      riserCount: 16,
      firstFlightRisers: 8,
      landingGap: DEFAULT_STAIR_LANDING_GAP_NM,
    });
    const geom = buildStairGeometryNm(uStair);
    expect(geom.landings).toHaveLength(1);
    expect(geom.treads).toHaveLength(7 + 7);
    expect(geom.arrowPath).toHaveLength(4);

    // Full landing spans 2 * width + gap along Y
    const land = geom.landings[0]!.polygon;
    const spanY = Math.max(...land.map((p) => p.y)) - Math.min(...land.map((p) => p.y));
    expect(spanY).toBe(2 * DEFAULT_STAIR_WIDTH_NM + DEFAULT_STAIR_LANDING_GAP_NM);
  });

  it("rotates stair treads and cut-out polygon accurately by 90°", () => {
    const stair = makeStair({
      kind: "straight",
      x: 2 * F,
      y: 3 * F,
      rotationDeg: 90,
      riserCount: 5,
    });
    const geom = buildStairGeometryNm(stair);
    // Rotating local +X by +90° points along +Y
    const start = geom.arrowPath[0]!;
    const end = geom.arrowPath[1]!;
    expect(end.y).toBeGreaterThan(start.y);
    expect(Math.abs(end.x - start.x)).toBeLessThanOrEqual(2);
  });

  it("collects stairwell cut-outs only on the targeted upper level", () => {
    const project = createProject({
      id: "p1",
      initialLevelId: "lvl-1",
    });
    project.levels.push(createLevel({ id: "lvl-2", name: "Level 2", elevation: 8 * F }));
    project.levels[0]!.stairs.push(makeStair({ targetLevelId: "lvl-2" }));

    expect(collectLevelCutoutsNm(project, "lvl-1")).toHaveLength(0);
    expect(collectLevelCutoutsNm(project, "lvl-2")).toHaveLength(1);
  });
});
