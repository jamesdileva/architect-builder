import { validateProject, type Project } from "../core";
import oneStoryJson from "../../templates/one-story-cottage.json";
import twoStoryJson from "../../templates/two-story-home.json";

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  data: Project;
}

function loadTemplate(
  raw: unknown,
  id: string,
  name: string,
  description: string,
): ProjectTemplate {
  const validated = validateProject(raw);
  if (!validated.ok) {
    throw new Error(`Bundled template "${id}" is invalid: ${validated.error}`);
  }
  return { id, name, description, data: validated.value };
}

export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  loadTemplate(
    oneStoryJson,
    "one-story-cottage",
    "1-Story Cottage",
    "28' × 20' single floor with living, bedroom, and bath (560 sq ft)",
  ),
  loadTemplate(
    twoStoryJson,
    "two-story-home",
    "2-Story Home",
    "24' × 20' two-story layout with stacked levels (960 sq ft)",
  ),
];

/**
 * Clones a bundled template into a fresh independent Project with unique IDs
 * across the project, levels, nodes, walls, openings, and room metadata.
 */
export function instantiateTemplate(
  templateId: string,
  makeId: (prefix: string) => string,
): Project {
  const template = PROJECT_TEMPLATES.find((t) => t.id === templateId);
  if (!template) {
    throw new Error(`Unknown template "${templateId}"`);
  }

  const levels = template.data.levels.map((level) => {
    const nodeMap = new Map<string, string>();
    const wallMap = new Map<string, string>();

    const nodes = level.nodes.map((n) => {
      const id = makeId("n");
      nodeMap.set(n.id, id);
      return { ...n, id };
    });

    const walls = level.walls.map((w) => {
      const id = makeId("w");
      wallMap.set(w.id, id);
      return {
        ...w,
        id,
        startNodeId: nodeMap.get(w.startNodeId)!,
        endNodeId: nodeMap.get(w.endNodeId)!,
      };
    });

    const openings = level.openings.map((o) => ({
      ...o,
      id: makeId(o.type === "door" ? "door" : "win"),
      wallId: wallMap.get(o.wallId)!,
    }));

    const rooms = level.rooms.map((r) => ({
      ...r,
      id: makeId("room"),
    }));

    return {
      ...level,
      id: makeId("lvl"),
      nodes,
      walls,
      openings,
      rooms,
    };
  });

  return {
    schemaVersion: template.data.schemaVersion,
    id: makeId("proj"),
    name: template.name,
    displayUnit: template.data.displayUnit,
    levels,
  };
}
