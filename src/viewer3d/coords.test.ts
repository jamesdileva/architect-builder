import { describe, expect, it } from "vitest";
import { NM_PER_FOOT } from "../core";
import { nmToMeters, planNmToWorld3D, wallRotationY } from "./coords";

describe("viewer3d coordinate helpers", () => {
  it("maps plan (x, y) and elevation to Three.js (x, y-up, z) in metres", () => {
    const world = planNmToWorld3D(12 * NM_PER_FOOT, 10 * NM_PER_FOOT, 9 * NM_PER_FOOT);
    expect(world.x).toBeCloseTo(3.6576, 6);
    expect(world.y).toBeCloseTo(2.7432, 6);
    expect(world.z).toBeCloseTo(3.048, 6);
    expect(nmToMeters(1_000_000_000)).toBe(1);
  });

  it("aligns local +X along wall direction and +Z along 2D left normal", () => {
    // Wall pointing along +X (0, 0) -> (1, 0): rotation 0
    expect(wallRotationY({ x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(0);
    // Wall pointing along +Y/plan (+Z in 3D): rotation -PI/2
    const rot = wallRotationY({ x: 0, y: 0 }, { x: 0, y: 1 });
    expect(rot).toBeCloseTo(-Math.PI / 2);

    // Check rotated local +X = (cos r, 0, -sin r) = (0, 0, 1)
    expect(Math.cos(rot)).toBeCloseTo(0);
    expect(-Math.sin(rot)).toBeCloseTo(1);
    // Check rotated local +Z = (sin r, 0, cos r) = (-1, 0, 0) === 2D left normal (-uy, ux)
    expect(Math.sin(rot)).toBeCloseTo(-1);
    expect(Math.cos(rot)).toBeCloseTo(0);
  });
});
