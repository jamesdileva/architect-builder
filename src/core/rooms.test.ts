import { describe, expect, it } from "vitest";
import { DEFAULT_WALL_THICKNESS_NM, createLevel, type Level } from "./model";
import { detectRooms, formatArea, isPointInRoom } from "./rooms";
import { NM_PER_FOOT } from "./units";

const F = NM_PER_FOOT;

function addRect(
  level: Level,
  prefix: string,
  x0Ft: number,
  y0Ft: number,
  x1Ft: number,
  y1Ft: number,
) {
  const n0 = `${prefix}-0`;
  const n1 = `${prefix}-1`;
  const n2 = `${prefix}-2`;
  const n3 = `${prefix}-3`;
  level.nodes.push(
    { id: n0, x: x0Ft * F, y: y0Ft * F },
    { id: n1, x: x1Ft * F, y: y0Ft * F },
    { id: n2, x: x1Ft * F, y: y1Ft * F },
    { id: n3, x: x0Ft * F, y: y1Ft * F },
  );
  level.walls.push(
    { id: `${prefix}-w0`, startNodeId: n0, endNodeId: n1, thickness: DEFAULT_WALL_THICKNESS_NM },
    { id: `${prefix}-w1`, startNodeId: n1, endNodeId: n2, thickness: DEFAULT_WALL_THICKNESS_NM },
    { id: `${prefix}-w2`, startNodeId: n2, endNodeId: n3, thickness: DEFAULT_WALL_THICKNESS_NM },
    { id: `${prefix}-w3`, startNodeId: n3, endNodeId: n0, thickness: DEFAULT_WALL_THICKNESS_NM },
  );
}

describe("detectRooms", () => {
  it("computes exact area for a 12' x 10' rectangle", () => {
    const level = createLevel({ id: "lvl-1" });
    addRect(level, "r", 0, 0, 12, 10);

    const rooms = detectRooms(level);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.areaSqFt).toBeCloseTo(120, 6);
    expect(rooms[0]!.areaSqM).toBeCloseTo(11.1483648, 6);
    expect(rooms[0]!.holes).toHaveLength(0);
    expect(isPointInRoom(rooms[0]!.anchor, rooms[0]!.outer, rooms[0]!.holes)).toBe(true);
  });

  it("computes exact area and interior anchor for an L-shaped room", () => {
    // 20' x 16' = 320 sq ft minus top-right 8' x 6' = 48 sq ft -> 272 sq ft.
    const level = createLevel({ id: "lvl-1" });
    const pts: Array<[number, number]> = [
      [0, 0],
      [20, 0],
      [20, 10],
      [12, 10],
      [12, 16],
      [0, 16],
    ];
    pts.forEach(([x, y], i) => {
      level.nodes.push({ id: `n${i}`, x: x * F, y: y * F });
    });
    pts.forEach((_, i) => {
      level.walls.push({
        id: `w${i}`,
        startNodeId: `n${i}`,
        endNodeId: `n${(i + 1) % pts.length}`,
        thickness: DEFAULT_WALL_THICKNESS_NM,
      });
    });

    const rooms = detectRooms(level);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.areaSqFt).toBeCloseTo(272, 6);
    expect(isPointInRoom(rooms[0]!.anchor, rooms[0]!.outer, rooms[0]!.holes)).toBe(true);
  });

  it("detects two adjacent rooms sharing an interior wall", () => {
    const level = createLevel({ id: "lvl-1" });
    level.nodes.push(
      { id: "n0", x: 0, y: 0 },
      { id: "n1", x: 6 * F, y: 0 },
      { id: "n2", x: 12 * F, y: 0 },
      { id: "n3", x: 12 * F, y: 10 * F },
      { id: "n4", x: 6 * F, y: 10 * F },
      { id: "n5", x: 0, y: 10 * F },
    );
    const pairs = [
      ["n0", "n1"],
      ["n1", "n2"],
      ["n2", "n3"],
      ["n3", "n4"],
      ["n4", "n5"],
      ["n5", "n0"],
      ["n1", "n4"],
    ] as const;
    pairs.forEach(([a, b], i) => {
      level.walls.push({
        id: `w${i}`,
        startNodeId: a,
        endNodeId: b,
        thickness: DEFAULT_WALL_THICKNESS_NM,
      });
    });

    const rooms = detectRooms(level);
    expect(rooms).toHaveLength(2);
    expect(rooms[0]!.areaSqFt).toBeCloseTo(60, 6);
    expect(rooms[1]!.areaSqFt).toBeCloseTo(60, 6);
  });

  it("ignores dangling wall spurs inside a room", () => {
    const level = createLevel({ id: "lvl-1" });
    addRect(level, "r", 0, 0, 12, 10);
    // Attach a 2-segment dangling chain poking inward from r-0
    level.nodes.push(
      { id: "spur-1", x: 3 * F, y: 3 * F },
      { id: "spur-2", x: 5 * F, y: 3 * F },
    );
    level.walls.push(
      { id: "sw1", startNodeId: "r-0", endNodeId: "spur-1", thickness: DEFAULT_WALL_THICKNESS_NM },
      { id: "sw2", startNodeId: "spur-1", endNodeId: "spur-2", thickness: DEFAULT_WALL_THICKNESS_NM },
    );

    const rooms = detectRooms(level);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.areaSqFt).toBeCloseTo(120, 6);
  });

  it("computes exact net areas for nested room inside room (donut)", () => {
    const level = createLevel({ id: "lvl-1" });
    addRect(level, "outer", 0, 0, 20, 20); // 400 sq ft gross
    addRect(level, "inner", 5, 5, 15, 15); // 100 sq ft

    const rooms = detectRooms(level);
    expect(rooms).toHaveLength(2);

    // Sorted descending by net area: outer (300 sq ft), inner (100 sq ft)
    expect(rooms[0]!.grossAreaSqM * 10.763910416709722).toBeCloseTo(400, 4);
    expect(rooms[0]!.areaSqFt).toBeCloseTo(300, 4);
    expect(rooms[0]!.holes).toHaveLength(1);
    expect(isPointInRoom(rooms[0]!.anchor, rooms[0]!.outer, rooms[0]!.holes)).toBe(true);

    expect(rooms[1]!.areaSqFt).toBeCloseTo(100, 4);
    expect(rooms[1]!.holes).toHaveLength(0);
    expect(isPointInRoom(rooms[1]!.anchor, rooms[1]!.outer, rooms[1]!.holes)).toBe(true);
  });

  it("handles 3-level nested rings cleanly", () => {
    const level = createLevel({ id: "lvl-1" });
    addRect(level, "a", 0, 0, 30, 30); // 900 - 400 = 500
    addRect(level, "b", 5, 5, 25, 25); // 400 - 100 = 300
    addRect(level, "c", 10, 10, 20, 20); // 100

    const rooms = detectRooms(level);
    expect(rooms).toHaveLength(3);
    expect(rooms[0]!.areaSqFt).toBeCloseTo(500, 3);
    expect(rooms[1]!.areaSqFt).toBeCloseTo(300, 3);
    expect(rooms[2]!.areaSqFt).toBeCloseTo(100, 3);
    for (const room of rooms) {
      expect(isPointInRoom(room.anchor, room.outer, room.holes)).toBe(true);
    }
  });

  it("matches saved RoomMeta by anchor containment and ignores orphans", () => {
    const level = createLevel({ id: "lvl-1" });
    addRect(level, "r", 0, 0, 12, 10);
    level.rooms.push(
      { id: "orphan", name: "Outside", anchorX: 50 * F, anchorY: 50 * F },
      { id: "living", name: "Living Room", anchorX: 6 * F, anchorY: 5 * F },
    );

    const rooms = detectRooms(level);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.name).toBe("Living Room");
    expect(rooms[0]!.meta?.id).toBe("living");
  });

  it("formats areas cleanly in imperial and metric units", () => {
    expect(formatArea(11.1483648, "imperial")).toBe("120 sq ft");
    expect(formatArea(11.1483648, "metric")).toBe("11.1 m²");
    expect(formatArea(5, "imperial")).toBe("53.8 sq ft");
  });
});
