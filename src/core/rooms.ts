import type { Point2D } from "./geometry";
import type { DisplayUnit, Level, Node, RoomMeta } from "./model";

/** Exact conversion: 1 m² = (1 / 0.3048)² sq ft ≈ 10.763910416709722 sq ft. */
export const SQ_FT_PER_SQ_M = 1 / (0.3048 * 0.3048);

const NM_TO_M = 1e-9;
/** Ignore degenerate sliver faces smaller than 0.001 m² (10 cm²). */
const MIN_FACE_AREA_SQ_M = 1e-3;

export interface DetectedRoom {
  /** Deterministic key derived from matched RoomMeta id or outer loop node IDs. */
  key: string;
  /** Matched saved RoomMeta, if any. */
  meta: RoomMeta | null;
  /** Display name (saved meta name or default "Room"). */
  name: string;
  /** Outer boundary loop in integer nm (CCW in plan coords). */
  outer: Point2D[];
  /** Hole boundary loops in integer nm (nested disconnected rooms/islands). */
  holes: Point2D[][];
  /** Gross area of outer boundary in m². */
  grossAreaSqM: number;
  /** Net area (gross minus holes) in m². */
  areaSqM: number;
  /** Net area in sq ft. */
  areaSqFt: number;
  /** Guaranteed interior label anchor point in integer nm. */
  anchor: Point2D;
}

/**
 * Computes signed shoelace area in square metres (scaled from integer nm to
 * avoid safe-integer overflow on products around 1e20).
 */
export function signedPolygonAreaSqM(polygon: readonly Point2D[]): number {
  const n = polygon.length;
  if (n < 3) {
    return 0;
  }
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % n]!;
    const ax = a.x * NM_TO_M;
    const ay = a.y * NM_TO_M;
    const bx = b.x * NM_TO_M;
    const by = b.y * NM_TO_M;
    sum += ax * by - bx * ay;
  }
  return sum / 2;
}

/**
 * Ray-casting point-in-polygon check (works for concave polygons and arbitrary scale).
 */
export function isPointInPolygon(
  point: Point2D,
  polygon: readonly Point2D[],
): boolean {
  let inside = false;
  const n = polygon.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = polygon[i]!;
    const pj = polygon[j]!;
    const intersects =
      pi.y > point.y !== pj.y > point.y &&
      point.x <
        ((pj.x - pi.x) * (point.y - pi.y)) / (pj.y - pi.y) + pi.x;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

export function isPointInRoom(
  point: Point2D,
  outer: readonly Point2D[],
  holes: readonly (readonly Point2D[])[],
): boolean {
  if (!isPointInPolygon(point, outer)) {
    return false;
  }
  for (const hole of holes) {
    if (isPointInPolygon(point, hole)) {
      return false;
    }
  }
  return true;
}

function polygonCentroidNm(polygon: readonly Point2D[]): Point2D | null {
  const n = polygon.length;
  if (n < 3) {
    return null;
  }
  let signedTwice = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % n]!;
    const ax = a.x * NM_TO_M;
    const ay = a.y * NM_TO_M;
    const bx = b.x * NM_TO_M;
    const by = b.y * NM_TO_M;
    const cross = ax * by - bx * ay;
    signedTwice += cross;
    cx += (ax + bx) * cross;
    cy += (ay + by) * cross;
  }
  if (Math.abs(signedTwice) < 1e-9) {
    return null;
  }
  return {
    x: Math.round((cx / (3 * signedTwice)) / NM_TO_M),
    y: Math.round((cy / (3 * signedTwice)) / NM_TO_M),
  };
}

function scanlineXIntersections(
  y: number,
  polygon: readonly Point2D[],
): number[] {
  const xs: number[] = [];
  const n = polygon.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
      const t = (y - a.y) / (b.y - a.y);
      xs.push(a.x + t * (b.x - a.x));
    }
  }
  xs.sort((p, q) => p - q);
  return xs;
}

/**
 * Finds a guaranteed-inside anchor point for a room polygon (including concave
 * L-shapes and nested donut rings where the centroid sits outside or in a hole).
 */
function findInteriorAnchor(
  outer: readonly Point2D[],
  holes: readonly (readonly Point2D[])[],
): Point2D {
  const centroid = polygonCentroidNm(outer);
  if (centroid && isPointInRoom(centroid, outer, holes)) {
    return centroid;
  }

  let minY = outer[0]!.y;
  let maxY = outer[0]!.y;
  for (const p of outer) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  let bestPoint: Point2D = centroid ?? { x: outer[0]!.x, y: outer[0]!.y };
  let bestSpan = -1;

  // Scan horizontal slices across the bounding height and choose the midpoint
  // of the widest solid interior interval (outside all holes).
  const slices = 19;
  for (let s = 1; s <= slices; s++) {
    const y = Math.round(minY + ((maxY - minY) * s) / (slices + 1));
    const outerXs = scanlineXIntersections(y, outer);
    for (let i = 0; i + 1 < outerXs.length; i += 2) {
      let intervals: Array<[number, number]> = [[outerXs[i]!, outerXs[i + 1]!]];

      for (const hole of holes) {
        const holeXs = scanlineXIntersections(y, hole);
        for (let h = 0; h + 1 < holeXs.length; h += 2) {
          const hs = holeXs[h]!;
          const he = holeXs[h + 1]!;
          const nextIntervals: Array<[number, number]> = [];
          for (const [is, ie] of intervals) {
            if (he <= is || hs >= ie) {
              nextIntervals.push([is, ie]);
            } else {
              if (hs > is) nextIntervals.push([is, hs]);
              if (he < ie) nextIntervals.push([he, ie]);
            }
          }
          intervals = nextIntervals;
        }
      }

      for (const [is, ie] of intervals) {
        const span = ie - is;
        if (span > bestSpan) {
          const candidate = { x: Math.round((is + ie) / 2), y };
          if (isPointInRoom(candidate, outer, holes)) {
            bestSpan = span;
            bestPoint = candidate;
          }
        }
      }
    }
  }

  return bestPoint;
}

interface RawFace {
  componentId: number;
  nodeIds: string[];
  polygon: Point2D[];
  signedAreaSqM: number;
  holes: Point2D[][];
}

/**
 * Detects closed rooms on a level by walking the planar faces of the wall graph.
 * - Iteratively prunes dangling degree-1 walls so stubs never break rooms.
 * - Handles adjacent shared-wall rooms, L-shapes, and rooms inside rooms.
 * - Associates saved RoomMeta entries strictly by point-in-room containment.
 */
export function detectRooms(level: Level): DetectedRoom[] {
  const nodeMap = new Map<string, Node>(level.nodes.map((n) => [n.id, n]));

  // Build undirected adjacency and iteratively prune degree-1 dangling spurs.
  const adjacency = new Map<string, Set<string>>();
  const addEdge = (a: string, b: string) => {
    if (a === b) return;
    let sa = adjacency.get(a);
    if (!sa) {
      sa = new Set();
      adjacency.set(a, sa);
    }
    sa.add(b);
    let sb = adjacency.get(b);
    if (!sb) {
      sb = new Set();
      adjacency.set(b, sb);
    }
    sb.add(a);
  };

  for (const wall of level.walls) {
    if (nodeMap.has(wall.startNodeId) && nodeMap.has(wall.endNodeId)) {
      addEdge(wall.startNodeId, wall.endNodeId);
    }
  }

  const pruneQueue: string[] = [];
  for (const [id, neighbors] of adjacency) {
    if (neighbors.size <= 1) {
      pruneQueue.push(id);
    }
  }
  while (pruneQueue.length > 0) {
    const id = pruneQueue.pop()!;
    const neighbors = adjacency.get(id);
    if (!neighbors) {
      continue;
    }
    for (const neighbor of neighbors) {
      const nSet = adjacency.get(neighbor);
      if (nSet) {
        nSet.delete(id);
        if (nSet.size <= 1) {
          pruneQueue.push(neighbor);
        }
      }
    }
    adjacency.delete(id);
  }

  if (adjacency.size < 3) {
    return [];
  }

  // Assign connected component IDs so outer boundaries only nest inside other components.
  const componentByNode = new Map<string, number>();
  let nextComp = 0;
  for (const nodeId of adjacency.keys()) {
    if (componentByNode.has(nodeId)) {
      continue;
    }
    const compId = nextComp++;
    const stack = [nodeId];
    componentByNode.set(nodeId, compId);
    while (stack.length > 0) {
      const curr = stack.pop()!;
      for (const nxt of adjacency.get(curr) ?? []) {
        if (!componentByNode.has(nxt)) {
          componentByNode.set(nxt, compId);
          stack.push(nxt);
        }
      }
    }
  }

  // Sort outgoing half-edges at every vertex CCW by angle.
  const sortedOutgoing = new Map<string, string[]>();
  for (const [nodeId, neighbors] of adjacency) {
    const origin = nodeMap.get(nodeId)!;
    const list = Array.from(neighbors);
    list.sort((aId, bId) => {
      const a = nodeMap.get(aId)!;
      const b = nodeMap.get(bId)!;
      return (
        Math.atan2(a.y - origin.y, a.x - origin.x) -
        Math.atan2(b.y - origin.y, b.x - origin.x)
      );
    });
    sortedOutgoing.set(nodeId, list);
  }

  // Walk every directed half-edge into face cycles.
  const edgeKey = (u: string, v: string) => `${u}\0${v}`;
  const visited = new Set<string>();
  const positiveFaces: RawFace[] = [];
  const negativeBoundaries: RawFace[] = [];

  for (const [u, neighbors] of sortedOutgoing) {
    for (const v of neighbors) {
      const startKey = edgeKey(u, v);
      if (visited.has(startKey)) {
        continue;
      }

      const cycleNodes: string[] = [];
      let currU = u;
      let currV = v;
      let safety = 0;
      const maxSteps = adjacency.size * 4 + 16;

      while (safety++ < maxSteps) {
        const k = edgeKey(currU, currV);
        if (visited.has(k)) {
          break;
        }
        visited.add(k);
        cycleNodes.push(currU);

        const outList = sortedOutgoing.get(currV);
        if (!outList || outList.length === 0) {
          break;
        }
        const revIdx = outList.indexOf(currU);
        if (revIdx === -1) {
          break;
        }
        // Take the edge immediately clockwise from reverse edge -> keeps interior face on left.
        const nextV = outList[(revIdx - 1 + outList.length) % outList.length]!;
        currU = currV;
        currV = nextV;
      }

      if (cycleNodes.length < 3) {
        continue;
      }

      const polygon = cycleNodes.map((id) => {
        const n = nodeMap.get(id)!;
        return { x: n.x, y: n.y };
      });
      const signedAreaSqM = signedPolygonAreaSqM(polygon);
      if (Math.abs(signedAreaSqM) < MIN_FACE_AREA_SQ_M) {
        continue;
      }

      const face: RawFace = {
        componentId: componentByNode.get(cycleNodes[0]!) ?? 0,
        nodeIds: cycleNodes,
        polygon,
        signedAreaSqM,
        holes: [],
      };

      if (signedAreaSqM > 0) {
        positiveFaces.push(face);
      } else {
        negativeBoundaries.push(face);
      }
    }
  }

  // Attach each component's negative outer boundary as a hole in its smallest
  // strictly enclosing positive face from a different component.
  for (const boundary of negativeBoundaries) {
    const samplePt = boundary.polygon[0]!;
    let container: RawFace | null = null;
    for (const face of positiveFaces) {
      if (face.componentId === boundary.componentId) {
        continue;
      }
      if (face.signedAreaSqM <= Math.abs(boundary.signedAreaSqM)) {
        continue;
      }
      if (
        isPointInPolygon(samplePt, face.polygon) &&
        (!container || face.signedAreaSqM < container.signedAreaSqM)
      ) {
        container = face;
      }
    }
    if (container) {
      container.holes.push(boundary.polygon);
    }
  }

  // Build final DetectedRoom records and match saved RoomMeta by anchor containment.
  const usedMetaIds = new Set<string>();
  const rooms: DetectedRoom[] = positiveFaces.map((face) => {
    const holeAreaSqM = face.holes.reduce(
      (sum, hole) => sum + Math.abs(signedPolygonAreaSqM(hole)),
      0,
    );
    const netAreaSqM = Math.max(0, face.signedAreaSqM - holeAreaSqM);

    const matchedMeta =
      level.rooms.find(
        (meta) =>
          !usedMetaIds.has(meta.id) &&
          isPointInRoom(
            { x: meta.anchorX, y: meta.anchorY },
            face.polygon,
            face.holes,
          ),
      ) ?? null;
    if (matchedMeta) {
      usedMetaIds.add(matchedMeta.id);
    }

    const anchor = matchedMeta
      ? { x: matchedMeta.anchorX, y: matchedMeta.anchorY }
      : findInteriorAnchor(face.polygon, face.holes);

    const canonicalKey =
      matchedMeta?.id ??
      `loop:${[...face.nodeIds].sort().join("|")}`;

    return {
      key: canonicalKey,
      meta: matchedMeta,
      name: matchedMeta?.name ?? "Room",
      outer: face.polygon,
      holes: face.holes,
      grossAreaSqM: face.signedAreaSqM,
      areaSqM: netAreaSqM,
      areaSqFt: netAreaSqM * SQ_FT_PER_SQ_M,
      anchor,
    };
  });

  // Sort deterministically by area descending, then key.
  rooms.sort((a, b) => b.areaSqM - a.areaSqM || a.key.localeCompare(b.key));
  return rooms;
}

/**
 * Formats a room area cleanly in the active display unit (centreline basis).
 */
export function formatArea(areaSqM: number, displayUnit: DisplayUnit): string {
  if (displayUnit === "imperial") {
    const sqFt = areaSqM * SQ_FT_PER_SQ_M;
    return `${sqFt >= 100 ? sqFt.toFixed(0) : sqFt.toFixed(1)} sq ft`;
  }
  return `${areaSqM.toFixed(1)} m²`;
}
