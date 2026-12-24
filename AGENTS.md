# Architect Builder: agent instructions

A local Windows desktop app: draw a floor plan in 2D, see it in 3D. Priorities, in order: correct geometry, ease of use, small size. No bloat.

## Read first
- `docs/ARCHITECTURE.md` before changing data, geometry or storage.
- `docs/ROADMAP.md` for the current sprint.

## Stack
Tauri 2, TypeScript (strict), React, Vite, Konva (2D), Three.js via react-three-fiber (3D), Zustand + Immer, SQLite, Vitest, Playwright. Use current stable versions and commit the lockfiles.

## Commands (create in Sprint 0 and keep accurate)
- `npm run dev`: browser mode with in-memory storage
- `npm run tauri dev`: desktop mode
- `npm run check`: type check, lint, unit tests
- `npm run tauri build`: Windows installer

## Rules
- Work on one roadmap task at a time. Don't start later sprints.
- `src/core` is pure TypeScript: no React, Three, Konva or Tauri imports.
- All lengths in the model are integer nanometres. Convert only at input and display.
- Every model change goes through a command, so it can be undone.
- Views never store their own copy of geometry.
- Geometry and unit code needs unit tests, including edge cases.
- A schema change needs a version bump, a migration and a test with an old file.
- No network calls, telemetry or accounts.
- Ask before adding a dependency.
- Never weaken or delete a test to make it pass.

## Done means
`npm run check` passes, the acceptance criteria are met, and you report what you changed and what the owner should try by hand.
