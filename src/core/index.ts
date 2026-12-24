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
