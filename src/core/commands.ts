import {
  applyPatches,
  enablePatches,
  produceWithPatches,
  type Patch,
} from "immer";
import {
  DEFAULT_WALL_THICKNESS_NM,
  createLevel,
  isSafeIntNm,
  type DisplayUnit,
  type DoorSwing,
  type Level,
  type Node,
  type Opening,
  type OpeningType,
  type Project,
  type Stair,
  type StairKind,
  type StairTurn,
  type Wall,
} from "./model";
import {
  DEFAULT_DOOR_SWING,
  areSegmentsOverlapping,
  findWallContainingPoint,
  splitWallOpenings,
  validateOpeningFit,
} from "./geometry";

enablePatches();

export const DEFAULT_MAX_HISTORY = 200;

export type Command =
  | { type: "renameProject"; name: string }
  | { type: "setDisplayUnit"; displayUnit: DisplayUnit }
  | {
      type: "addLevel";
      id: string;
      name?: string;
      elevation?: number;
      height?: number;
    }
  | { type: "renameLevel"; levelId: string; name: string }
  | { type: "deleteLevel"; levelId: string }
  | { type: "addNode"; levelId: string; id: string; x: number; y: number }
  | { type: "moveNode"; levelId: string; nodeId: string; x: number; y: number }
  | { type: "deleteNode"; levelId: string; nodeId: string }
  | {
      type: "addWall";
      levelId: string;
      id: string;
      startNodeId: string;
      endNodeId: string;
      thickness?: number;
      height?: number;
    }
  | {
      type: "updateWall";
      levelId: string;
      wallId: string;
      thickness?: number;
      /** Pass null to clear custom wall height and revert to the level height. */
      height?: number | null;
    }
  | { type: "deleteWall"; levelId: string; wallId: string }
  | {
      type: "splitWall";
      levelId: string;
      wallId: string;
      newNodeId: string;
      secondWallId: string;
      x: number;
      y: number;
    }
  | {
      type: "placeWall";
      levelId: string;
      wallId: string;
      start: {
        x: number;
        y: number;
        newNodeId: string;
        existingNodeId?: string;
        splitWallId?: string;
        splitSecondWallId?: string;
      };
      end: {
        x: number;
        y: number;
        newNodeId: string;
        existingNodeId?: string;
        splitWallId?: string;
        splitSecondWallId?: string;
      };
      thickness?: number;
      height?: number;
    }
  | {
      type: "addOpening";
      levelId: string;
      id: string;
      wallId: string;
      openingType: OpeningType;
      offset: number;
      width: number;
      height: number;
      sill: number;
      swing?: DoorSwing;
    }
  | {
      type: "updateOpening";
      levelId: string;
      openingId: string;
      offset?: number;
      width?: number;
      height?: number;
      sill?: number;
      swing?: DoorSwing;
    }
  | { type: "deleteOpening"; levelId: string; openingId: string }
  | {
      type: "setRoomName";
      levelId: string;
      roomId: string;
      name: string;
      anchorX: number;
      anchorY: number;
    }
  | {
      type: "pasteSubgraph";
      levelId: string;
      nodes: Node[];
      walls: Wall[];
      openings: Opening[];
    }
  | {
      type: "addStair";
      levelId: string;
      stair: Stair;
    }
  | {
      type: "updateStair";
      levelId: string;
      stairId: string;
      x?: number;
      y?: number;
      rotationDeg?: number;
      kind?: StairKind;
      turn?: StairTurn;
      width?: number;
      totalRise?: number;
      riserCount?: number;
      treadRun?: number;
      firstFlightRisers?: number | null;
      landingGap?: number | null;
      targetLevelId?: string | null;
    }
  | { type: "deleteStair"; levelId: string; stairId: string };

export interface HistoryEntry {
  label: string;
  patches: Patch[];
  inversePatches: Patch[];
}

export type CommandResult =
  | { ok: true; state: Project; entry: HistoryEntry }
  | { ok: false; error: string };

class CommandValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommandValidationError";
  }
}

function findLevelOrThrow(draft: Project, levelId: string): Level {
  const level = draft.levels.find((l) => l.id === levelId);
  if (!level) {
    throw new CommandValidationError(`Level "${levelId}" not found`);
  }
  return level;
}

function assertPositiveIntNm(value: number, label: string): void {
  if (!isSafeIntNm(value) || value <= 0) {
    throw new CommandValidationError(
      `${label} must be a positive safe integer in nanometres`,
    );
  }
}

function assertCoordNm(value: number, label: string): void {
  if (!isSafeIntNm(value)) {
    throw new CommandValidationError(
      `${label} must be a safe integer in nanometres`,
    );
  }
}

function assertNonEmptyName(name: string, label: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new CommandValidationError(`${label} cannot be empty`);
  }
  return trimmed;
}

function defaultLabelFor(command: Command): string {
  switch (command.type) {
    case "renameProject":
      return "Rename project";
    case "setDisplayUnit":
      return "Change display unit";
    case "addLevel":
      return "Add level";
    case "renameLevel":
      return "Rename level";
    case "deleteLevel":
      return "Delete level";
    case "addNode":
      return "Add node";
    case "moveNode":
      return "Move node";
    case "deleteNode":
      return "Delete node";
    case "addWall":
      return "Add wall";
    case "updateWall":
      return "Update wall";
    case "deleteWall":
      return "Delete wall";
    case "splitWall":
      return "Split wall";
    case "placeWall":
      return "Draw wall";
    case "addOpening":
      return command.openingType === "door" ? "Add door" : "Add window";
    case "updateOpening":
      return "Update opening";
    case "deleteOpening":
      return "Delete opening";
    case "setRoomName":
      return "Rename room";
    case "pasteSubgraph":
      return "Paste";
    case "addStair":
      return "Add stair";
    case "updateStair":
      return "Update stair";
    case "deleteStair":
      return "Delete stair";
  }
}

function assertNoOverlappingWall(
  level: Level,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  ignoreWallId?: string,
): void {
  const nodeMap = new Map<string, Node>(level.nodes.map((n) => [n.id, n]));
  for (const wall of level.walls) {
    if (wall.id === ignoreWallId) {
      continue;
    }
    const start = nodeMap.get(wall.startNodeId);
    const end = nodeMap.get(wall.endNodeId);
    if (!start || !end) {
      continue;
    }
    if (areSegmentsOverlapping(ax, ay, bx, by, start.x, start.y, end.x, end.y)) {
      throw new CommandValidationError("Wall overlaps an existing wall");
    }
  }
}

function splitWallInDraft(
  level: Level,
  wallId: string,
  newNodeId: string,
  secondWallId: string,
  x: number,
  y: number,
): Node {
  assertCoordNm(x, "Split x");
  assertCoordNm(y, "Split y");
  if (level.nodes.some((n) => n.id === newNodeId)) {
    throw new CommandValidationError(`Node "${newNodeId}" already exists`);
  }
  if (level.walls.some((w) => w.id === secondWallId)) {
    throw new CommandValidationError(`Wall "${secondWallId}" already exists`);
  }

  const wallIndex = level.walls.findIndex((w) => w.id === wallId);
  if (wallIndex === -1) {
    throw new CommandValidationError(`Wall "${wallId}" not found`);
  }
  const wall = level.walls[wallIndex]!;
  const start = level.nodes.find((n) => n.id === wall.startNodeId);
  const end = level.nodes.find((n) => n.id === wall.endNodeId);
  if (!start || !end) {
    throw new CommandValidationError("Wall endpoints must reference existing nodes");
  }

  const wallLength = Math.hypot(end.x - start.x, end.y - start.y);
  if (wallLength === 0) {
    throw new CommandValidationError("Cannot split a zero-length wall");
  }
  const ux = (end.x - start.x) / wallLength;
  const uy = (end.y - start.y) / wallLength;
  const perp = Math.abs((x - start.x) * uy - (y - start.y) * ux);
  if (perp > 1_000) {
    throw new CommandValidationError("Split point does not lie on the wall");
  }
  const proj = (x - start.x) * ux + (y - start.y) * uy;
  const splitDist = Math.round(proj);
  if (splitDist <= 0 || splitDist >= Math.round(wallLength)) {
    throw new CommandValidationError(
      "Split point must be strictly inside the wall",
    );
  }

  const attachedOpenings = level.openings.filter((o) => o.wallId === wallId);
  const otherOpenings = level.openings.filter((o) => o.wallId !== wallId);
  const splitResult = splitWallOpenings(attachedOpenings, splitDist);
  if (!splitResult.ok) {
    throw new CommandValidationError(splitResult.error);
  }

  const newNode: Node = { id: newNodeId, x, y };
  level.nodes.push(newNode);

  const originalEndNodeId = wall.endNodeId;
  wall.endNodeId = newNodeId;

  level.walls.push({
    id: secondWallId,
    startNodeId: newNodeId,
    endNodeId: originalEndNodeId,
    thickness: wall.thickness,
    ...(wall.height !== undefined ? { height: wall.height } : {}),
  });

  const reassignedSecond = splitResult.secondHalf.map((o) => ({
    ...o,
    wallId: secondWallId,
  }));
  level.openings = [
    ...otherOpenings,
    ...splitResult.firstHalf,
    ...reassignedSecond,
  ];
  return newNode;
}

function resolveOrCreateEndpoint(
  level: Level,
  spec: {
    x: number;
    y: number;
    newNodeId: string;
    existingNodeId?: string;
    splitWallId?: string;
    splitSecondWallId?: string;
  },
): Node {
  assertCoordNm(spec.x, "Node x");
  assertCoordNm(spec.y, "Node y");

  if (spec.existingNodeId) {
    const existing = level.nodes.find((n) => n.id === spec.existingNodeId);
    if (existing) {
      return existing;
    }
  }

  const coincident = level.nodes.find((n) => n.x === spec.x && n.y === spec.y);
  if (coincident) {
    return coincident;
  }

  const hostWall = spec.splitWallId
    ? level.walls.find((w) => w.id === spec.splitWallId) ?? null
    : findWallContainingPoint(level, spec.x, spec.y);

  if (hostWall) {
    const secondId = spec.splitSecondWallId ?? `${spec.newNodeId}-split`;
    return splitWallInDraft(
      level,
      hostWall.id,
      spec.newNodeId,
      secondId,
      spec.x,
      spec.y,
    );
  }

  if (level.nodes.some((n) => n.id === spec.newNodeId)) {
    throw new CommandValidationError(`Node "${spec.newNodeId}" already exists`);
  }
  const node: Node = { id: spec.newNodeId, x: spec.x, y: spec.y };
  level.nodes.push(node);
  return node;
}

function mutateDraft(draft: Project, command: Command): void {
  switch (command.type) {
    case "renameProject": {
      draft.name = assertNonEmptyName(command.name, "Project name");
      return;
    }
    case "setDisplayUnit": {
      draft.displayUnit = command.displayUnit;
      return;
    }
    case "addLevel": {
      if (draft.levels.some((l) => l.id === command.id)) {
        throw new CommandValidationError(`Level "${command.id}" already exists`);
      }
      if (command.elevation !== undefined) {
        assertCoordNm(command.elevation, "Level elevation");
      }
      if (command.height !== undefined) {
        assertPositiveIntNm(command.height, "Level height");
      }
      const levelOptions = {
        id: command.id,
        name: command.name ?? `Level ${draft.levels.length + 1}`,
        ...(command.elevation !== undefined
          ? { elevation: command.elevation }
          : {}),
        ...(command.height !== undefined ? { height: command.height } : {}),
      };
      draft.levels.push(createLevel(levelOptions));
      return;
    }
    case "renameLevel": {
      const level = findLevelOrThrow(draft, command.levelId);
      level.name = assertNonEmptyName(command.name, "Level name");
      return;
    }
    case "deleteLevel": {
      if (draft.levels.length <= 1) {
        throw new CommandValidationError("Cannot delete the last remaining level");
      }
      const index = draft.levels.findIndex((l) => l.id === command.levelId);
      if (index === -1) {
        throw new CommandValidationError(`Level "${command.levelId}" not found`);
      }
      draft.levels.splice(index, 1);
      // Clear dangling stairwell targetLevelId references pointing to the deleted level.
      for (const lvl of draft.levels) {
        for (const stair of lvl.stairs) {
          if (stair.targetLevelId === command.levelId) {
            delete stair.targetLevelId;
          }
        }
      }
      return;
    }
    case "addNode": {
      const level = findLevelOrThrow(draft, command.levelId);
      if (level.nodes.some((n) => n.id === command.id)) {
        throw new CommandValidationError(`Node "${command.id}" already exists`);
      }
      assertCoordNm(command.x, "Node x");
      assertCoordNm(command.y, "Node y");
      level.nodes.push({ id: command.id, x: command.x, y: command.y });
      return;
    }
    case "moveNode": {
      const level = findLevelOrThrow(draft, command.levelId);
      const node = level.nodes.find((n) => n.id === command.nodeId);
      if (!node) {
        throw new CommandValidationError(`Node "${command.nodeId}" not found`);
      }
      assertCoordNm(command.x, "Node x");
      assertCoordNm(command.y, "Node y");
      const prevX = node.x;
      const prevY = node.y;
      node.x = command.x;
      node.y = command.y;

      // Ensure existing openings still fit on every wall connected to this node.
      for (const wall of level.walls) {
        if (wall.startNodeId !== node.id && wall.endNodeId !== node.id) {
          continue;
        }
        const attached = level.openings.filter((o) => o.wallId === wall.id);
        for (const opening of attached) {
          const fit = validateOpeningFit(level, wall, opening, opening.id);
          if (!fit.ok) {
            node.x = prevX;
            node.y = prevY;
            throw new CommandValidationError(
              `Cannot move corner: ${fit.error.toLowerCase()}`,
            );
          }
        }
      }
      return;
    }
    case "deleteNode": {
      const level = findLevelOrThrow(draft, command.levelId);
      const index = level.nodes.findIndex((n) => n.id === command.nodeId);
      if (index === -1) {
        throw new CommandValidationError(`Node "${command.nodeId}" not found`);
      }
      const removedWallIds = new Set(
        level.walls
          .filter(
            (w) =>
              w.startNodeId === command.nodeId || w.endNodeId === command.nodeId,
          )
          .map((w) => w.id),
      );
      if (removedWallIds.size > 0) {
        level.walls = level.walls.filter((w) => !removedWallIds.has(w.id));
        level.openings = level.openings.filter(
          (o) => !removedWallIds.has(o.wallId),
        );
      }
      level.nodes.splice(index, 1);
      return;
    }
    case "addWall": {
      const level = findLevelOrThrow(draft, command.levelId);
      if (level.walls.some((w) => w.id === command.id)) {
        throw new CommandValidationError(`Wall "${command.id}" already exists`);
      }
      if (command.startNodeId === command.endNodeId) {
        throw new CommandValidationError("Wall cannot start and end at the same node");
      }
      const start = level.nodes.find((n) => n.id === command.startNodeId);
      const end = level.nodes.find((n) => n.id === command.endNodeId);
      if (!start || !end) {
        throw new CommandValidationError("Wall endpoints must reference existing nodes");
      }
      if (start.x === end.x && start.y === end.y) {
        throw new CommandValidationError("Zero-length walls are not allowed");
      }
      const duplicate = level.walls.some(
        (w) =>
          (w.startNodeId === command.startNodeId &&
            w.endNodeId === command.endNodeId) ||
          (w.startNodeId === command.endNodeId &&
            w.endNodeId === command.startNodeId),
      );
      if (duplicate) {
        throw new CommandValidationError(
          "A wall already exists between these two nodes",
        );
      }
      assertNoOverlappingWall(level, start.x, start.y, end.x, end.y);
      const thickness = command.thickness ?? DEFAULT_WALL_THICKNESS_NM;
      assertPositiveIntNm(thickness, "Wall thickness");
      if (command.height !== undefined) {
        assertPositiveIntNm(command.height, "Wall height");
      }
      level.walls.push({
        id: command.id,
        startNodeId: command.startNodeId,
        endNodeId: command.endNodeId,
        thickness,
        ...(command.height !== undefined ? { height: command.height } : {}),
      });
      return;
    }
    case "updateWall": {
      const level = findLevelOrThrow(draft, command.levelId);
      const wall = level.walls.find((w) => w.id === command.wallId);
      if (!wall) {
        throw new CommandValidationError(`Wall "${command.wallId}" not found`);
      }
      if (command.thickness !== undefined) {
        assertPositiveIntNm(command.thickness, "Wall thickness");
        wall.thickness = command.thickness;
      }
      if (command.height === null) {
        delete wall.height;
      } else if (command.height !== undefined) {
        assertPositiveIntNm(command.height, "Wall height");
        const prevHeight = wall.height;
        wall.height = command.height;
        for (const opening of level.openings) {
          if (opening.wallId !== wall.id) {
            continue;
          }
          const fit = validateOpeningFit(level, wall, opening, opening.id);
          if (!fit.ok) {
            if (prevHeight === undefined) {
              delete wall.height;
            } else {
              wall.height = prevHeight;
            }
            throw new CommandValidationError(
              `Cannot change wall height: ${fit.error.toLowerCase()}`,
            );
          }
        }
      }
      return;
    }
    case "deleteWall": {
      const level = findLevelOrThrow(draft, command.levelId);
      const index = level.walls.findIndex((w) => w.id === command.wallId);
      if (index === -1) {
        throw new CommandValidationError(`Wall "${command.wallId}" not found`);
      }
      level.walls.splice(index, 1);
      level.openings = level.openings.filter((o) => o.wallId !== command.wallId);
      return;
    }
    case "splitWall": {
      const level = findLevelOrThrow(draft, command.levelId);
      splitWallInDraft(
        level,
        command.wallId,
        command.newNodeId,
        command.secondWallId,
        command.x,
        command.y,
      );
      return;
    }
    case "placeWall": {
      const level = findLevelOrThrow(draft, command.levelId);
      if (level.walls.some((w) => w.id === command.wallId)) {
        throw new CommandValidationError(`Wall "${command.wallId}" already exists`);
      }
      if (
        command.start.x === command.end.x &&
        command.start.y === command.end.y
      ) {
        throw new CommandValidationError("Zero-length walls are not allowed");
      }
      const startNode = resolveOrCreateEndpoint(level, command.start);
      const endNode = resolveOrCreateEndpoint(level, command.end);
      if (startNode.id === endNode.id) {
        throw new CommandValidationError("Zero-length walls are not allowed");
      }
      const duplicate = level.walls.some(
        (w) =>
          (w.startNodeId === startNode.id && w.endNodeId === endNode.id) ||
          (w.startNodeId === endNode.id && w.endNodeId === startNode.id),
      );
      if (duplicate) {
        throw new CommandValidationError(
          "A wall already exists between these two nodes",
        );
      }
      assertNoOverlappingWall(
        level,
        startNode.x,
        startNode.y,
        endNode.x,
        endNode.y,
      );
      const thickness = command.thickness ?? DEFAULT_WALL_THICKNESS_NM;
      assertPositiveIntNm(thickness, "Wall thickness");
      if (command.height !== undefined) {
        assertPositiveIntNm(command.height, "Wall height");
      }
      level.walls.push({
        id: command.wallId,
        startNodeId: startNode.id,
        endNodeId: endNode.id,
        thickness,
        ...(command.height !== undefined ? { height: command.height } : {}),
      });
      return;
    }
    case "addOpening": {
      const level = findLevelOrThrow(draft, command.levelId);
      if (level.openings.some((o) => o.id === command.id)) {
        throw new CommandValidationError(`Opening "${command.id}" already exists`);
      }
      const wall = level.walls.find((w) => w.id === command.wallId);
      if (!wall) {
        throw new CommandValidationError(`Wall "${command.wallId}" not found`);
      }
      const fit = validateOpeningFit(level, wall, {
        offset: command.offset,
        width: command.width,
        height: command.height,
        sill: command.sill,
      });
      if (!fit.ok) {
        throw new CommandValidationError(fit.error);
      }
      level.openings.push({
        id: command.id,
        wallId: command.wallId,
        type: command.openingType,
        offset: command.offset,
        width: command.width,
        height: command.height,
        sill: command.sill,
        ...(command.openingType === "door"
          ? { swing: command.swing ?? DEFAULT_DOOR_SWING }
          : {}),
      });
      return;
    }
    case "updateOpening": {
      const level = findLevelOrThrow(draft, command.levelId);
      const opening = level.openings.find((o) => o.id === command.openingId);
      if (!opening) {
        throw new CommandValidationError(
          `Opening "${command.openingId}" not found`,
        );
      }
      const wall = level.walls.find((w) => w.id === opening.wallId);
      if (!wall) {
        throw new CommandValidationError(`Wall "${opening.wallId}" not found`);
      }
      const nextOffset = command.offset ?? opening.offset;
      const nextWidth = command.width ?? opening.width;
      const nextHeight = command.height ?? opening.height;
      const nextSill = command.sill ?? opening.sill;
      const fit = validateOpeningFit(
        level,
        wall,
        {
          offset: nextOffset,
          width: nextWidth,
          height: nextHeight,
          sill: nextSill,
        },
        opening.id,
      );
      if (!fit.ok) {
        throw new CommandValidationError(fit.error);
      }
      opening.offset = nextOffset;
      opening.width = nextWidth;
      opening.height = nextHeight;
      opening.sill = nextSill;
      if (command.swing !== undefined && opening.type === "door") {
        opening.swing = command.swing;
      }
      return;
    }
    case "deleteOpening": {
      const level = findLevelOrThrow(draft, command.levelId);
      const index = level.openings.findIndex((o) => o.id === command.openingId);
      if (index === -1) {
        throw new CommandValidationError(
          `Opening "${command.openingId}" not found`,
        );
      }
      level.openings.splice(index, 1);
      return;
    }
    case "setRoomName": {
      const level = findLevelOrThrow(draft, command.levelId);
      assertCoordNm(command.anchorX, "Room anchor x");
      assertCoordNm(command.anchorY, "Room anchor y");
      const trimmed = command.name.trim();
      const idx = level.rooms.findIndex((r) => r.id === command.roomId);
      if (trimmed.length === 0) {
        if (idx !== -1) {
          level.rooms.splice(idx, 1);
        }
        return;
      }
      if (idx !== -1) {
        level.rooms[idx]!.name = trimmed;
        level.rooms[idx]!.anchorX = command.anchorX;
        level.rooms[idx]!.anchorY = command.anchorY;
      } else {
        level.rooms.push({
          id: command.roomId,
          name: trimmed,
          anchorX: command.anchorX,
          anchorY: command.anchorY,
        });
      }
      return;
    }
    case "pasteSubgraph": {
      const level = findLevelOrThrow(draft, command.levelId);
      if (command.walls.length === 0 && command.nodes.length === 0) {
        throw new CommandValidationError("Nothing to paste");
      }
      for (const n of command.nodes) {
        if (level.nodes.some((existing) => existing.id === n.id)) {
          throw new CommandValidationError(`Node "${n.id}" already exists`);
        }
        assertCoordNm(n.x, "Node x");
        assertCoordNm(n.y, "Node y");
        level.nodes.push({ id: n.id, x: n.x, y: n.y });
      }
      for (const w of command.walls) {
        if (level.walls.some((existing) => existing.id === w.id)) {
          throw new CommandValidationError(`Wall "${w.id}" already exists`);
        }
        const start = level.nodes.find((n) => n.id === w.startNodeId);
        const end = level.nodes.find((n) => n.id === w.endNodeId);
        if (!start || !end) {
          throw new CommandValidationError(
            "Pasted wall endpoints must reference existing nodes",
          );
        }
        assertPositiveIntNm(w.thickness, "Wall thickness");
        if (w.height !== undefined) {
          assertPositiveIntNm(w.height, "Wall height");
        }
        assertNoOverlappingWall(level, start.x, start.y, end.x, end.y);
        level.walls.push({
          id: w.id,
          startNodeId: w.startNodeId,
          endNodeId: w.endNodeId,
          thickness: w.thickness,
          ...(w.height !== undefined ? { height: w.height } : {}),
        });
      }
      for (const o of command.openings) {
        const wall = level.walls.find((w) => w.id === o.wallId);
        if (!wall) {
          throw new CommandValidationError(`Wall "${o.wallId}" not found`);
        }
        const fit = validateOpeningFit(level, wall, o);
        if (!fit.ok) {
          throw new CommandValidationError(fit.error);
        }
        level.openings.push({ ...o });
      }
      return;
    }
    case "addStair": {
      const level = findLevelOrThrow(draft, command.levelId);
      const s = command.stair;
      if (level.stairs.some((existing) => existing.id === s.id)) {
        throw new CommandValidationError(`Stair "${s.id}" already exists`);
      }
      assertCoordNm(s.x, "Stair x");
      assertCoordNm(s.y, "Stair y");
      assertPositiveIntNm(s.width, "Stair width");
      assertPositiveIntNm(s.totalRise, "Stair total rise");
      assertPositiveIntNm(s.treadRun, "Stair tread run");
      if (!Number.isInteger(s.riserCount) || s.riserCount < 2) {
        throw new CommandValidationError("Stair riser count must be at least 2");
      }
      if (!Number.isFinite(s.rotationDeg)) {
        throw new CommandValidationError("Stair rotation must be finite");
      }
      if (s.targetLevelId !== undefined) {
        if (!draft.levels.some((l) => l.id === s.targetLevelId)) {
          throw new CommandValidationError(
            `Target level "${s.targetLevelId}" not found`,
          );
        }
      }
      if (s.landingGap !== undefined) {
        if (!isSafeIntNm(s.landingGap) || s.landingGap < 0) {
          throw new CommandValidationError(
            "Stair landing gap must be a non-negative integer",
          );
        }
      }
      if (s.firstFlightRisers !== undefined) {
        if (
          !Number.isInteger(s.firstFlightRisers) ||
          s.firstFlightRisers < 1 ||
          s.firstFlightRisers >= s.riserCount
        ) {
          throw new CommandValidationError(
            "First flight risers must be between 1 and riserCount - 1",
          );
        }
      }
      level.stairs.push({ ...s });
      return;
    }
    case "updateStair": {
      const level = findLevelOrThrow(draft, command.levelId);
      const stair = level.stairs.find((s) => s.id === command.stairId);
      if (!stair) {
        throw new CommandValidationError(`Stair "${command.stairId}" not found`);
      }
      if (command.x !== undefined) {
        assertCoordNm(command.x, "Stair x");
        stair.x = command.x;
      }
      if (command.y !== undefined) {
        assertCoordNm(command.y, "Stair y");
        stair.y = command.y;
      }
      if (command.rotationDeg !== undefined) {
        if (!Number.isFinite(command.rotationDeg)) {
          throw new CommandValidationError("Stair rotation must be finite");
        }
        stair.rotationDeg = ((command.rotationDeg % 360) + 360) % 360;
      }
      if (command.kind !== undefined) {
        stair.kind = command.kind;
      }
      if (command.turn !== undefined) {
        stair.turn = command.turn;
      }
      if (command.width !== undefined) {
        assertPositiveIntNm(command.width, "Stair width");
        stair.width = command.width;
      }
      if (command.totalRise !== undefined) {
        assertPositiveIntNm(command.totalRise, "Stair total rise");
        stair.totalRise = command.totalRise;
      }
      if (command.treadRun !== undefined) {
        assertPositiveIntNm(command.treadRun, "Stair tread run");
        stair.treadRun = command.treadRun;
      }
      if (command.riserCount !== undefined) {
        if (!Number.isInteger(command.riserCount) || command.riserCount < 2) {
          throw new CommandValidationError("Stair riser count must be at least 2");
        }
        stair.riserCount = command.riserCount;
        if (
          stair.firstFlightRisers !== undefined &&
          stair.firstFlightRisers >= stair.riserCount
        ) {
          stair.firstFlightRisers = Math.max(1, stair.riserCount - 1);
        }
      }
      if (command.firstFlightRisers === null) {
        delete stair.firstFlightRisers;
      } else if (command.firstFlightRisers !== undefined) {
        if (
          !Number.isInteger(command.firstFlightRisers) ||
          command.firstFlightRisers < 1 ||
          command.firstFlightRisers >= stair.riserCount
        ) {
          throw new CommandValidationError(
            "First flight risers must be between 1 and riserCount - 1",
          );
        }
        stair.firstFlightRisers = command.firstFlightRisers;
      }
      if (command.landingGap === null) {
        delete stair.landingGap;
      } else if (command.landingGap !== undefined) {
        if (!isSafeIntNm(command.landingGap) || command.landingGap < 0) {
          throw new CommandValidationError(
            "Stair landing gap must be a non-negative integer",
          );
        }
        stair.landingGap = command.landingGap;
      }
      if (command.targetLevelId === null) {
        delete stair.targetLevelId;
      } else if (command.targetLevelId !== undefined) {
        if (!draft.levels.some((l) => l.id === command.targetLevelId)) {
          throw new CommandValidationError(
            `Target level "${command.targetLevelId}" not found`,
          );
        }
        stair.targetLevelId = command.targetLevelId;
      }
      return;
    }
    case "deleteStair": {
      const level = findLevelOrThrow(draft, command.levelId);
      const index = level.stairs.findIndex((s) => s.id === command.stairId);
      if (index === -1) {
        throw new CommandValidationError(`Stair "${command.stairId}" not found`);
      }
      level.stairs.splice(index, 1);
      return;
    }
  }
}

/**
 * Purely applies a single command to a project using Immer patches.
 * Validation errors return `{ ok: false, error }` without mutating input state.
 */
export function applyCommand(
  project: Project,
  command: Command,
  label?: string,
): CommandResult {
  try {
    const [nextState, patches, inversePatches] = produceWithPatches(
      project,
      (draft) => {
        mutateDraft(draft, command);
      },
    );
    return {
      ok: true,
      state: nextState,
      entry: {
        label: label ?? defaultLabelFor(command),
        patches,
        inversePatches,
      },
    };
  } catch (error) {
    if (error instanceof CommandValidationError) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}

interface ActiveBatch {
  label: string;
  baseState: Project;
  patches: Patch[];
  inversePatches: Patch[];
}

export interface CommandHistoryOptions {
  maxHistory?: number;
}

/**
 * Manages immutable project state and patch-based undo/redo history,
 * including transactional batching so drags collapse into one undo step.
 */
export class CommandHistory {
  private current: Project;
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private activeBatch: ActiveBatch | null = null;
  private readonly maxHistory: number;

  constructor(initialState: Project, options?: CommandHistoryOptions) {
    const maxHistory = options?.maxHistory ?? DEFAULT_MAX_HISTORY;
    if (!Number.isInteger(maxHistory) || maxHistory <= 0) {
      throw new RangeError("maxHistory must be a positive integer");
    }
    this.current = initialState;
    this.maxHistory = maxHistory;
  }

  get state(): Project {
    return this.current;
  }

  get canUndo(): boolean {
    return this.activeBatch === null && this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.activeBatch === null && this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  get isBatching(): boolean {
    return this.activeBatch !== null;
  }

  get undoLabels(): readonly string[] {
    return this.undoStack.map((e) => e.label);
  }

  get redoLabels(): readonly string[] {
    return this.redoStack.map((e) => e.label);
  }

  execute(command: Command, label?: string): CommandResult {
    const result = applyCommand(this.current, command, label);
    if (!result.ok) {
      return result;
    }

    this.current = result.state;

    // Ignore no-op commands that produced no actual state change.
    if (result.entry.patches.length === 0) {
      return result;
    }

    if (this.activeBatch) {
      this.activeBatch.patches.push(...result.entry.patches);
      // Inverse patches must be applied in reverse execution order.
      this.activeBatch.inversePatches = [
        ...result.entry.inversePatches,
        ...this.activeBatch.inversePatches,
      ];
      return result;
    }

    this.pushUndoEntry(result.entry);
    this.redoStack = [];
    return result;
  }

  beginBatch(label: string): void {
    if (this.activeBatch) {
      throw new Error("A command batch is already active");
    }
    this.activeBatch = {
      label,
      baseState: this.current,
      patches: [],
      inversePatches: [],
    };
  }

  commitBatch(): boolean {
    const batch = this.activeBatch;
    if (!batch) {
      return false;
    }
    this.activeBatch = null;
    if (batch.patches.length === 0) {
      return false;
    }
    this.pushUndoEntry({
      label: batch.label,
      patches: batch.patches,
      inversePatches: batch.inversePatches,
    });
    this.redoStack = [];
    return true;
  }

  cancelBatch(): boolean {
    const batch = this.activeBatch;
    if (!batch) {
      return false;
    }
    this.activeBatch = null;
    this.current = batch.baseState;
    return true;
  }

  undo(): boolean {
    if (this.activeBatch) {
      return false;
    }
    const entry = this.undoStack.pop();
    if (!entry) {
      return false;
    }
    this.current = applyPatches(this.current, entry.inversePatches);
    this.redoStack.push(entry);
    return true;
  }

  redo(): boolean {
    if (this.activeBatch) {
      return false;
    }
    const entry = this.redoStack.pop();
    if (!entry) {
      return false;
    }
    this.current = applyPatches(this.current, entry.patches);
    this.undoStack.push(entry);
    return true;
  }

  private pushUndoEntry(entry: HistoryEntry): void {
    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }
  }
}
