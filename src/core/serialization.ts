import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_LEVEL_HEIGHT_NM,
  DEFAULT_WALL_THICKNESS_NM,
  isSafeIntNm,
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

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const VALID_DISPLAY_UNITS = new Set<string>(["imperial", "metric"]);
const VALID_OPENING_TYPES = new Set<string>(["door", "window"]);
const VALID_DOOR_SWINGS = new Set<string>([
  "in-left",
  "in-right",
  "out-left",
  "out-right",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonEmptyString(
  obj: Record<string, unknown>,
  key: string,
  context: string,
): ValidationResult<string> {
  const val = obj[key];
  if (typeof val !== "string" || val.trim().length === 0) {
    return { ok: false, error: `${context}.${key} must be a non-empty string` };
  }
  return { ok: true, value: val };
}

function readSafeIntNm(
  obj: Record<string, unknown>,
  key: string,
  context: string,
  constraints?: { positive?: boolean; nonNegative?: boolean },
): ValidationResult<number> {
  const val = obj[key];
  if (typeof val !== "number" || !isSafeIntNm(val)) {
    return {
      ok: false,
      error: `${context}.${key} must be a safe integer in nanometres`,
    };
  }
  if (constraints?.positive && val <= 0) {
    return { ok: false, error: `${context}.${key} must be greater than zero` };
  }
  if (constraints?.nonNegative && val < 0) {
    return { ok: false, error: `${context}.${key} cannot be negative` };
  }
  return { ok: true, value: val };
}

function validateNode(
  raw: unknown,
  context: string,
): ValidationResult<Node> {
  if (!isRecord(raw)) {
    return { ok: false, error: `${context} must be an object` };
  }
  const id = readNonEmptyString(raw, "id", context);
  if (!id.ok) return id;
  const x = readSafeIntNm(raw, "x", context);
  if (!x.ok) return x;
  const y = readSafeIntNm(raw, "y", context);
  if (!y.ok) return y;
  return { ok: true, value: { id: id.value, x: x.value, y: y.value } };
}

function validateWall(
  raw: unknown,
  context: string,
  nodeIds: ReadonlySet<string>,
): ValidationResult<Wall> {
  if (!isRecord(raw)) {
    return { ok: false, error: `${context} must be an object` };
  }
  const id = readNonEmptyString(raw, "id", context);
  if (!id.ok) return id;
  const startNodeId = readNonEmptyString(raw, "startNodeId", context);
  if (!startNodeId.ok) return startNodeId;
  const endNodeId = readNonEmptyString(raw, "endNodeId", context);
  if (!endNodeId.ok) return endNodeId;
  if (startNodeId.value === endNodeId.value) {
    return { ok: false, error: `${context} cannot connect a node to itself` };
  }
  if (!nodeIds.has(startNodeId.value)) {
    return {
      ok: false,
      error: `${context}.startNodeId "${startNodeId.value}" does not exist`,
    };
  }
  if (!nodeIds.has(endNodeId.value)) {
    return {
      ok: false,
      error: `${context}.endNodeId "${endNodeId.value}" does not exist`,
    };
  }
  const thickness = readSafeIntNm(raw, "thickness", context, { positive: true });
  if (!thickness.ok) return thickness;

  let height: number | undefined;
  if (raw.height !== undefined) {
    const parsedHeight = readSafeIntNm(raw, "height", context, {
      positive: true,
    });
    if (!parsedHeight.ok) return parsedHeight;
    height = parsedHeight.value;
  }

  return {
    ok: true,
    value: {
      id: id.value,
      startNodeId: startNodeId.value,
      endNodeId: endNodeId.value,
      thickness: thickness.value,
      ...(height !== undefined ? { height } : {}),
    },
  };
}

function validateOpening(
  raw: unknown,
  context: string,
  wallIds: ReadonlySet<string>,
): ValidationResult<Opening> {
  if (!isRecord(raw)) {
    return { ok: false, error: `${context} must be an object` };
  }
  const id = readNonEmptyString(raw, "id", context);
  if (!id.ok) return id;
  const wallId = readNonEmptyString(raw, "wallId", context);
  if (!wallId.ok) return wallId;
  if (!wallIds.has(wallId.value)) {
    return {
      ok: false,
      error: `${context}.wallId "${wallId.value}" does not exist`,
    };
  }
  const typeVal = raw.type;
  if (typeof typeVal !== "string" || !VALID_OPENING_TYPES.has(typeVal)) {
    return { ok: false, error: `${context}.type must be "door" or "window"` };
  }
  const offset = readSafeIntNm(raw, "offset", context, { nonNegative: true });
  if (!offset.ok) return offset;
  const width = readSafeIntNm(raw, "width", context, { positive: true });
  if (!width.ok) return width;
  const height = readSafeIntNm(raw, "height", context, { positive: true });
  if (!height.ok) return height;
  const sill = readSafeIntNm(raw, "sill", context, { nonNegative: true });
  if (!sill.ok) return sill;

  let swing: DoorSwing | undefined;
  if (raw.swing !== undefined) {
    if (typeof raw.swing !== "string" || !VALID_DOOR_SWINGS.has(raw.swing)) {
      return { ok: false, error: `${context}.swing is invalid` };
    }
    swing = raw.swing as DoorSwing;
  }

  return {
    ok: true,
    value: {
      id: id.value,
      wallId: wallId.value,
      type: typeVal as OpeningType,
      offset: offset.value,
      width: width.value,
      height: height.value,
      sill: sill.value,
      ...(swing !== undefined ? { swing } : {}),
    },
  };
}

function validateRoomMeta(
  raw: unknown,
  context: string,
): ValidationResult<RoomMeta> {
  if (!isRecord(raw)) {
    return { ok: false, error: `${context} must be an object` };
  }
  const id = readNonEmptyString(raw, "id", context);
  if (!id.ok) return id;
  const name = raw.name;
  if (typeof name !== "string") {
    return { ok: false, error: `${context}.name must be a string` };
  }
  const anchorX = readSafeIntNm(raw, "anchorX", context);
  if (!anchorX.ok) return anchorX;
  const anchorY = readSafeIntNm(raw, "anchorY", context);
  if (!anchorY.ok) return anchorY;

  return {
    ok: true,
    value: {
      id: id.value,
      name,
      anchorX: anchorX.value,
      anchorY: anchorY.value,
    },
  };
}

function validateLevel(
  raw: unknown,
  index: number,
): ValidationResult<Level> {
  const ctx = `levels[${index}]`;
  if (!isRecord(raw)) {
    return { ok: false, error: `${ctx} must be an object` };
  }
  const id = readNonEmptyString(raw, "id", ctx);
  if (!id.ok) return id;
  const name = readNonEmptyString(raw, "name", ctx);
  if (!name.ok) return name;
  const elevation = readSafeIntNm(raw, "elevation", ctx);
  if (!elevation.ok) return elevation;
  const height = readSafeIntNm(raw, "height", ctx, { positive: true });
  if (!height.ok) return height;

  if (!Array.isArray(raw.nodes)) {
    return { ok: false, error: `${ctx}.nodes must be an array` };
  }
  const nodes: Node[] = [];
  const nodeIds = new Set<string>();
  for (let i = 0; i < raw.nodes.length; i++) {
    const node = validateNode(raw.nodes[i], `${ctx}.nodes[${i}]`);
    if (!node.ok) return node;
    if (nodeIds.has(node.value.id)) {
      return { ok: false, error: `${ctx} contains duplicate node ID "${node.value.id}"` };
    }
    nodeIds.add(node.value.id);
    nodes.push(node.value);
  }

  if (!Array.isArray(raw.walls)) {
    return { ok: false, error: `${ctx}.walls must be an array` };
  }
  const walls: Wall[] = [];
  const wallIds = new Set<string>();
  for (let i = 0; i < raw.walls.length; i++) {
    const wall = validateWall(raw.walls[i], `${ctx}.walls[${i}]`, nodeIds);
    if (!wall.ok) return wall;
    if (wallIds.has(wall.value.id)) {
      return { ok: false, error: `${ctx} contains duplicate wall ID "${wall.value.id}"` };
    }
    wallIds.add(wall.value.id);
    walls.push(wall.value);
  }

  if (!Array.isArray(raw.openings)) {
    return { ok: false, error: `${ctx}.openings must be an array` };
  }
  const openings: Opening[] = [];
  const openingIds = new Set<string>();
  for (let i = 0; i < raw.openings.length; i++) {
    const opening = validateOpening(raw.openings[i], `${ctx}.openings[${i}]`, wallIds);
    if (!opening.ok) return opening;
    if (openingIds.has(opening.value.id)) {
      return {
        ok: false,
        error: `${ctx} contains duplicate opening ID "${opening.value.id}"`,
      };
    }
    openingIds.add(opening.value.id);
    openings.push(opening.value);
  }

  if (!Array.isArray(raw.rooms)) {
    return { ok: false, error: `${ctx}.rooms must be an array` };
  }
  const rooms: RoomMeta[] = [];
  const roomIds = new Set<string>();
  for (let i = 0; i < raw.rooms.length; i++) {
    const room = validateRoomMeta(raw.rooms[i], `${ctx}.rooms[${i}]`);
    if (!room.ok) return room;
    if (roomIds.has(room.value.id)) {
      return { ok: false, error: `${ctx} contains duplicate room ID "${room.value.id}"` };
    }
    roomIds.add(room.value.id);
    rooms.push(room.value);
  }

  return {
    ok: true,
    value: {
      id: id.value,
      name: name.value,
      elevation: elevation.value,
      height: height.value,
      nodes,
      walls,
      openings,
      rooms,
    },
  };
}

/**
 * Validates that an unknown value is a well-formed current-schema Project.
 */
export function validateProject(raw: unknown): ValidationResult<Project> {
  if (!isRecord(raw)) {
    return { ok: false, error: "Project data must be an object" };
  }
  if (raw.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported schemaVersion ${String(raw.schemaVersion)} (expected ${CURRENT_SCHEMA_VERSION})`,
    };
  }
  const id = readNonEmptyString(raw, "id", "project");
  if (!id.ok) return id;
  const name = readNonEmptyString(raw, "name", "project");
  if (!name.ok) return name;

  if (
    typeof raw.displayUnit !== "string" ||
    !VALID_DISPLAY_UNITS.has(raw.displayUnit)
  ) {
    return {
      ok: false,
      error: 'project.displayUnit must be "imperial" or "metric"',
    };
  }

  if (!Array.isArray(raw.levels) || raw.levels.length === 0) {
    return { ok: false, error: "project.levels must be a non-empty array" };
  }

  const levels: Level[] = [];
  const levelIds = new Set<string>();
  for (let i = 0; i < raw.levels.length; i++) {
    const level = validateLevel(raw.levels[i], i);
    if (!level.ok) return level;
    if (levelIds.has(level.value.id)) {
      return {
        ok: false,
        error: `project contains duplicate level ID "${level.value.id}"`,
      };
    }
    levelIds.add(level.value.id);
    levels.push(level.value);
  }

  return {
    ok: true,
    value: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      id: id.value,
      name: name.value,
      displayUnit: raw.displayUnit as DisplayUnit,
      levels,
    },
  };
}

type MigrationFn = (data: Record<string, unknown>) => Record<string, unknown>;

/**
 * Sequential schema migration steps keyed by source schemaVersion.
 * Adding a new schema version requires incrementing CURRENT_SCHEMA_VERSION,
 * adding a migration here, and adding a test fixture for the old version.
 */
const MIGRATIONS: Record<number, MigrationFn> = {
  // v0 (legacy pre-release shape missing optional defaults) -> v1
  0: (data) => {
    const rawLevels = Array.isArray(data.levels) ? data.levels : [];
    const levels = rawLevels.map((lvl, idx) => {
      if (!isRecord(lvl)) return lvl;
      const rawWalls = Array.isArray(lvl.walls) ? lvl.walls : [];
      return {
        ...lvl,
        id: typeof lvl.id === "string" && lvl.id.trim() ? lvl.id : `lvl-${idx + 1}`,
        name:
          typeof lvl.name === "string" && lvl.name.trim()
            ? lvl.name
            : `Level ${idx + 1}`,
        elevation: typeof lvl.elevation === "number" ? lvl.elevation : 0,
        height:
          typeof lvl.height === "number" ? lvl.height : DEFAULT_LEVEL_HEIGHT_NM,
        nodes: Array.isArray(lvl.nodes) ? lvl.nodes : [],
        walls: rawWalls.map((w) =>
          isRecord(w)
            ? {
                ...w,
                thickness:
                  typeof w.thickness === "number"
                    ? w.thickness
                    : DEFAULT_WALL_THICKNESS_NM,
              }
            : w,
        ),
        openings: Array.isArray(lvl.openings) ? lvl.openings : [],
        rooms: Array.isArray(lvl.rooms) ? lvl.rooms : [],
      };
    });

    return {
      ...data,
      schemaVersion: 1,
      displayUnit:
        data.displayUnit === "metric" || data.displayUnit === "imperial"
          ? data.displayUnit
          : "imperial",
      levels,
    };
  },
};

/**
 * Migrates an older project object up to CURRENT_SCHEMA_VERSION and validates it.
 */
export function migrateAndValidateProject(
  raw: unknown,
): ValidationResult<Project> {
  if (!isRecord(raw)) {
    return { ok: false, error: "Project data must be an object" };
  }

  let current: Record<string, unknown> = raw;
  const startVersion =
    typeof current.schemaVersion === "number" &&
    Number.isInteger(current.schemaVersion)
      ? current.schemaVersion
      : -1;

  if (startVersion < 0) {
    return {
      ok: false,
      error: `Invalid schemaVersion "${String(raw.schemaVersion)}"`,
    };
  }
  if (startVersion > CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Project schemaVersion ${startVersion} is newer than supported version ${CURRENT_SCHEMA_VERSION}`,
    };
  }

  let version = startVersion;
  while (version < CURRENT_SCHEMA_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) {
      return {
        ok: false,
        error: `No migration found from schemaVersion ${version}`,
      };
    }
    current = migrate(current);
    version += 1;
  }

  return validateProject(current);
}

export function serializeProject(project: Project, pretty = false): string {
  return JSON.stringify(project, null, pretty ? 2 : undefined);
}

export function deserializeProject(json: string): ValidationResult<Project> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: "File is not valid JSON" };
  }
  return migrateAndValidateProject(parsed);
}
