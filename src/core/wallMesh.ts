import { effectiveWallHeightNm } from "./geometry";
import { wallLengthNm, type DoorSwing, type Level, type Wall } from "./model";

/**
 * A solid axis-aligned box segment in wall-local coordinates (integer nm):
 * - u runs along the wall centreline from startNode (0) to endNode (wallLength).
 * - y runs vertically upward from the level floor (0) to wallHeight.
 * - thickness is centred on the wall centreline (z in [-thickness/2, +thickness/2]).
 */
export interface WallBoxSegmentNm {
  kind: "pier" | "sill" | "header";
  uStart: number;
  uEnd: number;
  yBottom: number;
  yTop: number;
  thickness: number;
}

/**
 * Derived local-space bounds for an opening insert (door leaf or window glass)
 * in integer nanometres relative to the host wall's start node.
 */
export interface OpeningInsertNm {
  openingId: string;
  type: "door" | "window";
  uStart: number;
  uEnd: number;
  yBottom: number;
  yTop: number;
  /** Present for doors: matches 2D DoorSwing orientation. */
  swing?: DoorSwing;
}

/**
 * Splits a wall into solid rectangular segments around all attached openings.
 * Avoids 3D boolean libraries while keeping geometry exact in integer nm.
 */
export function buildWallSegmentsNm(
  level: Level,
  wall: Wall,
): WallBoxSegmentNm[] {
  const wallLen = wallLengthNm(level, wall);
  if (wallLen === null || wallLen <= 0) {
    return [];
  }
  const wallHeight = effectiveWallHeightNm(level, wall);
  if (wallHeight <= 0) {
    return [];
  }

  const openings = level.openings
    .filter((o) => o.wallId === wall.id)
    .sort((a, b) => a.offset - b.offset);

  if (openings.length === 0) {
    return [
      {
        kind: "pier",
        uStart: 0,
        uEnd: wallLen,
        yBottom: 0,
        yTop: wallHeight,
        thickness: wall.thickness,
      },
    ];
  }

  const segments: WallBoxSegmentNm[] = [];
  let cursorU = 0;

  for (const opening of openings) {
    const startU = Math.max(cursorU, Math.min(wallLen, opening.offset));
    const endU = Math.max(startU, Math.min(wallLen, opening.offset + opening.width));

    // Solid full-height pier before this opening
    if (startU > cursorU) {
      segments.push({
        kind: "pier",
        uStart: cursorU,
        uEnd: startU,
        yBottom: 0,
        yTop: wallHeight,
        thickness: wall.thickness,
      });
    }

    if (endU > startU) {
      const sillTop = Math.max(0, Math.min(wallHeight, opening.sill));
      const headBottom = Math.max(
        sillTop,
        Math.min(wallHeight, opening.sill + opening.height),
      );

      // Sill strip below opening (e.g. windows)
      if (sillTop > 0) {
        segments.push({
          kind: "sill",
          uStart: startU,
          uEnd: endU,
          yBottom: 0,
          yTop: sillTop,
          thickness: wall.thickness,
        });
      }

      // Header strip above opening (doors & windows)
      if (headBottom < wallHeight) {
        segments.push({
          kind: "header",
          uStart: startU,
          uEnd: endU,
          yBottom: headBottom,
          yTop: wallHeight,
          thickness: wall.thickness,
        });
      }
    }

    cursorU = endU;
  }

  // Trailing solid pier after the final opening
  if (cursorU < wallLen) {
    segments.push({
      kind: "pier",
      uStart: cursorU,
      uEnd: wallLen,
      yBottom: 0,
      yTop: wallHeight,
      thickness: wall.thickness,
    });
  }

  return segments;
}

/**
 * Returns derived wall-local bounds for all doors and windows on a wall.
 */
export function buildOpeningInsertsNm(
  level: Level,
  wall: Wall,
): OpeningInsertNm[] {
  return level.openings
    .filter((o) => o.wallId === wall.id)
    .map((o) => ({
      openingId: o.id,
      type: o.type,
      uStart: o.offset,
      uEnd: o.offset + o.width,
      yBottom: o.sill,
      yTop: o.sill + o.height,
      ...(o.type === "door" ? { swing: o.swing ?? "in-left" } : {}),
    }));
}

export interface LevelBoundsNm {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Computes the plan bounding box of a level's nodes (with optional padding),
 * or null if the level has no nodes.
 */
export function computeLevelBoundsNm(
  level: Level,
  paddingNm = 0,
): LevelBoundsNm | null {
  if (level.nodes.length === 0) {
    return null;
  }
  let minX = level.nodes[0]!.x;
  let maxX = level.nodes[0]!.x;
  let minY = level.nodes[0]!.y;
  let maxY = level.nodes[0]!.y;
  for (let i = 1; i < level.nodes.length; i++) {
    const n = level.nodes[i]!;
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }
  return {
    minX: minX - paddingNm,
    maxX: maxX + paddingNm,
    minY: minY - paddingNm,
    maxY: maxY + paddingNm,
  };
}
