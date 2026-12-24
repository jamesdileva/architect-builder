import { describe, expect, it } from "vitest";
import { NM_PER_FOOT } from "../core";
import {
  MAX_PX_PER_NM,
  MIN_PX_PER_NM,
  createInitialViewport,
  screenToWorld,
  worldToScreen,
  zoomAroundPoint,
} from "./viewport";

describe("viewport coordinate transforms", () => {
  it("round-trips worldToScreen and screenToWorld", () => {
    const vp = createInitialViewport(1200, 800);
    const world = { x: 12 * NM_PER_FOOT, y: -10 * NM_PER_FOOT };
    const screen = worldToScreen(world, vp);
    const back = screenToWorld(screen, vp);

    expect(back.x).toBeCloseTo(world.x, 2);
    expect(back.y).toBeCloseTo(world.y, 2);
  });

  it("keeps the world point under the cursor stationary when zooming", () => {
    const vp = createInitialViewport(1200, 800);
    const anchor = { x: 350, y: 275 };
    const before = screenToWorld(anchor, vp);

    const zoomedIn = zoomAroundPoint(vp, anchor.x, anchor.y, 1.5);
    const afterIn = screenToWorld(anchor, zoomedIn);
    expect(afterIn.x).toBeCloseTo(before.x, 2);
    expect(afterIn.y).toBeCloseTo(before.y, 2);

    const zoomedOut = zoomAroundPoint(zoomedIn, anchor.x, anchor.y, 0.5);
    const afterOut = screenToWorld(anchor, zoomedOut);
    expect(afterOut.x).toBeCloseTo(before.x, 2);
    expect(afterOut.y).toBeCloseTo(before.y, 2);
  });

  it("clamps zoom scale to configured min/max bounds", () => {
    const vp = createInitialViewport(1200, 800);
    expect(zoomAroundPoint(vp, 600, 400, 1e-6).pxPerNm).toBe(MIN_PX_PER_NM);
    expect(zoomAroundPoint(vp, 600, 400, 1e6).pxPerNm).toBe(MAX_PX_PER_NM);
  });
});
