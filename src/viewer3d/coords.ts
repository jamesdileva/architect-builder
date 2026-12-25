import type { Point2D } from "../core";

/** Conversion factor from integer nanometres to metres for 3D display. */
export const NM_TO_METERS = 1e-9;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function nmToMeters(nm: number): number {
  return nm * NM_TO_METERS;
}

/**
 * Maps 2D plan coordinates (x, y) and level elevation (integer nm) into
 * right-handed 3D world space (x, y-up, z) in metres.
 */
export function planNmToWorld3D(
  planXNm: number,
  planYNm: number,
  elevationNm = 0,
): Vec3 {
  return {
    x: nmToMeters(planXNm),
    y: nmToMeters(elevationNm),
    z: nmToMeters(planYNm),
  };
}

/**
 * Computes the Three.js Y-axis rotation aligning local +X along the wall ray
 * from start -> end in XZ plan space (so local +Z matches 2D left normal).
 */
export function wallRotationY(start: Point2D, end: Point2D): number {
  const dx = end.x - start.x;
  const dz = end.y - start.y;
  return -Math.atan2(dz, dx);
}
