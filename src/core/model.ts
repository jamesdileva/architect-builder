import { NM_PER_FOOT, NM_PER_INCH } from "./units";

export const CURRENT_SCHEMA_VERSION = 2;

/** Default floor-to-ceiling level height: 8' 0" (2,438,400,000 nm). */
export const DEFAULT_LEVEL_HEIGHT_NM = 8 * NM_PER_FOOT;

/** Default wall thickness: 6" (152,400,000 nm). */
export const DEFAULT_WALL_THICKNESS_NM = 6 * NM_PER_INCH;

export type DisplayUnit = "imperial" | "metric";

export type OpeningType = "door" | "window";

export type DoorSwing = "in-left" | "in-right" | "out-left" | "out-right";

export interface Node {
  id: string;
  x: number;
  y: number;
}

export interface Wall {
  id: string;
  startNodeId: string;
  endNodeId: string;
  thickness: number;
  height?: number;
}

export interface Opening {
  id: string;
  wallId: string;
  type: OpeningType;
  /** Distance from the wall's start node to the opening's near edge, in integer nm. */
  offset: number;
  width: number;
  height: number;
  sill: number;
  swing?: DoorSwing;
}

export interface RoomMeta {
  id: string;
  name: string;
  anchorX: number;
  anchorY: number;
}

export type StairKind = "straight" | "l" | "u";

export type StairTurn = "left" | "right";

export interface Stair {
  id: string;
  kind: StairKind;
  /** Start corner/origin of the first flight in integer nm. */
  x: number;
  y: number;
  /** Heading angle in degrees (0 = +X, 90 = +Y in plan space). */
  rotationDeg: number;
  /** Width of each flight in integer nm. */
  width: number;
  /** Total vertical rise from base level floor to landing/upper floor in integer nm. */
  totalRise: number;
  /** Total number of vertical risers (>= 2). */
  riserCount: number;
  /** Horizontal tread depth / run per step in integer nm. */
  treadRun: number;
  /** Turn direction used for L and U stairs. */
  turn: StairTurn;
  /** Risers in the first flight (used for L and U stairs). */
  firstFlightRisers?: number;
  /** Clear horizontal gap between parallel flights of a U stair in integer nm. */
  landingGap?: number;
  /** Optional upper level ID whose floor receives the stairwell cut-out. */
  targetLevelId?: string;
}

export interface Level {
  id: string;
  name: string;
  elevation: number;
  height: number;
  nodes: Node[];
  walls: Wall[];
  openings: Opening[];
  rooms: RoomMeta[];
  stairs: Stair[];
}

export interface Project {
  schemaVersion: number;
  id: string;
  name: string;
  displayUnit: DisplayUnit;
  levels: Level[];
}

export interface CreateLevelOptions {
  id: string;
  name?: string;
  elevation?: number;
  height?: number;
}

export interface CreateProjectOptions {
  id: string;
  name?: string;
  displayUnit?: DisplayUnit;
  initialLevelId: string;
  initialLevelName?: string;
}

/**
 * Verifies a length or coordinate is a safe integer number of nanometres.
 */
export function assertSafeIntNm(value: number, label = "value"): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(
      `Expected ${label} to be a safe integer in nanometres, got ${value}`,
    );
  }
  return value;
}

export function isSafeIntNm(value: number): boolean {
  return Number.isSafeInteger(value);
}

/**
 * Euclidean distance between two nodes, rounded to the nearest integer nanometre.
 */
export function distanceNm(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  assertSafeIntNm(ax, "ax");
  assertSafeIntNm(ay, "ay");
  assertSafeIntNm(bx, "bx");
  assertSafeIntNm(by, "by");
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.round(Math.hypot(dx, dy));
  return assertSafeIntNm(len, "distance");
}

/**
 * Computes a wall's centreline length in integer nanometres, or null if either
 * endpoint node is missing from the level.
 */
export function wallLengthNm(level: Level, wall: Wall): number | null {
  const start = level.nodes.find((n) => n.id === wall.startNodeId);
  const end = level.nodes.find((n) => n.id === wall.endNodeId);
  if (!start || !end) {
    return null;
  }
  return distanceNm(start.x, start.y, end.x, end.y);
}

export function createLevel(options: CreateLevelOptions): Level {
  const elevation = options.elevation ?? 0;
  const height = options.height ?? DEFAULT_LEVEL_HEIGHT_NM;
  assertSafeIntNm(elevation, "level elevation");
  assertSafeIntNm(height, "level height");
  if (height <= 0) {
    throw new RangeError("Level height must be greater than zero");
  }
  return {
    id: options.id,
    name: options.name ?? "Level 1",
    elevation,
    height,
    nodes: [],
    walls: [],
    openings: [],
    rooms: [],
    stairs: [],
  };
}

export function createProject(options: CreateProjectOptions): Project {
  const firstLevel = createLevel({
    id: options.initialLevelId,
    name: options.initialLevelName ?? "Level 1",
    elevation: 0,
    height: DEFAULT_LEVEL_HEIGHT_NM,
  });
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: options.id,
    name: options.name ?? "Untitled Project",
    displayUnit: options.displayUnit ?? "imperial",
    levels: [firstLevel],
  };
}
