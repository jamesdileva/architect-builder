import { useEffect, useMemo, useRef, useState } from "react";
import { Arc, Circle, Group, Layer, Line, Rect, Shape, Stage, Text } from "react-konva";
import type Konva from "konva";
import {
  DEFAULT_DOOR_HEIGHT_NM,
  DEFAULT_DOOR_SILL_NM,
  DEFAULT_DOOR_SWING,
  DEFAULT_DOOR_WIDTH_NM,
  DEFAULT_STAIR_RISER_COUNT,
  DEFAULT_STAIR_TREAD_RUN_NM,
  DEFAULT_STAIR_WIDTH_NM,
  DEFAULT_WINDOW_HEIGHT_NM,
  DEFAULT_WINDOW_SILL_NM,
  DEFAULT_WINDOW_WIDTH_NM,
  NM_PER_CM,
  NM_PER_FOOT,
  NM_PER_INCH,
  NM_PER_METER,
  buildStairGeometryNm,
  collectLevelCutoutsNm,
  computeSnapPoint,
  computeWallPolygons,
  defaultGridStepNm,
  detectRooms,
  formatArea,
  formatLength,
  openingWorldGeometry,
  parseLength,
  pointAtLengthAlongDirection,
  projectPointOntoSegment,
  validateOpeningFit,
  wallLengthNm,
  type Node,
  type Opening,
  type OpeningType,
  type Point2D,
  type SnapResult,
  type Stair,
  type Wall,
} from "../core";
import { screenToWorld, worldToScreen } from "./viewport";
import { generateId, getActiveLevel, useEditorStore } from "../ui/store";

interface DragState {
  nodeId: string;
  ignoreNodeIds: Set<string>;
  ignoreWallIds: Set<string>;
}

interface OpeningDragState {
  openingId: string;
  wallId: string;
  grabDeltaNm: number;
}

interface StairDragState {
  stairId: string;
  grabOffsetX: number;
  grabOffsetY: number;
}

interface OpeningPreview {
  wall: Wall;
  type: OpeningType;
  offset: number;
  width: number;
  height: number;
  sill: number;
  fits: boolean;
  error?: string;
}

interface WallChainAnchor {
  x: number;
  y: number;
  nodeId?: string;
  splitWallId?: string;
}

const WHEEL_ZOOM_STEP = 1.12;

function shouldStartTypedLength(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) {
    return false;
  }
  return /^[0-9.]$/.test(e.key);
}

export function FloorPlanCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const lengthInputRef = useRef<HTMLInputElement>(null);
  const hasCenteredRef = useRef(false);

  const [size, setSize] = useState({ width: 800, height: 600 });
  const [cursorScreen, setCursorScreen] = useState<Point2D | null>(null);
  const [altPressed, setAltPressed] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const lastPanPosRef = useRef<Point2D | null>(null);

  const [chainAnchor, setChainAnchor] = useState<WallChainAnchor | null>(null);
  const [typedLength, setTypedLength] = useState("");
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [openingDragState, setOpeningDragState] =
    useState<OpeningDragState | null>(null);
  const [stairDragState, setStairDragState] = useState<StairDragState | null>(
    null,
  );
  const [liveSnap, setLiveSnap] = useState<SnapResult | null>(null);

  const project = useEditorStore((s) => s.project);
  const activeLevelId = useEditorStore((s) => s.activeLevelId);
  const tool = useEditorStore((s) => s.tool);
  const selection = useEditorStore((s) => s.selection);
  const viewport = useEditorStore((s) => s.viewport);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const setSelection = useEditorStore((s) => s.setSelection);
  const panBy = useEditorStore((s) => s.panBy);
  const zoomAt = useEditorStore((s) => s.zoomAt);
  const resetView = useEditorStore((s) => s.resetView);
  const execute = useEditorStore((s) => s.execute);
  const beginBatch = useEditorStore((s) => s.beginBatch);
  const commitBatch = useEditorStore((s) => s.commitBatch);
  const cancelBatch = useEditorStore((s) => s.cancelBatch);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const level = useMemo(
    () => getActiveLevel({ project, activeLevelId }),
    [project, activeLevelId],
  );
  const displayUnit = project.displayUnit;
  const gridStepNm = defaultGridStepNm(displayUnit);

  const nodeMap = useMemo(
    () => new Map<string, Node>(level.nodes.map((n) => [n.id, n])),
    [level.nodes],
  );

  // Derived view-only wall polygons, detected rooms, and stairwell cut-outs on this level.
  const wallPolygons = useMemo(() => computeWallPolygons(level), [level]);
  const detectedRooms = useMemo(() => detectRooms(level), [level]);
  const levelCutouts = useMemo(
    () => collectLevelCutoutsNm(project, level.id),
    [project, level.id],
  );

  // Keep canvas sized to its container.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const nextWidth = Math.floor(rect.width);
      const nextHeight = Math.floor(rect.height);
      setSize({ width: nextWidth, height: nextHeight });
      if (!hasCenteredRef.current) {
        hasCenteredRef.current = true;
        resetView(nextWidth, nextHeight);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [resetView]);

  // Clear active wall chain when switching away from the wall tool.
  useEffect(() => {
    let prevTool = useEditorStore.getState().tool;
    return useEditorStore.subscribe((state) => {
      if (state.tool !== prevTool) {
        prevTool = state.tool;
        if (state.tool !== "wall") {
          setChainAnchor(null);
          setTypedLength("");
        }
      }
    });
  }, []);

  // Keyboard modifiers, Esc cancel, and type-a-length capture.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isLengthInput = target === lengthInputRef.current;
      const isOtherInput =
        !isLengthInput &&
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (e.key === "Alt") {
        setAltPressed(true);
      }
      if (e.code === "Space" && !isOtherInput && !isLengthInput) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }
      if (e.key === "Escape") {
        if (dragState) {
          cancelBatch();
          setDragState(null);
          return;
        }
        if (openingDragState) {
          cancelBatch();
          setOpeningDragState(null);
          return;
        }
        if (stairDragState) {
          cancelBatch();
          setStairDragState(null);
          return;
        }
        if (typedLength.length > 0) {
          setTypedLength("");
          lengthInputRef.current?.blur();
          return;
        }
        if (chainAnchor) {
          setChainAnchor(null);
          return;
        }
        setSelection(null);
        return;
      }

      if (
        tool === "wall" &&
        chainAnchor &&
        !isOtherInput &&
        !isLengthInput &&
        shouldStartTypedLength(e)
      ) {
        e.preventDefault();
        setTypedLength(e.key);
        requestAnimationFrame(() => lengthInputRef.current?.focus());
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") {
        setAltPressed(false);
      }
      if (e.code === "Space") {
        setSpacePressed(false);
        setIsPanning(false);
        lastPanPosRef.current = null;
      }
    };

    const onBlur = () => {
      setAltPressed(false);
      setSpacePressed(false);
      setIsPanning(false);
      lastPanPosRef.current = null;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [
    tool,
    chainAnchor,
    typedLength,
    dragState,
    openingDragState,
    stairDragState,
    cancelBatch,
    setSelection,
  ]);

  const computeSnappedFromScreen = (
    screenPt: Point2D,
    anchor?: Point2D,
    ignoreNodeIds?: ReadonlySet<string>,
    ignoreWallIds?: ReadonlySet<string>,
  ): SnapResult => {
    const world = screenToWorld(screenPt, viewport);
    // Keep snap feel consistent in screen pixels regardless of zoom level.
    const nodeToleranceNm = Math.max(1_000, 12 / viewport.pxPerNm);
    const wallToleranceNm = Math.max(1_000, 10 / viewport.pxPerNm);
    return computeSnapPoint(world.x, world.y, level, {
      snapDisabled: !snapEnabled || altPressed,
      nodeToleranceNm,
      wallToleranceNm,
      gridStepNm,
      ...(anchor ? { anchor } : {}),
      ...(ignoreNodeIds ? { ignoreNodeIds } : {}),
      ...(ignoreWallIds ? { ignoreWallIds } : {}),
    });
  };

  // Recompute live snap when cursor, modifiers, or viewport change.
  const currentSnap = useMemo<SnapResult | null>(() => {
    if (!cursorScreen) {
      return null;
    }
    if (dragState) {
      return liveSnap;
    }
    if (tool !== "wall") {
      const world = screenToWorld(cursorScreen, viewport);
      return { x: Math.round(world.x), y: Math.round(world.y), kind: "none" };
    }
    const anchor = chainAnchor ? { x: chainAnchor.x, y: chainAnchor.y } : undefined;
    return computeSnappedFromScreen(cursorScreen, anchor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    cursorScreen,
    viewport,
    level,
    tool,
    chainAnchor,
    snapEnabled,
    altPressed,
    gridStepNm,
    dragState,
    liveSnap,
  ]);

  const commitWallToTarget = (
    anchor: WallChainAnchor,
    target: Point2D,
    endNodeId?: string,
    endSplitWallId?: string,
  ): boolean => {
    if (anchor.x === target.x && anchor.y === target.y) {
      setStatusMessage("Zero-length walls are not allowed");
      return false;
    }
    const startNewId = generateId("n");
    const endNewId = generateId("n");
    const wallId = generateId("w");

    const result = execute({
      type: "placeWall",
      levelId: level.id,
      wallId,
      start: {
        x: anchor.x,
        y: anchor.y,
        newNodeId: startNewId,
        ...(anchor.nodeId ? { existingNodeId: anchor.nodeId } : {}),
        ...(anchor.splitWallId
          ? {
              splitWallId: anchor.splitWallId,
              splitSecondWallId: generateId("w"),
            }
          : {}),
      },
      end: {
        x: target.x,
        y: target.y,
        newNodeId: endNewId,
        ...(endNodeId ? { existingNodeId: endNodeId } : {}),
        ...(endSplitWallId
          ? {
              splitWallId: endSplitWallId,
              splitSecondWallId: generateId("w"),
            }
          : {}),
      },
    });

    if (!result.ok) {
      return false;
    }

    // Chain from the placed end node so rooms can be drawn continuously.
    const placedLevel = getActiveLevel({
      project: result.state,
      activeLevelId: level.id,
    });
    const placedEnd = placedLevel.nodes.find(
      (n) => n.x === target.x && n.y === target.y,
    );
    if (endNodeId && placedEnd?.id === endNodeId) {
      // Closed a loop onto an existing node — end the chain cleanly.
      setChainAnchor(null);
    } else {
      setChainAnchor({
        x: target.x,
        y: target.y,
        ...(placedEnd ? { nodeId: placedEnd.id } : {}),
      });
    }
    return true;
  };

  const handleTypedLengthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chainAnchor || !currentSnap) {
      return;
    }
    const parsed = parseLength(typedLength, displayUnit);
    if (!parsed.ok) {
      setStatusMessage(parsed.error);
      return;
    }
    if (parsed.nm <= 0) {
      setStatusMessage("Wall length must be greater than zero");
      return;
    }
    const target = pointAtLengthAlongDirection(
      { x: chainAnchor.x, y: chainAnchor.y },
      { x: currentSnap.x, y: currentSnap.y },
      parsed.nm,
    );
    if (!target) {
      setStatusMessage("Move the cursor in a direction before typing a length");
      return;
    }

    const coincidentNode = level.nodes.find(
      (n) => n.x === target.x && n.y === target.y,
    );
    if (
      commitWallToTarget(
        chainAnchor,
        target,
        coincidentNode?.id,
      )
    ) {
      setTypedLength("");
      lengthInputRef.current?.blur();
    }
  };

  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = e.target.getStage();
    const pointer = stage?.getPointerPosition();
    if (!pointer) {
      return;
    }
    const factor = e.evt.deltaY < 0 ? WHEEL_ZOOM_STEP : 1 / WHEEL_ZOOM_STEP;
    zoomAt(pointer.x, pointer.y, factor);
  };

  const computeOpeningSnapStep = () =>
    displayUnit === "imperial" ? NM_PER_INCH : 5 * NM_PER_CM;

  const findNearestWallForWorld = (worldPt: Point2D, maxDistPx = 22) => {
    const maxDistNm = maxDistPx / viewport.pxPerNm;
    let best: { wall: Wall; dist: number; wallDistNm: number } | null = null;
    for (const wall of level.walls) {
      const start = nodeMap.get(wall.startNodeId);
      const end = nodeMap.get(wall.endNodeId);
      if (!start || !end) {
        continue;
      }
      const len = Math.hypot(end.x - start.x, end.y - start.y);
      if (len === 0) {
        continue;
      }
      const proj = projectPointOntoSegment(
        worldPt.x,
        worldPt.y,
        start.x,
        start.y,
        end.x,
        end.y,
      );
      if (proj.distance <= maxDistNm && (!best || proj.distance < best.dist)) {
        best = { wall, dist: proj.distance, wallDistNm: proj.t * len };
      }
    }
    return best;
  };

  // Live preview when hovering walls with the Door or Window tool.
  const openingPreview = useMemo<OpeningPreview | null>(() => {
    if ((tool !== "door" && tool !== "window") || !cursorScreen) {
      return null;
    }
    const world = screenToWorld(cursorScreen, viewport);
    const hit = findNearestWallForWorld(world);
    if (!hit) {
      return null;
    }
    const wallLen = wallLengthNm(level, hit.wall);
    if (wallLen === null) {
      return null;
    }
    const width =
      tool === "door" ? DEFAULT_DOOR_WIDTH_NM : DEFAULT_WINDOW_WIDTH_NM;
    const height =
      tool === "door" ? DEFAULT_DOOR_HEIGHT_NM : DEFAULT_WINDOW_HEIGHT_NM;
    const sill =
      tool === "door" ? DEFAULT_DOOR_SILL_NM : DEFAULT_WINDOW_SILL_NM;

    const rawOffset = hit.wallDistNm - width / 2;
    const step = computeOpeningSnapStep();
    let offset =
      !snapEnabled || altPressed
        ? Math.round(rawOffset)
        : Math.round(rawOffset / step) * step;
    if (wallLen >= width) {
      offset = Math.max(0, Math.min(wallLen - width, offset));
    } else {
      offset = 0;
    }

    const fit = validateOpeningFit(level, hit.wall, {
      offset,
      width,
      height,
      sill,
    });
    return {
      wall: hit.wall,
      type: tool,
      offset,
      width,
      height,
      sill,
      fits: fit.ok,
      ...(fit.ok ? {} : { error: fit.error }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, cursorScreen, viewport, level, nodeMap, snapEnabled, altPressed, displayUnit]);

  const handleMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = e.target.getStage();
    const pointer = stage?.getPointerPosition();
    if (!pointer) {
      return;
    }

    // Middle mouse, right mouse, Pan tool, or Space+drag pans.
    if (e.evt.button === 1 || e.evt.button === 2 || tool === "pan" || spacePressed) {
      e.evt.preventDefault();
      setIsPanning(true);
      lastPanPosRef.current = pointer;
      return;
    }

    if (e.evt.button !== 0) {
      return;
    }

    if (tool === "stair") {
      const snap = computeSnappedFromScreen(pointer);
      const upperLevel = project.levels.find(
        (l) => l.id !== level.id && l.elevation > level.elevation,
      );
      const totalRise = upperLevel
        ? upperLevel.elevation - level.elevation
        : level.height;
      const stairId = generateId("stair");
      const newStair: Stair = {
        id: stairId,
        kind: "straight",
        x: snap.x,
        y: snap.y,
        rotationDeg: 0,
        width: DEFAULT_STAIR_WIDTH_NM,
        totalRise,
        riserCount: DEFAULT_STAIR_RISER_COUNT,
        treadRun: DEFAULT_STAIR_TREAD_RUN_NM,
        turn: "right",
        ...(upperLevel ? { targetLevelId: upperLevel.id } : {}),
      };
      const res = execute({
        type: "addStair",
        levelId: level.id,
        stair: newStair,
      });
      if (res.ok) {
        setSelection({ kind: "stair", id: stairId });
      }
      return;
    }

    if (tool === "door" || tool === "window") {
      if (!openingPreview) {
        setStatusMessage(`Hover over a wall to place a ${tool}`);
        return;
      }
      if (!openingPreview.fits) {
        setStatusMessage(openingPreview.error ?? "Opening does not fit here");
        return;
      }
      const newId = generateId(tool === "door" ? "door" : "win");
      const res = execute({
        type: "addOpening",
        levelId: level.id,
        id: newId,
        wallId: openingPreview.wall.id,
        openingType: openingPreview.type,
        offset: openingPreview.offset,
        width: openingPreview.width,
        height: openingPreview.height,
        sill: openingPreview.sill,
        ...(openingPreview.type === "door"
          ? { swing: DEFAULT_DOOR_SWING }
          : {}),
      });
      if (res.ok) {
        setSelection({ kind: "opening", id: newId });
      }
      return;
    }

    if (tool === "wall") {
      const anchor = chainAnchor
        ? { x: chainAnchor.x, y: chainAnchor.y }
        : undefined;
      const snap = computeSnappedFromScreen(pointer, anchor);
      if (!chainAnchor) {
        setChainAnchor({
          x: snap.x,
          y: snap.y,
          ...(snap.kind === "node" && snap.targetId
            ? { nodeId: snap.targetId }
            : {}),
          ...((snap.kind === "wall" || snap.kind === "midpoint") && snap.targetId
            ? { splitWallId: snap.targetId }
            : {}),
        });
        setStatusMessage(null);
      } else if (typedLength.trim().length > 0) {
        // Clicking while a length is typed locks the previewed length along the aimed direction.
        const parsed = parseLength(typedLength, displayUnit);
        if (!parsed.ok) {
          setStatusMessage(parsed.error);
          return;
        }
        if (parsed.nm <= 0) {
          setStatusMessage("Wall length must be greater than zero");
          return;
        }
        const target = pointAtLengthAlongDirection(
          { x: chainAnchor.x, y: chainAnchor.y },
          { x: snap.x, y: snap.y },
          parsed.nm,
        );
        if (!target) {
          setStatusMessage("Move the cursor in a direction before placing a wall");
          return;
        }
        const coincidentNode = level.nodes.find(
          (n) => n.x === target.x && n.y === target.y,
        );
        if (commitWallToTarget(chainAnchor, target, coincidentNode?.id)) {
          setTypedLength("");
          lengthInputRef.current?.blur();
        }
      } else {
        commitWallToTarget(
          chainAnchor,
          { x: snap.x, y: snap.y },
          snap.kind === "node" ? snap.targetId : undefined,
          snap.kind === "wall" || snap.kind === "midpoint"
            ? snap.targetId
            : undefined,
        );
      }
      return;
    }

    // Clicking blank canvas in Select tool clears selection.
    if (tool === "select" && e.target === stage) {
      setSelection(null);
    }
  };

  const handleMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = e.target.getStage();
    const pointer = stage?.getPointerPosition();
    if (!pointer) {
      return;
    }
    setCursorScreen(pointer);

    if (isPanning && lastPanPosRef.current) {
      panBy(
        pointer.x - lastPanPosRef.current.x,
        pointer.y - lastPanPosRef.current.y,
      );
      lastPanPosRef.current = pointer;
      return;
    }

    if (stairDragState) {
      const world = screenToWorld(pointer, viewport);
      const rawX = world.x - stairDragState.grabOffsetX;
      const rawY = world.y - stairDragState.grabOffsetY;
      const nextX =
        !snapEnabled || altPressed
          ? Math.round(rawX)
          : Math.round(rawX / gridStepNm) * gridStepNm;
      const nextY =
        !snapEnabled || altPressed
          ? Math.round(rawY)
          : Math.round(rawY / gridStepNm) * gridStepNm;
      execute({
        type: "updateStair",
        levelId: level.id,
        stairId: stairDragState.stairId,
        x: nextX,
        y: nextY,
      });
      return;
    }

    if (openingDragState) {
      const opening = level.openings.find(
        (o) => o.id === openingDragState.openingId,
      );
      const wall = level.walls.find((w) => w.id === openingDragState.wallId);
      if (opening && wall) {
        const start = nodeMap.get(wall.startNodeId);
        const end = nodeMap.get(wall.endNodeId);
        if (start && end) {
          const wallLen = Math.hypot(end.x - start.x, end.y - start.y);
          const world = screenToWorld(pointer, viewport);
          const proj = projectPointOntoSegment(
            world.x,
            world.y,
            start.x,
            start.y,
            end.x,
            end.y,
          );
          const rawOffset = proj.t * wallLen - openingDragState.grabDeltaNm;
          const step = computeOpeningSnapStep();
          const snappedOffset =
            !snapEnabled || altPressed
              ? Math.round(rawOffset)
              : Math.round(rawOffset / step) * step;
          const clampedOffset = Math.max(
            0,
            Math.min(Math.round(wallLen) - opening.width, snappedOffset),
          );
          if (clampedOffset !== opening.offset) {
            execute({
              type: "updateOpening",
              levelId: level.id,
              openingId: opening.id,
              offset: clampedOffset,
            });
          }
        }
      }
      return;
    }

    if (dragState) {
      const snap = computeSnappedFromScreen(
        pointer,
        undefined,
        dragState.ignoreNodeIds,
        dragState.ignoreWallIds,
      );
      setLiveSnap(snap);
      execute({
        type: "moveNode",
        levelId: level.id,
        nodeId: dragState.nodeId,
        x: snap.x,
        y: snap.y,
      });
    }
  };

  const handleMouseUp = () => {
    if (isPanning) {
      setIsPanning(false);
      lastPanPosRef.current = null;
    }
    if (dragState) {
      commitBatch();
      setDragState(null);
      setLiveSnap(null);
    }
    if (openingDragState) {
      commitBatch();
      setOpeningDragState(null);
    }
    if (stairDragState) {
      commitBatch();
      setStairDragState(null);
    }
  };

  const handleStairMouseDown = (
    e: Konva.KonvaEventObject<MouseEvent>,
    stair: Stair,
  ) => {
    if (tool !== "select" || spacePressed || e.evt.button !== 0) {
      return;
    }
    e.cancelBubble = true;
    setSelection({ kind: "stair", id: stair.id });
    const stage = e.target.getStage();
    const pointer = stage?.getPointerPosition();
    if (!pointer) {
      return;
    }
    const world = screenToWorld(pointer, viewport);
    beginBatch("Move stair");
    setStairDragState({
      stairId: stair.id,
      grabOffsetX: world.x - stair.x,
      grabOffsetY: world.y - stair.y,
    });
  };

  const handleOpeningMouseDown = (
    e: Konva.KonvaEventObject<MouseEvent>,
    opening: Opening,
  ) => {
    if (tool !== "select" || spacePressed || e.evt.button !== 0) {
      return;
    }
    e.cancelBubble = true;
    setSelection({ kind: "opening", id: opening.id });

    const stage = e.target.getStage();
    const pointer = stage?.getPointerPosition();
    const wall = level.walls.find((w) => w.id === opening.wallId);
    if (!pointer || !wall) {
      return;
    }
    const start = nodeMap.get(wall.startNodeId);
    const end = nodeMap.get(wall.endNodeId);
    if (!start || !end) {
      return;
    }
    const wallLen = Math.hypot(end.x - start.x, end.y - start.y);
    const world = screenToWorld(pointer, viewport);
    const proj = projectPointOntoSegment(
      world.x,
      world.y,
      start.x,
      start.y,
      end.x,
      end.y,
    );
    const grabPosNm = proj.t * wallLen;
    beginBatch(opening.type === "door" ? "Move door" : "Move window");
    setOpeningDragState({
      openingId: opening.id,
      wallId: wall.id,
      grabDeltaNm: grabPosNm - opening.offset,
    });
  };

  const handleNodeMouseDown = (
    e: Konva.KonvaEventObject<MouseEvent>,
    node: Node,
  ) => {
    if (tool === "wall" || tool === "pan" || spacePressed || e.evt.button !== 0) {
      return;
    }
    e.cancelBubble = true;
    setSelection({ kind: "node", id: node.id });
    const connectedWallIds = new Set(
      level.walls
        .filter((w) => w.startNodeId === node.id || w.endNodeId === node.id)
        .map((w) => w.id),
    );
    beginBatch("Move corner");
    setDragState({
      nodeId: node.id,
      ignoreNodeIds: new Set([node.id]),
      ignoreWallIds: connectedWallIds,
    });
  };

  // Compute visible grid lines in screen space.
  const gridLines = useMemo(() => {
    const topLeft = screenToWorld({ x: 0, y: 0 }, viewport);
    const bottomRight = screenToWorld(
      { x: size.width, y: size.height },
      viewport,
    );

    const minorStep = gridStepNm;
    const majorStep =
      displayUnit === "imperial" ? NM_PER_FOOT : NM_PER_METER;
    const minorPx = minorStep * viewport.pxPerNm;
    const showMinor = minorPx >= 10;

    const lines: Array<{
      key: string;
      points: number[];
      stroke: string;
      strokeWidth: number;
    }> = [];

    const addAxisLines = (step: number, stroke: string, width: number, tag: string) => {
      const startX = Math.floor(topLeft.x / step) * step;
      const endX = Math.ceil(bottomRight.x / step) * step;
      const startY = Math.floor(topLeft.y / step) * step;
      const endY = Math.ceil(bottomRight.y / step) * step;

      // Safety cap to avoid rendering thousands of lines when zoomed far out.
      if ((endX - startX) / step > 200 || (endY - startY) / step > 200) {
        return;
      }

      for (let x = startX; x <= endX; x += step) {
        const sx = viewport.panX + x * viewport.pxPerNm;
        lines.push({
          key: `${tag}-v-${x}`,
          points: [sx, 0, sx, size.height],
          stroke,
          strokeWidth: width,
        });
      }
      for (let y = startY; y <= endY; y += step) {
        const sy = viewport.panY + y * viewport.pxPerNm;
        lines.push({
          key: `${tag}-h-${y}`,
          points: [0, sy, size.width, sy],
          stroke,
          strokeWidth: width,
        });
      }
    };

    if (showMinor) {
      addAxisLines(minorStep, "#eef1f4", 1, "minor");
    }
    addAxisLines(majorStep, "#dde3ea", 1, "major");

    // Subtle origin crosshair.
    lines.push({
      key: "origin-x",
      points: [0, viewport.panY, size.width, viewport.panY],
      stroke: "#cbd5e1",
      strokeWidth: 1,
    });
    lines.push({
      key: "origin-y",
      points: [viewport.panX, 0, viewport.panX, size.height],
      stroke: "#cbd5e1",
      strokeWidth: 1,
    });

    return lines;
  }, [viewport, size.width, size.height, gridStepNm, displayUnit]);

  const previewSegment = useMemo(() => {
    if (tool !== "wall" || !chainAnchor || !currentSnap) {
      return null;
    }
    let target: Point2D = { x: currentSnap.x, y: currentSnap.y };
    if (typedLength.trim().length > 0) {
      const parsed = parseLength(typedLength, displayUnit);
      if (parsed.ok && parsed.nm > 0) {
        const typedTarget = pointAtLengthAlongDirection(
          { x: chainAnchor.x, y: chainAnchor.y },
          target,
          parsed.nm,
        );
        if (typedTarget) {
          target = typedTarget;
        }
      }
    }
    const lenNm = Math.round(
      Math.hypot(target.x - chainAnchor.x, target.y - chainAnchor.y),
    );
    return {
      start: worldToScreen({ x: chainAnchor.x, y: chainAnchor.y }, viewport),
      end: worldToScreen(target, viewport),
      lenNm,
    };
  }, [tool, chainAnchor, currentSnap, typedLength, displayUnit, viewport]);

  const cursorStyle = isPanning
    ? "grabbing"
    : tool === "pan" || spacePressed
      ? "grab"
      : tool === "wall" || tool === "door" || tool === "window" || tool === "stair"
        ? "crosshair"
        : "default";

  const snapLabel =
    currentSnap && currentSnap.kind !== "none"
      ? `Snap: ${currentSnap.kind}`
      : altPressed || !snapEnabled
        ? "Snap: off"
        : "Snap: none";

  return (
    <div
      ref={containerRef}
      className="canvas-container"
      style={{ cursor: cursorStyle }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Stage
        width={size.width}
        height={size.height}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          setCursorScreen(null);
          if (isPanning) {
            setIsPanning(false);
            lastPanPosRef.current = null;
          }
        }}
        onDblClick={() => {
          if (tool === "wall" && chainAnchor) {
            setChainAnchor(null);
            setTypedLength("");
          }
        }}
      >
        {/* Grid layer */}
        <Layer listening={false}>
          <Rect x={0} y={0} width={size.width} height={size.height} fill="#fdfdfd" />
          {gridLines.map((line) => (
            <Line
              key={line.key}
              points={line.points}
              stroke={line.stroke}
              strokeWidth={line.strokeWidth}
              listening={false}
            />
          ))}
        </Layer>

        {/* Rooms layer (derived closed loops with hole cutouts) */}
        <Layer>
          {detectedRooms.map((room) => {
            const isSelected =
              selection?.kind === "room" && selection.key === room.key;
            const anchorScreen = worldToScreen(room.anchor, viewport);
            const areaText = formatArea(room.areaSqM, displayUnit);
            return (
              <Group key={room.key}>
                <Shape
                  fill={isSelected ? "rgba(59, 130, 246, 0.16)" : "rgba(226, 232, 240, 0.38)"}
                  sceneFunc={(ctx) => {
                    ctx.beginPath();
                    const traceLoop = (loop: ReadonlyArray<Point2D>) => {
                      if (loop.length < 3) return;
                      const first = worldToScreen(loop[0]!, viewport);
                      ctx.moveTo(first.x, first.y);
                      for (let i = 1; i < loop.length; i++) {
                        const pt = worldToScreen(loop[i]!, viewport);
                        ctx.lineTo(pt.x, pt.y);
                      }
                      ctx.closePath();
                    };
                    traceLoop(room.outer);
                    for (const hole of room.holes) {
                      traceLoop(hole);
                    }
                    ctx.fillStyle = isSelected
                      ? "rgba(59, 130, 246, 0.16)"
                      : "rgba(226, 232, 240, 0.38)";
                    // Even-odd fill cuts out nested room holes cleanly.
                    ctx.fill("evenodd");
                  }}
                  hitFunc={(ctx, shape) => {
                    ctx.beginPath();
                    const traceLoop = (loop: ReadonlyArray<Point2D>) => {
                      if (loop.length < 3) return;
                      const first = worldToScreen(loop[0]!, viewport);
                      ctx.moveTo(first.x, first.y);
                      for (let i = 1; i < loop.length; i++) {
                        const pt = worldToScreen(loop[i]!, viewport);
                        ctx.lineTo(pt.x, pt.y);
                      }
                      ctx.closePath();
                    };
                    traceLoop(room.outer);
                    for (const hole of room.holes) {
                      traceLoop(hole);
                    }
                    ctx.fillStrokeShape(shape);
                  }}
                  onClick={(e) => {
                    if (tool !== "select") {
                      return;
                    }
                    e.cancelBubble = true;
                    setSelection({ kind: "room", key: room.key });
                  }}
                />
                <Group
                  x={anchorScreen.x}
                  y={anchorScreen.y}
                  listening={tool === "select"}
                  onClick={(e) => {
                    if (tool !== "select") {
                      return;
                    }
                    e.cancelBubble = true;
                    setSelection({ kind: "room", key: room.key });
                  }}
                >
                  <Text
                    text={room.name}
                    fontSize={12}
                    fontStyle="bold"
                    fontFamily="Segoe UI, system-ui, sans-serif"
                    fill={isSelected ? "#1d4ed8" : "#334155"}
                    align="center"
                    width={140}
                    offsetX={70}
                    offsetY={14}
                  />
                  <Text
                    text={areaText}
                    fontSize={11}
                    fontFamily="Segoe UI, system-ui, sans-serif"
                    fill="#64748b"
                    align="center"
                    width={140}
                    offsetX={70}
                    offsetY={-1}
                  />
                </Group>
              </Group>
            );
          })}

          {/* Stairwell cut-outs targeting this upper level */}
          {levelCutouts.map((cutout, idx) => {
            const flat = cutout.flatMap((pt) => {
              const s = worldToScreen(pt, viewport);
              return [s.x, s.y];
            });
            return (
              <Line
                key={`cutout-${idx}`}
                points={flat}
                closed
                fill="rgba(255, 255, 255, 0.85)"
                stroke="#dc2626"
                strokeWidth={1.5}
                dash={[6, 4]}
                listening={false}
              />
            );
          })}

          {/* Stairs on this level */}
          {level.stairs.map((stair) => {
            const geom = buildStairGeometryNm(stair);
            const isSelected =
              selection?.kind === "stair" && selection.id === stair.id;
            const stroke = isSelected ? "#1d4ed8" : "#78350f";
            const fill = isSelected
              ? "rgba(147, 197, 253, 0.45)"
              : "rgba(217, 160, 102, 0.32)";
            const arrowPoints = geom.arrowPath.flatMap((pt) => {
              const s = worldToScreen(pt, viewport);
              return [s.x, s.y];
            });
            const labelAnchor = geom.arrowPath[0] ?? { x: stair.x, y: stair.y };
            const sLabel = worldToScreen(labelAnchor, viewport);

            return (
              <Group
                key={stair.id}
                onMouseDown={(e) => handleStairMouseDown(e, stair)}
              >
                {[...geom.treads, ...geom.landings].map((box, idx) => {
                  const pts = box.polygon.flatMap((pt) => {
                    const s = worldToScreen(pt, viewport);
                    return [s.x, s.y];
                  });
                  return (
                    <Line
                      key={idx}
                      points={pts}
                      closed
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={1}
                    />
                  );
                })}
                <Line
                  points={arrowPoints}
                  stroke={isSelected ? "#1d4ed8" : "#451a03"}
                  strokeWidth={1.5}
                  listening={false}
                />
                <Text
                  x={sLabel.x + 6}
                  y={sLabel.y + 6}
                  text={`UP ${geom.metrics.riserCount}R`}
                  fontSize={10}
                  fontStyle="bold"
                  fontFamily="Segoe UI, system-ui, sans-serif"
                  fill={isSelected ? "#1d4ed8" : "#451a03"}
                  listening={false}
                />
              </Group>
            );
          })}
        </Layer>

        {/* Walls layer (derived mitred polygons) */}
        <Layer>
          {wallPolygons.map((poly) => {
            const isSelected =
              selection?.kind === "wall" && selection.id === poly.wallId;
            const flatPoints = poly.points.flatMap((pt) => {
              const s = worldToScreen(pt, viewport);
              return [s.x, s.y];
            });
            return (
              <Line
                key={poly.wallId}
                points={flatPoints}
                closed
                fill={isSelected ? "#93c5fd" : "#334155"}
                stroke={isSelected ? "#1d4ed8" : "#1e293b"}
                strokeWidth={1}
                onClick={(e) => {
                  if (tool !== "select") {
                    return;
                  }
                  e.cancelBubble = true;
                  setSelection({ kind: "wall", id: poly.wallId });
                }}
              />
            );
          })}

          {/* Subtle centreline & dimension labels */}
          {level.walls.map((wall) => {
            const start = nodeMap.get(wall.startNodeId);
            const end = nodeMap.get(wall.endNodeId);
            if (!start || !end) {
              return null;
            }
            const s = worldToScreen(start, viewport);
            const e = worldToScreen(end, viewport);
            const lenNm = wallLengthNm(level, wall);
            if (lenNm === null) {
              return null;
            }
            const midX = (s.x + e.x) / 2;
            const midY = (s.y + e.y) / 2;
            let angleDeg = (Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI;
            if (angleDeg > 90 || angleDeg < -90) {
              angleDeg += 180;
            }
            const label = formatLength(lenNm, displayUnit);
            const normalOffset = Math.max(14, (wall.thickness / 2) * viewport.pxPerNm + 10);
            const rad = (angleDeg * Math.PI) / 180;
            const labelX = midX + Math.sin(rad) * normalOffset;
            const labelY = midY - Math.cos(rad) * normalOffset;

            return (
              <Group key={`dim-${wall.id}`} listening={false}>
                <Line
                  points={[s.x, s.y, e.x, e.y]}
                  stroke="#94a3b8"
                  strokeWidth={1}
                  dash={[4, 4]}
                  opacity={0.7}
                />
                <Text
                  x={labelX}
                  y={labelY}
                  text={label}
                  fontSize={11}
                  fontFamily="Segoe UI, system-ui, sans-serif"
                  fill="#0f172a"
                  align="center"
                  offsetX={label.length * 3}
                  offsetY={6}
                  rotation={angleDeg}
                />
              </Group>
            );
          })}

          {/* Node handles */}
          {level.nodes.map((node) => {
            const s = worldToScreen(node, viewport);
            const isSelected =
              selection?.kind === "node" && selection.id === node.id;
            const radius = tool === "select" ? (isSelected ? 6 : 5) : 3;
            return (
              <Circle
                key={node.id}
                x={s.x}
                y={s.y}
                radius={radius}
                fill={isSelected ? "#2563eb" : "#ffffff"}
                stroke={isSelected ? "#1e3a8a" : "#475569"}
                strokeWidth={1.5}
                onMouseDown={(e) => handleNodeMouseDown(e, node)}
              />
            );
          })}

          {/* Doors and windows (derived directly from the model) */}
          {level.openings.map((opening) => {
            const wall = level.walls.find((w) => w.id === opening.wallId);
            if (!wall) {
              return null;
            }
            const geom = openingWorldGeometry(level, wall, opening);
            if (!geom) {
              return null;
            }
            const isSelected =
              selection?.kind === "opening" && selection.id === opening.id;
            const sStart = worldToScreen(geom.start, viewport);
            const sEnd = worldToScreen(geom.end, viewport);
            const wallPx = Math.max(4, geom.wallThickness * viewport.pxPerNm);
            const strokeColor = isSelected ? "#1d4ed8" : "#0f172a";

            if (opening.type === "door" && geom.door) {
              const sHinge = worldToScreen(geom.door.hinge, viewport);
              const sOpenTip = worldToScreen(geom.door.openTip, viewport);
              const radiusPx = opening.width * viewport.pxPerNm;
              return (
                <Group
                  key={opening.id}
                  onMouseDown={(e) => handleOpeningMouseDown(e, opening)}
                >
                  <Line
                    points={[sStart.x, sStart.y, sEnd.x, sEnd.y]}
                    stroke="#fdfdfd"
                    strokeWidth={wallPx + 2}
                    lineCap="butt"
                  />
                  <Line
                    points={[sStart.x, sStart.y, sEnd.x, sEnd.y]}
                    stroke={isSelected ? "#93c5fd" : "transparent"}
                    strokeWidth={wallPx}
                    lineCap="butt"
                  />
                  <Line
                    points={[sHinge.x, sHinge.y, sOpenTip.x, sOpenTip.y]}
                    stroke={strokeColor}
                    strokeWidth={isSelected ? 3 : 2.5}
                    lineCap="round"
                  />
                  <Arc
                    x={sHinge.x}
                    y={sHinge.y}
                    innerRadius={radiusPx}
                    outerRadius={radiusPx}
                    rotation={geom.door.arcStartDeg}
                    angle={90}
                    stroke={isSelected ? "#2563eb" : "#64748b"}
                    strokeWidth={1.25}
                    dash={[4, 3]}
                    listening={false}
                  />
                </Group>
              );
            }

            const halfPx = wallPx / 2;
            const nx = geom.normal.x;
            const ny = geom.normal.y;
            return (
              <Group
                key={opening.id}
                onMouseDown={(e) => handleOpeningMouseDown(e, opening)}
              >
                <Line
                  points={[sStart.x, sStart.y, sEnd.x, sEnd.y]}
                  stroke="#fdfdfd"
                  strokeWidth={wallPx + 2}
                  lineCap="butt"
                />
                <Line
                  points={[
                    sStart.x + nx * halfPx,
                    sStart.y + ny * halfPx,
                    sEnd.x + nx * halfPx,
                    sEnd.y + ny * halfPx,
                  ]}
                  stroke={strokeColor}
                  strokeWidth={isSelected ? 2 : 1.5}
                />
                <Line
                  points={[
                    sStart.x - nx * halfPx,
                    sStart.y - ny * halfPx,
                    sEnd.x - nx * halfPx,
                    sEnd.y - ny * halfPx,
                  ]}
                  stroke={strokeColor}
                  strokeWidth={isSelected ? 2 : 1.5}
                />
                <Line
                  points={[sStart.x, sStart.y, sEnd.x, sEnd.y]}
                  stroke={isSelected ? "#2563eb" : "#0284c7"}
                  strokeWidth={2}
                />
              </Group>
            );
          })}
        </Layer>

        {/* Drawing preview & snap indicator layer */}
        <Layer listening={false}>
          {openingPreview &&
            (() => {
              const geom = openingWorldGeometry(level, openingPreview.wall, {
                type: openingPreview.type,
                offset: openingPreview.offset,
                width: openingPreview.width,
                ...(openingPreview.type === "door"
                  ? { swing: DEFAULT_DOOR_SWING }
                  : {}),
              });
              if (!geom) {
                return null;
              }
              const sStart = worldToScreen(geom.start, viewport);
              const sEnd = worldToScreen(geom.end, viewport);
              const color = openingPreview.fits ? "#16a34a" : "#dc2626";
              const wallPx = Math.max(6, geom.wallThickness * viewport.pxPerNm);
              return (
                <Group>
                  <Line
                    points={[sStart.x, sStart.y, sEnd.x, sEnd.y]}
                    stroke={color}
                    strokeWidth={wallPx}
                    opacity={0.45}
                  />
                  {openingPreview.type === "door" && geom.door && (
                    <Line
                      points={[
                        worldToScreen(geom.door.hinge, viewport).x,
                        worldToScreen(geom.door.hinge, viewport).y,
                        worldToScreen(geom.door.openTip, viewport).x,
                        worldToScreen(geom.door.openTip, viewport).y,
                      ]}
                      stroke={color}
                      strokeWidth={2}
                      dash={[4, 3]}
                    />
                  )}
                </Group>
              );
            })()}
          {previewSegment && (
            <>
              <Line
                points={[
                  previewSegment.start.x,
                  previewSegment.start.y,
                  previewSegment.end.x,
                  previewSegment.end.y,
                ]}
                stroke="#2563eb"
                strokeWidth={3}
                dash={[6, 4]}
              />
              <Circle
                x={previewSegment.start.x}
                y={previewSegment.start.y}
                radius={4}
                fill="#2563eb"
              />
              {previewSegment.lenNm > 0 && (
                <Text
                  x={(previewSegment.start.x + previewSegment.end.x) / 2 + 8}
                  y={(previewSegment.start.y + previewSegment.end.y) / 2 - 18}
                  text={formatLength(previewSegment.lenNm, displayUnit)}
                  fontSize={12}
                  fontStyle="bold"
                  fontFamily="Segoe UI, system-ui, sans-serif"
                  fill="#1d4ed8"
                />
              )}
            </>
          )}

          {currentSnap && (tool === "wall" || dragState) && (
            (() => {
              const s = worldToScreen(currentSnap, viewport);
              const color =
                currentSnap.kind === "node"
                  ? "#16a34a"
                  : currentSnap.kind === "midpoint"
                    ? "#f59e0b"
                    : currentSnap.kind === "wall"
                      ? "#ea580c"
                      : currentSnap.kind === "angle"
                        ? "#7c3aed"
                        : "#2563eb";
              return (
                <Circle
                  x={s.x}
                  y={s.y}
                  radius={
                    currentSnap.kind === "node" ||
                    currentSnap.kind === "midpoint"
                      ? 7
                      : 5
                  }
                  stroke={color}
                  strokeWidth={2}
                  {...(currentSnap.kind === "grid" ||
                  currentSnap.kind === "midpoint"
                    ? { fill: color }
                    : {})}
                  opacity={
                    currentSnap.kind === "none"
                      ? 0.4
                      : currentSnap.kind === "midpoint"
                        ? 0.85
                        : 1
                  }
                />
              );
            })()
          )}
        </Layer>
      </Stage>

      {/* Floating length entry HUD while drawing a wall */}
      {tool === "wall" && chainAnchor && (
        <form className="length-hud" onSubmit={handleTypedLengthSubmit}>
          <label htmlFor="wall-length-input">Length</label>
          <input
            ref={lengthInputRef}
            id="wall-length-input"
            type="text"
            value={typedLength}
            placeholder={displayUnit === "imperial" ? `e.g. 12' 6"` : "e.g. 3.81m"}
            onChange={(e) => setTypedLength(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit">Place</button>
        </form>
      )}

      {/* Compact status footer */}
      <div className="status-bar">
        <span>
          {currentSnap
            ? `${formatLength(currentSnap.x, displayUnit)}, ${formatLength(currentSnap.y, displayUnit)}`
            : "—"}
        </span>
        <span className="status-sep">|</span>
        <span>{snapLabel}</span>
        <span className="status-sep">|</span>
        <span className="status-hint">
          {tool === "wall"
            ? chainAnchor
              ? "Click next point or type length + Enter · Esc ends chain"
              : "Click to start drawing a wall · Alt bypasses snap"
            : tool === "stair"
              ? "Click to place a stair (straight, L, or U in inspector)"
              : tool === "door" || tool === "window"
              ? openingPreview
                ? openingPreview.fits
                  ? `Click to place ${tool} · ${formatLength(openingPreview.width, displayUnit)} wide`
                  : openingPreview.error ?? "Cannot place here"
                : `Hover over a wall to place a ${tool}`
              : tool === "select"
                ? "Click wall/corner/opening to select · Drag corner or opening · Del deletes"
                : "Drag to pan · Wheel to zoom"}
        </span>
      </div>
    </div>
  );
}
