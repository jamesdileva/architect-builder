import { describe, expect, it } from "vitest";
import { detectRooms, validateOpeningFit, validateProject } from "../core";
import { PROJECT_TEMPLATES, instantiateTemplate } from "./templates";

describe("bundled project templates", () => {
  it("contains valid 1-story and 2-story templates with valid openings and rooms", () => {
    expect(PROJECT_TEMPLATES.map((t) => t.id)).toEqual([
      "one-story-cottage",
      "two-story-home",
    ]);

    for (const tpl of PROJECT_TEMPLATES) {
      const valid = validateProject(tpl.data);
      expect(valid.ok, `${tpl.id}: ${valid.ok ? "" : valid.error}`).toBe(true);

      for (const level of tpl.data.levels) {
        const wallMap = new Map(level.walls.map((w) => [w.id, w]));
        for (const opening of level.openings) {
          const wall = wallMap.get(opening.wallId)!;
          const fit = validateOpeningFit(level, wall, opening, opening.id);
          expect(
            fit.ok,
            `${tpl.id}/${level.id}/${opening.id}: ${fit.ok ? "" : fit.error}`,
          ).toBe(true);
        }
      }
    }

    // 1-story cottage: 28' x 20' = 560 sq ft across 3 rooms
    const oneStory = PROJECT_TEMPLATES.find((t) => t.id === "one-story-cottage")!;
    const cottageRooms = detectRooms(oneStory.data.levels[0]!);
    expect(cottageRooms).toHaveLength(3);
    expect(cottageRooms.map((r) => r.name).sort()).toEqual([
      "Bath",
      "Bedroom",
      "Living & Kitchen",
    ]);
    const cottageTotal = cottageRooms.reduce((sum, r) => sum + r.areaSqFt, 0);
    expect(cottageTotal).toBeCloseTo(560, 4);

    // 2-story home: 24' x 20' = 480 sq ft per level across 3 rooms each
    const twoStory = PROJECT_TEMPLATES.find((t) => t.id === "two-story-home")!;
    expect(twoStory.data.levels).toHaveLength(2);
    expect(twoStory.data.levels[1]!.elevation).toBe(
      twoStory.data.levels[0]!.height,
    );
    for (const level of twoStory.data.levels) {
      const rooms = detectRooms(level);
      expect(rooms).toHaveLength(3);
      const total = rooms.reduce((sum, r) => sum + r.areaSqFt, 0);
      expect(total).toBeCloseTo(480, 4);
      // Every saved room name matched an interior face
      expect(rooms.every((r) => r.meta !== null)).toBe(true);
    }
  });

  it("clones a template with fresh unique IDs while preserving exact geometry", () => {
    let seq = 1;
    const clone = instantiateTemplate("two-story-home", (p) => `${p}-clone-${seq++}`);
    const orig = PROJECT_TEMPLATES.find((t) => t.id === "two-story-home")!.data;

    expect(clone.id).not.toBe(orig.id);
    expect(clone.levels[0]!.id).not.toBe(orig.levels[0]!.id);
    expect(clone.levels[0]!.nodes[0]!.id).not.toBe(orig.levels[0]!.nodes[0]!.id);
    expect(clone.levels[0]!.walls[0]!.id).not.toBe(orig.levels[0]!.walls[0]!.id);
    expect(clone.levels[0]!.openings[0]!.id).not.toBe(
      orig.levels[0]!.openings[0]!.id,
    );

    const validated = validateProject(clone);
    expect(validated.ok).toBe(true);
    expect(detectRooms(clone.levels[0]!).map((r) => Math.round(r.areaSqFt)).sort()).toEqual([
      120, 120, 240,
    ]);
  });
});
