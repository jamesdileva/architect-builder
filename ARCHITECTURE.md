# Architecture

## Goals
- One-click install and launch on Windows, fully offline.
- A first room drawn and visible in 3D within a minute.
- Feet/inches (default) and metric.
- Not a construction, structural or permit tool. Say so in the About screen.

## Layout
```
src/core/       model, commands, geometry, units (pure, tested)
src/editor2d/   drawing tools, snapping, dimensions
src/viewer3d/   meshes built from the model, camera
src/storage/    StorageAdapter: memory and SQLite
src/ui/         panels, toolbar, shortcuts
src-tauri/      desktop shell
templates/      bundled project JSON
```
Data flows one way: input → command → model → 2D and 3D redraw.

## Model
```ts
Project { schemaVersion, id, name, displayUnit, levels: Level[] }
Level   { id, name, elevation, height, nodes: Node[], walls: Wall[],
          openings: Opening[], rooms: RoomMeta[] }
Node    { id, x, y }
Wall    { id, startNodeId, endNodeId, thickness, height? }
Opening { id, wallId, type: 'door'|'window', offset, width, height,
          sill, swing? }
RoomMeta{ id, name, anchorX, anchorY }
```
- Walls share nodes, so moving a corner moves every connected wall.
- `offset` runs from the wall's start node to the opening's near edge.
- Rooms are derived from closed wall loops. Only names and anchors are saved.
- Plan coordinates are x/y; in 3D they map to x/z, with y up.

## Units
- Store integer nanometres (1 in = 25,400,000). Common fractions down to 1/64 in stay exact.
- Parser accepts `12' 6"`, `12'6`, `12.5ft`, `150"`, `6 1/2"`, `3.81m`, `381cm`.
- A bare number uses the display unit (feet or metres).
- Changing display units never changes geometry.
- Dimensions are centreline by default. Label this clearly and add an interior/exterior toggle later. This is a major source of user error.

## Commands and undo
Each command applies an Immer change and records patches and inverse patches. A drag is one undo step, not hundreds.

## Geometry
- Snap order: node, wall, angle (45°), grid. A modifier key turns snapping off.
- Drawing onto a wall splits it and reassigns its openings.
- Reject zero-length walls, overlapping walls and openings that don't fit.
- Mitre corners, with a length limit for very sharp angles. Test L, T and X joins.
- Find rooms by walking the faces of the wall graph. Handle dangling walls and rooms inside rooms.
- Build openings by splitting the wall into segments around each hole. Avoid general 3D boolean libraries at first.
- Use a tolerance for intersections, then round results to integers.

## Storage
- One SQLite database in the app data folder.
- `projects(id, name, schema_version, data_json, updated_at)`
- `snapshots(id, project_id, data_json, created_at)`: keep the latest 20.
- `settings(key, value)`
- Export and import a project as a JSON file for backup and sharing.
- Autosave after a short pause, in a transaction.
- Validate loaded and imported data before use.

A JSON document per project is simpler than one table per wall, and is easy to migrate.

## Desktop and web
Tauri uses Windows WebView2 and builds an installer. The same UI runs in a browser in dev mode, which lets agents test it. A hosted web version can come later with another StorageAdapter.

## Pitfalls
| Risk | Response |
|---|---|
| 2D and 3D disagree | One model, derived views |
| Agents fake working geometry | Fixture tests with known areas and lengths |
| Slow 3D | Rebuild only changed levels, dispose old meshes |
| Lost work | Autosave, snapshots, export |
| Windows SmartScreen warning | Expected for unsigned builds; sign before wide release |
| Build fails on a fresh PC | Document Rust, MSVC Build Tools and WebView2 setup |
| Scope creep | New ideas go to the backlog |

## Later extension points
- Homeowners: furniture blocks, existing/demolish/new wall tags, PDF export.
- Pros: scaled printing, material takeoffs, DXF export.
- Hobby and worldbuilding: themes, first-person walk, glTF export.
