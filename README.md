# Architect Builder

A local Windows desktop app: draw a floor plan in 2D, see it in 3D. Fully offline, no accounts, no telemetry.

> **Disclaimer:** Architect Builder is not a construction, structural, or permit tool.

## Tech Stack

- **Desktop shell:** Tauri 2 (Windows WebView2)
- **Frontend:** TypeScript (strict), React, Vite
- **2D / 3D (planned in later sprints):** Konva, Three.js via react-three-fiber
- **State / Storage (planned in later sprints):** Zustand + Immer, SQLite
- **Testing:** Vitest (and Playwright in later sprints)

## Project Layout

```text
src/core/       model, commands, geometry, units (pure TypeScript, tested)
src/editor2d/   drawing tools, snapping, dimensions
src/viewer3d/   meshes built from the model, camera
src/storage/    StorageAdapter: memory and SQLite
src/ui/         panels, toolbar, shortcuts
src-tauri/      Tauri 2 desktop shell
templates/      bundled project JSON
docs/           architecture and roadmap
```

Data flows one way: `input → command → model → 2D and 3D redraw`.

## Commands

```powershell
npm install         # install frontend dependencies
npm run dev         # browser dev mode (in-memory storage)
npm run tauri dev   # desktop app in dev mode
npm run check       # type check, lint, and unit tests
npm run build       # production web build
npm run tauri build # build Windows installer
```

## Fresh Windows PC Setup

To build or run the desktop app (`npm run tauri dev` / `npm run tauri build`):

1. **Node.js** (LTS, v20+ recommended) and **npm**
2. **Rust** via [rustup](https://rustup.rs/) with the `x86_64-pc-windows-msvc` target
3. **Visual Studio C++ Build Tools** (Desktop development with C++ workload, including MSVC compiler and Windows SDK)
4. **WebView2 Runtime** (preinstalled on Windows 11 and most Windows 10 systems; available from Microsoft if missing)

## Documentation

- [AGENTS.md](AGENTS.md) — engineering rules and workflow
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — data model, units, geometry, storage
- [docs/ROADMAP.md](docs/ROADMAP.md) — sprint plan and acceptance criteria
