import type { Point2D } from "./geometry";
import type { Project, Stair } from "./model";
import { NM_PER_FOOT, NM_PER_INCH } from "./units";

export const DEFAULT_STAIR_WIDTH_NM = 3 * NM_PER_FOOT;
export const DEFAULT_STAIR_TREAD_RUN_NM = 10 * NM_PER_INCH;
export const DEFAULT_STAIR_RISER_COUNT = 14;
export const DEFAULT_STAIR_LANDING_GAP_NM = 4 * NM_PER_INCH;

export interface StairMetrics {
  riserCount: number;
  /** Individual riser height rounded to integer nm. */
  riserHeightNm: number;
  treadRunNm: number;
  /** Total horizontal run of all treads along flight axes. */
  totalRunNm: number;
  firstFlightRisers: number;
  secondFlightRisers: number;
  landingGapNm: number;
}

export interface StairBoxPolygon {
  polygon: Point2D[];
  yBottomNm: number;
  yTopNm: number;
}

export interface StairGeometryNm {
  metrics: StairMetrics;
  treads: StairBoxPolygon[];
  landings: StairBoxPolygon[];
  /** Walking-direction centerline polyline (start -> end) for 2D UP arrow. */
  arrowPath: Point2D[];
  /** Outer bounding rectangle(s) forming stairwell cut-out polygon(s) on the upper level. */
  cutoutPolygons: Point2D[][];
}

export function computeStairMetrics(stair: Stair): StairMetrics {
  const riserCount = Math.max(2, Math.round(stair.riserCount));
  const riserHeightNm = Math.round(stair.totalRise / riserCount);
  const treadRunNm = stair.treadRun;
  const landingGapNm = stair.landingGap ?? DEFAULT_STAIR_LANDING_GAP_NM;

  if (stair.kind === "straight") {
    return {
      riserCount,
      riserHeightNm,
      treadRunNm,
      totalRunNm: (riserCount - 1) * treadRunNm,
      firstFlightRisers: riserCount,
      secondFlightRisers: 0,
      landingGapNm,
    };
  }

  const rawFirst = stair.firstFlightRisers ?? Math.floor(riserCount / 2);
  const firstFlightRisers = Math.max(1, Math.min(riserCount - 1, Math.round(rawFirst)));
  const secondFlightRisers = riserCount - firstFlightRisers;
  const firstTreads = Math.max(0, firstFlightRisers - 1);
  const secondTreads = Math.max(0, secondFlightRisers - 1);

  return {
    riserCount,
    riserHeightNm,
    treadRunNm,
    totalRunNm: (firstTreads + secondTreads) * treadRunNm,
    firstFlightRisers,
    secondFlightRisers,
    landingGapNm,
  };
}

function localRect(x0: number, y0: number, x1: number, y1: number): Point2D[] {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

function transformPoint(
  local: Point2D,
  originX: number,
  originY: number,
  cos: number,
  sin: number,
): Point2D {
  return {
    x: Math.round(originX + local.x * cos - local.y * sin),
    y: Math.round(originY + local.x * sin + local.y * cos),
  };
}

function boundsPolygon(polygons: ReadonlyArray<ReadonlyArray<Point2D>>): Point2D[] {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const poly of polygons) {
    for (const pt of poly) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  return localRect(minX, minY, maxX, maxY);
}

/**
 * Computes exact world-space stair treads, landings, UP arrow path, and
 * upper-floor stairwell cut-out polygon(s) in integer nanometres.
 *
 * Local coordinates before rotation:
 * - Flight 1 starts at x = 0 and runs along +X, width spanning y in [0, W].
 * - Turn direction:
 *   - "right" turns toward +Y (clockwise in plan view where +Y points down).
 *   - "left" turns toward -Y (counterclockwise in plan view).
 */
export function buildStairGeometryNm(stair: Stair): StairGeometryNm {
  const metrics = computeStairMetrics(stair);
  const rad = (stair.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const toWorld = (pt: Point2D) => transformPoint(pt, stair.x, stair.y, cos, sin);

  const W = stair.width;
  const R = metrics.treadRunNm;
  const N = metrics.riserCount;
  const totalRise = stair.totalRise;
  const turnSign = stair.turn === "right" ? 1 : -1;

  const stepTopY = (riserIndex1Based: number) =>
    Math.round((totalRise * riserIndex1Based) / N);

  const localTreads: StairBoxPolygon[] = [];
  const localLandings: StairBoxPolygon[] = [];
  const localArrow: Point2D[] = [];
  const localCutouts: Point2D[][] = [];

  if (stair.kind === "straight") {
    // Steps rise from x = 0 to x = (N - 1) * R (top riser meets upper floor edge).
    const treadCount = N - 1;
    for (let i = 0; i < treadCount; i++) {
      localTreads.push({
        polygon: localRect(i * R, 0, (i + 1) * R, W),
        yBottomNm: 0,
        yTopNm: stepTopY(i + 1),
      });
    }
    const len = Math.max(R, treadCount * R);
    localArrow.push({ x: R * 0.25, y: W / 2 }, { x: len - R * 0.25, y: W / 2 });
    localCutouts.push(localRect(0, 0, len, W));
  } else if (stair.kind === "l") {
    const f1 = metrics.firstFlightRisers;
    const f1Treads = Math.max(0, f1 - 1);
    const f2Treads = Math.max(0, metrics.secondFlightRisers - 1);
    const f1Len = f1Treads * R;

    for (let i = 0; i < f1Treads; i++) {
      localTreads.push({
        polygon: localRect(i * R, 0, (i + 1) * R, W),
        yBottomNm: 0,
        yTopNm: stepTopY(i + 1),
      });
    }

    // Square W x W landing at the end of Flight 1.
    const landingY = stepTopY(f1);
    localLandings.push({
      polygon: localRect(f1Len, 0, f1Len + W, W),
      yBottomNm: 0,
      yTopNm: landingY,
    });

    // Flight 2 turns 90° from the landing edge.
    const f2StartY = turnSign > 0 ? W : 0;
    for (let j = 0; j < f2Treads; j++) {
      const ya = f2StartY + turnSign * j * R;
      const yb = f2StartY + turnSign * (j + 1) * R;
      localTreads.push({
        polygon: localRect(f1Len, Math.min(ya, yb), f1Len + W, Math.max(ya, yb)),
        yBottomNm: 0,
        yTopNm: stepTopY(f1 + j + 1),
      });
    }

    const f2EndY = f2StartY + turnSign * f2Treads * R;
    localArrow.push(
      { x: R * 0.25, y: W / 2 },
      { x: f1Len + W / 2, y: W / 2 },
      { x: f1Len + W / 2, y: f2EndY - turnSign * R * 0.25 },
    );

    const cut1 = localRect(0, 0, f1Len + W, W);
    const cut2 =
      f2Treads > 0
        ? localRect(
            f1Len,
            Math.min(f2StartY, f2EndY),
            f1Len + W,
            Math.max(f2StartY, f2EndY),
          )
        : cut1;
    localCutouts.push(boundsPolygon([cut1, cut2]));
  } else {
    // U stair: Flight 1 goes +X, double-wide landing + gap, Flight 2 returns -X.
    const f1 = metrics.firstFlightRisers;
    const f1Treads = Math.max(0, f1 - 1);
    const f2Treads = Math.max(0, metrics.secondFlightRisers - 1);
    const f1Len = f1Treads * R;
    const gap = metrics.landingGapNm;

    for (let i = 0; i < f1Treads; i++) {
      localTreads.push({
        polygon: localRect(i * R, 0, (i + 1) * R, W),
        yBottomNm: 0,
        yTopNm: stepTopY(i + 1),
      });
    }

    const f2y0 = turnSign > 0 ? W + gap : -(W + gap);
    const f2y1 = turnSign > 0 ? 2 * W + gap : -gap;
    const landMinY = Math.min(0, W, f2y0, f2y1);
    const landMaxY = Math.max(0, W, f2y0, f2y1);

    const landingY = stepTopY(f1);
    localLandings.push({
      polygon: localRect(f1Len, landMinY, f1Len + W, landMaxY),
      yBottomNm: 0,
      yTopNm: landingY,
    });

    for (let j = 0; j < f2Treads; j++) {
      const xa = f1Len - (j + 1) * R;
      const xb = f1Len - j * R;
      localTreads.push({
        polygon: localRect(xa, f2y0, xb, f2y1),
        yBottomNm: 0,
        yTopNm: stepTopY(f1 + j + 1),
      });
    }

    const f2CenterY = (f2y0 + f2y1) / 2;
    const f2EndX = f1Len - f2Treads * R;
    localArrow.push(
      { x: R * 0.25, y: W / 2 },
      { x: f1Len + W / 2, y: W / 2 },
      { x: f1Len + W / 2, y: f2CenterY },
      { x: f2EndX + R * 0.25, y: f2CenterY },
    );

    const minX = Math.min(0, f2EndX);
    const maxX = f1Len + W;
    localCutouts.push(localRect(minX, landMinY, maxX, landMaxY));
  }

  return {
    metrics,
    treads: localTreads.map((t) => ({
      ...t,
      polygon: t.polygon.map(toWorld),
    })),
    landings: localLandings.map((l) => ({
      ...l,
      polygon: l.polygon.map(toWorld),
    })),
    arrowPath: localArrow.map(toWorld),
    cutoutPolygons: localCutouts.map((c) => c.map(toWorld)),
  };
}

/**
 * Collects stairwell cut-out polygons on `levelId` generated by stairs on any
 * level whose `targetLevelId === levelId`.
 */
export function collectLevelCutoutsNm(
  project: Project,
  levelId: string,
): Point2D[][] {
  const cutouts: Point2D[][] = [];
  for (const level of project.levels) {
    for (const stair of level.stairs) {
      if (stair.targetLevelId !== levelId) {
        continue;
      }
      const geom = buildStairGeometryNm(stair);
      cutouts.push(...geom.cutoutPolygons);
    }
  }
  return cutouts;
}
