# Roadmap

A sprint is a unit of scope, not a fixed length. Finish its checks and try the app yourself before moving on.

| Sprint | Build | Done when |
|---|---|---|
| 0 Skeleton | Tauri + React scaffold, folders, check script, installer | Installed app opens to a blank canvas on a clean PC |
| 1 Core | Model, units parser, commands, undo/redo | Parser and undo tests pass; no UI needed |
| 2 Walls | Draw, pan, zoom, snap, type a length, move, delete | A 12' × 10' room can be drawn by typing; dimensions are exact |
| 3 Save | SQLite, autosave, snapshots, project list, JSON import/export | Work survives closing and force-quitting |
| 4 Openings | Doors and windows, drag along wall, edit size and swing | Openings follow walls; ones that don't fit are refused |
| 5 3D | Walls with holes, floors, orbit camera | 3D matches 2D after every edit and undo |
| 6 Rooms and QOL | Room detection, names, areas, shortcuts, copy/paste | L-shaped and nested test rooms report correct areas |
| 7 Templates and release | 1-story and 2-story templates, level switcher, first-run hint | **v1.0**: a new user makes a room with a door in 3D within a minute |
| 8 Stairs | Straight, L and U stairs between levels, floor cut-outs | Rise and run are shown and editable |
| 9 Roofs | Flat, shed and gable on rectangles, then hip | Roofs can be hidden; unsupported shapes say so |
| 10 Curves | Arc walls, then openings in them | Lengths, joins, rooms and undo work with arcs |
| 11 Showcase | Mansion template; colosseum using arcs, repeated arches, tiers | Both stay smooth to orbit on your PC |
| 12+ Audiences | Furniture, renovation tags, PDF/DXF export, walk mode | Pick one group at a time, based on real use |

## Notes
- Level data exists from Sprint 1, even though the switcher arrives in Sprint 7.
- Roofs on irregular footprints are a hard geometry problem. Keep them out of Sprint 9.
- The colosseum also needs tier and arch-array tools. Cut it if it distracts.

## Backlog for v1 polish
Duplicate level, mirror, measuring tape, dark mode, screenshot export.

## Task prompt for an agent
> Read AGENTS.md and docs/. Do Sprint N, task: <one item>. First propose a short plan and the tests you will write. Wait for approval, then implement and run `npm run check`.
