import { NM_PER_FOOT, type Point2D } from "../core";

export interface Viewport {
  /** Screen X coordinate (px) where world origin (0, 0) is drawn. */
  panX: number;
  /** Screen Y coordinate (px) where world origin (0, 0) is drawn. */
  panY: number;
  /** Screen pixels per nanometre. */
  pxPerNm: number;
}

/** Default zoom: ~48 pixels per foot. */
export const DEFAULT_PX_PER_NM = 48 / NM_PER_FOOT;
export const MIN_PX_PER_NM = 4 / NM_PER_FOOT;
export const MAX_PX_PER_NM = 800 / NM_PER_FOOT;

export function createInitialViewport(width: number, height: number): Viewport {
  return {
    panX: Math.round(width / 2),
    panY: Math.round(height / 2),
    pxPerNm: DEFAULT_PX_PER_NM,
  };
}

export function worldToScreen(point: Point2D, viewport: Viewport): Point2D {
  return {
    x: viewport.panX + point.x * viewport.pxPerNm,
    y: viewport.panY + point.y * viewport.pxPerNm,
  };
}

export function screenToWorld(point: Point2D, viewport: Viewport): Point2D {
  return {
    x: (point.x - viewport.panX) / viewport.pxPerNm,
    y: (point.y - viewport.panY) / viewport.pxPerNm,
  };
}

/**
 * Returns a new viewport zoomed by `factor` while keeping the world point
 * directly beneath `(anchorX, anchorY)` stationary on screen.
 */
export function zoomAroundPoint(
  viewport: Viewport,
  anchorX: number,
  anchorY: number,
  factor: number,
  minPxPerNm = MIN_PX_PER_NM,
  maxPxPerNm = MAX_PX_PER_NM,
): Viewport {
  const worldUnderCursor = screenToWorld({ x: anchorX, y: anchorY }, viewport);
  const nextScale = Math.max(
    minPxPerNm,
    Math.min(maxPxPerNm, viewport.pxPerNm * factor),
  );
  return {
    pxPerNm: nextScale,
    panX: anchorX - worldUnderCursor.x * nextScale,
    panY: anchorY - worldUnderCursor.y * nextScale,
  };
}
