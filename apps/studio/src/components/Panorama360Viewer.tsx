import { useEffect, useRef, useState } from "react";
import type { TourHotspot, TourView } from "../data/mediaApi";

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

const defaultView: TourView = { yaw: 0, pitch: 0, fov: 72 };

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
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading");
  hotspotsRef.current = hotspots;
  onViewChangeRef.current = onViewChange;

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
      const camera = new THREE.PerspectiveCamera(initialView.fov, 1, 0.1, 100);
      camera.rotation.order = "YXZ";
      const geometry = new THREE.SphereGeometry(10, 64, 40);
      geometry.scale(-1, 1, 1);
      const material = new THREE.MeshBasicMaterial({ color: 0x10131a });
      scene.add(new THREE.Mesh(geometry, material));

      let yaw = radians(initialView.yaw);
      let pitch = radians(initialView.pitch);
      let dragging = false;
      let lastX = 0;
      let lastY = 0;
      let frame = 0;
      let disposed = false;
      let lastViewEmit = 0;

      const emitView = (force = false) => {
        const now = performance.now();
        if (!force && now - lastViewEmit < 120) return;
        lastViewEmit = now;
        onViewChangeRef.current?.({
          yaw: normalizeYaw(degrees(yaw)),
          pitch: Math.max(-89, Math.min(89, degrees(pitch))),
          fov: camera.fov,
        });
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

      const animate = () => {
        if (!dragging && autoRotate) {
          yaw += 0.00045;
          emitView();
        }
        pitch = Math.max(-Math.PI / 2.05, Math.min(Math.PI / 2.05, pitch));
        camera.rotation.set(pitch, yaw, 0);
        renderSize();
        renderer.render(scene, camera);
        positionHotspots();
        frame = requestAnimationFrame(animate);
      };

      const pointerDown = (event: PointerEvent) => {
        dragging = true;
        lastX = event.clientX;
        lastY = event.clientY;
        canvas.setPointerCapture(event.pointerId);
      };
      const pointerMove = (event: PointerEvent) => {
        if (!dragging) return;
        yaw -= (event.clientX - lastX) * 0.0045;
        pitch -= (event.clientY - lastY) * 0.0045;
        lastX = event.clientX;
        lastY = event.clientY;
        emitView();
      };
      const pointerUp = (event: PointerEvent) => {
        dragging = false;
        emitView(true);
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      };
      const wheel = (event: WheelEvent) => {
        event.preventDefault();
        camera.fov = Math.max(38, Math.min(90, camera.fov + event.deltaY * 0.035));
        camera.updateProjectionMatrix();
        emitView(true);
      };
      const keyDown = (event: KeyboardEvent) => {
        const step = 0.09;
        if (event.key === "ArrowLeft") yaw += step;
        else if (event.key === "ArrowRight") yaw -= step;
        else if (event.key === "ArrowUp") pitch += step;
        else if (event.key === "ArrowDown") pitch -= step;
        else return;
        event.preventDefault();
        emitView(true);
      };

      canvas.addEventListener("pointerdown", pointerDown);
      canvas.addEventListener("pointermove", pointerMove);
      canvas.addEventListener("pointerup", pointerUp);
      canvas.addEventListener("pointercancel", pointerUp);
      canvas.addEventListener("wheel", wheel, { passive: false });
      canvas.addEventListener("keydown", keyDown);
      emitView(true);
      frame = requestAnimationFrame(animate);

      cleanup = () => {
        disposed = true;
        cancelAnimationFrame(frame);
        canvas.removeEventListener("pointerdown", pointerDown);
        canvas.removeEventListener("pointermove", pointerMove);
        canvas.removeEventListener("pointerup", pointerUp);
        canvas.removeEventListener("pointercancel", pointerUp);
        canvas.removeEventListener("wheel", wheel);
        canvas.removeEventListener("keydown", keyDown);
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
  }, [autoRotate, imageUrl, initialView.fov, initialView.pitch, initialView.yaw]);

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
      {loadState === "loading" && <p className="pano-360__status" role="status">Loading 360° scene…</p>}
      {loadState === "failed" && <p className="pano-360__status" role="alert">Interactive 360° preview is unavailable in this browser.</p>}
      {showHint && <p className="pano-360__hint">Drag to look around · Scroll to zoom · Arrow keys supported</p>}
    </div>
  );
}
