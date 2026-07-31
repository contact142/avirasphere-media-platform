import { useEffect, useRef, useState } from "react";
import type { TourHotspot, TourView } from "../data/mediaApi";
import {
  clampPanoFov,
  dampVelocity,
  dragRadiansPerPixel,
  normalizedWheelDelta,
  pinchZoomFov,
  smoothingFactor,
} from "./panoControls";

export interface Panorama360ViewerProps {
  readonly imageUrl: string;
  readonly ariaLabel: string;
  readonly autoRotate?: boolean;
  readonly initialView?: TourView;
  readonly hotspots?: readonly TourHotspot[];
  readonly onViewChange?: (view: TourView) => void;
  readonly onHotspotSelect?: (hotspot: TourHotspot) => void;
  readonly showHint?: boolean;
}

interface ViewerCommands {
  readonly zoomBy: (degrees: number) => void;
  readonly reset: () => void;
  readonly focus: () => void;
}

interface ActivePointer {
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

const defaultView: TourView = { yaw: 0, pitch: 0, fov: 72 };
const idleRotationDelay = 4_000;
const automaticRotationRadiansPerSecond = 0.026;

function radians(degrees: number): number {
  return degrees * Math.PI / 180;
}

function degrees(radiansValue: number): number {
  return radiansValue * 180 / Math.PI;
}

function normalizeYaw(value: number): number {
  let result = value;
  while (result > 180) result -= 360;
  while (result < -180) result += 360;
  return result;
}

function pointerDistance(pointers: ReadonlyMap<number, ActivePointer>): number {
  const [first, second] = [...pointers.values()];
  return first && second ? Math.hypot(second.x - first.x, second.y - first.y) : 0;
}

export function Panorama360Viewer({
  imageUrl,
  ariaLabel,
  autoRotate = true,
  initialView = defaultView,
  hotspots = [],
  onViewChange,
  onHotspotSelect,
  showHint = true,
}: Panorama360ViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hotspotRefs = useRef(new Map<string, HTMLButtonElement>());
  const hotspotsRef = useRef(hotspots);
  const onViewChangeRef = useRef(onViewChange);
  const commandsRef = useRef<ViewerCommands | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading");
  const [rotationEnabled, setRotationEnabled] = useState(autoRotate);
  const rotationEnabledRef = useRef(rotationEnabled);
  hotspotsRef.current = hotspots;
  onViewChangeRef.current = onViewChange;
  rotationEnabledRef.current = rotationEnabled;

  useEffect(() => setRotationEnabled(autoRotate), [autoRotate]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setLoadState("loading");
    if (typeof WebGLRenderingContext === "undefined") {
      setLoadState("failed");
      return;
    }

    let cancelled = false;
    let cleanup: (() => void) | undefined;

    void import("three").then((THREE) => {
      if (cancelled) return;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
      } catch {
        setLoadState("failed");
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(clampPanoFov(initialView.fov), 1, 0.1, 100);
      camera.rotation.order = "YXZ";
      const geometry = new THREE.SphereGeometry(10, 64, 40);
      geometry.scale(-1, 1, 1);
      const material = new THREE.MeshBasicMaterial({ color: 0x10131a });
      scene.add(new THREE.Mesh(geometry, material));

      let yaw = radians(initialView.yaw);
      let pitch = radians(initialView.pitch);
      let targetFov = clampPanoFov(initialView.fov);
      let velocityYaw = 0;
      let velocityPitch = 0;
      let lastPinchDistance = 0;
      let frame = 0;
      let disposed = false;
      let lastViewEmit = 0;
      let lastFrameAt = performance.now();
      let lastInteractionAt = performance.now();
      const activePointers = new Map<number, ActivePointer>();

      const markInteraction = (at = performance.now()) => {
        lastInteractionAt = at;
      };

      const emitView = (force = false) => {
        const now = performance.now();
        if (!force && now - lastViewEmit < 100) return;
        lastViewEmit = now;
        onViewChangeRef.current?.({
          yaw: normalizeYaw(degrees(yaw)),
          pitch: Math.max(-89, Math.min(89, degrees(pitch))),
          fov: camera.fov,
        });
      };

      const updateProjection = (nextFov: number) => {
        camera.fov = clampPanoFov(nextFov);
        camera.updateProjectionMatrix();
      };

      const resetView = () => {
        yaw = radians(initialView.yaw);
        pitch = radians(initialView.pitch);
        targetFov = clampPanoFov(initialView.fov);
        velocityYaw = 0;
        velocityPitch = 0;
        markInteraction();
        updateProjection(targetFov);
        emitView(true);
      };

      const zoomBy = (amount: number) => {
        targetFov = clampPanoFov(targetFov + amount);
        markInteraction();
        emitView(true);
      };

      commandsRef.current = {
        zoomBy,
        reset: resetView,
        focus: () => canvas.focus(),
      };

      const renderSize = () => {
        const width = Math.max(1, canvas.clientWidth);
        const height = Math.max(1, canvas.clientHeight);
        if (canvas.width !== Math.round(width * renderer.getPixelRatio()) || canvas.height !== Math.round(height * renderer.getPixelRatio())) {
          renderer.setSize(width, height, false);
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
        }
      };

      const texture = new THREE.TextureLoader().load(
        imageUrl,
        (loaded) => {
          if (disposed) return;
          loaded.colorSpace = THREE.SRGBColorSpace;
          loaded.minFilter = THREE.LinearFilter;
          material.map = loaded;
          material.color.set(0xffffff);
          material.needsUpdate = true;
          setLoadState("ready");
        },
        undefined,
        () => !disposed && setLoadState("failed"),
      );

      const positionHotspots = () => {
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        const forward = new THREE.Vector3();
        camera.getWorldDirection(forward);
        for (const hotspot of hotspotsRef.current) {
          const element = hotspotRefs.current.get(hotspot.id);
          if (!element) continue;
          const hotspotYaw = radians(hotspot.yaw);
          const hotspotPitch = radians(hotspot.pitch);
          const point = new THREE.Vector3(
            -Math.sin(hotspotYaw) * Math.cos(hotspotPitch),
            Math.sin(hotspotPitch),
            -Math.cos(hotspotYaw) * Math.cos(hotspotPitch),
          ).multiplyScalar(9.5);
          const visible = point.clone().normalize().dot(forward) > 0.08;
          if (!visible) {
            element.hidden = true;
            continue;
          }
          const projected = point.clone().project(camera);
          element.hidden = projected.z < -1 || projected.z > 1;
          element.style.left = `${(projected.x * 0.5 + 0.5) * width}px`;
          element.style.top = `${(-projected.y * 0.5 + 0.5) * height}px`;
        }
      };

      const animate = (now: number) => {
        const elapsed = Math.min(0.05, Math.max(0, (now - lastFrameAt) / 1_000));
        lastFrameAt = now;
        let viewChanged = false;

        if (activePointers.size === 0) {
          if (Math.abs(velocityYaw) > 0.0002 || Math.abs(velocityPitch) > 0.0002) {
            yaw += velocityYaw * elapsed;
            pitch += velocityPitch * elapsed;
            velocityYaw = dampVelocity(velocityYaw, elapsed);
            velocityPitch = dampVelocity(velocityPitch, elapsed);
            viewChanged = true;
          }
          if (rotationEnabledRef.current && now - lastInteractionAt >= idleRotationDelay) {
            yaw += automaticRotationRadiansPerSecond * elapsed;
            viewChanged = true;
          }
        }

        pitch = Math.max(radians(-85), Math.min(radians(85), pitch));
        if (Math.abs(targetFov - camera.fov) > 0.01) {
          updateProjection(camera.fov + (targetFov - camera.fov) * smoothingFactor(elapsed));
          viewChanged = true;
        }
        camera.rotation.set(pitch, yaw, 0);
        renderSize();
        renderer.render(scene, camera);
        positionHotspots();
        if (viewChanged) emitView();
        frame = requestAnimationFrame(animate);
      };

      const pointerDown = (event: PointerEvent) => {
        event.preventDefault();
        const at = performance.now();
        activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY, at });
        velocityYaw = 0;
        velocityPitch = 0;
        markInteraction(at);
        canvas.dataset.dragging = "true";
        canvas.setPointerCapture(event.pointerId);
        if (activePointers.size === 2) lastPinchDistance = pointerDistance(activePointers);
      };

      const pointerMove = (event: PointerEvent) => {
        const previous = activePointers.get(event.pointerId);
        if (!previous) return;
        event.preventDefault();
        const at = performance.now();
        const next = { x: event.clientX, y: event.clientY, at };
        activePointers.set(event.pointerId, next);
        markInteraction(at);

        if (activePointers.size === 1) {
          const elapsed = Math.max(0.008, Math.min(0.08, (at - previous.at) / 1_000));
          const sensitivity = dragRadiansPerPixel(targetFov, canvas.clientHeight);
          const yawDelta = -(next.x - previous.x) * sensitivity;
          const pitchDelta = -(next.y - previous.y) * sensitivity;
          yaw += yawDelta;
          pitch += pitchDelta;
          velocityYaw = velocityYaw * 0.35 + yawDelta / elapsed * 0.65;
          velocityPitch = velocityPitch * 0.35 + pitchDelta / elapsed * 0.65;
        } else if (activePointers.size === 2) {
          const distance = pointerDistance(activePointers);
          if (lastPinchDistance > 0) targetFov = pinchZoomFov(targetFov, lastPinchDistance, distance);
          lastPinchDistance = distance;
          velocityYaw = 0;
          velocityPitch = 0;
        }
        emitView();
      };

      const pointerUp = (event: PointerEvent) => {
        activePointers.delete(event.pointerId);
        markInteraction();
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
        if (activePointers.size === 0) {
          delete canvas.dataset.dragging;
          lastPinchDistance = 0;
          emitView(true);
        } else if (activePointers.size === 1) {
          const [remainingId, remaining] = activePointers.entries().next().value as [number, ActivePointer];
          activePointers.set(remainingId, { ...remaining, at: performance.now() });
          lastPinchDistance = 0;
        }
      };

      const wheel = (event: WheelEvent) => {
        event.preventDefault();
        targetFov = clampPanoFov(targetFov + normalizedWheelDelta(event.deltaY, event.deltaMode, canvas.clientHeight) * 0.025);
        markInteraction();
        emitView(true);
      };

      const keyDown = (event: KeyboardEvent) => {
        const step = radians(Math.max(2.5, targetFov * 0.065));
        if (event.key === "ArrowLeft") yaw += step;
        else if (event.key === "ArrowRight") yaw -= step;
        else if (event.key === "ArrowUp") pitch += step;
        else if (event.key === "ArrowDown") pitch -= step;
        else if (event.key === "+" || event.key === "=" || event.code === "NumpadAdd") zoomBy(-8);
        else if (event.key === "-" || event.key === "_" || event.code === "NumpadSubtract") zoomBy(8);
        else if (event.key === "Home" || event.key === "0") resetView();
        else if (event.key === " ") setRotationEnabled((enabled) => !enabled);
        else return;
        event.preventDefault();
        velocityYaw = 0;
        velocityPitch = 0;
        markInteraction();
        emitView(true);
      };

      const doubleClick = (event: MouseEvent) => {
        event.preventDefault();
        resetView();
      };

      canvas.addEventListener("pointerdown", pointerDown);
      canvas.addEventListener("pointermove", pointerMove);
      canvas.addEventListener("pointerup", pointerUp);
      canvas.addEventListener("pointercancel", pointerUp);
      canvas.addEventListener("wheel", wheel, { passive: false });
      canvas.addEventListener("keydown", keyDown);
      canvas.addEventListener("dblclick", doubleClick);
      emitView(true);
      frame = requestAnimationFrame(animate);

      cleanup = () => {
        disposed = true;
        commandsRef.current = null;
        cancelAnimationFrame(frame);
        canvas.removeEventListener("pointerdown", pointerDown);
        canvas.removeEventListener("pointermove", pointerMove);
        canvas.removeEventListener("pointerup", pointerUp);
        canvas.removeEventListener("pointercancel", pointerUp);
        canvas.removeEventListener("wheel", wheel);
        canvas.removeEventListener("keydown", keyDown);
        canvas.removeEventListener("dblclick", doubleClick);
        texture.dispose();
        material.dispose();
        geometry.dispose();
        renderer.dispose();
      };
    }, () => !cancelled && setLoadState("failed"));

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [imageUrl, initialView.fov, initialView.pitch, initialView.yaw]);

  const runCommand = (command: (viewer: ViewerCommands) => void) => {
    const viewer = commandsRef.current;
    if (!viewer) return;
    command(viewer);
    viewer.focus();
  };

  return (
    <div className="pano-360" data-state={loadState}>
      <canvas ref={canvasRef} tabIndex={0} aria-label={ariaLabel} />
      <div className="pano-360__hotspots" aria-label="Tour hotspots">
        {hotspots.map((hotspot) => (
          <button
            key={hotspot.id}
            ref={(element) => {
              if (element) hotspotRefs.current.set(hotspot.id, element);
              else hotspotRefs.current.delete(hotspot.id);
            }}
            type="button"
            className="pano-hotspot"
            data-kind={hotspot.kind}
            onClick={() => onHotspotSelect?.(hotspot)}
            aria-label={hotspot.label}
          >
            <span>{hotspot.kind === "link" ? "↗" : "i"}</span>
            <small>{hotspot.label}</small>
          </button>
        ))}
      </div>
      {loadState === "ready" && (
        <div className="pano-360__controls" role="group" aria-label="360 view controls">
          <button type="button" aria-label="Zoom in" title="Zoom in (+)" onClick={() => runCommand((viewer) => viewer.zoomBy(-8))}>+</button>
          <button type="button" aria-label="Zoom out" title="Zoom out (−)" onClick={() => runCommand((viewer) => viewer.zoomBy(8))}>−</button>
          <button type="button" aria-label="Reset view" title="Reset view (Home)" onClick={() => runCommand((viewer) => viewer.reset())}>⌂</button>
          <button
            type="button"
            aria-label={rotationEnabled ? "Pause automatic rotation" : "Start automatic rotation"}
            aria-pressed={rotationEnabled}
            title="Toggle automatic rotation (Space)"
            onClick={() => {
              setRotationEnabled((enabled) => !enabled);
              commandsRef.current?.focus();
            }}
          >
            {rotationEnabled ? "Ⅱ" : "▶"}
          </button>
        </div>
      )}
      {loadState === "loading" && <p className="pano-360__status" role="status">Loading 360° scene…</p>}
      {loadState === "failed" && <p className="pano-360__status" role="alert">Interactive 360° preview is unavailable in this browser.</p>}
      {showHint && <p className="pano-360__hint">Drag to look around · Pinch or scroll to zoom · Double-click to reset</p>}
    </div>
  );
}
