import {
  isSafeIntNm,
  wallLengthNm,
  type DisplayUnit,
  type DoorSwing,
  type Level,
  type Node,
  type Opening,
  type Wall,
} from "./model";
import { NM_PER_CM, NM_PER_FOOT, NM_PER_INCH } from "./units";

export interface Point2D {
  x: number;
  y: number;
}

/** Default collinearity / overlap tolerance: 1 µm (1,000 nm). */
export const DEFAULT_COLLINEAR_TOLERANCE_NM = 1_000;

/** Default snap tolerance in world coordinates: 6" (152.4 mm). */
export const DEFAULT_NODE_SNAP_TOLERANCE_NM = 6 * NM_PER_INCH;
export const DEFAULT_WALL_SNAP_TOLERANCE_NM = 4 * NM_PER_INCH;
export const DEFAULT_ANGLE_SNAP_DEG = 5;

/** Default grid spacing by display unit. */
export const DEFAULT_IMPERIAL_GRID_NM = 6 * NM_PER_INCH;
export const DEFAULT_METRIC_GRID_NM = 10 * NM_PER_CM;

/** Default maximum mitre length multiplier relative to max adjacent half-thickness. */
export const DEFAULT_MITRE_LIMIT = 4;

export interface SegmentProjection {
  /** Closest point on the segment, rounded to integer nm. */
  point: Point2D;
  /** Unrounded parameter t in [0, 1] along the segment from start to end. */
  t: number;
  /** Euclidean distance from query point to the closest point on the segment. */
  distance: number;
}

export function defaultGridStepNm(displayUnit: DisplayUnit): number {
  return displayUnit === "imperial"
    ? DEFAULT_IMPERIAL_GRID_NM
    : DEFAULT_METRIC_GRID_NM;
}

/**
 * Projects a point onto a finite segment AB and returns the closest point,
 * clamped parameter t in [0, 1], and Euclidean distance.
 */
export function projectPointOntoSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): SegmentProjection {
  const vx = bx - ax;
  const vy = by - ay;
  const len = Math.hypot(vx, vy);
  if (len === 0) {
    return {
      point: { x: Math.round(ax), y: Math.round(ay) },
      t: 0,
      distance: Math.hypot(px - ax, py - ay),
    };
  }

  const ux = vx / len;
  const uy = vy / len;
  const rawProj = (px - ax) * ux + (py - ay) * uy;
  const clamped = Math.max(0, Math.min(len, rawProj));
  const cx = ax + ux * clamped;
  const cy = ay + uy * clamped;

  return {
    point: { x: Math.round(cx), y: Math.round(cy) },
    t: clamped / len,
    distance: Math.hypot(px - cx, py - cy),
  };
}

/**
 * Checks whether two finite segments AB and CD are collinear and share a
 * strictly positive overlapping length (touching only at endpoints returns false).
 */
export function areSegmentsOverlapping(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  toleranceNm = DEFAULT_COLLINEAR_TOLERANCE_NM,
): boolean {
  const vx = bx - ax;
  const vy = by - ay;
  const lenAB = Math.hypot(vx, vy);
  const wx = dx - cx;
  const wy = dy - cy;
  const lenCD = Math.hypot(wx, wy);
  if (lenAB === 0 || lenCD === 0) {
    return false;
  }

  // Use unit vectors so perpendicular distance never overflows safe integer math.
  const ux = vx / lenAB;
  const uy = vy / lenAB;

  const perpC = Math.abs((cx - ax) * uy - (cy - ay) * ux);
  const perpD = Math.abs((dx - ax) * uy - (dy - ay) * ux);
  if (perpC > toleranceNm || perpD > toleranceNm) {
    return false;
  }

  const tC = (cx - ax) * ux + (cy - ay) * uy;
  const tD = (dx - ax) * ux + (dy - ay) * uy;
  const minCD = Math.min(tC, tD);
  const maxCD = Math.max(tC, tD);

  const overlap = Math.min(lenAB, maxCD) - Math.max(0, minCD);
  return overlap > toleranceNm;
}

/**
 * Checks whether a point P lies strictly in the interior of segment AB
 * (within perpendicular tolerance and away from both endpoints).
 */
export function isPointOnSegmentInterior(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  toleranceNm = DEFAULT_COLLINEAR_TOLERANCE_NM,
): boolean {
  const len = Math.hypot(bx - ax, by - ay);
  if (len <= toleranceNm * 2) {
    return false;
  }
  const proj = projectPointOntoSegment(px, py, ax, ay, bx, by);
  if (proj.distance > toleranceNm) {
    return false;
  }
  const distFromStart = proj.t * len;
  const distFromEnd = (1 - proj.t) * len;
  return distFromStart > toleranceNm && distFromEnd > toleranceNm;
}

/**
 * Finds the first wall on a level whose interior contains point (x, y).
 */
export function findWallContainingPoint(
  level: Level,
  x: number,
  y: number,
  toleranceNm = DEFAULT_COLLINEAR_TOLERANCE_NM,
): Wall | null {
  const nodeMap = new Map<string, Node>(level.nodes.map((n) => [n.id, n]));
  for (const wall of level.walls) {
    const start = nodeMap.get(wall.startNodeId);
    const end = nodeMap.get(wall.endNodeId);
    if (!start || !end) {
      continue;
    }
    if (
      isPointOnSegmentInterior(
        x,
        y,
        start.x,
        start.y,
        end.x,
        end.y,
        toleranceNm,
      )
    ) {
      return wall;
    }
  }
  return null;
}

export type SnapKind = "node" | "midpoint" | "wall" | "angle" | "grid" | "none";

export interface SnapResult {
  x: number;
  y: number;
  kind: SnapKind;
  targetId?: string;
}

export interface SnapOptions {
  /** Active anchor point (e.g. current wall start) used for 45° angle snapping. */
  anchor?: Point2D;
  /** Disable all snapping (e.g. when holding Alt or Snap toggle is off). */
  snapDisabled?: boolean;
  nodeToleranceNm?: number;
  wallToleranceNm?: number;
  angleToleranceDeg?: number;
  gridStepNm?: number;
  /** Optional node IDs to ignore when snapping (e.g. node currently being dragged). */
  ignoreNodeIds?: ReadonlySet<string>;
  /** Optional wall IDs to ignore when snapping (e.g. walls connected to dragged node). */
  ignoreWallIds?: ReadonlySet<string>;
}

/**
 * Computes the snapped integer-nm point in strict priority order:
 * 1. node
 * 2. wall
 * 3. angle (45°)
 * 4. grid
 */
export function computeSnapPoint(
  rawX: number,
  rawY: number,
  level: Level,
  options?: SnapOptions,
): SnapResult {
  if (options?.snapDisabled) {
    return { x: Math.round(rawX), y: Math.round(rawY), kind: "none" };
  }

  const nodeTol = options?.nodeToleranceNm ?? DEFAULT_NODE_SNAP_TOLERANCE_NM;
  const wallTol = options?.wallToleranceNm ?? DEFAULT_WALL_SNAP_TOLERANCE_NM;
  const angleTolDeg = options?.angleToleranceDeg ?? DEFAULT_ANGLE_SNAP_DEG;
  const gridStep = options?.gridStepNm ?? DEFAULT_IMPERIAL_GRID_NM;
  const ignoreNodes = options?.ignoreNodeIds;
  const ignoreWalls = options?.ignoreWallIds;

  // 1. Node snap
  let bestNode: Node | null = null;
  let bestNodeDist = nodeTol;
  for (const node of level.nodes) {
    if (ignoreNodes?.has(node.id)) {
      continue;
    }
    const dist = Math.hypot(rawX - node.x, rawY - node.y);
    if (dist <= bestNodeDist) {
      bestNodeDist = dist;
      bestNode = node;
    }
  }
  if (bestNode) {
    return {
      x: bestNode.x,
      y: bestNode.y,
      kind: "node",
      targetId: bestNode.id,
    };
  }

  // 2a. Wall midpoint snap (magnetic catch on exact midpoint before general wall snap)
  const nodeMap = new Map<string, Node>(level.nodes.map((n) => [n.id, n]));
  let bestMidpoint: { wallId: string; point: Point2D; dist: number } | null = null;
  for (const wall of level.walls) {
    if (ignoreWalls?.has(wall.id)) {
      continue;
    }
    const start = nodeMap.get(wall.startNodeId);
    const end = nodeMap.get(wall.endNodeId);
    if (!start || !end) {
      continue;
    }
    const midX = Math.round((start.x + end.x) / 2);
    const midY = Math.round((start.y + end.y) / 2);
    const dist = Math.hypot(rawX - midX, rawY - midY);
    if (dist <= nodeTol && (!bestMidpoint || dist < bestMidpoint.dist)) {
      bestMidpoint = {
        wallId: wall.id,
        point: { x: midX, y: midY },
        dist,
      };
    }
  }
  if (bestMidpoint) {
    return {
      x: bestMidpoint.point.x,
      y: bestMidpoint.point.y,
      kind: "midpoint",
      targetId: bestMidpoint.wallId,
    };
  }

  // 2b. Wall snap
  let bestWall: { wallId: string; point: Point2D; dist: number } | null = null;
  for (const wall of level.walls) {
    if (ignoreWalls?.has(wall.id)) {
      continue;
    }
    const start = nodeMap.get(wall.startNodeId);
    const end = nodeMap.get(wall.endNodeId);
    if (!start || !end) {
      continue;
    }
    const proj = projectPointOntoSegment(
      rawX,
      rawY,
      start.x,
      start.y,
      end.x,
      end.y,
    );
    if (proj.distance <= wallTol && (!bestWall || proj.distance < bestWall.dist)) {
      bestWall = { wallId: wall.id, point: proj.point, dist: proj.distance };
    }
  }
  if (bestWall) {
    return {
      x: bestWall.point.x,
      y: bestWall.point.y,
      kind: "wall",
      targetId: bestWall.wallId,
    };
  }

  // 3. Angle snap (45° increments relative to anchor)
  if (options?.anchor) {
    const dx = rawX - options.anchor.x;
    const dy = rawY - options.anchor.y;
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      const rawAngleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const stepDeg = 45;
      const snappedStep = Math.round(rawAngleDeg / stepDeg);
      const snappedAngleDeg = snappedStep * stepDeg;
      let diff = Math.abs(rawAngleDeg - snappedAngleDeg);
      if (diff > 180) {
        diff = 360 - diff;
      }
      if (diff <= angleTolDeg) {
        const rad = (snappedAngleDeg * Math.PI) / 180;
        const projLen =
          dx * Math.cos(rad) + dy * Math.sin(rad);
        const clampedLen = Math.max(0, projLen);
        const normalizedStep = ((snappedStep % 8) + 8) % 8;

        // Cardinal directions keep the perpendicular axis exact.
        if (normalizedStep === 0 || normalizedStep === 4) {
          const sign = normalizedStep === 0 ? 1 : -1;
          return {
            x: Math.round(options.anchor.x + sign * clampedLen),
            y: options.anchor.y,
            kind: "angle",
          };
        }
        if (normalizedStep === 2 || normalizedStep === 6) {
          const sign = normalizedStep === 2 ? 1 : -1;
          return {
            x: options.anchor.x,
            y: Math.round(options.anchor.y + sign * clampedLen),
            kind: "angle",
          };
        }

        // Diagonals keep |dx| === |dy| as exact integers.
        const sx = Math.cos(rad) >= 0 ? 1 : -1;
        const sy = Math.sin(rad) >= 0 ? 1 : -1;
        const leg = Math.round(clampedLen / Math.SQRT2);
        return {
          x: options.anchor.x + sx * leg,
          y: options.anchor.y + sy * leg,
          kind: "angle",
        };
      }
    }
  }

  // 4. Grid snap
  if (gridStep > 0) {
    return {
      x: Math.round(rawX / gridStep) * gridStep,
      y: Math.round(rawY / gridStep) * gridStep,
      kind: "grid",
    };
  }

  return { x: Math.round(rawX), y: Math.round(rawY), kind: "none" };
}

/**
 * Computes a point along the ray from `origin` toward `target` at an exact
 * integer nanometre length. Returns null if origin and target coincide.
 */
export function pointAtLengthAlongDirection(
  origin: Point2D,
  target: Point2D,
  lengthNm: number,
): Point2D | null {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) {
    return null;
  }
  const ux = dx / dist;
  const uy = dy / dist;
  return {
    x: Math.round(origin.x + ux * lengthNm),
    y: Math.round(origin.y + uy * lengthNm),
  };
}

export type OpeningSplitResult =
  | {
      ok: true;
      firstHalf: Opening[];
      secondHalf: Opening[];
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Reassigns openings belonging to a wall split at `splitDistanceNm` from its
 * start node. Refuses the split if any opening would straddle the split point.
 */
export function splitWallOpenings(
  openings: readonly Opening[],
  splitDistanceNm: number,
): OpeningSplitResult {
  const firstHalf: Opening[] = [];
  const secondHalf: Opening[] = [];

  for (const opening of openings) {
    const start = opening.offset;
    const end = opening.offset + opening.width;
    if (end <= splitDistanceNm) {
      firstHalf.push(opening);
    } else if (start >= splitDistanceNm) {
      secondHalf.push({
        ...opening,
        offset: start - splitDistanceNm,
      });
    } else {
      return {
        ok: false,
        error: `Cannot split wall through opening "${opening.id}"`,
      };
    }
  }

  return { ok: true, firstHalf, secondHalf };
}

export interface OpeningFitInput {
  offset: number;
  width: number;
  height: number;
  sill: number;
}

export type OpeningFitResult = { ok: true } | { ok: false; error: string };

/** Standard default opening dimensions in integer nanometres. */
export const DEFAULT_DOOR_WIDTH_NM = 3 * NM_PER_FOOT;
export const DEFAULT_DOOR_HEIGHT_NM = 7 * NM_PER_FOOT;
export const DEFAULT_DOOR_SILL_NM = 0;
export const DEFAULT_DOOR_SWING: DoorSwing = "in-left";

export const DEFAULT_WINDOW_WIDTH_NM = 3 * NM_PER_FOOT;
export const DEFAULT_WINDOW_HEIGHT_NM = 4 * NM_PER_FOOT;
export const DEFAULT_WINDOW_SILL_NM = 3 * NM_PER_FOOT;

/** Returns the effective height of a wall (custom height or owning level height). */
export function effectiveWallHeightNm(level: Level, wall: Wall): number {
  return wall.height ?? level.height;
}

/**
 * Validates that an opening fits inside its host wall's length, height, and
 * does not overlap any sibling opening on the same wall (edge-to-edge allowed).
 */
export function validateOpeningFit(
  level: Level,
  wall: Wall,
  candidate: OpeningFitInput,
  ignoreOpeningId?: string,
): OpeningFitResult {
  if (!isSafeIntNm(candidate.offset) || candidate.offset < 0) {
    return { ok: false, error: "Opening offset must be a non-negative integer" };
  }
  if (!isSafeIntNm(candidate.width) || candidate.width <= 0) {
    return { ok: false, error: "Opening width must be greater than zero" };
  }
  if (!isSafeIntNm(candidate.height) || candidate.height <= 0) {
    return { ok: false, error: "Opening height must be greater than zero" };
  }
  if (!isSafeIntNm(candidate.sill) || candidate.sill < 0) {
    return { ok: false, error: "Opening sill height cannot be negative" };
  }

  const wallLen = wallLengthNm(level, wall);
  if (wallLen === null) {
    return { ok: false, error: "Host wall endpoints are missing" };
  }
  if (candidate.offset + candidate.width > wallLen) {
    return { ok: false, error: "Opening does not fit within wall length" };
  }

  const wallHeight = effectiveWallHeightNm(level, wall);
  if (candidate.sill + candidate.height > wallHeight) {
    return { ok: false, error: "Opening exceeds wall height" };
  }

  const candStart = candidate.offset;
  const candEnd = candidate.offset + candidate.width;
  for (const existing of level.openings) {
    if (existing.wallId !== wall.id || existing.id === ignoreOpeningId) {
      continue;
    }
    const existStart = existing.offset;
    const existEnd = existing.offset + existing.width;
    // Touching edges are allowed; strict overlap is rejected.
    if (candStart < existEnd && candEnd > existStart) {
      return {
        ok: false,
        error: "Opening overlaps another opening on this wall",
      };
    }
  }

  return { ok: true };
}

export interface OpeningWorldGeometry {
  start: Point2D;
  end: Point2D;
  center: Point2D;
  tangent: Point2D;
  normal: Point2D;
  wallThickness: number;
  /** Door swing geometry when opening.type === "door". */
  door?: {
    hinge: Point2D;
    closedEnd: Point2D;
    openTip: Point2D;
    /** Start angle (deg) for a +90° clockwise arc from closedEnd to openTip. */
    arcStartDeg: number;
  };
}

/**
 * Derives world-space geometry for rendering an opening (door or window)
 * directly from the level model.
 */
export function openingWorldGeometry(
  level: Level,
  wall: Wall,
  opening: Pick<Opening, "type" | "offset" | "width" | "swing">,
): OpeningWorldGeometry | null {
  const startNode = level.nodes.find((n) => n.id === wall.startNodeId);
  const endNode = level.nodes.find((n) => n.id === wall.endNodeId);
  if (!startNode || !endNode) {
    return null;
  }
  const dx = endNode.x - startNode.x;
  const dy = endNode.y - startNode.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) {
    return null;
  }
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const d0 = opening.offset;
  const d1 = opening.offset + opening.width;
  const dm = d0 + opening.width / 2;

  const start: Point2D = {
    x: Math.round(startNode.x + ux * d0),
    y: Math.round(startNode.y + uy * d0),
  };
  const end: Point2D = {
    x: Math.round(startNode.x + ux * d1),
    y: Math.round(startNode.y + uy * d1),
  };
  const center: Point2D = {
    x: Math.round(startNode.x + ux * dm),
    y: Math.round(startNode.y + uy * dm),
  };

  if (opening.type !== "door") {
    return {
      start,
      end,
      center,
      tangent: { x: ux, y: uy },
      normal: { x: nx, y: ny },
      wallThickness: wall.thickness,
    };
  }

  const swing: DoorSwing = opening.swing ?? DEFAULT_DOOR_SWING;
  const normalSign = swing.startsWith("in") ? 1 : -1;
  const hingeAtStart = swing.endsWith("left");

  const hinge = hingeAtStart ? start : end;
  const closedEnd = hingeAtStart ? end : start;
  const closedDirX = hingeAtStart ? ux : -ux;
  const closedDirY = hingeAtStart ? uy : -uy;
  const openDirX = normalSign * nx;
  const openDirY = normalSign * ny;

  const openTip: Point2D = {
    x: Math.round(hinge.x + openDirX * opening.width),
    y: Math.round(hinge.y + openDirY * opening.width),
  };

  const aClosed = Math.atan2(closedDirY, closedDirX);
  const aOpen = Math.atan2(openDirY, openDirX);
  let delta = aOpen - aClosed;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  const arcStartRad = delta >= 0 ? aClosed : aOpen;
  const arcStartDeg = (arcStartRad * 180) / Math.PI;

  return {
    start,
    end,
    center,
    tangent: { x: ux, y: uy },
    normal: { x: nx, y: ny },
    wallThickness: wall.thickness,
    door: {
      hinge,
      closedEnd,
      openTip,
      arcStartDeg,
    },
  };
}

export interface WallPolygon {
  wallId: string;
  /** Ordered polygon vertices around the wall in integer nm (derived view data). */
  points: Point2D[];
  /** Indicates whether either endpoint mitre was clamped by mitreLimit. */
  mitreClamped: boolean;
}

interface IncidentWallEnd {
  wallId: string;
  isStart: boolean;
  /** Outgoing unit direction away from the node. */
  dx: number;
  dy: number;
  angle: number;
  halfThickness: number;
}

interface CornerSolution {
  point: Point2D;
  clamped: boolean;
}

/**
 * Computes the intersection of two offset lines leaving `node`:
 * - Line A: (node + leftNormal(A) * halfA) + s * dir(A)
 * - Line B: (node + rightNormal(B) * halfB) + u * dir(B)
 *
 * Clamps sharp-angle mitres to `mitreLimit * max(halfA, halfB)` while keeping
 * points cleanly bounded.
 */
function intersectOffsetRays(
  node: Point2D,
  rayA: IncidentWallEnd,
  rayB: IncidentWallEnd,
  mitreLimit: number,
): CornerSolution {
  // Left normal of A: (-dy, dx). Right normal of B: (dy, -dx).
  const pAx = node.x - rayA.dy * rayA.halfThickness;
  const pAy = node.y + rayA.dx * rayA.halfThickness;
  const pBx = node.x + rayB.dy * rayB.halfThickness;
  const pBy = node.y - rayB.dx * rayB.halfThickness;

  const denom = rayA.dx * rayB.dy - rayA.dy * rayB.dx;
  const maxDist = mitreLimit * Math.max(rayA.halfThickness, rayB.halfThickness);

  // Near-parallel / straight-through (180°) or overlapping directions.
  if (Math.abs(denom) < 1e-4) {
    const mx = (pAx + pBx) / 2;
    const my = (pAy + pBy) / 2;
    return {
      point: { x: Math.round(mx), y: Math.round(my) },
      clamped: false,
    };
  }

  const diffX = pBx - pAx;
  const diffY = pBy - pAy;
  const s = (diffX * rayB.dy - diffY * rayB.dx) / denom;

  const ix = pAx + s * rayA.dx;
  const iy = pAy + s * rayA.dy;
  const distFromNode = Math.hypot(ix - node.x, iy - node.y);

  if (distFromNode > maxDist) {
    const scale = maxDist / distFromNode;
    return {
      point: {
        x: Math.round(node.x + (ix - node.x) * scale),
        y: Math.round(node.y + (iy - node.y) * scale),
      },
      clamped: true,
    };
  }

  return {
    point: { x: Math.round(ix), y: Math.round(iy) },
    clamped: false,
  };
}

/**
 * Derives 2D wall corner polygons with mitred joins (clamped for very sharp
 * angles) directly from the level's nodes and walls.
 *
 * Handles free ends, L joins, T joins, and X joins without gaps or spikes.
 * Note: For each incident wall at node N, `left` corresponds to the side with
 * outgoing left normal (-dy, dx), and `right` to (dy, -dx).
 */
export function computeWallPolygons(
  level: Level,
  mitreLimit = DEFAULT_MITRE_LIMIT,
): WallPolygon[] {
  const nodeMap = new Map<string, Node>(level.nodes.map((n) => [n.id, n]));
  const incidentByNode = new Map<string, IncidentWallEnd[]>();

  for (const wall of level.walls) {
    const start = nodeMap.get(wall.startNodeId);
    const end = nodeMap.get(wall.endNodeId);
    if (!start || !end) {
      continue;
    }
    const vx = end.x - start.x;
    const vy = end.y - start.y;
    const len = Math.hypot(vx, vy);
    if (len === 0) {
      continue;
    }
    const half = wall.thickness / 2;
    const startEnd: IncidentWallEnd = {
      wallId: wall.id,
      isStart: true,
      dx: vx / len,
      dy: vy / len,
      angle: Math.atan2(vy, vx),
      halfThickness: half,
    };
    const endEnd: IncidentWallEnd = {
      wallId: wall.id,
      isStart: false,
      dx: -vx / len,
      dy: -vy / len,
      angle: Math.atan2(-vy, -vx),
      halfThickness: half,
    };

    const startList = incidentByNode.get(start.id) ?? [];
    startList.push(startEnd);
    incidentByNode.set(start.id, startList);

    const endList = incidentByNode.get(end.id) ?? [];
    endList.push(endEnd);
    incidentByNode.set(end.id, endList);
  }

  interface EndCorners {
    left: CornerSolution;
    right: CornerSolution;
    includeCenter: boolean;
    center: Point2D;
  }

  const corners = new Map<string, EndCorners>();
  const key = (wallId: string, isStart: boolean) =>
    `${wallId}:${isStart ? "s" : "e"}`;

  for (const [nodeId, rays] of incidentByNode) {
    const node = nodeMap.get(nodeId);
    if (!node) {
      continue;
    }

    if (rays.length === 1) {
      const ray = rays[0]!;
      corners.set(key(ray.wallId, ray.isStart), {
        left: {
          point: {
            x: Math.round(node.x - ray.dy * ray.halfThickness),
            y: Math.round(node.y + ray.dx * ray.halfThickness),
          },
          clamped: false,
        },
        right: {
          point: {
            x: Math.round(node.x + ray.dy * ray.halfThickness),
            y: Math.round(node.y - ray.dx * ray.halfThickness),
          },
          clamped: false,
        },
        includeCenter: false,
        center: { x: node.x, y: node.y },
      });
      continue;
    }

    rays.sort((a, b) => a.angle - b.angle);

    // Wedge i sits between left side of rays[i] and right side of rays[(i + 1) % k].
    const wedges: CornerSolution[] = [];
    for (let i = 0; i < rays.length; i++) {
      const rayA = rays[i]!;
      const rayB = rays[(i + 1) % rays.length]!;
      wedges.push(intersectOffsetRays(node, rayA, rayB, mitreLimit));
    }

    for (let i = 0; i < rays.length; i++) {
      const ray = rays[i]!;
      const leftCorner = wedges[i]!;
      const rightCorner = wedges[(i - 1 + rays.length) % rays.length]!;
      corners.set(key(ray.wallId, ray.isStart), {
        left: leftCorner,
        right: rightCorner,
        includeCenter: true,
        center: { x: node.x, y: node.y },
      });
    }
  }

  const result: WallPolygon[] = [];
  for (const wall of level.walls) {
    const startCorners = corners.get(key(wall.id, true));
    const endCorners = corners.get(key(wall.id, false));
    if (!startCorners || !endCorners) {
      continue;
    }

    // For the wall's own orientation (start -> end):
    // - start.left is the wall's +normal side
    // - start.right is the wall's -normal side
    // - end ray points opposite (end -> start), so end.right is the wall's +normal side
    //   and end.left is the wall's -normal side.
    const points: Point2D[] = [startCorners.right.point];
    points.push(endCorners.left.point);
    if (endCorners.includeCenter) {
      points.push(endCorners.center);
    }
    points.push(endCorners.right.point);
    points.push(startCorners.left.point);
    if (startCorners.includeCenter) {
      points.push(startCorners.center);
    }

    result.push({
      wallId: wall.id,
      points,
      mitreClamped:
        startCorners.left.clamped ||
        startCorners.right.clamped ||
        endCorners.left.clamped ||
        endCorners.right.clamped,
    });
  }

  return result;
}
