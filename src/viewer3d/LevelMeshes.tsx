import { memo, useEffect, useMemo } from "react";
import * as THREE from "three";
import {
  buildOpeningInsertsNm,
  buildStairGeometryNm,
  buildWallSegmentsNm,
  computeLevelBoundsNm,
  detectRooms,
  effectiveWallHeightNm,
  NM_PER_FOOT,
  type Level,
  type Node,
  type Point2D,
} from "../core";
import { nmToMeters, wallRotationY } from "./coords";

interface LevelMeshesProps {
  level: Level;
  cutouts: ReadonlyArray<ReadonlyArray<Point2D>>;
  selectedWallId: string | null;
  selectedOpeningId: string | null;
  selectedStairId: string | null;
}

const SLAB_THICKNESS_M = 0.14;
const SLAB_PADDING_NM = 1 * NM_PER_FOOT;
const DOOR_THICKNESS_M = 0.045;
const DOOR_OPEN_ANGLE_RAD = (35 * Math.PI) / 180;
const GLASS_THICKNESS_M = 0.025;
const FRAME_THICKNESS_M = 0.045;

/**
 * Memoized per-level 3D mesh builder. Rebuilds only when this level's data or
 * selection changes, and explicitly disposes Three.js geometries and materials.
 */
export const LevelMeshes = memo(function LevelMeshes({
  level,
  cutouts,
  selectedWallId,
  selectedOpeningId,
  selectedStairId,
}: LevelMeshesProps) {
  const group = useMemo(() => {
    const root = new THREE.Group();
    root.name = `level-${level.id}`;

    const elevationM = nmToMeters(level.elevation);
    const nodeMap = new Map<string, Node>(level.nodes.map((n) => [n.id, n]));

    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xe8e4dc,
      roughness: 0.88,
      metalness: 0.02,
    });
    const selectedWallMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      roughness: 0.72,
      metalness: 0.04,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xe2ddd4,
      roughness: 0.9,
      metalness: 0.02,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xd7dbe0,
      roughness: 0.92,
      metalness: 0.0,
    });
    const doorMat = new THREE.MeshStandardMaterial({
      color: 0x8b5a2b,
      roughness: 0.65,
      metalness: 0.05,
    });
    const selectedDoorMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      roughness: 0.5,
      metalness: 0.08,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.42,
      roughness: 0.12,
      metalness: 0.05,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.55,
      metalness: 0.2,
    });

    // Build solid floor slab beneath the level footprint, with stairwell cut-out holes.
    const bounds = computeLevelBoundsNm(level, SLAB_PADDING_NM);
    const makePlanPath = (loop: ReadonlyArray<Point2D>) => {
      const path = new THREE.Path();
      path.moveTo(nmToMeters(loop[0]!.x), -nmToMeters(loop[0]!.y));
      for (let i = 1; i < loop.length; i++) {
        path.lineTo(nmToMeters(loop[i]!.x), -nmToMeters(loop[i]!.y));
      }
      path.closePath();
      return path;
    };

    if (bounds && level.walls.length > 0) {
      const slabShape = new THREE.Shape();
      slabShape.moveTo(nmToMeters(bounds.minX), -nmToMeters(bounds.minY));
      slabShape.lineTo(nmToMeters(bounds.maxX), -nmToMeters(bounds.minY));
      slabShape.lineTo(nmToMeters(bounds.maxX), -nmToMeters(bounds.maxY));
      slabShape.lineTo(nmToMeters(bounds.minX), -nmToMeters(bounds.maxY));
      slabShape.closePath();

      for (const cutout of cutouts) {
        if (cutout.length >= 3) {
          slabShape.holes.push(makePlanPath(cutout));
        }
      }

      const slabGeo = new THREE.ExtrudeGeometry(slabShape, {
        depth: SLAB_THICKNESS_M,
        bevelEnabled: false,
      });
      const slab = new THREE.Mesh(slabGeo, floorMat);
      slab.rotation.x = -Math.PI / 2;
      slab.position.set(0, elevationM - SLAB_THICKNESS_M, 0);
      slab.receiveShadow = true;
      root.add(slab);
    }

    // Derived room floors using THREE.Shape + hole cutouts (matches L-shapes, nested rooms, & stairwells).
    const roomFloorMat = new THREE.MeshStandardMaterial({
      color: 0xf1ece1,
      roughness: 0.9,
      metalness: 0.0,
    });
    const rooms = detectRooms(level);
    for (const room of rooms) {
      if (room.outer.length < 3) {
        continue;
      }
      const shape = new THREE.Shape();
      // Rotate -PI/2 around X maps shape (x, -planY, 0) -> world (x, 0, +planY).
      shape.moveTo(nmToMeters(room.outer[0]!.x), -nmToMeters(room.outer[0]!.y));
      for (let i = 1; i < room.outer.length; i++) {
        const pt = room.outer[i]!;
        shape.lineTo(nmToMeters(pt.x), -nmToMeters(pt.y));
      }
      shape.closePath();

      for (const hole of room.holes) {
        if (hole.length >= 3) {
          shape.holes.push(makePlanPath(hole));
        }
      }
      for (const cutout of cutouts) {
        if (cutout.length >= 3) {
          shape.holes.push(makePlanPath(cutout));
        }
      }

      const geo = new THREE.ShapeGeometry(shape);
      const mesh = new THREE.Mesh(geo, roomFloorMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = elevationM + 0.004;
      mesh.receiveShadow = true;
      root.add(mesh);
    }

    // Track max thickness & height at each node to place seamless corner caps.
    const nodeCap = new Map<
      string,
      { maxThickness: number; maxHeight: number; count: number }
    >();

    for (const wall of level.walls) {
      const start = nodeMap.get(wall.startNodeId);
      const end = nodeMap.get(wall.endNodeId);
      if (!start || !end) {
        continue;
      }

      const effHeight = effectiveWallHeightNm(level, wall);
      for (const nid of [start.id, end.id]) {
        const prev = nodeCap.get(nid);
        nodeCap.set(nid, {
          maxThickness: Math.max(prev?.maxThickness ?? 0, wall.thickness),
          maxHeight: Math.max(prev?.maxHeight ?? 0, effHeight),
          count: (prev?.count ?? 0) + 1,
        });
      }

      const wallGroup = new THREE.Group();
      wallGroup.name = `wall-${wall.id}`;
      wallGroup.position.set(nmToMeters(start.x), elevationM, nmToMeters(start.y));
      wallGroup.rotation.y = wallRotationY(start, end);

      const isWallSelected = wall.id === selectedWallId;
      const mat = isWallSelected ? selectedWallMat : wallMat;

      // Solid segments split cleanly around every opening (no boolean library).
      const segments = buildWallSegmentsNm(level, wall);
      for (const seg of segments) {
        const lenM = nmToMeters(seg.uEnd - seg.uStart);
        const hM = nmToMeters(seg.yTop - seg.yBottom);
        const tM = nmToMeters(seg.thickness);
        if (lenM <= 0 || hM <= 0 || tM <= 0) {
          continue;
        }
        const geo = new THREE.BoxGeometry(lenM, hM, tM);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(
          nmToMeters((seg.uStart + seg.uEnd) / 2),
          nmToMeters((seg.yBottom + seg.yTop) / 2),
          0,
        );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        wallGroup.add(mesh);
      }

      // Opening inserts (window glass + frame, door leaf matching 2D swing).
      const inserts = buildOpeningInsertsNm(level, wall);
      const tM = nmToMeters(wall.thickness);
      for (const insert of inserts) {
        const wM = nmToMeters(insert.uEnd - insert.uStart);
        const hM = nmToMeters(insert.yTop - insert.yBottom);
        const centerUM = nmToMeters((insert.uStart + insert.uEnd) / 2);
        const centerYM = nmToMeters((insert.yBottom + insert.yTop) / 2);
        const isOpenSelected = insert.openingId === selectedOpeningId;

        if (insert.type === "window") {
          const paneGeo = new THREE.BoxGeometry(
            Math.max(0.01, wM - FRAME_THICKNESS_M),
            Math.max(0.01, hM - FRAME_THICKNESS_M),
            GLASS_THICKNESS_M,
          );
          const pane = new THREE.Mesh(paneGeo, glassMat);
          pane.position.set(centerUM, centerYM, 0);
          wallGroup.add(pane);

          // Slim top/bottom/side frame rails.
          const topGeo = new THREE.BoxGeometry(wM, FRAME_THICKNESS_M, tM * 0.65);
          const topMesh = new THREE.Mesh(topGeo, isOpenSelected ? selectedDoorMat : frameMat);
          topMesh.position.set(centerUM, nmToMeters(insert.yTop) - FRAME_THICKNESS_M / 2, 0);
          wallGroup.add(topMesh);

          const botMesh = new THREE.Mesh(topGeo.clone(), isOpenSelected ? selectedDoorMat : frameMat);
          botMesh.position.set(centerUM, nmToMeters(insert.yBottom) + FRAME_THICKNESS_M / 2, 0);
          wallGroup.add(botMesh);

          const sideGeo = new THREE.BoxGeometry(FRAME_THICKNESS_M, hM, tM * 0.65);
          const leftMesh = new THREE.Mesh(sideGeo, isOpenSelected ? selectedDoorMat : frameMat);
          leftMesh.position.set(nmToMeters(insert.uStart) + FRAME_THICKNESS_M / 2, centerYM, 0);
          wallGroup.add(leftMesh);

          const rightMesh = new THREE.Mesh(sideGeo.clone(), isOpenSelected ? selectedDoorMat : frameMat);
          rightMesh.position.set(nmToMeters(insert.uEnd) - FRAME_THICKNESS_M / 2, centerYM, 0);
          wallGroup.add(rightMesh);
        } else {
          // Door leaf pivoted at its exact 2D hinge, swung slightly open to show direction.
          const swing = insert.swing ?? "in-left";
          const hingeAtStart = swing.endsWith("left");
          const swingsIn = swing.startsWith("in");
          const hingePivot = new THREE.Group();
          hingePivot.position.set(
            hingeAtStart ? nmToMeters(insert.uStart) : nmToMeters(insert.uEnd),
            nmToMeters(insert.yBottom),
            0,
          );

          // Local +Z matches 2D "in" normal; negative Y rotation swings +X toward +Z.
          const leafGeo = new THREE.BoxGeometry(wM, hM, DOOR_THICKNESS_M);
          const leafMesh = new THREE.Mesh(
            leafGeo,
            isOpenSelected ? selectedDoorMat : doorMat,
          );
          leafMesh.position.set(hingeAtStart ? wM / 2 : -wM / 2, hM / 2, 0);
          leafMesh.castShadow = true;
          leafMesh.receiveShadow = true;
          hingePivot.add(leafMesh);

          const sign = hingeAtStart
            ? swingsIn
              ? -1
              : 1
            : swingsIn
              ? 1
              : -1;
          hingePivot.rotation.y = sign * DOOR_OPEN_ANGLE_RAD;
          wallGroup.add(hingePivot);
        }
      }

      root.add(wallGroup);
    }

    // Round corner posts fill L, T, X, and angled joins seamlessly at exact wall thickness.
    for (const [nodeId, info] of nodeCap) {
      if (info.count < 2) {
        continue;
      }
      const node = nodeMap.get(nodeId);
      if (!node) {
        continue;
      }
      const radiusM = nmToMeters(info.maxThickness) / 2;
      const heightM = nmToMeters(info.maxHeight);
      const cylGeo = new THREE.CylinderGeometry(radiusM, radiusM, heightM, 16);
      const cyl = new THREE.Mesh(cylGeo, capMat);
      cyl.position.set(nmToMeters(node.x), elevationM + heightM / 2, nmToMeters(node.y));
      cyl.castShadow = true;
      cyl.receiveShadow = true;
      root.add(cyl);
    }

    // Render stairs (treads and landings rising from elevation to elevation + totalRise).
    const stairMat = new THREE.MeshStandardMaterial({
      color: 0xb08968,
      roughness: 0.72,
      metalness: 0.04,
    });
    const selectedStairMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      roughness: 0.55,
      metalness: 0.08,
    });
    for (const stair of level.stairs) {
      const geom = buildStairGeometryNm(stair);
      const mat = stair.id === selectedStairId ? selectedStairMat : stairMat;
      for (const box of [...geom.treads, ...geom.landings]) {
        if (box.polygon.length < 3) continue;
        const depthM = nmToMeters(box.yTopNm - box.yBottomNm);
        if (depthM <= 0) continue;
        const shape = new THREE.Shape();
        shape.moveTo(nmToMeters(box.polygon[0]!.x), -nmToMeters(box.polygon[0]!.y));
        for (let i = 1; i < box.polygon.length; i++) {
          const pt = box.polygon[i]!;
          shape.lineTo(nmToMeters(pt.x), -nmToMeters(pt.y));
        }
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, {
          depth: depthM,
          bevelEnabled: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = elevationM + nmToMeters(box.yBottomNm);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        root.add(mesh);
      }
    }

    return root;
  }, [level, cutouts, selectedWallId, selectedOpeningId, selectedStairId]);

  useEffect(() => {
    return () => {
      const disposedMaterials = new Set<THREE.Material>();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            for (const m of obj.material) {
              disposedMaterials.add(m);
            }
          } else {
            disposedMaterials.add(obj.material);
          }
        }
      });
      for (const m of disposedMaterials) {
        m.dispose();
      }
    };
  }, [group]);

  return <primitive object={group} />;
});
