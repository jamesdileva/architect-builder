import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { collectLevelCutoutsNm, computeLevelBoundsNm } from "../core";
import { nmToMeters, type Vec3 } from "./coords";
import { LevelMeshes } from "./LevelMeshes";
import { OrbitCamera } from "./OrbitCamera";
import { useEditorStore } from "../ui/store";

export default function Scene3D() {
  const [resetSignal, setResetSignal] = useState(0);

  const project = useEditorStore((s) => s.project);
  const activeLevelId = useEditorStore((s) => s.activeLevelId);
  const selection = useEditorStore((s) => s.selection);

  const { center, distance } = useMemo<{
    center: Vec3;
    distance: number;
  }>(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minY = 0;

    for (const level of project.levels) {
      const b = computeLevelBoundsNm(level);
      if (!b) {
        continue;
      }
      minX = Math.min(minX, b.minX);
      maxX = Math.max(maxX, b.maxX);
      minZ = Math.min(minZ, b.minY);
      maxZ = Math.max(maxZ, b.maxY);
      minY = Math.min(minY, level.elevation);
    }

    if (!Number.isFinite(minX)) {
      return { center: { x: 0, y: 0, z: 0 }, distance: 10 };
    }

    const spanX = nmToMeters(maxX - minX);
    const spanZ = nmToMeters(maxZ - minZ);
    const diag = Math.hypot(spanX, spanZ);
    return {
      center: {
        x: nmToMeters((minX + maxX) / 2),
        y: nmToMeters(minY),
        z: nmToMeters((minZ + maxZ) / 2),
      },
      distance: Math.max(6, diag * 1.15),
    };
  }, [project.levels]);

  const selectedWallId = selection?.kind === "wall" ? selection.id : null;
  const selectedOpeningId =
    selection?.kind === "opening" ? selection.id : null;
  const selectedStairId = selection?.kind === "stair" ? selection.id : null;

  const hasWalls = project.levels.some((l) => l.walls.length > 0);

  return (
    <div className="viewer3d-container" aria-label="3D floor plan view">
      <Canvas
        shadows
        camera={{ fov: 45, near: 0.1, far: 300, position: [8, 7, 10] }}
      >
        <color attach="background" args={["#edf2f7"]} />
        <hemisphereLight args={[0xffffff, 0xcbd5e1, 0.95]} />
        <directionalLight
          position={[14, 22, 12]}
          intensity={1.15}
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-near={1}
          shadow-camera-far={80}
          shadow-camera-left={-20}
          shadow-camera-right={20}
          shadow-camera-top={20}
          shadow-camera-bottom={-20}
          shadow-bias={-0.0005}
        />

        {/* Subtle reference ground grid at y = 0 */}
        <gridHelper args={[40, 40, "#cbd5e1", "#dde4ec"]} position={[0, -0.002, 0]} />

        {project.levels.map((level) => {
          const cutouts = collectLevelCutoutsNm(project, level.id);
          return (
            <LevelMeshes
              key={level.id}
              level={level}
              cutouts={cutouts}
              selectedWallId={level.id === activeLevelId ? selectedWallId : null}
              selectedOpeningId={
                level.id === activeLevelId ? selectedOpeningId : null
              }
              selectedStairId={level.id === activeLevelId ? selectedStairId : null}
            />
          );
        })}

        <OrbitCamera
          resetSignal={resetSignal}
          targetCenter={center}
          distance={distance}
        />
      </Canvas>

      <button
        type="button"
        className="tool-btn viewer3d-reset"
        onClick={() => setResetSignal((n) => n + 1)}
        title="Reset 3D camera to fit building"
      >
        Reset Camera
      </button>

      {!hasWalls && (
        <div className="viewer3d-empty">
          Draw walls in 2D to see them appear in 3D.
        </div>
      )}

      <div className="viewer3d-hint">
        Left-drag: orbit · Right-drag: pan · Wheel: zoom
      </div>
    </div>
  );
}
