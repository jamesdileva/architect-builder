import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Vec3 } from "./coords";

interface OrbitCameraProps {
  resetSignal: number;
  targetCenter: Vec3;
  distance: number;
}

export function OrbitCamera({
  resetSignal,
  targetCenter,
  distance,
}: OrbitCameraProps) {
  const { camera, gl } = useThree();
  const controlsRef = useRef<OrbitControls | null>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 1;
    controls.maxDistance = 120;
    controlsRef.current = controls;

    return () => {
      controls.dispose();
      controlsRef.current = null;
    };
  }, [camera, gl]);

  // Position camera once on mount and whenever the user triggers Reset Camera.
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) {
      return;
    }
    if (!initializedRef.current || resetSignal > 0) {
      initializedRef.current = true;
      const d = Math.max(4, distance);
      camera.position.set(
        targetCenter.x + d * 0.72,
        targetCenter.y + d * 0.62,
        targetCenter.z + d * 0.85,
      );
      controls.target.set(targetCenter.x, targetCenter.y + 0.9, targetCenter.z);
      controls.update();
    }
  }, [resetSignal, camera, targetCenter.x, targetCenter.y, targetCenter.z, distance]);

  useFrame(() => {
    controlsRef.current?.update();
  });

  return null;
}
