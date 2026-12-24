/**
 * Pure TypeScript core module for Architect Builder.
 * Must not import React, Three, Konva, or Tauri.
 */
export const APP_NAME = "Architect Builder";

export {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_LEVEL_HEIGHT_NM,
  DEFAULT_WALL_THICKNESS_NM,
  assertSafeIntNm,
  createLevel,
  createProject,
  distanceNm,
  isSafeIntNm,
  wallLengthNm,
  type CreateLevelOptions,
  type CreateProjectOptions,
  type DisplayUnit,
  type DoorSwing,
  type Level,
  type Node,
  type Opening,
  type OpeningType,
  type Project,
  type RoomMeta,
  type Wall,
} from "./model";

export {
  NM_PER_64TH_INCH,
  NM_PER_CM,
  NM_PER_FOOT,
  NM_PER_INCH,
  NM_PER_METER,
  NM_PER_MM,
  formatLength,
  parseLength,
  type FormatLengthOptions,
  type ParseLengthOptions,
  type ParseLengthResult,
} from "./units";

export {
  CommandHistory,
  DEFAULT_MAX_HISTORY,
  applyCommand,
  type Command,
  type CommandHistoryOptions,
  type CommandResult,
  type HistoryEntry,
} from "./commands";

export {
  DEFAULT_ANGLE_SNAP_DEG,
  DEFAULT_COLLINEAR_TOLERANCE_NM,
  DEFAULT_IMPERIAL_GRID_NM,
  DEFAULT_METRIC_GRID_NM,
  DEFAULT_MITRE_LIMIT,
  DEFAULT_NODE_SNAP_TOLERANCE_NM,
  DEFAULT_WALL_SNAP_TOLERANCE_NM,
  areSegmentsOverlapping,
  computeSnapPoint,
  computeWallPolygons,
  defaultGridStepNm,
  findWallContainingPoint,
  isPointOnSegmentInterior,
  pointAtLengthAlongDirection,
  projectPointOntoSegment,
  splitWallOpenings,
  type Point2D,
  type SegmentProjection,
  type SnapKind,
  type SnapOptions,
  type SnapResult,
  type WallPolygon,
} from "./geometry";

export {
  deserializeProject,
  migrateAndValidateProject,
  serializeProject,
  validateProject,
  type ValidationResult,
} from "./serialization";
